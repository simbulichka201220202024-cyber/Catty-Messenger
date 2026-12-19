import asyncio
import math
import re
import time
from datetime import datetime
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

import config
import db
import media

log = config.get_logger("catty.ws")

MAX_MSG_TEXT_LEN = 256 * 1024
_ws_meta: dict[int, tuple[str, str, str]] = {}  # id(ws) -> (username, token_hash, client_ip)


def _is_real_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_real_num(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


async def broadcast(msg: dict, exclude: str | None = None):
    for name, ws in list(config.online.items()):
        if name == exclude:
            continue
        try:
            await ws.send_json(msg)
        except Exception:
            if config.online.get(name) is ws:
                config.online.pop(name, None)


async def _try_send(username: str, payload: dict):
    ws = config.online.get(username)
    if not ws:
        return
    try:
        await ws.send_json(payload)
    except Exception:
        if config.online.get(username) is ws:
            config.online.pop(username, None)


async def _kick(username: str, code: int = 4001):
    ws = config.online.pop(username, None)
    if ws:
        _ws_meta.pop(id(ws), None)
        try:
            await ws.close(code=code)
        except Exception as exc:
            log.debug("Не удалось закрыть WS при кике (%s): %s", username, exc)


async def _kick_by_token(token: str, code: int = 4001):
    if not token:
        return
    tok_hash = db._hash_session_token(token)
    for username, ws in list(config.online.items()):
        meta = _ws_meta.get(id(ws))
        if meta and meta[1] == tok_hash:
            if config.online.get(username) is ws:
                config.online.pop(username, None)
            _ws_meta.pop(id(ws), None)
            try:
                await ws.close(code=code)
            except Exception as exc:
                log.debug("Не удалось закрыть WS при выходе (%s): %s", username, exc)


async def _kick_other_sessions(username: str, keep_token: str | None, code: int = 4001):
    keep_hash = db._hash_session_token(keep_token) if keep_token else ""
    ws = config.online.get(username)
    if not ws:
        return
    meta = _ws_meta.get(id(ws))
    if meta and meta[1] != keep_hash:
        await _kick(username, code=code)


async def _kick_by_ip(ip: str, code: int = 4003):
    target_ip = (ip or "").strip()
    if not target_ip:
        return
    for username, ws in list(config.online.items()):
        meta = _ws_meta.get(id(ws))
        if meta and meta[2] == target_ip:
            if config.online.get(username) is ws:
                config.online.pop(username, None)
            _ws_meta.pop(id(ws), None)
            try:
                await ws.close(code=code)
            except Exception as exc:
                log.debug("Не удалось закрыть WS для IP %s (%s): %s", target_ip, username, exc)


async def _notify_group_members(members: list[str], payload: dict, exclude: str | None = None):
    for m in members:
        if m == exclude:
            continue
        await _try_send(m, payload)


async def _leave_all_group_calls(username: str):
    for gid in list(config.group_calls.keys()):
        peers = config.group_calls.get(gid)
        if not peers or username not in peers:
            continue
        peers.discard(username)
        for p in list(peers):
            await _try_send(p, {"type": "group_call_peer_left", "group_id": gid, "user": username})
        grp = await config.run_db(db.get_group, gid)
        if not peers:
            config.group_calls.pop(gid, None)
        if grp:
            await _notify_group_members(
                grp["members"],
                {
                    "type": "group_call_status",
                    "group_id": gid,
                    "users": sorted(config.group_calls.get(gid, set())),
                },
            )


async def _session_cleanup_loop():
    while True:
        try:
            await asyncio.sleep(3600)
            now_ts = time.time()
            await config.run_db(db.cleanup_expired_sessions, config.SESSION_TTL, now_ts)
            inactive_users = await config.run_db(db.find_inactive_users, now_ts)
            for uname in inactive_users:
                removed = await config.run_db(db.delete_user, uname)
                await asyncio.to_thread(media._delete_upload_files, removed)
                await _kick(uname, code=4001)
                await broadcast({"type": "user_deleted", "user": uname})
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Ошибка в фоновой очистке сессий: %s", exc)


async def _ttl_cleanup_loop():
    while True:
        try:
            await asyncio.sleep(5)
            expired_dm, expired_gm, removed_urls = await config.run_db(db.cleanup_expired_messages, time.time())
            await asyncio.to_thread(media._delete_upload_files, removed_urls)
            for mid, sender, receiver in expired_dm:
                await _try_send(sender, {"type": "delete_message", "id": mid})
                if receiver != sender:
                    await _try_send(receiver, {"type": "delete_message", "id": mid})
            for mid, gid in expired_gm:
                grp = await config.run_db(db.get_group, gid)
                if grp:
                    await _notify_group_members(
                        grp["members"],
                        {"type": "group_delete_message", "group_id": gid, "id": mid},
                    )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Ошибка в фоновой очистке TTL-сообщений: %s", exc)


async def _handle_dm_event(websocket: WebSocket, username: str, t: str, data: dict[str, Any]):
    if t == "message":
        to = data.get("to")
        text = data.get("text")
        msg_type = str(data.get("msg_type") or "text")
        reply_to_id = data.get("reply_to_id") if _is_real_int(data.get("reply_to_id")) else None
        forwarded_from = data.get("forwarded_from") if isinstance(data.get("forwarded_from"), str) else None
        ttl_sec = data.get("ttl_seconds")
        expires_at = (time.time() + int(ttl_sec)) if _is_real_int(ttl_sec) and ttl_sec > 0 else None
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_MSG_TEXT_LEN:
            return
        if not isinstance(to, str) or not to or len(to) > 32:
            return
        if to != username and not await config.run_db(db.user_exists, to):
            return
        if not config.MSG_TYPE_SAFE_RE.match(msg_type):
            msg_type = "text"
        if reply_to_id is not None:
            if not await config.run_db(db.is_reply_target_valid, "dm", reply_to_id, username, to):
                reply_to_id = None

        msg_id = await config.run_db(
            db.save_message, username, to, text, msg_type,
            reply_to_id, forwarded_from[:32] if forwarded_from else None, expires_at,
        )
        is_delivered = 1 if (to in config.online or to == username) else 0
        if is_delivered:
            await config.run_db(db.mark_message_delivered, msg_id)

        payload = {
            "type": "message",
            "id": msg_id,
            "from": username,
            "to": to,
            "text": text,
            "msg_type": msg_type,
            "is_read": 0,
            "is_delivered": is_delivered,
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "reply_to_id": reply_to_id,
            "edited_at": None,
            "forwarded_from": forwarded_from[:32] if forwarded_from else None,
            "expires_at": expires_at,
            "reactions": {},
        }

        if to == username:
            await websocket.send_json(payload)
        else:
            if is_delivered:
                await websocket.send_json({"type": "delivered_ack", "id": msg_id})
            await _try_send(to, payload)
            await websocket.send_json(payload)

    elif t == "edit_message":
        msg_id = data.get("id")
        new_text = data.get("text")
        if _is_real_int(msg_id) and isinstance(new_text, str) and new_text.strip() and len(new_text) <= MAX_MSG_TEXT_LEN:
            receiver, edited_at = await config.run_db(db.edit_dm_message, msg_id, username, new_text)
            if receiver is not None:
                ev = {
                    "type": "edit_message",
                    "id": msg_id,
                    "text": new_text,
                    "edited_at": edited_at,
                    "from": username,
                    "to": receiver,
                }
                if receiver != username:
                    await _try_send(receiver, ev)
                await websocket.send_json(ev)

    elif t in ("pin_message", "unpin_message"):
        scope = data.get("scope")
        msg_id = data.get("id")
        target = data.get("target")
        is_pin = (t == "pin_message")
        if not _is_real_int(msg_id) or scope not in ("dm", "group"):
            return
        if scope == "dm" and isinstance(target, str):
            s, r = await config.run_db(db.is_message_participant, msg_id, username)
            if s and r and (s == target or r == target):
                skey = db.dm_scope_key(username, target)
                if is_pin:
                    await config.run_db(db.pin_message, "dm", skey, msg_id, username)
                else:
                    await config.run_db(db.unpin_message, "dm", skey, msg_id)
                pins = await config.run_db(db.get_pinned_messages, "dm", skey)
                ev = {"type": "pins_update", "scope": "dm", "peer": target, "by": username, "pins": pins}
                if target != username:
                    await _try_send(target, {"type": "pins_update", "scope": "dm", "peer": username, "by": username, "pins": pins})
                await websocket.send_json(ev)
        elif scope == "group" and _is_real_int(target):
            grp = await config.run_db(db.get_group, target)
            if grp and username in grp["members"]:
                gm_gid, _ = await config.run_db(db.get_group_message_info, msg_id)
                if gm_gid == target:
                    if is_pin:
                        await config.run_db(db.pin_message, "group", str(target), msg_id, username)
                    else:
                        await config.run_db(db.unpin_message, "group", str(target), msg_id)
                    pins = await config.run_db(db.get_pinned_messages, "group", str(target))
                    await _notify_group_members(
                        grp["members"],
                        {"type": "pins_update", "scope": "group", "group_id": target, "by": username, "pins": pins},
                    )

    elif t in ("typing", "action"):
        to = data.get("to")
        if isinstance(to, str) and to != username and to in config.online:
            await _try_send(to, {"type": t, "action": data.get("action", "text"), "from": username})

    elif t == "read_ack":
        to = data.get("to")
        if isinstance(to, str):
            await config.run_db(db.mark_read, reader=username, sender=to)
            if to != username:
                await _try_send(to, {"type": "read_ack", "from": username})

    elif t == "reaction":
        msg_id = data.get("id")
        emoji = data.get("emoji")
        if _is_real_int(msg_id) and isinstance(emoji, str) and 1 <= len(emoji) <= 16:
            sender, receiver = await config.run_db(db.is_message_participant, msg_id, username)
            if sender and receiver:
                if await config.run_db(db.toggle_reaction, msg_id, username, emoji):
                    rx = await config.run_db(db.get_reactions, msg_id)
                    payload = {"type": "reaction_update", "id": msg_id, "reactions": rx}
                    partner = receiver if sender == username else sender
                    if partner != username:
                        await _try_send(partner, payload)
                    await websocket.send_json(payload)

    elif t == "delete_message":
        msg_id = data.get("id")
        for_all = bool(data.get("for_everyone", False))
        if _is_real_int(msg_id):
            sender, receiver = await config.run_db(db.is_message_participant, msg_id, username)
            if sender and receiver:
                if for_all:
                    if sender == username:
                        removed_urls = await config.run_db(db.delete_message, msg_id)
                        await asyncio.to_thread(media._delete_upload_files, removed_urls)
                        if receiver != sender:
                            await _try_send(receiver, {"type": "delete_message", "id": msg_id})
                        await websocket.send_json({"type": "delete_message", "id": msg_id})
                else:
                    await config.run_db(db.hide_message, msg_id, username)
                    await websocket.send_json({"type": "delete_message", "id": msg_id})


async def _handle_call_event(username: str, t: str, data: dict[str, Any]):
    to = data.get("to")
    if isinstance(to, str) and to != username:
        forwarded = dict(data)
        forwarded["from"] = username
        if t in ("call_offer", "call_answer", "call_caps_probe", "call_caps_ack") and "compat" not in forwarded:
            if username in config.user_compat:
                forwarded["compat"] = config.user_compat[username]
        await _try_send(to, forwarded)


async def _handle_group_event(username: str, t: str, data: dict[str, Any]):
    if t == "group_message":
        gid = data.get("group_id")
        text = data.get("text")
        msg_type = str(data.get("msg_type") or "text")
        reply_to_id = data.get("reply_to_id") if _is_real_int(data.get("reply_to_id")) else None
        forwarded_from = data.get("forwarded_from") if isinstance(data.get("forwarded_from"), str) else None
        ttl_sec = data.get("ttl_seconds")
        expires_at = (time.time() + int(ttl_sec)) if _is_real_int(ttl_sec) and ttl_sec > 0 else None
        if not _is_real_int(gid) or not isinstance(text, str) or not text.strip() or len(text) > MAX_MSG_TEXT_LEN:
            return
        if not config.MSG_TYPE_SAFE_RE.match(msg_type):
            msg_type = "text"
        grp = await config.run_db(db.get_group, gid)
        if not grp or username not in grp["members"]:
            return
        if reply_to_id is not None:
            if not await config.run_db(db.is_reply_target_valid, "group", reply_to_id, "", "", gid):
                reply_to_id = None
        msg_id = await config.run_db(
            db.save_group_message, gid, username, text, msg_type,
            reply_to_id, forwarded_from[:32] if forwarded_from else None, expires_at,
        )
        payload = {
            "type": "group_message",
            "id": msg_id,
            "group_id": gid,
            "sender": username,
            "from": username,
            "text": text,
            "msg_type": msg_type,
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "reply_to_id": reply_to_id,
            "edited_at": None,
            "forwarded_from": forwarded_from[:32] if forwarded_from else None,
            "expires_at": expires_at,
            "reactions": {},
        }
        await _notify_group_members(grp["members"], payload)

    elif t == "group_edit_message":
        msg_id = data.get("id")
        new_text = data.get("text")
        if _is_real_int(msg_id) and isinstance(new_text, str) and new_text.strip() and len(new_text) <= MAX_MSG_TEXT_LEN:
            gid, edited_at = await config.run_db(db.edit_group_message, msg_id, username, new_text)
            if gid is not None:
                grp = await config.run_db(db.get_group, gid)
                if grp and username in grp["members"]:
                    await _notify_group_members(
                        grp["members"],
                        {
                            "type": "group_edit_message",
                            "group_id": gid,
                            "id": msg_id,
                            "sender": username,
                            "text": new_text,
                            "edited_at": edited_at,
                        },
                    )

    elif t == "group_read_ack":
        gid = data.get("group_id")
        last_id = data.get("last_id")
        if _is_real_int(gid) and await config.run_db(db.is_group_member, gid, username):
            await config.run_db(db.mark_group_read, gid, username, last_id if _is_real_int(last_id) else None)

    elif t == "group_create_poll":
        gid = data.get("group_id")
        question = data.get("question")
        options = data.get("options")
        multi_choice = bool(data.get("multi_choice", False))
        is_anonymous = bool(data.get("is_anonymous", False))
        if not _is_real_int(gid) or not isinstance(question, str) or not question.strip() or len(question) > MAX_MSG_TEXT_LEN:
            return
        if not isinstance(options, list) or len([o for o in options if isinstance(o, str) and o.strip()]) < 2:
            return
        grp = await config.run_db(db.get_group, gid)
        if not grp or username not in grp["members"]:
            return
        msg_id, poll_data = await config.run_db(db.create_poll, gid, username, question, options, multi_choice, is_anonymous)
        payload = {
            "type": "group_message",
            "id": msg_id,
            "group_id": gid,
            "sender": username,
            "from": username,
            "text": str(poll_data["id"]),
            "msg_type": "poll",
            "poll": poll_data,
            "created_at": poll_data["created_at"],
            "reactions": {},
        }
        await _notify_group_members(grp["members"], payload)

    elif t == "poll_vote":
        poll_id = data.get("poll_id")
        option_idx = data.get("option_idx")
        if _is_real_int(poll_id) and _is_real_int(option_idx):
            gid = await config.run_db(db.get_poll_group_id, poll_id)
            if gid is not None:
                grp = await config.run_db(db.get_group, gid)
                if grp and username in grp["members"]:
                    updated = await config.run_db(db.vote_poll, poll_id, username, option_idx)
                    if updated:
                        for member in grp["members"]:
                            m_poll = await config.run_db(db.get_poll_details, poll_id, member)
                            await _try_send(
                                member,
                                {"type": "poll_update", "group_id": gid, "poll_id": poll_id, "poll": m_poll},
                            )

    elif t == "group_typing":
        gid = data.get("group_id")
        if _is_real_int(gid):
            grp = await config.run_db(db.get_group, gid)
            if grp and username in grp["members"]:
                await _notify_group_members(
                    grp["members"],
                    {
                        "type": "group_typing",
                        "group_id": gid,
                        "from": username,
                        "action": data.get("action", "text"),
                    },
                    exclude=username,
                )

    elif t == "group_reaction":
        msg_id = data.get("id")
        emoji = data.get("emoji")
        if _is_real_int(msg_id) and isinstance(emoji, str) and 1 <= len(emoji) <= 16:
            gid, _ = await config.run_db(db.get_group_message_info, msg_id)
            if gid is not None:
                grp = await config.run_db(db.get_group, gid)
                if grp and username in grp["members"]:
                    if await config.run_db(db.toggle_group_reaction, msg_id, username, emoji):
                        rx = await config.run_db(db.get_group_reactions, msg_id)
                        await _notify_group_members(
                            grp["members"],
                            {"type": "group_reaction_update", "group_id": gid, "id": msg_id, "reactions": rx},
                        )

    elif t == "group_delete_message":
        msg_id = data.get("id")
        if _is_real_int(msg_id):
            gid, sender = await config.run_db(db.get_group_message_info, msg_id)
            if gid is not None:
                grp = await config.run_db(db.get_group, gid)
                if grp and username in grp["members"] and (sender == username or grp["owner"] == username):
                    removed_urls = await config.run_db(db.delete_group_message, msg_id)
                    await asyncio.to_thread(media._delete_upload_files, removed_urls)
                    await _notify_group_members(
                        grp["members"],
                        {"type": "group_delete_message", "group_id": gid, "id": msg_id},
                    )


async def _handle_group_call_event(websocket: WebSocket, username: str, t: str, data: dict[str, Any]):
    if t == "group_call_join":
        gid = data.get("group_id")
        call_type = data.get("call_type", "video")
        if not _is_real_int(gid):
            return
        grp = await config.run_db(db.get_group, gid)
        if not grp or username not in grp["members"]:
            return
        peers = config.group_calls[gid]
        was_empty = len(peers) == 0
        existing = [p for p in peers if p != username]
        peers.add(username)
        await websocket.send_json({
            "type": "group_call_peers",
            "group_id": gid,
            "peers": existing,
            "peers_compat": {p: config.user_compat[p] for p in existing if p in config.user_compat},
        })
        for p in existing:
            await _try_send(p, {
                "type": "group_call_peer_joined",
                "group_id": gid,
                "user": username,
                "call_type": call_type,
                "compat": config.user_compat.get(username),
            })
        await _notify_group_members(
            grp["members"],
            {
                "type": "group_call_status",
                "group_id": gid,
                "users": sorted(peers),
            },
        )
        if was_empty:
            await _notify_group_members(
                grp["members"],
                {
                    "type": "group_call_started",
                    "group_id": gid,
                    "group_name": grp["name"],
                    "from": username,
                    "call_type": call_type,
                },
                exclude=username,
            )

    elif t == "group_call_leave":
        gid = data.get("group_id")
        if _is_real_int(gid) and gid in config.group_calls:
            peers = config.group_calls[gid]
            if username in peers:
                peers.discard(username)
                for p in list(peers):
                    await _try_send(p, {"type": "group_call_peer_left", "group_id": gid, "user": username})
                if not peers:
                    config.group_calls.pop(gid, None)
                grp = await config.run_db(db.get_group, gid)
                if grp:
                    await _notify_group_members(
                        grp["members"],
                        {
                            "type": "group_call_status",
                            "group_id": gid,
                            "users": sorted(config.group_calls.get(gid, set())),
                        },
                    )

    elif t in (
        "group_call_offer", "group_call_answer", "group_call_ice",
        "group_call_caps_probe", "group_call_caps_ack",
        "group_call_feature", "group_call_feature_ack", "group_call_feature_nack",
    ):
        gid = data.get("group_id")
        to = data.get("to")
        if _is_real_int(gid):
            peers = config.group_calls.get(gid, set())
            if username in peers:
                forwarded = dict(data)
                forwarded["from"] = username
                if t in ("group_call_offer", "group_call_answer", "group_call_caps_probe", "group_call_caps_ack") and "compat" not in forwarded:
                    if username in config.user_compat:
                        forwarded["compat"] = config.user_compat[username]
                if isinstance(to, str) and to != username and to in peers:
                    await _try_send(to, forwarded)
                elif to is None and t in ("group_call_feature", "group_call_caps_probe"):
                    for p in list(peers):
                        if p != username:
                            await _try_send(p, forwarded)

    elif t == "group_call_media_state":
        gid = data.get("group_id")
        if _is_real_int(gid):
            peers = config.group_calls.get(gid, set())
            if username in peers:
                payload = {
                    "type": "group_call_media_state",
                    "group_id": gid,
                    "from": username,
                    "video": bool(data.get("video", False)),
                    "screen": bool(data.get("screen", False)),
                }
                for p in list(peers):
                    if p != username:
                        await _try_send(p, payload)


_DM_EVENTS = {
    "message", "edit_message", "pin_message", "unpin_message",
    "typing", "action", "read_ack", "reaction", "delete_message",
}
_CALL_EVENTS = {
    "call_offer", "call_answer", "ice_candidate", "call_end", "call_reject", "call_media_state",
    "call_caps_probe", "call_caps_ack", "call_feature", "call_feature_ack", "call_feature_nack",
    "call_remote_signal",
}
_GROUP_EVENTS = {
    "group_message", "group_edit_message", "group_read_ack", "group_create_poll",
    "poll_vote", "group_typing", "group_reaction", "group_delete_message",
}
_GROUP_CALL_EVENTS = {
    "group_call_join", "group_call_leave", "group_call_offer", "group_call_answer",
    "group_call_ice", "group_call_caps_probe", "group_call_caps_ack",
    "group_call_feature", "group_call_feature_ack", "group_call_feature_nack",
    "group_call_media_state",
}


def register_ws_routes(app: FastAPI):
    @app.websocket("/ws/{username}")
    async def ws(websocket: WebSocket, username: str, token: str = "", client_v: str = "", proto_v: int = 1):
        client_ip = websocket.client.host if websocket.client else ""
        if client_ip and await config.run_db(db.is_ip_banned, client_ip):
            await websocket.close(code=4003)
            return

        effective_token = websocket.cookies.get("catty_token") or token
        entry = await config.run_db(db.get_session, effective_token) if effective_token else None
        if not entry or entry[0] != username:
            await websocket.close(code=4001)
            return
        pol = await config.run_db(db.get_user_auto_logout_policy, username)
        ttl_sec = config._policy_ttl_seconds(pol)
        if ttl_sec is not None and (time.time() - entry[1] > ttl_sec):
            await config.run_db(db.delete_session, effective_token)
            await websocket.close(code=4001)
            return
        if await config.run_db(db.is_banned, username):
            await config.run_db(db.delete_session, effective_token)
            await websocket.close(code=4001)
            return

        await websocket.accept()
        config.user_stats[username] = {"speed": -1, "ping": -1}
        config.user_compat[username] = config._infer_compat_from_version(client_v, proto_v)
        if config.user_compat[username].get("client_version") and config.user_compat[username]["client_version"] != "legacy":
            await config.run_db(db.set_user_client_version, username, config.user_compat[username]["client_version"])
        else:
            await config.run_db(db.touch_user_activity, username)

        old = config.online.get(username)
        config.online[username] = websocket
        _ws_meta[id(websocket)] = (username, db._hash_session_token(effective_token), client_ip)
        if old and old is not websocket:
            _ws_meta.pop(id(old), None)
            try:
                await old.close(code=4002)
            except Exception as exc:
                log.debug("Не удалось закрыть прежнее WS-подключение (%s): %s", username, exc)

        async def _ping_loop():
            while True:
                await asyncio.sleep(10)
                await websocket.send_json({"type": "ping", "time": time.time()})

        ping_task = asyncio.create_task(_ping_loop())

        delivered_msgs = await config.run_db(db.mark_delivered, username)
        for d in delivered_msgs:
            if d["sender"] != username:
                await _try_send(d["sender"], {"type": "delivered_ack", "id": d["id"]})

        await websocket.send_json({
            "type": "presence_list",
            "users": list(config.online.keys()),
            "compat": {u: config.user_compat[u] for u in config.online.keys() if u in config.user_compat},
        })
        await broadcast(
            {"type": "presence", "user": username, "status": "online", "compat": config.user_compat.get(username)},
            exclude=username,
        )

        try:
            while True:
                try:
                    data = await websocket.receive_json()
                except Exception:
                    break

                if not isinstance(data, dict):
                    continue
                try:
                    t = str(data.get("type") or "")
                    if t == "request_speedtest_bytes":
                        try:
                            await websocket.send_bytes(b"\0" * (50 * 1024))
                        except Exception as exc:
                            log.debug("Не удалось отправить speedtest-пакет (%s): %s", username, exc)
                    elif t == "speed":
                        if username in config.user_stats:
                            raw_spd = data.get("speed", -1)
                            if _is_real_num(raw_spd):
                                config.user_stats[username]["speed"] = max(-1.0, min(100000.0, float(raw_spd)))
                    elif t == "pong":
                        if username in config.user_stats:
                            raw_t = data.get("time")
                            if _is_real_num(raw_t):
                                rtt = int((time.time() - float(raw_t)) * 1000)
                                config.user_stats[username]["ping"] = max(0, min(600000, rtt))
                    elif t == "client_hello":
                        cv = re.sub(r"[^0-9A-Za-z._-]", "", str(data.get("client_version") or "").strip().lstrip("vV"))[:24]
                        uv = re.sub(r"[^0-9A-Za-z._-]", "", str(data.get("ui_version") or config.APP_VERSION).strip().lstrip("vV"))[:24]
                        try:
                            pv = max(1, min(99, int(data.get("protocol_version") or config.PROTOCOL_VERSION)))
                        except (TypeError, ValueError):
                            pv = config.PROTOCOL_VERSION
                        base_compat = config._infer_compat_from_version(cv or uv, pv)
                        caps = dict(base_compat["caps"])
                        caps.update(config._sanitize_compat_caps(data.get("caps")))
                        base_compat["client_version"] = cv or base_compat["client_version"]
                        base_compat["ui_version"] = uv or config.APP_VERSION
                        base_compat["protocol_version"] = pv
                        base_compat["legacy"] = pv < 2
                        base_compat["caps"] = caps
                        base_compat["updated_at"] = time.time()
                        config.user_compat[username] = base_compat
                        if base_compat.get("client_version") and base_compat["client_version"] != "legacy":
                            await config.run_db(db.set_user_client_version, username, base_compat["client_version"])
                        await broadcast(
                            {"type": "peer_compat_update", "user": username, "compat": base_compat},
                            exclude=username,
                        )
                    elif t in _DM_EVENTS:
                        await _handle_dm_event(websocket, username, t, data)
                    elif t in _CALL_EVENTS:
                        await _handle_call_event(username, t, data)
                    elif t in _GROUP_EVENTS:
                        await _handle_group_event(username, t, data)
                    elif t in _GROUP_CALL_EVENTS:
                        await _handle_group_call_event(websocket, username, t, data)
                except WebSocketDisconnect:
                    raise
                except Exception as exc:
                    log.warning("WS ошибка обработки (%s): %s", username, exc)

        except WebSocketDisconnect:
            pass
        finally:
            ping_task.cancel()
            try:
                await ping_task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
            _ws_meta.pop(id(websocket), None)
            if config.online.get(username) is websocket:
                config.online.pop(username, None)
                config.user_stats.pop(username, None)
                last_compat = config.user_compat.pop(username, None)
                last_ver = (last_compat or {}).get("client_version") or ""
                now_off = time.time()
                try:
                    await config.run_db(db.touch_user_activity, username)
                except Exception as exc:
                    log.debug("Не удалось обновить время активности при отключении (%s): %s", username, exc)
                await _leave_all_group_calls(username)
                await broadcast({
                    "type": "presence",
                    "user": username,
                    "status": "offline",
                    "last_active_at": now_off,
                    "last_client_version": last_ver if last_ver != "legacy" else "",
                })
