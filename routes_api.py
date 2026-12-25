import asyncio
import hmac
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import shutil
import sys
import threading
import time
import urllib.parse
import uuid
import zipfile
from typing import Any

from fastapi import Cookie, Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse

import config
import db
import media
import security
import ws_server

log = config.get_logger("catty.api")

_cached_splash_logo_uri: str | None = None


def _get_cached_splash_logo_uri() -> str:
    global _cached_splash_logo_uri
    if _cached_splash_logo_uri is not None:
        return _cached_splash_logo_uri
    import base64
    try:
        logo_path = config.resource_path(os.path.join("static", "catty_logo.png"))
        if os.path.isfile(logo_path) and os.path.getsize(logo_path) <= 256 * 1024:
            with open(logo_path, "rb") as f:
                _cached_splash_logo_uri = "data:image/png;base64," + base64.b64encode(f.read()).decode("ascii")
            return _cached_splash_logo_uri
    except OSError:
        pass
    _cached_splash_logo_uri = ""
    return ""

_DEFAULT_README_FALLBACK = """# Catty Messenger

ВАЖНО: НЕ ВЫТАСКИВАЙТЕ Catty.exe ИЗ ЭТОЙ ПАПКИ!
Для быстрого запуска рядом с Catty.exe обязательно должна лежать папка _internal.

Как правильно вынести на Рабочий стол:
1. Распакуйте весь архив целиком в удобную папку (например, C:\\Catty\\).
2. Нажмите правой кнопкой мыши по Catty.exe -> Отправить -> Рабочий стол (создать ярлык).

Все ваши переписки, ключи и настройки хранятся отдельно в %LOCALAPPDATA%\\CattyMessenger
и не пропадают при обновлении.
"""

_POPUP_HTML = """<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;font-family:"Segoe UI",system-ui,sans-serif}
      html,body{width:100%;height:100%;overflow:hidden;background:#0f172a;color:#f8fafc}
      .card{width:100%;height:100%;padding:12px 14px;background:linear-gradient(135deg,#181c28,#0f172a);border:1px solid rgba(255,255,255,.14);border-radius:14px;display:flex;align-items:center;gap:12px;cursor:pointer;opacity:0;transform:translateX(28px);transition:opacity .28s ease,transform .28s ease}
      .card.show{opacity:1;transform:translateX(0)}
      .card.hiding{opacity:0;transform:translateX(20px)}
      .card.call-shake{animation:cattyShake 2s ease-in-out infinite}
      @keyframes cattyShake{0%,72%,100%{transform:translateX(0)}76%{transform:translateX(-7px) rotate(-1deg)}80%{transform:translateX(7px) rotate(1deg)}84%{transform:translateX(-5px)}88%{transform:translateX(5px)}92%{transform:translateX(-2px)}}
      .av{width:48px;height:48px;border-radius:50%;object-fit:cover;background:#334155;flex:0 0 48px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;color:#fff;overflow:hidden}
      .info{flex:1;min-width:0}
      .title{font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:3px}
      .body{font-size:12.5px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .actions{display:flex;gap:8px;align-items:center;flex:0 0 auto}
      .cbtn{width:38px;height:38px;border-radius:50%;border:none;cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center;color:#fff}
      .cbtn.acc{background:#22c55e}
      .cbtn.rej{background:#ef4444}
      .xbtn{background:none;border:none;color:#94a3b8;cursor:pointer;font-size:15px;padding:4px 6px}
      .xbtn:hover{color:#fff}
    </style></head><body>
    <div id="c" class="card" onclick="onCardClick()">
      <div id="avw" class="av"></div>
      <div class="info"><div id="tt" class="title"></div><div id="bd" class="body"></div></div>
      <div id="act" class="actions"></div>
    </div>
    <script>
      const POPUP_TOKEN=__CATTY_POPUP_TOKEN__;
      let hideTimer=null, currentData=null;
      function sendAct(act){
        if(hideTimer){clearTimeout(hideTimer);hideTimer=null;}
        const p=currentData&&currentData.peer?encodeURIComponent(currentData.peer):'';
        const g=currentData&&currentData.group_id?String(currentData.group_id):'';
        fetch('/host/popup/action?act='+encodeURIComponent(act)+'&peer='+p+'&gid='+encodeURIComponent(g)+'&token='+encodeURIComponent(POPUP_TOKEN),{method:'POST'}).catch(()=>{});
      }
      function hideMe(){
        const c=document.getElementById('c');
        c.classList.remove('show','call-shake');c.classList.add('hiding');
        setTimeout(()=>fetch('/host/popup/hide?force=1&token='+encodeURIComponent(POPUP_TOKEN),{method:'POST'}).catch(()=>{}),260);
      }
      function onCardClick(){
        if(!currentData)return;
        if(currentData.kind==='call' || currentData.kind==='group_call') sendAct('focus');
        else if(currentData.group_id) sendAct('open_group');
        else sendAct('open_chat');
      }
      window.showCattyPopup=function(d){
        currentData=d||{};
        if(hideTimer){clearTimeout(hideTimer);hideTimer=null;}
        const c=document.getElementById('c');
        const avw=document.getElementById('avw');
        const tt=document.getElementById('tt');
        const bd=document.getElementById('bd');
        const act=document.getElementById('act');
        tt.textContent=d.title||'Catty';
        bd.textContent=d.body||'';
        avw.innerHTML='';
        if(d.avatar && typeof d.avatar==='string' && (d.avatar.startsWith('/uploads/') || d.avatar.startsWith('/static/'))){
          const img=document.createElement('img');
          img.src=d.avatar;
          img.style.cssText='width:100%;height:100%;object-fit:cover';
          img.onerror=()=>{avw.textContent=(d.title||'C').slice(0,1).toUpperCase()};
          avw.appendChild(img);
        }else{
          avw.textContent=(d.title||'C').slice(0,1).toUpperCase();
        }
        act.innerHTML='';
        c.classList.remove('hiding','call-shake');
        if(d.kind==='call' || d.kind==='group_call'){
          const isGrp=d.kind==='group_call';
          const r=document.createElement('button');r.className='cbtn rej';r.textContent='✖';r.onclick=(e)=>{e.stopPropagation();sendAct(isGrp?'reject_group_call':'reject_call');};
          const a=document.createElement('button');a.className='cbtn acc';a.textContent='📞';a.onclick=(e)=>{e.stopPropagation();sendAct(isGrp?'accept_group_call':'accept_call');};
          act.append(r,a);
          c.classList.add('call-shake');
        }else{
          const x=document.createElement('button');x.className='xbtn';x.textContent='✖';x.onclick=(e)=>{e.stopPropagation();hideMe();};
          act.appendChild(x);
          hideTimer=setTimeout(hideMe,4500);
        }
        requestAnimationFrame(()=>c.classList.add('show'));
        return true;
      };
    </script></body></html>"""


def _find_readme_path(extra_dir: str | None = None) -> str | None:
    candidates = []
    if extra_dir:
        candidates.append(os.path.join(extra_dir, "README.md"))
    candidates.append(config.resource_path("README.md"))
    candidates.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "README.md"))
    for p in candidates:
        if p and os.path.isfile(p):
            return p
    return None


def _find_local_distribution() -> dict[str, str] | None:
    if getattr(sys, "frozen", False):
        exe = getattr(sys, "executable", "") or ""
        if exe.lower().endswith(".exe") and os.path.isfile(exe):
            parent = os.path.dirname(exe)
            if os.path.isdir(os.path.join(parent, "_internal")):
                return {"mode": "onedir", "exe_path": exe, "dir_path": parent}
            return {"mode": "onefile", "exe_path": exe, "dir_path": parent}

    base_dir = os.path.dirname(os.path.abspath(__file__))
    cwd = os.getcwd()
    for d in (
        os.path.join(base_dir, "dist", "Catty"),
        os.path.join(cwd, "dist", "Catty"),
        os.path.join(base_dir, "Catty"),
    ):
        exe_in_dir = os.path.join(d, "Catty.exe")
        if os.path.isfile(exe_in_dir) and os.path.isdir(os.path.join(d, "_internal")):
            return {"mode": "onedir", "exe_path": exe_in_dir, "dir_path": d}

    for path in (
        os.path.join(base_dir, "Catty.exe"),
        os.path.join(base_dir, "dist", "Catty.exe"),
        os.path.join(base_dir, "build", "Catty.exe"),
        os.path.join(cwd, "Catty.exe"),
        os.path.join(cwd, "dist", "Catty.exe"),
    ):
        if os.path.isfile(path):
            parent = os.path.dirname(path)
            if os.path.isdir(os.path.join(parent, "_internal")):
                return {"mode": "onedir", "exe_path": path, "dir_path": parent}
            return {"mode": "onefile", "exe_path": path, "dir_path": parent}

    for d in (os.path.join(base_dir, "dist"), os.path.join(cwd, "dist")):
        if os.path.isdir(d):
            try:
                for fn in os.listdir(d):
                    if fn.lower().endswith(".exe") and "catty" in fn.lower():
                        full = os.path.join(d, fn)
                        if os.path.isfile(full):
                            return {"mode": "onefile", "exe_path": full, "dir_path": d}
            except OSError as exc:
                log.debug("Не удалось просмотреть каталог dist (%s): %s", d, exc)
    return None


def _get_cached_zip_path() -> str:
    cache_dir = os.path.join(db.APP_DATA, "cache")
    os.makedirs(cache_dir, exist_ok=True)
    return os.path.join(cache_dir, f"Catty_v{config.APP_VERSION}.zip")


def _get_or_build_onedir_zip(dist_info: dict[str, str]) -> str:
    dir_path = dist_info["dir_path"]
    exe_path = dist_info["exe_path"]
    zip_path = _get_cached_zip_path()
    meta_path = zip_path + ".meta"
    try:
        st = os.stat(exe_path)
        sig = {"dir_path": os.path.realpath(dir_path), "mtime": int(st.st_mtime), "size": int(st.st_size)}
    except OSError:
        sig = {"dir_path": os.path.realpath(dir_path), "mtime": 0, "size": 0}

    if os.path.isfile(zip_path) and os.path.isfile(meta_path):
        try:
            with open(meta_path, encoding="utf-8") as mf:
                old_sig = json.load(mf)
            if old_sig == sig and os.path.getsize(zip_path) > 100 * 1024:
                return zip_path
        except (OSError, ValueError, TypeError) as exc:
            log.warning("Кэш архива обновления невалиден, пересборка: %s", exc)

    tmp_zip = zip_path + f".part.{os.getpid()}"
    readme_src = _find_readme_path(dir_path)
    has_root_readme = False
    try:
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
            for root_dir, _dirs, files in os.walk(dir_path):
                rel_root = os.path.relpath(root_dir, dir_path)
                for fn in files:
                    full_p = os.path.join(root_dir, fn)
                    rel_p = fn if rel_root == "." else os.path.join(rel_root, fn)
                    arc_p = os.path.join("Catty", rel_p).replace("\\", "/")
                    if arc_p.lower() == "catty/install_meta.json":
                        continue
                    if arc_p.lower() == "catty/readme.md":
                        has_root_readme = True
                    zf.write(full_p, arc_p)
            if not has_root_readme:
                if readme_src:
                    zf.write(readme_src, "Catty/README.md")
                else:
                    zf.writestr("Catty/README.md", _DEFAULT_README_FALLBACK.encode("utf-8"))
            install_meta = {
                "app": "Catty Messenger",
                "publisher": "Simbi4ot",
                "version": config.APP_VERSION,
                "build": config.APP_BUILD,
                "installed_at": int(time.time()),
            }
            zf.writestr("Catty/install_meta.json", json.dumps(install_meta, ensure_ascii=False, indent=2).encode("utf-8"))
        os.replace(tmp_zip, zip_path)
        with open(meta_path, "w", encoding="utf-8") as mf:
            json.dump(sig, mf)
        return zip_path
    except Exception as exc:
        log.exception("Ошибка сборки onedir-архива обновления: %s", exc)
        try:
            if os.path.exists(tmp_zip):
                os.remove(tmp_zip)
        except OSError as rm_exc:
            log.debug("Не удалось удалить временный архив %s: %s", tmp_zip, rm_exc)
        raise


def _format_group_for_api(g: dict) -> dict:
    gid = g["id"]
    call_users = sorted(config.group_calls.get(gid, set()))
    out = dict(g)
    out["active_call_users"] = call_users
    out["active_call_count"] = len(call_users)
    if out.get("last"):
        lt = out["last"].get("text") or ""
        mt = out["last"].get("msg_type") or "text"
        if lt.startswith(("GENC1:", "ENC:", "ENC2:", "ENC3:", "E2EEFILE:")):
            preview = lt
        elif mt == "videonote":
            preview = "🎥 Видеокружочек"
        elif mt == "sticker":
            preview = "😺 Стикер"
        elif mt == "poll":
            preview = "📊 Опрос"
        elif mt != "text":
            preview = "📎 Медиафайл"
        else:
            preview = lt[:50]
        out["last"] = {
            "sender": out["last"].get("sender", ""),
            "text": preview,
            "msg_type": mt,
            "time": out["last"].get("time", ""),
        }
    return out


def _require_host_bridge_token(request: Request):
    tok = request.headers.get("x-catty-agent-token") or request.query_params.get("token") or ""
    if not tok or not hmac.compare_digest(tok, config._HOST_BRIDGE_TOKEN):
        raise HTTPException(403, "Недействительный токен локального агента")


def register_api_routes(app: FastAPI):
    @app.get("/version")
    async def get_version():
        return {
            "version": config.SERVER_START_ID,
            "app_version": config.APP_VERSION,
            "build": config.APP_BUILD,
            "asset_version": config.ASSET_VERSION,
            "protocol_version": config.PROTOCOL_VERSION,
            "min_compat_version": config.MIN_COMPAT_VERSION,
        }

    @app.get("/updates/download")
    async def download_host_exe():
        dist_info = _find_local_distribution()
        if not dist_info:
            raise HTTPException(404, "Локальная сборка Catty не найдена на ПК Хоста")
        if dist_info["mode"] == "onedir":
            try:
                zip_path = await config.run_db(_get_or_build_onedir_zip, dist_info)
                sha = await config.run_db(config._file_sha256, zip_path)
            except Exception as e:
                log.exception("Не удалось упаковать локальную сборку: %s", e)
                raise HTTPException(500, "Не удалось упаковать сборку") from e
            return FileResponse(
                zip_path,
                media_type="application/zip",
                filename=f"Catty_v{config.APP_VERSION}.zip",
                headers={
                    "X-Catty-Version": config.APP_VERSION,
                    "X-Catty-Package-Mode": "onedir",
                    "X-Catty-Sha256": sha,
                    "Cache-Control": "no-store",
                },
            )
        exe_path = dist_info["exe_path"]
        sha = await config.run_db(config._file_sha256, exe_path)
        return FileResponse(
            exe_path,
            media_type="application/octet-stream",
            filename="Catty.exe",
            headers={
                "X-Catty-Version": config.APP_VERSION,
                "X-Catty-Package-Mode": "onefile",
                "X-Catty-Sha256": sha,
                "Cache-Control": "no-store",
            },
        )

    @app.get("/updates/check")
    async def check_updates(client_version: str = Query(default="")):
        client_ver = (client_version or "").strip().lstrip("vV") or config.APP_VERSION
        has_host_mismatch = config._is_newer_version(config.APP_VERSION, client_ver)
        dist_info = _find_local_distribution()
        pkg_mode = dist_info["mode"] if dist_info else ""
        pkg_size = 0
        pkg_sha256 = ""
        if dist_info:
            if pkg_mode == "onedir":
                cached = _get_cached_zip_path()
                if os.path.isfile(cached):
                    pkg_size = os.path.getsize(cached)
                    if has_host_mismatch:
                        pkg_sha256 = await config.run_db(config._file_sha256, cached)
                elif os.path.isfile(dist_info["exe_path"]):
                    pkg_size = os.path.getsize(dist_info["exe_path"])
            elif os.path.isfile(dist_info["exe_path"]):
                pkg_size = os.path.getsize(dist_info["exe_path"])
                if has_host_mismatch:
                    pkg_sha256 = await config.run_db(config._file_sha256, dist_info["exe_path"])
        dl_name = f"Catty_v{config.APP_VERSION}.zip" if pkg_mode == "onedir" else "Catty.exe"
        return {
            "ok": True,
            "server_version": config.APP_VERSION,
            "build": config.APP_BUILD,
            "protocol_version": config.PROTOCOL_VERSION,
            "min_compat_version": config.MIN_COMPAT_VERSION,
            "client_version": client_ver,
            "has_host_mismatch": has_host_mismatch,
            "has_local_exe": bool(dist_info),
            "package_mode": pkg_mode,
            "download_filename": dl_name,
            "local_exe_size": pkg_size,
            "sha256": pkg_sha256,
            "download_url": "/updates/download" if (has_host_mismatch and dist_info) else "",
        }

    @app.get("/ping")
    async def ping_server():
        return {
            "ok": True,
            "app": "catty",
            "version": config.APP_VERSION,
            "protocol_version": config.PROTOCOL_VERSION,
            "min_compat_version": config.MIN_COMPAT_VERSION,
            "port": config.runtime_state["https_port"],
        }

    @app.post("/register")
    async def register(user: config.UserAuth, request: Request, response: Response):
        security._check_rate_limit(security._get_client_ip(request))
        if not config.USERNAME_RE.match(user.username):
            raise HTTPException(400, "Логин: 3–20 символов, буквы/цифры/_")
        if len(user.password) < 4 or len(user.password) > config.MAX_PASSWORD_LEN:
            raise HTTPException(400, f"Пароль: от 4 до {config.MAX_PASSWORD_LEN} символов")
        is_local = security._is_localhost_request(request)
        if not await config.run_db(db.register_user, user.username, user.password, is_local):
            raise HTTPException(400, "Имя занято")
        await config.run_db(db.touch_user_activity, user.username)
        client_ver_hdr = (request.headers.get("x-catty-version") or "").strip().lstrip("vV")[:24]
        if client_ver_hdr:
            await config.run_db(db.set_user_client_version, user.username, client_ver_hdr)
        token = secrets.token_urlsafe(32)
        await config.run_db(db.create_session, token, user.username, time.time())
        prof = await config.run_db(db.get_profile, user.username, True)
        pol = (prof.get("auto_logout_policy") if prof else "7d") or "7d"
        security._set_auth_cookie(response, request, token, pol)
        return {
            "status": "ok",
            "token": token,
            "media_token": security.sign_media_token(user.username),
            "username": user.username,
            "avatar": "",
            "role": prof["role"] if prof else ("host" if is_local else "user"),
            "is_host_pc": is_local,
            "nickname": prof.get("nickname", user.username) if prof else user.username,
            "birthday": "",
            "email": "",
            "onboarding_done": False,
            "auto_logout_policy": pol,
        }

    @app.post("/login")
    async def login(user: config.UserAuth, request: Request, response: Response):
        security._check_rate_limit(security._get_client_ip(request))
        if len(user.password) > config.MAX_PASSWORD_LEN:
            raise HTTPException(401, "Неверный пароль.")
        resolved_username = await config.run_db(db.resolve_login_username, user.username)
        if not resolved_username:
            raise HTTPException(404, "Аккаунт с таким логином или почтой не найден. Нажмите «Регистрация», чтобы создать его.")
        res = await config.run_db(db.authenticate_user, resolved_username, user.password)
        if res and res.get("banned"):
            raise HTTPException(403, "Ты забанен в этом мессенджере")
        if res:
            is_local = security._is_localhost_request(request)
            if is_local:
                res["role"] = await config.run_db(db.ensure_localhost_host, resolved_username)
            res["is_host_pc"] = is_local
            await config.run_db(db.touch_user_activity, resolved_username)
            client_ver_hdr = (request.headers.get("x-catty-version") or "").strip().lstrip("vV")[:24]
            if client_ver_hdr:
                await config.run_db(db.set_user_client_version, resolved_username, client_ver_hdr)
            token = secrets.token_urlsafe(32)
            await config.run_db(db.create_session, token, resolved_username, time.time())
            prof = await config.run_db(db.get_profile, resolved_username, True)
            pol = (prof.get("auto_logout_policy") if prof else "7d") or "7d"
            security._set_auth_cookie(response, request, token, pol)
            if prof:
                res["nickname"] = prof.get("nickname", resolved_username)
                res["birthday"] = prof.get("birthday", "")
                res["email"] = prof.get("email", "")
                res["onboarding_done"] = prof.get("onboarding_done", True)
            res["auto_logout_policy"] = pol
            res["token"] = token
            res["media_token"] = security.sign_media_token(resolved_username)
            return res
        raise HTTPException(401, "Неверный пароль.")

    @app.post("/logout")
    async def logout(
        response: Response,
        x_token: str | None = Header(default=None),
        catty_token: str | None = Cookie(default=None),
    ):
        tok = x_token or catty_token
        if tok:
            await config.run_db(db.delete_session, tok)
            await ws_server._kick_by_token(tok, code=4001)
        response.delete_cookie("catty_token")
        return {"status": "ok"}

    @app.get("/me")
    async def get_me(
        request: Request,
        response: Response,
        x_token: str | None = Header(default=None),
        catty_token: str | None = Cookie(default=None),
    ):
        tok = x_token or catty_token
        user = await security._validate_token(tok)
        is_local = security._is_localhost_request(request)
        if is_local:
            await config.run_db(db.ensure_localhost_host, user)
        await config.run_db(db.touch_user_activity, user)
        if tok:
            await config.run_db(db.touch_session, tok)
        client_ver_hdr = (request.headers.get("x-catty-version") or "").strip().lstrip("vV")[:24]
        if client_ver_hdr:
            await config.run_db(db.set_user_client_version, user, client_ver_hdr)
        prof = await config.run_db(db.get_profile, user, True)
        if not prof:
            raise HTTPException(404, "Профиль не найден")
        prof["is_host_pc"] = is_local
        pol = prof.get("auto_logout_policy", "7d")
        if tok and not catty_token:
            security._set_auth_cookie(response, request, tok, pol)
        prof["has_password"] = await config.run_db(db.user_has_password, user)
        prof["media_token"] = security.sign_media_token(user)
        return prof

    @app.post("/account/onboarding")
    async def complete_onboarding(data: config.OnboardingIn, user: str = Depends(security.current_user)):
        nick = (data.nickname or "").strip()
        if len(nick) < 2 or len(nick) > 32:
            raise HTTPException(400, "Укажите никнейм (от 2 до 32 символов)")
        clean_email = (data.email or "").strip()
        if clean_email:
            if len(clean_email) > 120 or not config.EMAIL_RE.match(clean_email):
                raise HTTPException(400, "Введите корректный адрес электронной почты")
            if await config.run_db(db.is_email_taken, clean_email, user):
                raise HTTPException(400, "Эта почта уже привязана к другому аккаунту")
        clean_bio = (data.bio or "").strip()[:500]
        clean_bday = config._parse_valid_birthday(data.birthday)
        await config.run_db(
            db.update_profile,
            user,
            bio=clean_bio,
            nickname=nick,
            birthday=clean_bday,
            email=clean_email,
            onboarding_done=1,
        )
        await ws_server.broadcast({
            "type": "profile_update",
            "user": user,
            "nickname": nick,
            "bio": clean_bio,
            "birthday": clean_bday,
        })
        return await config.run_db(db.get_profile, user, True)

    @app.post("/account/email")
    async def update_account_email(data: config.AccountEmailIn, user: str = Depends(security.current_user)):
        clean_email = (data.email or "").strip()
        if clean_email:
            if len(clean_email) > 120 or not config.EMAIL_RE.match(clean_email):
                raise HTTPException(400, "Введите корректный адрес электронной почты")
            if await config.run_db(db.is_email_taken, clean_email, user):
                raise HTTPException(400, "Эта почта уже привязана к другому аккаунту")
        await config.run_db(db.update_profile, user, email=clean_email)
        return {"status": "ok", "email": clean_email}

    @app.post("/account/change_password")
    async def change_account_password(
        data: config.PasswordChangeIn,
        request: Request,
        x_token: str | None = Header(default=None),
        catty_token: str | None = Cookie(default=None),
        user: str = Depends(security.current_user),
    ):
        security._check_rate_limit(security._get_client_ip(request))
        if len(data.new_password) < 4 or len(data.new_password) > config.MAX_PASSWORD_LEN:
            raise HTTPException(400, f"Новый пароль: от 4 до {config.MAX_PASSWORD_LEN} символов")
        has_pw = await config.run_db(db.user_has_password, user)
        if has_pw:
            auth = await config.run_db(db.authenticate_user, user, data.old_password or "")
            if not auth:
                raise HTTPException(403, "Текущий пароль неверен")
        await config.run_db(db.change_user_password, user, data.new_password)
        cur_tok = x_token or catty_token
        await config.run_db(db.delete_user_sessions, user, cur_tok)
        await ws_server._kick_other_sessions(user, cur_tok, code=4001)
        return {"status": "ok"}

    @app.get("/account/inactivity_policy")
    async def get_account_inactivity_policy(user: str = Depends(security.current_user)):
        days = await config.run_db(db.get_user_inactivity_days, user)
        return {"days": days}

    @app.post("/account/inactivity_policy")
    async def set_account_inactivity_policy(data: config.InactivityPolicyIn, user: str = Depends(security.current_user)):
        if data.days not in (0, 30, 90, 180, 365):
            raise HTTPException(400, "Допустимые значения: 0, 30, 90, 180 или 365 дней")
        await config.run_db(db.set_user_inactivity_days, user, data.days)
        return {"status": "ok", "days": data.days}

    @app.post("/account/session_policy")
    async def set_account_session_policy(
        data: config.SessionPolicyIn,
        request: Request,
        response: Response,
        x_token: str | None = Header(default=None),
        catty_token: str | None = Cookie(default=None),
        user: str = Depends(security.current_user),
    ):
        clean = (data.policy or "").strip()
        if clean not in config.AUTO_LOGOUT_TTL_MAP:
            raise HTTPException(400, "Недопустимое значение автовыхода")
        await config.run_db(db.set_user_auto_logout_policy, user, clean)
        tok = x_token or catty_token
        if tok:
            await config.run_db(db.touch_session, tok)
            security._set_auth_cookie(response, request, tok, clean)
        return {"status": "ok", "policy": clean}

    @app.post("/account/session_touch")
    async def touch_account_session(
        x_token: str | None = Header(default=None),
        catty_token: str | None = Cookie(default=None),
        user: str = Depends(security.current_user),
    ):
        tok = x_token or catty_token
        if tok:
            await config.run_db(db.touch_session, tok)
        await config.run_db(db.touch_user_activity, user)
        return {"status": "ok"}

    @app.post("/account/delete")
    async def delete_my_account(
        data: config.AccountDeleteIn,
        request: Request,
        response: Response,
        user: str = Depends(security.current_user),
    ):
        security._check_rate_limit(security._get_client_ip(request))
        has_pw = await config.run_db(db.user_has_password, user)
        if has_pw:
            auth = await config.run_db(db.authenticate_user, user, data.password or "")
            if not auth:
                raise HTTPException(403, "Неверный пароль")
        else:
            if (data.confirm_username or "").strip() != user:
                raise HTTPException(403, "Введите ваш точный логин для подтверждения")
        removed = await config.run_db(db.delete_user, user)
        await asyncio.to_thread(media._delete_upload_files, removed)
        response.delete_cookie("catty_token")
        await ws_server._kick(user, code=4001)
        await ws_server.broadcast({"type": "user_deleted", "user": user})
        return {"status": "ok"}

    @app.get("/system/storage_info")
    async def get_storage_info(request: Request, user: str = Depends(security.current_user)):
        return {
            "app_data": db.APP_DATA,
            "upload_dir": config.UPLOAD_DIR,
            "db_path": db.DB,
            "is_host_pc": security._is_localhost_request(request),
        }

    @app.get("/users/directory")
    async def users_directory(user: str = Depends(security.current_user)):
        return {"users": await config.run_db(db.get_directory_users)}

    @app.get("/profile/{username}")
    async def get_profile(username: str, user: str = Depends(security.current_user)):
        profile = await config.run_db(db.get_profile, username, username == user)
        if not profile:
            raise HTTPException(404, "Профиль не найден")
        profile.pop("is_banned", None)
        live_compat = config.user_compat.get(username)
        profile["is_online"] = username in config.online
        profile["compat"] = live_compat
        live_ver = (live_compat or {}).get("client_version") or ""
        profile["client_version"] = (live_ver if live_ver and live_ver != "legacy" else "") or profile.get("last_client_version") or ""
        return profile

    @app.post("/profile/{username}/bio")
    async def update_bio(username: str, data: config.ProfileUpdate, user: str = Depends(security.current_user)):
        if user != username:
            raise HTTPException(403, "Нельзя менять чужой профиль")
        clean_bio = (data.bio or "").strip()[:500] if data.bio is not None else None
        clean_nick = None
        if data.nickname is not None:
            clean_nick = data.nickname.strip()
            if len(clean_nick) < 2 or len(clean_nick) > 32:
                raise HTTPException(400, "Никнейм должен быть от 2 до 32 символов")
        clean_bday = config._parse_valid_birthday(data.birthday) if data.birthday is not None else None
        await config.run_db(db.update_profile, username, bio=clean_bio, nickname=clean_nick, birthday=clean_bday)
        prof = await config.run_db(db.get_profile, username, False)
        await ws_server.broadcast({
            "type": "profile_update",
            "user": username,
            "bio": prof["bio"] if prof else (clean_bio or ""),
            "nickname": prof["nickname"] if prof else (clean_nick or username),
            "birthday": prof["birthday"] if prof else (clean_bday or ""),
        })
        return {"status": "ok", "profile": prof}

    @app.post("/keys/upload")
    async def upload_key(data: config.KeyUpload, user: str = Depends(security.current_user)):
        try:
            await config.run_db(db.save_public_key, user, data.public_key, data.kid)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        return {"status": "ok"}

    @app.get("/keys/get/{target}")
    async def get_key(target: str, user: str = Depends(security.current_user)):
        key = await config.run_db(db.get_public_key, target)
        history = await config.run_db(db.get_public_key_history, target)
        if not key:
            raise HTTPException(404, "У собеседника нет ключей шифрования")
        return {"public_key": key, "history": history}

    @app.post("/keys/batch")
    async def get_keys_batch(data: config.KeysBatchIn, user: str = Depends(security.current_user)):
        clean = [u for u in dict.fromkeys(data.usernames) if isinstance(u, str) and u]
        keys = await config.run_db(db.get_public_keys_batch, clean)
        history = await config.run_db(db.get_public_keys_history_batch, clean)
        return {"keys": keys, "history": history}

    @app.get("/keys/backup")
    async def get_key_backup_route(user: str = Depends(security.current_user)):
        row = await config.run_db(db.get_key_backup, user)
        if not row:
            return {"backup_json": None, "pub_fingerprint": "", "updated_at": 0}
        return row

    @app.put("/keys/backup")
    async def save_key_backup_route(data: config.KeyBackupIn, user: str = Depends(security.current_user)):
        if not data.backup_json or len(data.backup_json) > 512 * 1024:
            raise HTTPException(400, "Некорректный размер бэкапа ключей")
        await config.run_db(db.save_key_backup, user, data.backup_json, data.pub_fingerprint[:64])
        return {"status": "ok"}

    @app.get("/me/settings")
    async def get_my_settings(user: str = Depends(security.current_user)):
        row = await config.run_db(db.get_user_settings, user)
        if not row:
            return {"settings": None, "updated_at": 0}
        try:
            parsed = json.loads(row["settings_json"])
        except Exception:
            parsed = None
        return {"settings": parsed, "updated_at": row["updated_at"]}

    @app.put("/me/settings")
    async def save_my_settings(data: config.UserSettingsIn, user: str = Depends(security.current_user)):
        encoded = json.dumps(data.settings, ensure_ascii=False)
        if len(encoded) > 2 * 1024 * 1024:
            raise HTTPException(400, "Настройки слишком большие")
        await config.run_db(db.save_user_settings, user, encoded, data.updated_at)
        return {"status": "ok"}

    @app.post("/host/theme")
    async def host_save_theme(data: config.HostThemeIn, request: Request):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        _require_host_bridge_token(request)
        ht = config._sanitize_host_theme(data.model_dump() if hasattr(data, "model_dump") else data.dict())
        prefs = config._load_launcher_prefs()
        cur = config._sanitize_host_theme(prefs.get("host_theme"))
        by_user = prefs.get("host_themes_by_user") if isinstance(prefs.get("host_themes_by_user"), dict) else {}
        changed = cur != ht
        if ht["user"]:
            prev_u = by_user.get(ht["user"])
            if prev_u != ht:
                by_user[ht["user"]] = ht
                changed = True
            if len(by_user) > 20:
                oldest = next(iter(by_user))
                by_user.pop(oldest, None)
        if changed:
            prefs["host_theme"] = ht
            prefs["host_themes_by_user"] = by_user
            config._save_launcher_prefs(prefs)
        return {"status": "ok", **ht}

    @app.get("/host/network_info")
    async def host_network_info(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        ip = await asyncio.to_thread(config.get_radmin_ip)
        port = config.runtime_state["https_port"]
        addr = ip if port == config.DEFAULT_HTTPS_PORT else f"{ip}:{port}"
        return {"ip": ip, "port": port, "addr": addr, "is_radmin": ip.startswith("26.")}

    @app.post("/host/window/ready")
    async def host_window_ready(request: Request):
        _require_host_bridge_token(request)
        fn = config.host_ui_hooks.get("reveal_host_window")
        if fn:
            fn("js_ready")
        return {"status": "ok"}

    @app.post("/host/window/painted")
    async def host_window_painted(request: Request):
        _require_host_bridge_token(request)
        fn = config.host_ui_hooks.get("reveal_host_window")
        if fn:
            fn("js_painted")
        return {"status": "ok"}

    @app.post("/host/window/minimize")
    async def host_window_minimize(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        fn = config.host_ui_hooks.get("minimize_host_window")
        if fn:
            threading.Timer(0.05, fn).start()
        tray_fn = config.host_ui_hooks.get("has_tray_icon")
        return {"status": "ok", "tray": bool(tray_fn and tray_fn())}

    @app.post("/host/window/show")
    async def host_window_show(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        restore_fn = config.host_ui_hooks.get("restore_host_window")
        if restore_fn:
            restore_fn()
        hide_fn = config.host_ui_hooks.get("hide_popup_window")
        if hide_fn:
            hide_fn(force=True)
        return {"status": "ok"}

    @app.post("/host/window/quit")
    async def host_window_quit(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        fn = config.host_ui_hooks.get("shutdown_host_window")
        if fn:
            threading.Timer(0.1, fn).start()
        return {"status": "ok"}

    @app.post("/host/window/switch_mode")
    async def host_window_switch_mode(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        config.runtime_state["host_switch_mode_requested"] = True
        prefs = config._load_launcher_prefs()
        prefs["remember_mode"] = ""
        config._save_launcher_prefs(prefs)
        fn = config.host_ui_hooks.get("shutdown_host_window")
        if fn:
            threading.Timer(0.1, fn).start()
        return {"status": "ok"}

    @app.get("/favicon.ico", include_in_schema=False)
    async def favicon_ico():
        for rel, media_type in (
            ("icon.ico", "image/x-icon"),
            (os.path.join("static", "catty_logo.png"), "image/png"),
            (os.path.join("static", "icon.png"), "image/png"),
            (os.path.join("static", "icon.jpg"), "image/jpeg"),
            (os.path.join("static", "icon.svg"), "image/svg+xml"),
        ):
            p = config.resource_path(rel)
            if os.path.isfile(p):
                return FileResponse(p, media_type=media_type)
        raise HTTPException(404)

    @app.post("/host/open_data_dir")
    async def host_open_data_dir(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        import subprocess
        os.makedirs(db.APP_DATA, exist_ok=True)
        if sys.platform.startswith("win") and hasattr(os, "startfile"):
            os.startfile(db.APP_DATA)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", db.APP_DATA])
        else:
            subprocess.Popen(["xdg-open", db.APP_DATA])
        return {"status": "ok", "path": db.APP_DATA}

    @app.get("/host/popup_view", response_class=HTMLResponse, include_in_schema=False)
    async def host_popup_view(request: Request):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        rendered = _POPUP_HTML.replace("__CATTY_POPUP_TOKEN__", json.dumps(config._HOST_BRIDGE_TOKEN))
        return HTMLResponse(rendered, headers={"Cache-Control": "no-store"})

    @app.post("/host/popup/show")
    async def host_popup_show(
        data: config.HostPopupIn,
        request: Request,
        user: str = Depends(security.current_user),
    ):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        payload = data.model_dump()
        av = str(payload.get("avatar") or "")
        if av.startswith("/uploads/") and "mt=" not in av and "token=" not in av:
            mt = security.sign_media_token(user)
            sep = "&" if "?" in av else "?"
            payload["avatar"] = f"{av}{sep}mt={urllib.parse.quote(mt, safe='')}"
        fn = config.host_ui_hooks.get("show_popup_window")
        if fn:
            threading.Timer(0.01, lambda: fn(payload)).start()
        has_popup_fn = config.host_ui_hooks.get("has_popup_window")
        return {"status": "ok", "has_popup": bool(has_popup_fn and has_popup_fn())}

    @app.post("/host/popup/hide")
    async def host_popup_hide(request: Request, force: bool = Query(default=False)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        _require_host_bridge_token(request)
        fn = config.host_ui_hooks.get("hide_popup_window")
        if fn:
            threading.Timer(0.01, lambda: fn(force=bool(force))).start()
        return {"status": "ok"}

    @app.get("/host/call_window/status")
    async def host_call_window_status(request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        fn = config.host_ui_hooks.get("has_call_window")
        return {"has_call_win": bool(fn and fn())}

    @app.post("/host/call_window/show")
    async def host_call_window_show(data: config.HostCallWindowIn, request: Request, user: str = Depends(security.current_user)):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        has_fn = config.host_ui_hooks.get("has_call_window")
        has_cw = bool(has_fn and has_fn())
        show_fn = config.host_ui_hooks.get("show_call_window")
        if has_cw and show_fn:
            threading.Timer(0.01, lambda: show_fn(data.title)).start()
        return {"status": "ok", "has_call_win": has_cw}

    @app.post("/host/call_window/hide")
    async def host_call_window_hide(request: Request):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        _require_host_bridge_token(request)
        fn = config.host_ui_hooks.get("hide_call_window")
        if fn:
            threading.Timer(0.01, fn).start()
        return {"status": "ok"}

    @app.post("/host/popup/action")
    async def host_popup_action(
        request: Request,
        act: str = Query(default=""),
        peer: str = Query(default=""),
        gid: str = Query(default=""),
        token: str = Query(default=""),
    ):
        if not security._is_localhost_request(request):
            raise HTTPException(403, "Доступно только Хосту на этом ПК")
        if not token or not hmac.compare_digest(token, config._HOST_BRIDGE_TOKEN):
            raise HTTPException(403, "Недействительный токен действия")
        hide_fn = config.host_ui_hooks.get("hide_popup_window")
        if hide_fn:
            hide_fn(force=True)

        def _run():
            if act in ("accept_call", "accept_group_call", "open_chat", "open_group", "focus"):
                restore_fn = config.host_ui_hooks.get("restore_host_window")
                if restore_fn:
                    restore_fn()
            eval_fn = config.host_ui_hooks.get("eval_host_js")
            if not eval_fn:
                return
            if act == "accept_call":
                eval_fn("!window.isAppLocked && window.acceptCall && window.acceptCall()")
            elif act == "reject_call":
                eval_fn("!window.isAppLocked && window.rejectCall && window.rejectCall()")
            elif act == "accept_group_call":
                eval_fn("!window.isAppLocked && window.acceptGroupIncomingCall && window.acceptGroupIncomingCall()")
            elif act == "reject_group_call":
                eval_fn("!window.isAppLocked && window.dismissGroupIncomingCall && window.dismissGroupIncomingCall()")
            elif act == "open_group" and gid.isdigit():
                eval_fn(f"!window.isAppLocked && window.openGroup && window.openGroup({int(gid)})")
            elif act == "open_chat" and peer:
                eval_fn(f"!window.isAppLocked && window.openChat && window.openChat({json.dumps(peer)})")

        threading.Timer(0.02, _run).start()
        return {"status": "ok"}

    @app.post("/upload")
    async def upload_file(
        file: UploadFile = File(...),
        compress: str = Form("false"),
        user: str = Depends(security.current_user),
    ):
        orig_name = file.filename or "file"
        free = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
        if free < config.MIN_FREE_AFTER:
            raise HTTPException(507, "Мало свободного места на диске хоста")

        filename = f"{uuid.uuid4().hex}_{config.safe_filename(orig_name)}"
        filepath = os.path.join(config.UPLOAD_DIR, filename)
        size = await media._save_upload_streaming(file, filepath, config.MAX_UPLOAD)

        if (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free < config.MIN_FREE_AFTER:
            try:
                os.remove(filepath)
            except OSError as exc:
                log.debug("Не удалось удалить временный файл %s: %s", filepath, exc)
            raise HTTPException(507, "Мало свободного места на диске хоста")

        ctype = (file.content_type or "").lower()
        ext = os.path.splitext(filename)[1].lower()
        loop = asyncio.get_running_loop()

        if ctype.startswith("video/") and compress == "true" and size <= config.MAX_COMPRESS_SIZE:
            new_name = f"{uuid.uuid4().hex}_compressed.mp4"
            new_path = os.path.join(config.UPLOAD_DIR, new_name)
            if await loop.run_in_executor(None, media.compress_video, filepath, new_path):
                new_size = os.path.getsize(new_path)
                try:
                    os.remove(filepath)
                except OSError as exc:
                    log.debug("Не удалось удалить исходник видео %s: %s", filepath, exc)
                await config.run_db(db.register_upload, new_name, user)
                return {"url": f"/uploads/{new_name}", "name": orig_name, "size": new_size}

        if ctype.startswith("image/") and ext not in (".gif", ".webp") and compress == "true" and size <= config.MAX_COMPRESS_SIZE:
            out_ext = ".png" if ext == ".png" else ".jpg"
            new_name = f"{uuid.uuid4().hex}_compressed{out_ext}"
            new_path = os.path.join(config.UPLOAD_DIR, new_name)
            if await loop.run_in_executor(None, media.compress_image, filepath, new_path):
                new_size = os.path.getsize(new_path)
                if new_size < size:
                    try:
                        os.remove(filepath)
                    except OSError as exc:
                        log.debug("Не удалось удалить исходник фото %s: %s", filepath, exc)
                    await config.run_db(db.register_upload, new_name, user)
                    return {"url": f"/uploads/{new_name}", "name": orig_name, "size": new_size}
                try:
                    os.remove(new_path)
                except OSError as exc:
                    log.debug("Не удалось удалить несжатый дубликат %s: %s", new_path, exc)

        await config.run_db(db.register_upload, filename, user)
        return {"url": f"/uploads/{filename}", "name": orig_name, "size": size}

    _CHUNK_ROOT = os.path.join(config.UPLOAD_DIR, ".chunks")
    _chunk_locks: dict[str, asyncio.Lock] = {}

    def _get_chunk_lock(upload_id: str) -> asyncio.Lock:
        lock = _chunk_locks.get(upload_id)
        if lock is None:
            lock = asyncio.Lock()
            _chunk_locks[upload_id] = lock
        return lock

    def _chunk_dir_for(upload_id: str) -> str:
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", upload_id or "")[:64]
        if not clean_id or len(clean_id) < 8:
            raise HTTPException(400, "Некорректный идентификатор загрузки")
        d = os.path.abspath(os.path.join(_CHUNK_ROOT, clean_id))
        root = os.path.abspath(_CHUNK_ROOT)
        if not d.startswith(root + os.sep):
            raise HTTPException(400, "Некорректный путь загрузки")
        return d

    def _read_chunk_meta(cdir: str, user: str) -> dict[str, Any]:
        meta_p = os.path.join(cdir, "meta.json")
        if not os.path.isfile(meta_p):
            raise HTTPException(404, "Сессия загрузки не найдена или истекла")
        try:
            with open(meta_p, encoding="utf-8") as mf:
                meta = json.load(mf)
        except Exception as exc:
            raise HTTPException(404, "Метаданные загрузки повреждены") from exc
        if meta.get("user") != user:
            raise HTTPException(403, "Нет доступа к этой загрузке")
        return meta

    @app.post("/upload/init")
    async def upload_chunk_init(request: Request, user: str = Depends(security.current_user)):
        await asyncio.to_thread(media.cleanup_stale_chunk_uploads)
        try:
            body = await request.json()
        except Exception:
            body = {}
        if not isinstance(body, dict):
            body = {}
        orig_name = str(body.get("orig_name") or "file")[:240]
        try:
            total_size = max(0, int(body.get("total_size") or 0))
        except (TypeError, ValueError):
            total_size = 0
        free = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
        if free < config.MIN_FREE_AFTER:
            raise HTTPException(507, "Мало свободного места на диске хоста")

        os.makedirs(_CHUNK_ROOT, exist_ok=True)
        req_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(body.get("upload_id") or ""))[:64]
        if len(req_id) >= 8:
            cdir = os.path.abspath(os.path.join(_CHUNK_ROOT, req_id))
            if os.path.isdir(cdir):
                meta_p = os.path.join(cdir, "meta.json")
                part_p = os.path.join(cdir, "data.part")
                if os.path.isfile(meta_p) and os.path.isfile(part_p):
                    try:
                        meta = _read_chunk_meta(cdir, user)
                        return {
                            "upload_id": req_id,
                            "uploaded_bytes": os.path.getsize(part_p),
                            "total_size": int(meta.get("total_size") or total_size),
                            "chunk_max": 32 * 1024 * 1024,
                        }
                    except HTTPException as exc:
                        log.debug("Старая чанковая сессия %s недоступна для возобновления: %s", req_id, exc.detail)

        upload_id = uuid.uuid4().hex
        cdir = _chunk_dir_for(upload_id)
        os.makedirs(cdir, exist_ok=True)
        part_p = os.path.join(cdir, "data.part")
        meta_p = os.path.join(cdir, "meta.json")
        with open(part_p, "wb"):
            pass
        meta_obj = {
            "user": user,
            "orig_name": orig_name,
            "total_size": total_size,
            "created_at": time.time(),
        }
        with open(meta_p, "w", encoding="utf-8") as mf:
            json.dump(meta_obj, mf, ensure_ascii=False)
        return {
            "upload_id": upload_id,
            "uploaded_bytes": 0,
            "total_size": total_size,
            "chunk_max": 32 * 1024 * 1024,
        }

    @app.get("/upload/status/{upload_id}")
    async def upload_chunk_status(upload_id: str, user: str = Depends(security.current_user)):
        cdir = _chunk_dir_for(upload_id)
        meta = _read_chunk_meta(cdir, user)
        part_p = os.path.join(cdir, "data.part")
        cur_size = os.path.getsize(part_p) if os.path.isfile(part_p) else 0
        return {
            "upload_id": upload_id,
            "uploaded_bytes": cur_size,
            "total_size": int(meta.get("total_size") or 0),
        }

    @app.put("/upload/chunk/{upload_id}")
    async def upload_chunk_put(
        upload_id: str,
        request: Request,
        offset: int = Query(default=0, ge=0),
        user: str = Depends(security.current_user),
    ):
        cdir = _chunk_dir_for(upload_id)
        _read_chunk_meta(cdir, user)
        lock = _get_chunk_lock(os.path.basename(cdir))
        async with lock:
            _read_chunk_meta(cdir, user)
            part_p = os.path.join(cdir, "data.part")
            cur_size = os.path.getsize(part_p) if os.path.isfile(part_p) else 0
            if offset != cur_size:
                raise HTTPException(
                    status_code=409,
                    detail=f"Смещение не совпадает (сервер={cur_size}, клиент={offset})",
                    headers={"X-Uploaded-Bytes": str(cur_size)},
                )
            free = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
            if free < config.MIN_FREE_AFTER:
                raise HTTPException(507, "Мало свободного места на диске хоста")

            written_this_chunk = 0
            since_disk_check = 0
            f = await asyncio.to_thread(open, part_p, "r+b" if os.path.exists(part_p) else "wb")
            try:
                await asyncio.to_thread(f.seek, cur_size)
                async for chunk in request.stream():
                    if not chunk:
                        continue
                    written_this_chunk += len(chunk)
                    since_disk_check += len(chunk)
                    if written_this_chunk > 64 * 1024 * 1024:
                        raise HTTPException(413, "Слишком большой размер одного чанка")
                    if since_disk_check >= 16 * 1024 * 1024:
                        since_disk_check = 0
                        free_now = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
                        if free_now < config.MIN_FREE_AFTER:
                            raise HTTPException(507, "Недостаточно свободного места на диске хоста")
                    await asyncio.to_thread(f.write, chunk)
                await asyncio.to_thread(f.flush)
            except Exception:
                try:
                    await asyncio.to_thread(f.close)
                except Exception as close_exc:
                    log.debug("Не удалось закрыть чанк-файл после сбоя: %s", close_exc)
                try:
                    await asyncio.to_thread(os.truncate, part_p, cur_size)
                except OSError as trunc_exc:
                    log.debug("Не удалось откатить чанк-файл: %s", trunc_exc)
                raise
            await asyncio.to_thread(f.close)
            try:
                os.utime(cdir, None)
            except OSError as ut_exc:
                log.debug("Не удалось обновить mtime %s: %s", cdir, ut_exc)
            return {"ok": True, "uploaded_bytes": cur_size + written_this_chunk}

    @app.post("/upload/finish/{upload_id}")
    async def upload_chunk_finish(upload_id: str, user: str = Depends(security.current_user)):
        cdir = _chunk_dir_for(upload_id)
        cid = os.path.basename(cdir)
        lock = _get_chunk_lock(cid)
        async with lock:
            meta = _read_chunk_meta(cdir, user)
            part_p = os.path.join(cdir, "data.part")
            if not os.path.isfile(part_p):
                raise HTTPException(404, "Файл чанков не найден")
            expected_size = int(meta.get("total_size") or 0)
            cur_size = await asyncio.to_thread(os.path.getsize, part_p)
            if expected_size > 0 and cur_size != expected_size:
                raise HTTPException(
                    409,
                    f"Загрузка не завершена (получено {cur_size} из {expected_size} байт)",
                    headers={"X-Uploaded-Bytes": str(cur_size)},
                )
            free = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
            if free < config.MIN_FREE_AFTER:
                raise HTTPException(507, "Мало свободного места на диске хоста")

            orig_name = str(meta.get("orig_name") or "file")
            filename = f"{uuid.uuid4().hex}_{config.safe_filename(orig_name)}"
            final_path = os.path.join(config.UPLOAD_DIR, filename)
            await asyncio.to_thread(os.replace, part_p, final_path)
            size = await asyncio.to_thread(os.path.getsize, final_path)
            try:
                await asyncio.to_thread(shutil.rmtree, cdir, True)
            except Exception as rm_exc:
                log.debug("Не удалось удалить каталог чанков %s: %s", cdir, rm_exc)
            _chunk_locks.pop(cid, None)
            await config.run_db(db.register_upload, filename, user)
            return {"url": f"/uploads/{filename}", "name": orig_name, "size": size}

    @app.delete("/upload/chunk/{upload_id}")
    async def upload_chunk_abort(upload_id: str, user: str = Depends(security.current_user)):
        cdir = _chunk_dir_for(upload_id)
        cid = os.path.basename(cdir)
        lock = _get_chunk_lock(cid)
        async with lock:
            _read_chunk_meta(cdir, user)
            try:
                await asyncio.to_thread(shutil.rmtree, cdir, True)
            except Exception as rm_exc:
                log.debug("Не удалось удалить отменённый каталог чанков %s: %s", cdir, rm_exc)
            _chunk_locks.pop(cid, None)
        return {"status": "ok"}

    @app.delete("/upload")
    async def delete_unreferenced_upload(url: str = Query(...), user: str = Depends(security.current_user)):
        if not url or not url.startswith("/uploads/"):
            raise HTTPException(400, "Некорректный адрес файла")
        raw_name = url[len("/uploads/"):].split("?", 1)[0]
        clean_name = os.path.basename(raw_name)
        if not clean_name or clean_name != raw_name or clean_name.startswith(("avatar_", "gavatar_")):
            raise HTTPException(400, "Некорректное имя файла")
        if not await config.run_db(db.is_upload_owner_and_unreferenced, clean_name, user):
            raise HTTPException(403, "Файл не принадлежит вам или уже отправлен в чат")
        filepath = os.path.abspath(os.path.join(config.UPLOAD_DIR, clean_name))
        upload_root = os.path.abspath(config.UPLOAD_DIR)
        if filepath.startswith(upload_root + os.sep) and os.path.isfile(filepath):
            try:
                os.remove(filepath)
            except OSError:
                pass
        return {"status": "ok"}

    @app.post("/avatar/{username}")
    async def upload_avatar(
        username: str,
        file: UploadFile = File(...),
        user: str = Depends(security.current_user),
    ):
        if user != username:
            raise HTTPException(403, "Нельзя менять чужой аватар")
        if not (file.content_type or "").startswith("image/"):
            raise HTTPException(400, "Только изображения")

        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in config.SAFE_IMAGE_EXT:
            ext = ".jpg"

        prev_prof = await config.run_db(db.get_profile, username)
        old_avatar_url = prev_prof.get("avatar", "") if prev_prof else ""

        safe_user = re.sub(r"[^A-Za-z0-9_-]", "_", username)
        filename = f"avatar_{safe_user}_{uuid.uuid4().hex[:8]}{ext}"
        filepath = os.path.join(config.UPLOAD_DIR, filename)
        await media._save_upload_streaming(file, filepath, config.MAX_AVATAR)
        await asyncio.to_thread(media._sanitize_avatar_image, filepath, ext)

        url = f"/uploads/{filename}"
        await config.run_db(db.update_profile, username, avatar=url)

        if old_avatar_url and old_avatar_url.startswith("/uploads/"):
            old_name = os.path.basename(old_avatar_url.split("?", 1)[0])
            if old_name.startswith("avatar_") and old_name != filename:
                old_path = os.path.abspath(os.path.join(config.UPLOAD_DIR, old_name))
                upload_root = os.path.abspath(config.UPLOAD_DIR)
                if old_path.startswith(upload_root + os.sep) and os.path.isfile(old_path):
                    try:
                        os.remove(old_path)
                    except Exception:
                        pass

        await ws_server.broadcast({"type": "profile_update", "user": username, "avatar": url})
        return {"url": url}

    @app.get("/uploads/{filename}")
    async def get_uploaded_file(
        filename: str,
        request: Request,
        download: int = Query(default=0),
        user: str = Depends(security.current_user_media),
    ):
        clean_name = os.path.basename(filename)
        if clean_name != filename or not clean_name:
            raise HTTPException(400, "Некорректное имя файла")
        filepath = os.path.abspath(os.path.join(config.UPLOAD_DIR, clean_name))
        upload_root = os.path.abspath(config.UPLOAD_DIR)
        if not filepath.startswith(upload_root + os.sep) or not os.path.isfile(filepath):
            raise HTTPException(404, "Файл не найден")
        if not await config.run_db(db.can_access_upload, clean_name, user):
            raise HTTPException(403, "Нет доступа к файлу")

        ext = os.path.splitext(clean_name)[1].lower()
        media_type, _ = mimetypes.guess_type(filepath)
        is_inline = (download == 0 and ext in config.SAFE_INLINE_MEDIA_EXT and ext not in config.FORCE_ATTACHMENT_EXT)
        resp_mime = (media_type or "application/octet-stream") if is_inline else "application/octet-stream"
        headers = {
            "X-Content-Type-Options": "nosniff",
            "Accept-Ranges": "bytes",
        }
        display_name = clean_name.split("_", 1)[1] if "_" in clean_name and len(clean_name.split("_", 1)[0]) == 32 else clean_name

        file_size = os.path.getsize(filepath)
        range_hdr = request.headers.get("range")
        if range_hdr and file_size > 0:
            m = re.match(r"bytes=(\d*)-(\d*)", range_hdr.strip(), re.IGNORECASE)
            if not m or (not m.group(1) and not m.group(2)):
                raise HTTPException(416, "Некорректный Range", headers={"Content-Range": f"bytes */{file_size}"})
            if m.group(1):
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else (file_size - 1)
            else:
                suffix_len = int(m.group(2))
                start = max(0, file_size - suffix_len)
                end = file_size - 1
            if start >= file_size or end < start:
                raise HTTPException(416, "Range за пределами файла", headers={"Content-Range": f"bytes */{file_size}"})
            end = min(end, file_size - 1)
            content_len = end - start + 1
            headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
            headers["Content-Length"] = str(content_len)
            if not is_inline:
                quoted_name = urllib.parse.quote(display_name, safe="")
                headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quoted_name}"
            return StreamingResponse(
                media.iter_file_range(filepath, start, end),
                status_code=206,
                media_type=resp_mime,
                headers=headers,
            )

        if is_inline:
            return FileResponse(filepath, media_type=resp_mime, headers=headers)

        return FileResponse(
            filepath,
            media_type="application/octet-stream",
            filename=display_name,
            headers=headers,
        )

    @app.delete("/chat/{u1}/{u2}")
    async def delete_chat(u1: str, u2: str, user: str = Depends(security.current_user)):
        if u1 != user and u2 != user:
            raise HTTPException(403, "Нет доступа")
        removed_urls = await config.run_db(db.delete_conversation, u1, u2)
        media._delete_upload_files(removed_urls)
        return {"status": "ok"}

    @app.delete("/clear_uploads")
    async def clear_uploads(user: str = Depends(security.require_host)):
        try:
            active_files = await config.run_db(db.get_active_upload_filenames)
            removed = 0
            for filename in os.listdir(config.UPLOAD_DIR):
                if filename.startswith(("avatar_", "gavatar_")) or filename in active_files:
                    continue
                path = os.path.join(config.UPLOAD_DIR, filename)
                if os.path.isfile(path):
                    try:
                        os.remove(path)
                        removed += 1
                    except OSError as exc:
                        log.debug("Не удалось удалить старый файл %s: %s", path, exc)
            return {"status": "ok", "removed": removed}
        except Exception as e:
            log.exception("Ошибка очистки uploads: %s", e)
            raise HTTPException(500, "Не удалось очистить папку загрузок") from e

    _index_html_cache: dict[tuple[bool, int, str], str] = {}

    @app.get("/")
    async def index(request: Request):
        index_path = config.resource_path(os.path.join("static", "index.html"))
        if not os.path.exists(index_path):
            return HTMLResponse("<h1>Ошибка: index.html не найден</h1>", status_code=404)
        is_call_win = request.query_params.get("call_win") == "1"
        try:
            mtime_ns = os.stat(index_path).st_mtime_ns
        except OSError:
            mtime_ns = 0
        cache_key = (is_call_win, mtime_ns, config.ASSET_VERSION)
        html = _index_html_cache.get(cache_key)
        if html is None:
            with open(index_path, encoding="utf-8") as f:
                raw_html = f.read()
            if is_call_win:
                raw_html = raw_html.replace('<link rel="preload" as="image" href="/static/catty_logo.png">', '')
                raw_html = raw_html.replace('<div id="catty-boot-splash">', '<div id="catty-boot-splash" style="display:none!important">')
                call_win_css = (
                    '<style>html,body{background:#080808!important;color:#e2e8f0!important;}'
                    '#catty-boot-splash,#auth-screen,#app{display:none!important;}</style>'
                )
                if "<head>" in raw_html:
                    raw_html = raw_html.replace("<head>", "<head>\n" + call_win_css, 1)
            for asset in (
                "/favicon.ico", "/static/catty_logo.png", "/static/crypto.js",
                "/static/emoji/emoji_data.js", "/static/studio.js", "/static/camera_fx.js",
                "/static/wasapi-worklet.js", "/static/noise_worklet.js",
                "/static/remote_control.js", "/static/mega.js", "/static/mega.css",
                "/static/themes.css", "/static/themes.js",
                "/static/events.js", "/static/beta.js",
            ):
                raw_html = re.sub(
                    rf'({re.escape(asset)})(?:\?v=[^"\'\s<>]*)?',
                    rf"\1?v={config.ASSET_VERSION}",
                    raw_html,
                )
            if len(_index_html_cache) >= 4:
                _index_html_cache.clear()
            _index_html_cache[cache_key] = raw_html
            html = raw_html
        host_info = None
        local_agent = None
        host_theme_payload = None
        host_preload_css = ""
        if security._is_localhost_request(request):
            host_ip = await asyncio.to_thread(config.get_radmin_ip)
            port = config.runtime_state["https_port"]
            addr = host_ip if port == config.DEFAULT_HTTPS_PORT else f"{host_ip}:{port}"
            host_info = {"ip": host_ip, "port": port, "addr": addr, "is_radmin": host_ip.startswith("26.")}
            local_agent = {
                "port": config.runtime_state["http_port"],
                "token": config._HOST_BRIDGE_TOKEN,
                "prefix": "/host/remote",
                "ws_path": "/ws/host_remote",
                "role": "host",
            }
            if not is_call_win:
                prefs = config._load_launcher_prefs()
                ht = config._sanitize_host_theme(prefs.get("host_theme"))
                by_user = prefs.get("host_themes_by_user") if isinstance(prefs.get("host_themes_by_user"), dict) else {}
                pal = config._resolve_splash_palette(ht["theme"], ht["accent"], overrides=ht)
                host_theme_payload = {"active": ht, "by_user": by_user, "palette": pal}
                host_preload_css = (
                    f'<style id="catty-host-preload-css">'
                    f':root{{--bg-canvas:{pal["bg_canvas"]};--bg-surface:{pal["bg_surface"]};'
                    f'--bg-elevated:{pal["bg_surface"]};--border-hairline:{pal["border"]};'
                    f'--text-primary:{pal["text_primary"]};--text-secondary:{pal["text_muted"]};'
                    f'--text-muted:{pal["text_muted"]};--accent:{pal["accent"]};'
                    f'--accent-soft:{pal["accent"]}26;}}'
                    f'html,body{{background:{pal["bg_canvas"]};color:{pal["text_primary"]};}}'
                    f'</style>'
                )
                # Вшиваем логотип сплэша прямо в HTML, чтобы иконка появлялась мгновенно с первого кадра
                try:
                    logo_data_uri = _get_cached_splash_logo_uri()
                    if logo_data_uri:
                        html = html.replace(
                            f'<img src="/static/catty_logo.png?v={config.ASSET_VERSION}" alt="Catty" decoding="async"',
                            f'<img src="{logo_data_uri}" alt="Catty" decoding="sync"',
                            1,
                        )
                except Exception:
                    pass
        ht_json = json.dumps(host_theme_payload, ensure_ascii=False).replace("</", "<\\/")
        boot_script = (
            f'{host_preload_css}'
            f'<script>window.CATTY_APP_VERSION={json.dumps(config.APP_VERSION)};'
            f'window.CATTY_ASSET_VERSION={json.dumps(config.ASSET_VERSION)};'
            f'window.CATTY_HOST_INFO={json.dumps(host_info, ensure_ascii=False)};'
            f'window.CATTY_LOCAL_AGENT={json.dumps(local_agent, ensure_ascii=False)};'
            f'window.CATTY_HOST_THEME={ht_json};</script>'
        )
        if '<meta charset="utf-8">' in html and host_preload_css:
            head_early = (
                f'{host_preload_css}'
                f'<script>window.CATTY_HOST_THEME={ht_json};</script>'
            )
            html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + head_early, 1)
            boot_script = (
                f'<script>window.CATTY_APP_VERSION={json.dumps(config.APP_VERSION)};'
                f'window.CATTY_ASSET_VERSION={json.dumps(config.ASSET_VERSION)};'
                f'window.CATTY_HOST_INFO={json.dumps(host_info, ensure_ascii=False)};'
                f'window.CATTY_LOCAL_AGENT={json.dumps(local_agent, ensure_ascii=False)};</script>'
            )
        if '<script src="/static/crypto.js' in html:
            html = html.replace('<script src="/static/crypto.js', boot_script + '\n<script src="/static/crypto.js', 1)
        elif "</head>" in html:
            html = html.replace("</head>", boot_script + "\n</head>", 1)

        if is_call_win and request.query_params.get("av"):
            resp_headers = {"Cache-Control": "private, max-age=3600"}
        else:
            resp_headers = {
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0",
            }
        return HTMLResponse(html, headers=resp_headers)

    @app.get("/history/{u1}/{u2}")
    async def history(
        u1: str,
        u2: str,
        limit: int = Query(default=300, ge=1, le=500),
        before_id: int | None = Query(default=None),
        user: str = Depends(security.current_user),
    ):
        if u1 != user and u2 != user:
            raise HTTPException(403, "Нет доступа")
        return await config.run_db(db.get_conversation, u1, u2, limit, before_id)

    @app.get("/users/last_messages")
    async def users_last_messages(user: str = Depends(security.current_user)):
        result = {}
        msgs = await config.run_db(db.get_last_messages, user)
        unreads = await config.run_db(db.get_dm_unread_counts, user)
        for m in msgs:
            partner = m["receiver"] if m["sender"] == user else m["sender"]
            txt = m["text"] or ""
            mtype = m["msg_type"] or "text"
            if txt.startswith(("ENC:", "ENC2:", "ENC3:", "GENC1:", "E2EEFILE:")):
                preview = txt
            elif mtype == "videonote":
                preview = "🎥 Видеокружочек"
            elif mtype == "sticker":
                preview = "😺 Стикер"
            elif mtype != "text":
                preview = "📎 Медиафайл"
            else:
                preview = txt[:60]
            result[partner] = {
                "text": preview,
                "msg_type": mtype,
                "time": (m["created_at"] or "")[11:16],
                "unread": unreads.get(partner, 0),
            }
        return result

    @app.get("/pins/dm/{peer}")
    async def get_dm_pins(peer: str, user: str = Depends(security.current_user)):
        skey = db.dm_scope_key(user, peer)
        pins = await config.run_db(db.get_pinned_messages, "dm", skey)
        return {"pins": pins}

    @app.get("/pins/group/{group_id}")
    async def get_group_pins(group_id: int, user: str = Depends(security.current_user)):
        if not await config.run_db(db.is_group_member, group_id, user):
            raise HTTPException(403, "Вы не участник этой группы")
        pins = await config.run_db(db.get_pinned_messages, "group", str(group_id))
        return {"pins": pins}

    @app.get("/groups")
    async def list_my_groups(user: str = Depends(security.current_user)):
        groups = await config.run_db(db.get_user_groups, user)
        return {"groups": [_format_group_for_api(g) for g in groups]}

    @app.post("/groups")
    async def create_group_endpoint(data: config.GroupCreateIn, user: str = Depends(security.current_user)):
        name = (data.name or "").strip()[:50]
        if not name:
            raise HTTPException(400, "Введите название группы")
        grp = await config.run_db(db.create_group, name, user, data.members)
        formatted = _format_group_for_api(grp)
        await ws_server._notify_group_members(grp["members"], {"type": "group_update", "group": formatted})
        return formatted

    @app.get("/groups/{group_id}")
    async def get_group_endpoint(group_id: int, user: str = Depends(security.current_user)):
        if not await config.run_db(db.is_group_member, group_id, user):
            raise HTTPException(403, "Вы не участник этой группы")
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        return _format_group_for_api(grp)

    @app.get("/groups/{group_id}/history")
    async def get_group_history(
        group_id: int,
        limit: int = Query(default=300, ge=1, le=500),
        before_id: int | None = Query(default=None),
        user: str = Depends(security.current_user),
    ):
        if not await config.run_db(db.is_group_member, group_id, user):
            raise HTTPException(403, "Вы не участник этой группы")
        return await config.run_db(db.get_group_messages, group_id, limit, user, before_id)

    @app.post("/groups/{group_id}")
    async def update_group_endpoint(group_id: int, data: config.GroupUpdateIn, user: str = Depends(security.current_user)):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        role = (grp.get("roles") or {}).get(user)
        if role not in ("owner", "admin"):
            raise HTTPException(403, "Изменять настройки могут только создатель и администраторы")
        new_name = (data.name or "").strip()[:50] if data.name is not None else None
        if new_name is not None and not new_name:
            raise HTTPException(400, "Название группы не может быть пустым")
        new_desc = (data.description or "").strip()[:200] if data.description is not None else None
        await config.run_db(db.update_group_info, group_id, name=new_name, description=new_desc)
        updated = await config.run_db(db.get_group, group_id)
        formatted = _format_group_for_api(updated)
        await ws_server._notify_group_members(updated["members"], {"type": "group_update", "group": formatted})
        return formatted

    @app.post("/groups/{group_id}/avatar")
    async def upload_group_avatar_endpoint(
        group_id: int,
        file: UploadFile = File(...),
        user: str = Depends(security.current_user),
    ):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        role = (grp.get("roles") or {}).get(user)
        if role not in ("owner", "admin"):
            raise HTTPException(403, "Менять фото группы могут только создатель и администраторы")
        if not (file.content_type or "").startswith("image/"):
            raise HTTPException(400, "Только изображения")
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in config.SAFE_IMAGE_EXT:
            ext = ".jpg"
        old_av = grp.get("avatar", "")
        filename = f"gavatar_{group_id}_{uuid.uuid4().hex[:8]}{ext}"
        filepath = os.path.join(config.UPLOAD_DIR, filename)
        await media._save_upload_streaming(file, filepath, config.MAX_AVATAR)
        await asyncio.to_thread(media._sanitize_avatar_image, filepath, ext)
        url = f"/uploads/{filename}"
        await config.run_db(db.update_group_info, group_id, avatar=url)
        if old_av and old_av.startswith("/uploads/"):
            media._delete_upload_files([old_av])
        updated = await config.run_db(db.get_group, group_id)
        formatted = _format_group_for_api(updated)
        await ws_server._notify_group_members(updated["members"], {"type": "group_update", "group": formatted})
        return formatted

    @app.post("/groups/{group_id}/role")
    async def set_group_role_endpoint(group_id: int, data: config.GroupRoleIn, user: str = Depends(security.current_user)):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        if grp["owner"] != user:
            raise HTTPException(403, "Назначать администраторов может только создатель группы")
        target = (data.username or "").strip()
        if target == grp["owner"]:
            raise HTTPException(400, "Нельзя изменить роль создателя")
        if target not in grp["members"]:
            raise HTTPException(404, "Пользователь не состоит в группе")
        await config.run_db(db.set_group_member_role, group_id, target, data.role)
        updated = await config.run_db(db.get_group, group_id)
        formatted = _format_group_for_api(updated)
        await ws_server._notify_group_members(updated["members"], {"type": "group_update", "group": formatted})
        return formatted

    @app.post("/groups/{group_id}/members")
    async def add_group_member_endpoint(group_id: int, data: config.GroupMemberIn, user: str = Depends(security.current_user)):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        role = (grp.get("roles") or {}).get(user)
        if role not in ("owner", "admin"):
            raise HTTPException(403, "Добавлять участников могут только создатель и администраторы")
        target = (data.username or "").strip()
        if not await config.run_db(db.add_group_member, group_id, target):
            raise HTTPException(404, "Пользователь не найден или забанен")
        updated = await config.run_db(db.get_group, group_id)
        formatted = _format_group_for_api(updated)
        await ws_server._notify_group_members(updated["members"], {"type": "group_update", "group": formatted})
        return formatted

    @app.delete("/groups/{group_id}/members/{target}")
    async def remove_group_member_endpoint(group_id: int, target: str, user: str = Depends(security.current_user)):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        roles = grp.get("roles") or {}
        actor_role = roles.get(user)
        target_role = roles.get(target)
        can_remove_other = actor_role == "owner" or (actor_role == "admin" and target_role == "member")
        if user != target and not can_remove_other:
            raise HTTPException(403, "Нет прав удалить этого участника")
        if target == grp["owner"]:
            raise HTTPException(400, "Создатель может удалить группу целиком")
        await config.run_db(db.remove_group_member, group_id, target)
        if target in config.group_calls.get(group_id, set()):
            config.group_calls[group_id].discard(target)
            for p in list(config.group_calls.get(group_id, set())):
                await ws_server._try_send(p, {"type": "group_call_peer_left", "group_id": group_id, "user": target})
        updated = await config.run_db(db.get_group, group_id)
        if updated:
            formatted = _format_group_for_api(updated)
            await ws_server._notify_group_members(updated["members"], {"type": "group_update", "group": formatted})
        await ws_server._try_send(target, {"type": "group_deleted", "group_id": group_id})
        return {"status": "ok"}

    @app.delete("/groups/{group_id}")
    async def delete_group_endpoint(group_id: int, user: str = Depends(security.current_user)):
        grp = await config.run_db(db.get_group, group_id)
        if not grp:
            raise HTTPException(404, "Группа не найдена")
        if grp["owner"] != user:
            raise HTTPException(403, "Удалить группу может только создатель")
        members = grp["members"]
        config.group_calls.pop(group_id, None)
        removed_urls = await config.run_db(db.delete_group, group_id)
        await asyncio.to_thread(media._delete_upload_files, removed_urls)
        await ws_server._notify_group_members(members, {"type": "group_deleted", "group_id": group_id})
        return {"status": "ok"}

    @app.get("/cert")
    async def get_cert():
        ca_path = os.path.join(db.APP_DATA, "ca_cert.pem")
        cert_path = os.path.join(db.APP_DATA, "cert.pem")
        if os.path.exists(ca_path):
            return FileResponse(ca_path, media_type="application/x-x509-ca-cert", filename="catty_root_ca.crt")
        if os.path.exists(cert_path):
            return FileResponse(cert_path, media_type="application/x-x509-ca-cert", filename="catty_cert.crt")
        raise HTTPException(404)

    @app.get("/cert/ca")
    async def get_cert_ca():
        ca_path = os.path.join(db.APP_DATA, "ca_cert.pem")
        if os.path.exists(ca_path):
            return FileResponse(ca_path, media_type="application/x-x509-ca-cert", filename="catty_root_ca.crt")
        raise HTTPException(404)

    @app.get("/cert/leaf")
    async def get_cert_leaf():
        cert_path = os.path.join(db.APP_DATA, "cert.pem")
        if os.path.exists(cert_path):
            return FileResponse(cert_path, media_type="application/x-x509-ca-cert", filename="catty_cert.crt")
        raise HTTPException(404)

    @app.get("/admin/users")
    async def admin_get_users(user: str = Depends(security.require_host)):
        users = await config.run_db(db.get_all_users)
        for u in users:
            u["is_online"] = u["username"] in config.online
            stats = config.user_stats.get(u["username"], {"speed": -1, "ping": -1})
            u["speed"] = stats.get("speed", -1)
            u["ping"] = stats.get("ping", -1)
        return {"users": users}

    @app.get("/admin/stats")
    async def admin_stats(user: str = Depends(security.require_host)):
        data = await config.run_db(db.get_admin_stats)

        def _calc_upload_size() -> int:
            total = 0
            if os.path.exists(config.UPLOAD_DIR):
                for root, _dirs, files in os.walk(config.UPLOAD_DIR):
                    for fn in files:
                        fp = os.path.join(root, fn)
                        try:
                            total += os.path.getsize(fp)
                        except OSError as exc:
                            log.debug("Не удалось прочитать размер %s: %s", fp, exc)
            return total

        total_size = await asyncio.to_thread(_calc_upload_size)
        return {
            "total_users": data["users"],
            "online_now": len(config.online),
            "total_messages": data["messages"],
            "disk_size": total_size,
        }

    @app.delete("/admin/user/{target}")
    async def admin_delete_user(target: str, user: str = Depends(security.require_host)):
        if target == user:
            raise HTTPException(400, "Нельзя удалить самого себя")
        removed_urls = await config.run_db(db.delete_user, target)
        await asyncio.to_thread(media._delete_upload_files, removed_urls)
        await ws_server._kick(target, code=4001)
        config.user_stats.pop(target, None)
        config.user_compat.pop(target, None)
        await ws_server.broadcast({"type": "user_deleted", "user": target})
        return {"status": "ok"}

    @app.post("/admin/user/{target}/ban")
    async def admin_ban_user(target: str, user: str = Depends(security.require_host)):
        if target == user:
            raise HTTPException(400, "Нельзя забанить самого себя")
        await config.run_db(db.toggle_ban, target, True)
        await ws_server._kick(target, code=4001)
        return {"status": "ok"}

    @app.post("/admin/user/{target}/unban")
    async def admin_unban_user(target: str, user: str = Depends(security.require_host)):
        await config.run_db(db.toggle_ban, target, False)
        return {"status": "ok"}

    @app.get("/admin/ips")
    async def admin_get_banned_ips(user: str = Depends(security.require_host)):
        return {"ips": await config.run_db(db.get_banned_ips)}

    @app.post("/admin/ip/ban")
    async def admin_ban_ip(data: config.IpIn, user: str = Depends(security.require_host)):
        ip = (data.ip or "").strip()
        if not ip:
            raise HTTPException(400, "Укажите IP")
        try:
            ip = str(ipaddress.ip_address(ip))
        except ValueError as exc:
            raise HTTPException(400, "Некорректный формат IP-адреса") from exc
        await config.run_db(db.ban_ip, ip)
        await ws_server._kick_by_ip(ip, code=4003)
        return {"status": "ok"}

    @app.post("/admin/ip/unban")
    async def admin_unban_ip(data: config.IpIn, user: str = Depends(security.require_host)):
        await config.run_db(db.unban_ip, (data.ip or "").strip())
        return {"status": "ok"}

    @app.post("/admin/broadcast")
    async def admin_broadcast(data: config.BroadcastIn, user: str = Depends(security.require_host)):
        text = (data.text or "").strip()
        if not text:
            raise HTTPException(400, "Пустой текст")
        await ws_server.broadcast({"type": "system", "text": f"📢 ВАЖНО: {text}"})
        return {"status": "ok"}
