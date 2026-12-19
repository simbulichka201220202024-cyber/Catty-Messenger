import asyncio
import hashlib
import ipaddress
import json
import logging
import os
import re
import secrets
import socket
import subprocess
import sys
import time
from collections import defaultdict, deque
from collections.abc import Callable
from datetime import datetime
from logging.handlers import RotatingFileHandler
from typing import Any

from fastapi import HTTPException, WebSocket
from pydantic import BaseModel

import db

APP_VERSION = "2.6.3"
APP_BUILD = "17.12.2026"
PROTOCOL_VERSION = 2
MIN_COMPAT_VERSION = "2.0.0"
DEFAULT_HTTPS_PORT = 8001
DISCOVERY_UDP_PORT = 8002
CANDIDATE_HOST_PORTS = (8001, 26001)

SERVER_START_ID = str(time.time())
ASSET_VERSION = f"{APP_VERSION}-{int(float(SERVER_START_ID))}"
UPLOAD_DIR = os.path.join(db.APP_DATA, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)
LOG_PATH = os.path.join(db.APP_DATA, "catty.log")

_root_file_handler: logging.Handler | None = None


def get_logger(name: str = "catty") -> logging.Logger:
    global _root_file_handler
    base = logging.getLogger("catty")
    if not base.handlers:
        base.setLevel(logging.INFO)
        base.propagate = False
        try:
            os.makedirs(db.APP_DATA, exist_ok=True)
            handler = RotatingFileHandler(
                LOG_PATH,
                maxBytes=512 * 1024,
                backupCount=2,
                encoding="utf-8",
            )
            handler.setFormatter(
                logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
            )
            _root_file_handler = handler
            base.addHandler(handler)
        except OSError:
            base.addHandler(logging.NullHandler())
    return logging.getLogger(name)


log = get_logger("catty.config")

_HOST_BRIDGE_TOKEN = secrets.token_urlsafe(24)

# Изменяемое состояние портов и хоста (единый объект, чтобы не терялись при импортах)
runtime_state: dict[str, Any] = {
    "http_port": 8000,
    "https_port": DEFAULT_HTTPS_PORT,
    "host_switch_mode_requested": False,
}

# Колбэки окон Хоста (регистрируются из launcher.py при старте GUI)
host_ui_hooks: dict[str, Callable[..., Any]] = {}

# Лимиты и таймауты
MAX_UPLOAD = None
MAX_COMPRESS_SIZE = 500 * 1024 * 1024
MAX_AVATAR = 15 * 1024 * 1024
MIN_FREE_AFTER = 512 * 1024 * 1024
SESSION_TTL = 7 * 24 * 3600
AUTO_LOGOUT_TTL_MAP: dict[str, int | None] = {
    "never": None,
    "7d": 7 * 24 * 3600,
    "3d": 3 * 24 * 3600,
    "24h": 24 * 3600,
    "12h": 12 * 3600,
    "4h": 4 * 3600,
    "2h": 2 * 3600,
    "1h": 3600,
    "on_close": 24 * 3600,
}

MAX_PASSWORD_LEN = 128
AUTH_RATE_LIMIT = 10
AUTH_RATE_WINDOW = 60.0

USERNAME_RE = re.compile(r"^[A-Za-zА-Яа-я0-9_]{3,20}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
BIRTHDAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MSG_TYPE_SAFE_RE = re.compile(r"^[a-z][a-z0-9_]{1,23}$")
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_HOST_NAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$"
)

SAFE_IMAGE_EXT = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
SAFE_INLINE_MEDIA_EXT = SAFE_IMAGE_EXT | {".mp4", ".webm", ".mov", ".mkv", ".mp3", ".wav", ".ogg", ".m4a"}
FORCE_ATTACHMENT_EXT = {".html", ".htm", ".xhtml", ".shtml", ".mhtml", ".svg", ".svgz", ".js", ".mjs", ".xml", ".swf"}

# Общие состояния активных подключений
online: dict[str, WebSocket] = {}
user_stats: dict[str, dict] = {}
user_compat: dict[str, dict[str, Any]] = {}
group_calls: dict[int, set[str]] = defaultdict(set)
_auth_attempts: dict[str, deque[float]] = defaultdict(deque)

_SPLASH_THEME_PALETTES: dict[str, dict[str, str]] = {
    "midnight": {
        "bg_canvas": "#0b1120",
        "bg_surface": "#1a253b",
        "border": "#26354f",
        "text_primary": "#f1f5f9",
        "text_muted": "#94a3b8",
        "accent": "#3b82f6",
    },
    "daylight": {
        "bg_canvas": "#eef2f6",
        "bg_surface": "#dce3ec",
        "border": "#cbd5e1",
        "text_primary": "#0f172a",
        "text_muted": "#64748b",
        "accent": "#2563eb",
    },
    "forest": {
        "bg_canvas": "#081210",
        "bg_surface": "#152923",
        "border": "#1f3d33",
        "text_primary": "#ecfdf5",
        "text_muted": "#86a89b",
        "accent": "#10b981",
    },
    "espresso": {
        "bg_canvas": "#14100e",
        "bg_surface": "#28201c",
        "border": "#3a2e28",
        "text_primary": "#faf5f0",
        "text_muted": "#a8988d",
        "accent": "#f59e0b",
    },
    "nordic": {
        "bg_canvas": "#0e151f",
        "bg_surface": "#1d293b",
        "border": "#2a3b55",
        "text_primary": "#f0f9ff",
        "text_muted": "#8da4be",
        "accent": "#0ea5e9",
    },
}

_LAUNCHER_PREFS_PATH = os.path.join(db.APP_DATA, "launcher_prefs.json")


class UserAuth(BaseModel):
    username: str
    password: str


class ProfileUpdate(BaseModel):
    bio: str | None = None
    nickname: str | None = None
    birthday: str | None = None


class OnboardingIn(BaseModel):
    email: str = ""
    nickname: str = ""
    bio: str = ""
    birthday: str = ""


class AccountEmailIn(BaseModel):
    email: str = ""


class PasswordChangeIn(BaseModel):
    old_password: str = ""
    new_password: str


class BroadcastIn(BaseModel):
    text: str


class KeyUpload(BaseModel):
    public_key: str
    kid: str | None = None


class KeysBatchIn(BaseModel):
    usernames: list[str]


class KeyBackupIn(BaseModel):
    backup_json: str
    pub_fingerprint: str = ""


class UserSettingsIn(BaseModel):
    settings: dict
    updated_at: float | None = None


class IpIn(BaseModel):
    ip: str


class GroupCreateIn(BaseModel):
    name: str
    members: list[str] = []


class GroupMemberIn(BaseModel):
    username: str


class GroupUpdateIn(BaseModel):
    name: str | None = None
    description: str | None = None


class GroupRoleIn(BaseModel):
    username: str
    role: str


class AccountDeleteIn(BaseModel):
    password: str = ""
    confirm_username: str = ""


class InactivityPolicyIn(BaseModel):
    days: int


class SessionPolicyIn(BaseModel):
    policy: str


class HostPopupIn(BaseModel):
    kind: str = "message"
    title: str = ""
    body: str = ""
    avatar: str = ""
    peer: str = ""
    group_id: int | None = None
    call_type: str = "audio"


class HostThemeIn(BaseModel):
    theme: str = "midnight"
    accent: str = ""


class HostCallWindowIn(BaseModel):
    title: str = "Catty — Звонок"


async def run_db(fn, *args, **kwargs):
    return await asyncio.to_thread(fn, *args, **kwargs)


def resource_path(relative_path: str) -> str:
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        return os.path.join(str(meipass), relative_path)
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), relative_path)


def _resolve_splash_palette(theme_name: str = "midnight", accent: str = "") -> dict[str, str]:
    pal = dict(_SPLASH_THEME_PALETTES.get(theme_name, _SPLASH_THEME_PALETTES["midnight"]))
    if accent and _HEX_COLOR_RE.match(accent):
        pal["accent"] = accent
    return pal


def _get_centered_host_rect(w_win: int = 1100, h_win: int = 750) -> tuple[int, int, int, int]:
    sw, sh = 1920, 1080
    if sys.platform.startswith("win"):
        try:
            import ctypes
            windll = getattr(ctypes, "windll", None)
            user32 = getattr(windll, "user32", None) if windll is not None else None
            if user32 is not None:
                sw = max(800, int(user32.GetSystemMetrics(0) or 1920))
                sh = max(600, int(user32.GetSystemMetrics(1) or 1080))
        except Exception as exc:
            log.debug("GetSystemMetrics fallback: %s", exc)
    return max(0, (sw - w_win) // 2), max(0, (sh - h_win) // 2), w_win, h_win


def _win_subprocess_kwargs() -> dict[str, Any]:
    if os.name != "nt":
        return {}
    kw: dict[str, Any] = {
        "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0),
    }
    si_cls = getattr(subprocess, "STARTUPINFO", None)
    if si_cls is not None:
        si = si_cls()
        si.dwFlags |= getattr(subprocess, "STARTF_USESHOWWINDOW", 0)
        si.wShowWindow = getattr(subprocess, "SW_HIDE", 0)
        kw["startupinfo"] = si
    return kw


def _file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _pick_free_local_port(preferred: int = 8000, avoid: set[int] | None = None) -> int:
    blocked = set(avoid or ())
    if preferred not in blocked:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(("127.0.0.1", preferred))
            return preferred
        except OSError:
            pass
        finally:
            try:
                s.close()
            except Exception:
                pass
    for _ in range(12):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(("127.0.0.1", 0))
            port = int(s.getsockname()[1])
            if port not in blocked:
                return port
        except OSError:
            pass
        finally:
            try:
                s.close()
            except Exception:
                pass
    return preferred


def safe_filename(name: str) -> str:
    name = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.basename(name or "file"))
    return name[:100] or "file"


def _policy_ttl_seconds(policy: str | None) -> int | None:
    clean = (policy or "7d").strip()
    if clean not in AUTO_LOGOUT_TTL_MAP:
        return SESSION_TTL
    return AUTO_LOGOUT_TTL_MAP[clean]


def _parse_semver(ver: str) -> tuple[int, ...]:
    cleaned = re.sub(r"^[vV]", "", (ver or "").strip())
    parts = re.findall(r"\d+", cleaned)
    return tuple(int(p) for p in parts) if parts else (0,)


def _is_newer_version(remote_ver: str, current_ver: str) -> bool:
    a = _parse_semver(remote_ver)
    b = _parse_semver(current_ver)
    max_len = max(len(a), len(b))
    a_pad = a + (0,) * (max_len - len(a))
    b_pad = b + (0,) * (max_len - len(b))
    return a_pad > b_pad


def _parse_valid_birthday(raw: str | None) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if not BIRTHDAY_RE.match(val):
        raise HTTPException(400, "Дата рождения должна быть в формате ГГГГ-ММ-ДД")
    try:
        parsed = datetime.strptime(val, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(400, "Некорректная дата рождения")
    cur_year = datetime.now().year
    if parsed.year < 1920 or parsed.year > cur_year:
        raise HTTPException(400, f"Год рождения должен быть от 1920 до {cur_year}")
    return val


def _infer_compat_from_version(client_ver: str = "", proto_v: int = 1) -> dict[str, Any]:
    clean_v = re.sub(r"[^0-9A-Za-z._-]", "", (client_ver or "").strip().lstrip("vV"))[:24]
    ver_tuple = _parse_semver(clean_v) if clean_v else (0,)
    proto = max(1, min(99, int(proto_v or 1)))
    is_26_plus = bool(clean_v and ver_tuple >= (2, 6, 0))
    is_25_plus = bool(clean_v and ver_tuple >= (2, 5, 0))
    is_24_plus = bool(clean_v and ver_tuple >= (2, 4, 0))
    is_23_plus = bool(clean_v and ver_tuple >= (2, 3, 0))
    is_22_plus = bool(clean_v and ver_tuple >= (2, 2, 0))
    return {
        "client_version": clean_v or "legacy",
        "ui_version": clean_v or "legacy",
        "protocol_version": max(proto, 2 if is_26_plus else 1),
        "legacy": not clean_v or proto < 2,
        "caps": {
            "e2ee_v2": is_25_plus,
            "e2ee_files": is_26_plus,
            "e2ee_polls": is_26_plus,
            "e2ee_calls": is_26_plus,
            "call_screen_share": is_22_plus or not clean_v,
            "call_camera_fx": is_25_plus,
            "call_audio_fx": is_24_plus,
            "call_chat": True,
            "group_calls": is_23_plus or not clean_v,
            "call_feature_probe": proto >= 2 or is_26_plus,
        },
        "updated_at": time.time(),
    }


def _sanitize_compat_caps(raw_caps: Any) -> dict[str, Any]:
    if not isinstance(raw_caps, dict):
        return {}
    out: dict[str, Any] = {}
    for k, v in list(raw_caps.items())[:40]:
        if not isinstance(k, str) or not re.match(r"^[a-zA-Z0-9_]{1,32}$", k):
            continue
        if isinstance(v, (bool, int, float)):
            out[k] = v
        elif isinstance(v, str):
            out[k] = v[:32]
    return out


def get_radmin_ip() -> str:
    try:
        for addr in socket.getaddrinfo(socket.gethostname(), None):
            ip = addr[4][0]
            if ip.startswith("26."):
                return ip
    except OSError as exc:
        log.debug("Radmin IP lookup via hostname failed: %s", exc)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError as exc:
        log.debug("Outbound socket IP fallback failed: %s", exc)
        return "127.0.0.1"
    finally:
        s.close()


def _is_valid_port_num(port: Any) -> bool:
    try:
        p = int(port)
    except (TypeError, ValueError):
        return False
    return 1024 <= p <= 65535 and p not in (8000, DISCOVERY_UDP_PORT)


def _is_valid_host_target(host: str) -> bool:
    h = (host or "").strip()
    if not h or len(h) > 120:
        return False
    try:
        ipaddress.IPv4Address(h)
        return True
    except ValueError:
        pass
    return bool(_HOST_NAME_RE.match(h))


def _split_host_and_port(raw: str) -> tuple[str, int | None]:
    txt = (raw or "").strip()
    txt = re.sub(r"^https?://", "", txt, flags=re.IGNORECASE)
    txt = txt.split("/", 1)[0].strip()
    if ":" in txt:
        host_part, port_part = txt.rsplit(":", 1)
        host_part = host_part.strip()
        try:
            p = int(port_part.strip())
            if _is_valid_port_num(p):
                return host_part, p
        except ValueError:
            pass
        return host_part, None
    return txt, None


def _load_launcher_prefs() -> dict[str, Any]:
    default = {
        "remember_mode": "",
        "last_ip": "",
        "ip_history": [],
        "host_port": DEFAULT_HTTPS_PORT,
        "host_port_saved": False,
        "client_port": None,
        "client_port_saved": False,
        "host_theme": {"theme": "midnight", "accent": ""},
    }
    try:
        if os.path.isfile(_LAUNCHER_PREFS_PATH):
            with open(_LAUNCHER_PREFS_PATH, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                hist = []
                for x in (data.get("ip_history") or []):
                    raw_item = str(x).strip()
                    h, _ = _split_host_and_port(raw_item)
                    if _is_valid_host_target(h) and raw_item not in hist:
                        hist.append(raw_item)
                    if len(hist) >= 10:
                        break
                last_ip = str(data.get("last_ip") or "").strip()
                lh, _ = _split_host_and_port(last_ip)
                if not _is_valid_host_target(lh):
                    last_ip = hist[0] if hist else ""
                rm = str(data.get("remember_mode") or "")
                if rm not in ("", "host", "client"):
                    rm = ""
                host_port_saved = bool(data.get("host_port_saved"))
                raw_hp = data.get("host_port")
                host_port = int(raw_hp) if (host_port_saved and _is_valid_port_num(raw_hp)) else DEFAULT_HTTPS_PORT
                client_port_saved = bool(data.get("client_port_saved"))
                raw_cp = data.get("client_port")
                client_port = int(raw_cp) if (client_port_saved and _is_valid_port_num(raw_cp)) else None
                raw_ht = data.get("host_theme") if isinstance(data.get("host_theme"), dict) else {}
                ht_name = str(raw_ht.get("theme") or "midnight")
                if ht_name not in _SPLASH_THEME_PALETTES:
                    ht_name = "midnight"
                ht_acc = str(raw_ht.get("accent") or "").strip()
                if not _HEX_COLOR_RE.match(ht_acc):
                    ht_acc = ""
                return {
                    "remember_mode": rm,
                    "last_ip": last_ip,
                    "ip_history": hist,
                    "host_port": host_port,
                    "host_port_saved": host_port_saved,
                    "client_port": client_port,
                    "client_port_saved": client_port_saved,
                    "host_theme": {"theme": ht_name, "accent": ht_acc},
                }
    except (OSError, ValueError, TypeError) as exc:
        log.warning("Не удалось прочитать launcher_prefs.json: %s", exc)
    return default


def _save_launcher_prefs(prefs: dict[str, Any]):
    try:
        os.makedirs(os.path.dirname(_LAUNCHER_PREFS_PATH), exist_ok=True)
        with open(_LAUNCHER_PREFS_PATH, "w", encoding="utf-8") as f:
            json.dump(prefs, f, ensure_ascii=False, indent=2)
    except OSError as exc:
        log.warning("Не удалось сохранить launcher_prefs.json: %s", exc)
