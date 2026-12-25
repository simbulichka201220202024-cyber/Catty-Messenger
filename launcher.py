import asyncio
import hashlib
import http.client
import inspect
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
try:
    import tkinter as tk
    from tkinter import messagebox, ttk
except ImportError:
    tk = None  # type: ignore[assignment]
    messagebox = None  # type: ignore[assignment]
    ttk = None  # type: ignore[assignment]
import urllib.parse
import webbrowser
import zipfile
from typing import Any

import uvicorn

import config
import db
import remote_desktop
import security
import win_audio

log = config.get_logger("catty.launcher")

_host_window: Any = None
_call_window: Any = None
_call_window_loaded = threading.Event()
_popup_window: Any = None
_popup_loaded = threading.Event()
_popup_lock = threading.Lock()
_pending_popup_payload: dict | None = None
_last_popup_show_at = 0.0
_host_allow_close = False
_host_tray_icon: Any = None

_webview_mod: Any = None
_webview_ready_ev = threading.Event()

_host_reveal_lock = threading.Lock()
_host_revealed_once = False
_secondary_loaded_lock = threading.Lock()
_secondary_loaded_once = False
_secondary_urls: tuple[str, str] = ("", "")
_cached_splash_logo_b64: str | None = None


def _get_splash_logo_data_uri() -> str:
    global _cached_splash_logo_b64
    if _cached_splash_logo_b64 is not None:
        return _cached_splash_logo_b64
    try:
        import base64
        import io

        from PIL import Image

        ico_candidates = [
            config.resource_path(os.path.join("static", "catty_logo.png")),
            config.resource_path("icon.ico"),
        ]
        ico_path = next((p for p in ico_candidates if os.path.isfile(p)), None)
        if ico_path:
            im = Image.open(ico_path).convert("RGBA").resize((96, 96), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format="PNG", optimize=True)
            _cached_splash_logo_b64 = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
            return _cached_splash_logo_b64
    except Exception as exc:
        log.debug("Не удалось подготовить иконку для встроенного splash: %s", exc)
    _cached_splash_logo_b64 = ""
    return ""


def _build_host_splash_html(palette: dict[str, str], version: str = "2.7.0") -> str:
    import html as _html

    bg = _html.escape(palette.get("bg_canvas", "#0b1120"))
    surface = _html.escape(palette.get("bg_surface", "#1a253b"))
    border = _html.escape(palette.get("border", "#26354f"))
    tp = _html.escape(palette.get("text_primary", "#f1f5f9"))
    tm = _html.escape(palette.get("text_muted", "#94a3b8"))
    accent = _html.escape(palette.get("accent", "#3b82f6"))
    ver = _html.escape(version)
    logo_uri = _get_splash_logo_data_uri()
    logo_html = (
        f'<img src="{logo_uri}" alt="Catty" decoding="sync" style="width:100%;height:100%;object-fit:cover;display:block">'
        if logo_uri
        else '<span style="font-size:40px;line-height:1">🐱</span>'
    )
    return f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Catty (Хост)</title>
<style>
*{{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}}
html,body{{height:100vh;overflow:hidden;background:radial-gradient(ellipse at 50% 35%,{accent}26,transparent 60%),radial-gradient(circle at 50% 85%,rgba(148,163,184,.06),transparent 50%),{bg};color:{tp};display:flex;align-items:center;justify-content:center}}
.wrap{{display:flex;flex-direction:column;align-items:center;gap:14px;padding:34px 40px 30px;border-radius:26px;background:{surface};border:1px solid {border};box-shadow:0 24px 64px rgba(0,0,0,.45),0 0 42px {accent}26;min-width:min(320px,88vw);text-align:center}}
.shell{{position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center}}
.orbit{{position:absolute;inset:-6px;border-radius:30px;border:2px solid transparent;border-top-color:{accent};border-right-color:{accent}55;animation:spin 1.4s linear infinite;will-change:transform}}
.icon{{width:88px;height:88px;border-radius:24px;overflow:hidden;box-shadow:0 12px 30px rgba(0,0,0,.4),0 0 0 1px rgba(255,255,255,.1);background:{bg};display:flex;align-items:center;justify-content:center}}
.title{{font-size:21px;font-weight:800;letter-spacing:-.35px}}
.bar{{width:184px;height:4px;border-radius:999px;background:rgba(148,163,184,.18);overflow:hidden;position:relative;margin-top:2px;contain:strict}}
.bar::after{{content:"";position:absolute;top:0;bottom:0;left:0;width:45%;border-radius:999px;background:{accent};animation:slide 1.15s ease-in-out infinite;will-change:transform}}
.status{{font-size:12.5px;color:{tm};font-weight:600;min-height:18px}}
.footer{{font-size:11px;color:{tm};opacity:.8;font-weight:600;margin-top:2px}}
@keyframes spin{{0%{{transform:rotate(0deg)}}100%{{transform:rotate(360deg)}}}}
@keyframes slide{{0%{{transform:translateX(-100%)}}100%{{transform:translateX(230%)}}}}
</style>
</head>
<body>
<div class="wrap">
  <div class="shell"><div class="orbit"></div><div class="icon">{logo_html}</div></div>
  <div class="title">Catty Messenger</div>
  <div class="bar"></div>
  <div class="status">Загрузка интерфейса...</div>
  <div class="footer">v{ver} · Simbi4ot</div>
</div>
</body>
</html>"""


def _clean_exit_host(code: int = 0):
    import logging

    try:
        win_audio.stop_call_ducking()
        remote_desktop.release_all_inputs()
    except Exception:
        pass
    try:
        logging.shutdown()
    except Exception:
        pass
    os._exit(code)


def _load_secondary_host_windows():
    global _secondary_loaded_once
    with _secondary_loaded_lock:
        if _secondary_loaded_once or _host_allow_close:
            return
        _secondary_loaded_once = True
        call_url, popup_url = _secondary_urls
    cw = _call_window
    if cw is not None and call_url and hasattr(cw, "load_url"):
        try:
            cw.load_url(call_url)
        except Exception as exc:
            log.debug("Не удалось предзагрузить окно звонка: %s", exc)
    pw = _popup_window
    if pw is not None and popup_url and hasattr(pw, "load_url"):
        try:
            pw.load_url(popup_url)
        except Exception as exc:
            log.debug("Не удалось предзагрузить popup-окно: %s", exc)


def _reveal_host_window(reason: str = "ready"):
    global _host_revealed_once
    with _host_reveal_lock:
        if _host_revealed_once or _host_allow_close:
            return
        _host_revealed_once = True
    log.debug("Готовность главного окна Хоста (%s)", reason)
    threading.Timer(0.25, _load_secondary_host_windows).start()


def _warmup_webview_async():
    if _webview_ready_ev.is_set():
        return

    def _loader():
        global _webview_mod
        try:
            import webview as _wv
            _webview_mod = _wv
        except Exception:
            _webview_mod = None
        finally:
            _webview_ready_ev.set()

    threading.Thread(target=_loader, daemon=True).start()


def _get_webview_module(timeout: float = 10.0):
    _warmup_webview_async()
    _webview_ready_ev.wait(timeout=timeout)
    if _webview_mod is not None:
        return _webview_mod
    import webview as _wv
    return _wv


def _get_popup_screen_xy(w_px: int = 370, h_px: int = 122) -> tuple[int, int]:
    if sys.platform.startswith("win"):
        try:
            import ctypes
            from ctypes import wintypes

            windll = getattr(ctypes, "windll", None)
            user32 = getattr(windll, "user32", None) if windll is not None else None
            if user32 is not None:
                rect = wintypes.RECT()
                if user32.SystemParametersInfoW(48, 0, ctypes.byref(rect), 0):  # SPI_GETWORKAREA
                    return max(16, int(rect.right) - w_px - 18), max(16, int(rect.bottom) - h_px - 16)
                sw = int(user32.GetSystemMetrics(0))
                sh = int(user32.GetSystemMetrics(1))
                return max(16, sw - w_px - 18), max(16, sh - h_px - 56)
        except Exception as exc:
            log.debug("Не удалось получить координаты области уведомления Win32: %s", exc)
    try:
        import webview
        screens = getattr(webview, "screens", None) or []
        if screens:
            sw = int(getattr(screens[0], "width", 1920) or 1920)
            sh = int(getattr(screens[0], "height", 1080) or 1080)
            return max(16, sw - w_px - 18), max(16, sh - h_px - 56)
    except Exception as exc:
        log.debug("Не удалось получить размеры экрана webview для popup: %s", exc)
    return 1520, 900


def _apply_win32_popup_topmost_noactivate() -> None:
    if not sys.platform.startswith("win"):
        return
    try:
        import ctypes

        windll = getattr(ctypes, "windll", None)
        user32 = getattr(windll, "user32", None) if windll is not None else None
        if user32 is None:
            return
        hwnd = int(user32.FindWindowW(None, "Catty Уведомление") or 0)
        if not hwnd:
            return
        user32.ShowWindow(hwnd, 4)  # SW_SHOWNOACTIVATE
        user32.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0040)
    except Exception as exc:
        log.debug("Не удалось закрепить popup поверх окон без фокуса: %s", exc)


def _hide_popup_window(force: bool = False):
    global _pending_popup_payload
    if not force:
        with _popup_lock:
            elapsed = time.monotonic() - _last_popup_show_at
        if elapsed < 0.6:
            return
    with _popup_lock:
        _pending_popup_payload = None
    pw = _popup_window
    if not pw:
        return
    try:
        if hasattr(pw, "hide"):
            pw.hide()
    except Exception as exc:
        log.debug("Ошибка скрытия popup-окна: %s", exc)


def _show_call_window(title: str = "Catty — Звонок"):
    _load_secondary_host_windows()
    cw = _call_window
    if not cw or _host_allow_close:
        return
    try:
        if hasattr(cw, "set_title") and title:
            cw.set_title(title)
        if hasattr(cw, "show"):
            cw.show()
        if hasattr(cw, "restore"):
            cw.restore()
    except Exception as exc:
        log.debug("Ошибка показа окна звонка: %s", exc)


def _hide_call_window():
    cw = _call_window
    if not cw:
        return
    try:
        if hasattr(cw, "hide"):
            cw.hide()
    except Exception as exc:
        log.debug("Ошибка скрытия окна звонка: %s", exc)


def _show_popup_window(payload: dict, retry_left: int = 12):
    global _pending_popup_payload, _last_popup_show_at
    _load_secondary_host_windows()
    pw = _popup_window
    if not pw or _host_allow_close:
        return
    with _popup_lock:
        _pending_popup_payload = payload
        _last_popup_show_at = time.monotonic()
    try:
        x, y = _get_popup_screen_xy()
        if hasattr(pw, "move"):
            pw.move(x, y)
        if hasattr(pw, "show"):
            pw.show()
        _apply_win32_popup_topmost_noactivate()
        js_arg = json.dumps(payload, ensure_ascii=False)
        ok = False
        if hasattr(pw, "evaluate_js"):
            ok = bool(pw.evaluate_js(f"Boolean(window.showCattyPopup && window.showCattyPopup({js_arg}))"))
        if ok:
            with _popup_lock:
                if _pending_popup_payload == payload:
                    _pending_popup_payload = None
        elif retry_left > 0:
            def _retry():
                with _popup_lock:
                    cur = _pending_popup_payload
                if cur == payload:
                    _show_popup_window(payload, retry_left - 1)
            threading.Timer(0.2, _retry).start()
    except Exception as exc:
        log.debug("Повтор показа popup-окна (%s осталось=%d): %s", type(exc).__name__, retry_left, exc)
        if retry_left > 0:
            def _retry_err():
                with _popup_lock:
                    cur = _pending_popup_payload
                if cur == payload:
                    _show_popup_window(payload, retry_left - 1)
            threading.Timer(0.22, _retry_err).start()


def _restore_host_window():
    w = _host_window
    if not w:
        return
    try:
        if hasattr(w, "show"):
            w.show()
        if hasattr(w, "restore"):
            w.restore()
        if hasattr(w, "set_title"):
            w.set_title("Catty (Хост)")
    except Exception:
        pass


def _eval_host_js(js_code: str):
    w = _host_window
    if w and hasattr(w, "evaluate_js"):
        w.evaluate_js(js_code)


def _shutdown_host_window():
    global _host_allow_close, _host_tray_icon, _host_window, _call_window, _popup_window
    _host_allow_close = True
    try:
        win_audio.stop_call_ducking()
        remote_desktop.release_all_inputs()
    except Exception:
        pass
    cw = _call_window
    _call_window = None
    if cw is not None:
        try:
            if hasattr(cw, "evaluate_js"):
                cw.evaluate_js("window.onHostMainShuttingDown && window.onHostMainShuttingDown()")
        except Exception:
            pass
    w_eval = _host_window
    if w_eval is not None:
        try:
            if hasattr(w_eval, "evaluate_js"):
                w_eval.evaluate_js("window.onHostMainShuttingDown && window.onHostMainShuttingDown()")
        except Exception:
            pass
    time.sleep(0.15)
    tray = _host_tray_icon
    _host_tray_icon = None
    if tray is not None:
        try:
            tray.stop()
        except Exception:
            pass
    if cw is not None:
        try:
            cw.destroy()
        except Exception:
            pass
    pw = _popup_window
    _popup_window = None
    if pw is not None:
        try:
            pw.destroy()
        except Exception:
            pass
    w = _host_window
    _host_window = None
    if w is not None:
        try:
            w.destroy()
        except Exception:
            pass
    threading.Timer(0.65, lambda: _clean_exit_host(0)).start()


def _do_minimize_host_window():
    w = _host_window
    if not w:
        return
    try:
        if _host_tray_icon is not None and hasattr(w, "hide"):
            w.hide()
        else:
            if hasattr(w, "set_title"):
                w.set_title("🟢 Catty — Сервер работает (нажмите, чтобы открыть)")
            if hasattr(w, "minimize"):
                w.minimize()
    except Exception:
        pass


def register_host_ui_hooks():
    config.host_ui_hooks.update({
        "minimize_host_window": _do_minimize_host_window,
        "restore_host_window": _restore_host_window,
        "shutdown_host_window": _shutdown_host_window,
        "reveal_host_window": _reveal_host_window,
        "show_popup_window": _show_popup_window,
        "hide_popup_window": _hide_popup_window,
        "show_call_window": _show_call_window,
        "hide_call_window": _hide_call_window,
        "has_popup_window": lambda: _popup_window is not None,
        "has_call_window": lambda: _call_window is not None,
        "has_tray_icon": lambda: _host_tray_icon is not None,
        "eval_host_js": _eval_host_js,
    })


register_host_ui_hooks()


def _remember_client_ip(
    ip: str,
    remember_mode: bool,
    manual_port: int | None = None,
    save_port: bool = False,
):
    prefs = config._load_launcher_prefs()
    hist_entry = f"{ip}:{manual_port}" if (manual_port and manual_port != config.DEFAULT_HTTPS_PORT) else ip
    hist = [x for x in prefs.get("ip_history", []) if x != hist_entry]
    hist.insert(0, hist_entry)
    prefs["ip_history"] = hist[:10]
    prefs["last_ip"] = hist_entry
    prefs["remember_mode"] = "client" if remember_mode else ""
    if save_port and manual_port and config._is_valid_port_num(manual_port):
        prefs["client_port"] = int(manual_port)
        prefs["client_port_saved"] = True
    elif not save_port:
        prefs["client_port"] = None
        prefs["client_port_saved"] = False
    config._save_launcher_prefs(prefs)


def _start_udp_discovery_beacon(https_port: int):
    def _beacon_loop():
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("0.0.0.0", config.DISCOVERY_UDP_PORT))
            while True:
                try:
                    data, addr = sock.recvfrom(256)
                    if data and data.startswith(b"CATTY_DISCOVER"):
                        payload = json.dumps({
                            "app": "catty",
                            "port": int(https_port),
                            "version": config.APP_VERSION,
                        }).encode("utf-8")
                        sock.sendto(payload, addr)
                except OSError:
                    break
                except Exception:
                    pass
        except OSError as e:
            print(f"UDP discovery beacon skipped: {e}")
        finally:
            try:
                sock.close()
            except Exception:
                pass

    threading.Thread(target=_beacon_loop, daemon=True).start()


def _wait_port(host: str, port: int, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.25):
                return True
        except OSError:
            time.sleep(0.02)
    return False


def _can_bind_tcp_port(host: str, port: int) -> bool:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            try:
                s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        s.bind((host, int(port)))
        return True
    except OSError:
        return False
    finally:
        try:
            s.close()
        except Exception:
            pass


def _pick_free_https_port(avoid: set[int] | None = None) -> int:
    blocked = set(avoid or ())
    candidates = list(getattr(config, "CANDIDATE_HOST_PORTS", (8001, 26001))) + list(range(8003, 8030))
    for cand in candidates:
        if cand in blocked:
            continue
        if _can_bind_tcp_port("0.0.0.0", cand):
            return int(cand)
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("0.0.0.0", 0))
        return int(s.getsockname()[1])
    finally:
        try:
            s.close()
        except Exception:
            pass


def _native_confirm(title: str, text: str) -> bool:
    if sys.platform.startswith("win"):
        try:
            import ctypes
            res = ctypes.windll.user32.MessageBoxW(0, str(text), str(title), 0x04 | 0x30 | 0x00010000)
            return res == 6
        except Exception:
            pass
    t = tk.Tk()
    t.withdraw()
    try:
        return bool(messagebox.askyesno(title, text, parent=t))
    finally:
        try:
            t.destroy()
        except Exception:
            pass


def _native_alert(kind: str, title: str, text: str):
    if sys.platform.startswith("win"):
        try:
            import ctypes
            icon_flag = {"error": 0x10, "warning": 0x30, "info": 0x40}.get(kind, 0x40)
            ctypes.windll.user32.MessageBoxW(0, str(text), str(title), icon_flag | 0x00010000)
            return
        except Exception:
            pass
    fn = {"error": messagebox.showerror, "warning": messagebox.showwarning}.get(kind, messagebox.showinfo)
    t = tk.Tk()
    t.withdraw()
    try:
        fn(title, text, parent=t)
    finally:
        try:
            t.destroy()
        except Exception:
            pass


def _verify_host_cert_tofu(host: str, port: int) -> tuple[str, str]:
    """Проверяет сертификат Хоста по TOFU-модели (Trust On First Use + смена отпечатка).
    Возвращает (cert_sha256, spki_b64), ("REJECTED", "") при отказе пользователя или ("", "") при недоступности.
    """
    try:
        der_cert = security.fetch_peer_cert_der(host, port, timeout=2.2)
    except Exception:
        return ("", "")
    if not der_cert:
        return ("", "")
    cert_sha256, spki_b64 = security.get_cert_fingerprints(der_cert)
    if not cert_sha256:
        return ("", "")
    existing = security.get_trusted_host_pin(host, port=port)
    if not existing:
        security.save_trusted_host_pin(host, cert_sha256, spki_b64, port=port)
        return (cert_sha256, spki_b64)
    old_fp = str(existing.get("cert_sha256") or "").upper()
    saved_spki = str(existing.get("spki_b64") or "")
    spki_mismatch = bool(saved_spki and spki_b64 and saved_spki != spki_b64)
    if old_fp == cert_sha256 and not spki_mismatch:
        if spki_b64 and not saved_spki:
            security.save_trusted_host_pin(host, cert_sha256, spki_b64, port=port)
        return (cert_sha256, spki_b64 or saved_spki)

    old_short = security.format_fingerprint_short(old_fp)
    new_short = security.format_fingerprint_short(cert_sha256)
    reason_line = (
        "Открытый ключ (SPKI) сервера не совпал с сохранённым!\n\n"
        if spki_mismatch and old_fp == cert_sha256
        else ""
    )
    confirmed = _native_confirm(
        "Изменился сертификат Хоста",
        f"Сертификат сервера {host}:{port} изменился!\n\n"
        f"{reason_line}"
        f"Прежний отпечаток: {old_short}\n"
        f"Новый отпечаток:   {new_short}\n\n"
        "Это нормально, если Хост переустановил Windows, сменил сетевой адаптер Radmin VPN или перегенерировал ключи.\n\n"
        "Доверять новому сертификату этого Хоста?",
    )
    if not confirmed:
        return ("REJECTED", "")
    security.save_trusted_host_pin(host, cert_sha256, spki_b64, port=port)
    return (cert_sha256, spki_b64)


def _open_pinned_https_response(url: str, expected_sha256: str, timeout: float = 5.0) -> http.client.HTTPResponse:
    parsed = urllib.parse.urlparse(url)
    host = parsed.hostname or ""
    port = parsed.port or 443
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
    try:
        conn.connect()
        der = conn.sock.getpeercert(binary_form=True) if conn.sock else b""
        actual_fp = hashlib.sha256(der or b"").hexdigest().upper()
        if expected_sha256 and actual_fp != expected_sha256.upper():
            raise ssl.SSLError("Отпечаток TLS-сертификата не совпал с сохранённым для этого Хоста")
        conn.request("GET", path, headers={"Host": f"{host}:{port}", "Connection": "close"})
        resp = conn.getresponse()
        resp._catty_conn = conn  # type: ignore[attr-defined]
        return resp
    except Exception:
        try:
            conn.close()
        except Exception:
            pass
        raise


def _pinned_https_get(url: str, expected_sha256: str, timeout: float = 5.0, max_bytes: int = 256 * 1024) -> bytes:
    resp = _open_pinned_https_response(url, expected_sha256, timeout=timeout)
    try:
        return resp.read(max_bytes)
    finally:
        try:
            resp.close()
        except Exception:
            pass
        conn = getattr(resp, "_catty_conn", None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def _pinned_https_download(url: str, dest_path: str, expected_sha256: str, timeout: float = 120.0) -> str:
    resp = _open_pinned_https_response(url, expected_sha256, timeout=timeout)
    header_sha = ""
    try:
        if resp.status >= 400:
            raise RuntimeError(f"HTTP {resp.status}")
        header_sha = str(resp.getheader("X-Catty-Sha256") or "").strip().lower()
        with open(dest_path, "wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
    finally:
        try:
            resp.close()
        except Exception:
            pass
        conn = getattr(resp, "_catty_conn", None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
    return header_sha


def start_host(root, auto_launched: bool = False, host_port: int | None = None):
    global _host_window, _call_window, _popup_window, _host_allow_close, _host_tray_icon
    global _host_revealed_once, _secondary_loaded_once, _secondary_urls
    win_audio.configure_process_context(is_host=True)
    config.runtime_state["host_switch_mode_requested"] = False
    with _host_reveal_lock:
        _host_revealed_once = False
    with _secondary_loaded_lock:
        _secondary_loaded_once = False
    _warmup_webview_async()
    if root is not None:
        try:
            root.withdraw()
            root.update()
            root.destroy()
        except Exception:
            pass

    prefs = config._load_launcher_prefs()
    host_theme_cfg = config._sanitize_host_theme(prefs.get("host_theme"))
    host_theme_pal = config._resolve_splash_palette(
        host_theme_cfg["theme"],
        host_theme_cfg["accent"],
        overrides=host_theme_cfg,
    )
    if host_port is not None and config._is_valid_port_num(host_port):
        https_port = int(host_port)
    elif prefs.get("host_port_saved") and config._is_valid_port_num(prefs.get("host_port")):
        https_port = int(prefs["host_port"])
    else:
        https_port = config.DEFAULT_HTTPS_PORT

    if not _can_bind_tcp_port("0.0.0.0", https_port):
        alt_port = _pick_free_https_port(avoid={https_port, config.DISCOVERY_UDP_PORT})
        already_catty = False
        try:
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            conn = http.client.HTTPSConnection("127.0.0.1", port=https_port, timeout=1.0, context=ctx)
            try:
                conn.request("GET", "/version")
                r = conn.getresponse()
                body = r.read(1024).decode("utf-8", errors="ignore")
                if r.status == 200 and "version" in body:
                    already_catty = True
            finally:
                conn.close()
        except Exception:
            pass

        hint = (
            "Похоже, в фоне или в системном трее уже запущен другой экземпляр Catty."
            if already_catty
            else "Порт занят другой программой или предыдущим процессом."
        )
        use_alt = _native_confirm(
            f"Порт {https_port} уже занят",
            f"Не удалось занять порт {https_port} для Хоста.\n{hint}\n\n"
            f"Запустить Хост на свободном порту {alt_port}?\n"
            f"(Клиенты смогут подключиться автоматически через автопоиск по IP)\n\n"
            f"Нажмите «Нет», чтобы отменить запуск и закрыть старый процесс вручную.",
        )
        if not use_alt:
            return
        https_port = alt_port

    config.runtime_state["https_port"] = https_port

    http_port = config._pick_free_local_port(8000, avoid={https_port, config.DISCOVERY_UDP_PORT})
    config.runtime_state["http_port"] = http_port

    ok = security.generate_ssl_certs()
    cert_path = os.path.join(db.APP_DATA, "cert.pem")
    fullchain_path = os.path.join(db.APP_DATA, "fullchain.pem")
    ssl_cert_path = fullchain_path if os.path.isfile(fullchain_path) else cert_path
    key_path = os.path.join(db.APP_DATA, "key.pem")
    if not ok or not (os.path.exists(ssl_cert_path) and os.path.exists(key_path)):
        _native_alert("error", "Ошибка", "Не удалось создать SSL-сертификаты. Смотри консоль.")
        return

    import main as main_mod
    fastapi_app = main_mod.app
    server_error: dict[str, str] = {}

    async def _serve_both():
        cfg_http = uvicorn.Config(
            fastapi_app, host="127.0.0.1", port=http_port,
            log_level="error", log_config=None, ws_max_size=16 * 1024 * 1024,
        )
        cfg_https = uvicorn.Config(
            fastapi_app, host="0.0.0.0", port=https_port,
            ssl_keyfile=key_path, ssl_certfile=ssl_cert_path,
            log_level="error", log_config=None, ws_max_size=16 * 1024 * 1024,
        )
        srv_http = uvicorn.Server(cfg_http)
        srv_https = uvicorn.Server(cfg_https)
        srv_http.install_signal_handlers = lambda: None
        srv_https.install_signal_handlers = lambda: None
        await asyncio.gather(srv_http.serve(), srv_https.serve())

    def _run_servers():
        try:
            asyncio.run(_serve_both())
        except BaseException as e:
            server_error["server"] = f"{type(e).__name__}: {e}"

    threading.Thread(target=_run_servers, daemon=True).start()
    http_ok = _wait_port("127.0.0.1", http_port, timeout=5.0)
    https_ok = _wait_port("127.0.0.1", https_port, timeout=5.0)
    time.sleep(0.05)

    if server_error or not (http_ok and https_ok):
        _native_alert(
            "error",
            "Ошибка",
            f"Ошибка запуска сервера:\n{server_error.get('server') or f'Таймаут запуска портов {http_port}/{https_port}'}",
        )
        return

    _start_udp_discovery_beacon(https_port)
    ip = config.get_radmin_ip()

    if os.name == "nt":
        _wv2_args = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "").strip()
        for _flag in (
            "--autoplay-policy=no-user-gesture-required",
            "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--log-level=3",
        ):
            if _flag not in _wv2_args:
                _wv2_args = f"{_wv2_args} {_flag}".strip()
        os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = _wv2_args

    webview = _get_webview_module()
    _host_allow_close = False

    wd = os.path.join(db.APP_DATA, "webview_data")
    os.makedirs(wd, exist_ok=True)
    host_url = f"http://127.0.0.1:{http_port}"
    host_x, host_y, host_w, host_h = config._get_centered_host_rect(1100, 750)
    host_win_kwargs: dict[str, Any] = {"width": host_w, "height": host_h}
    use_inline_splash = False
    try:
        cw_params = inspect.signature(webview.create_window).parameters
        if "x" in cw_params and "y" in cw_params:
            host_win_kwargs["x"] = host_x
            host_win_kwargs["y"] = host_y
        if "background_color" in cw_params:
            host_win_kwargs["background_color"] = host_theme_pal["bg_canvas"]
        if "html" in cw_params:
            use_inline_splash = True
    except Exception:
        pass
    if use_inline_splash:
        host_win_kwargs["html"] = _build_host_splash_html(host_theme_pal, version=config.APP_VERSION)
        win = webview.create_window("Catty (Хост)", **host_win_kwargs)
    else:
        win = webview.create_window("Catty (Хост)", host_url, **host_win_kwargs)
    _host_window = win

    _secondary_urls = (
        f"{host_url}/?call_win=1",
        f"{host_url}/host/popup_view",
    )

    _call_window_loaded.clear()
    try:
        cw_sig2 = inspect.signature(webview.create_window).parameters
        cwx, cwy, cww, cwh = config._get_centered_host_rect(980, 660)
        ck: dict[str, Any] = {"width": cww, "height": cwh}
        for k_opt, v_opt in (
            ("x", cwx), ("y", cwy), ("hidden", True), ("resizable", True),
            ("background_color", host_theme_pal["bg_canvas"]),
        ):
            if k_opt in cw_sig2:
                ck[k_opt] = v_opt
        cwin = webview.create_window("Catty — Звонок", "about:blank", **ck)
        _call_window = cwin

        def _on_call_win_loaded():
            _call_window_loaded.set()

        def _on_call_win_closing():
            if _host_allow_close:
                return True

            def _end_call_from_close():
                try:
                    cw_cur = _call_window
                    if cw_cur and hasattr(cw_cur, "evaluate_js"):
                        cw_cur.evaluate_js("window.onCallWindowCloseRequested && window.onCallWindowCloseRequested()")
                except Exception:
                    pass
                _hide_call_window()

            threading.Timer(0.01, _end_call_from_close).start()
            return False

        try:
            cwin.events.loaded += _on_call_win_loaded
        except Exception:
            pass
        try:
            cwin.events.closing += _on_call_win_closing
        except Exception:
            pass
    except Exception:
        _call_window = None

    _popup_loaded.clear()
    with _popup_lock:
        _pending_popup_payload = None
    try:
        cw_sig = inspect.signature(webview.create_window).parameters
        pk = {"width": 370, "height": 116}
        px, py = _get_popup_screen_xy(370, 116)
        for k_opt, v_opt in (
            ("x", px), ("y", py), ("frameless", True), ("on_top", True),
            ("hidden", True), ("resizable", False), ("focus", False), ("easy_drag", False),
            ("background_color", "#0f172a"),
        ):
            if k_opt in cw_sig:
                pk[k_opt] = v_opt
        pwin = webview.create_window("Catty Уведомление", "about:blank", **pk)
        _popup_window = pwin

        def _on_popup_loaded():
            _popup_loaded.set()
            with _popup_lock:
                pending = _pending_popup_payload
            if pending is not None and not _host_allow_close:
                threading.Timer(0.02, lambda: _show_popup_window(pending, 6)).start()

        def _on_popup_closing():
            if _host_allow_close:
                return True
            threading.Timer(0.01, lambda: _hide_popup_window(force=True)).start()
            return False

        try:
            pwin.events.loaded += _on_popup_loaded
        except Exception:
            pass
        try:
            pwin.events.closing += _on_popup_closing
        except Exception:
            pass
    except Exception:
        _popup_window = None

    def _on_host_closing():
        if _host_allow_close:
            return True

        def _dispatch_close_prompt():
            try:
                w = _host_window
                if w:
                    w.evaluate_js("window.onHostWindowCloseRequested && window.onHostWindowCloseRequested()")
            except Exception:
                pass

        threading.Timer(0.02, _dispatch_close_prompt).start()
        return False

    try:
        win.events.closing += _on_host_closing
    except Exception:
        pass

    def _start_optional_tray():
        global _host_tray_icon
        try:
            import pystray
            from PIL import Image

            ico_candidates = [
                config.resource_path("icon.ico"),
                config.resource_path(os.path.join("static", "catty_logo.png")),
                config.resource_path(os.path.join("static", "icon.png")),
                config.resource_path(os.path.join("static", "icon.jpg")),
            ]
            ico_path = next((p for p in ico_candidates if os.path.isfile(p)), None)
            if ico_path:
                img = Image.open(ico_path)
            else:
                from PIL import ImageDraw
                img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
                draw = ImageDraw.Draw(img)
                draw.rounded_rectangle((4, 4, 60, 60), radius=16, fill=(37, 99, 235, 255))
                draw.ellipse((20, 22, 44, 46), fill=(255, 255, 255, 255))
                draw.polygon([(20, 28), (18, 12), (30, 22)], fill=(255, 255, 255, 255))
                draw.polygon([(44, 28), (46, 12), (34, 22)], fill=(255, 255, 255, 255))
            menu = pystray.Menu(
                pystray.MenuItem("💬 Открыть чат Catty", lambda icon, item: _restore_host_window(), default=True),
                pystray.MenuItem("🛑 Выключить сервер", lambda icon, item: _shutdown_host_window()),
            )
            icon = pystray.Icon("catty_host", img, f"Catty Сервер ({ip})", menu)
            _host_tray_icon = icon
            icon.run_detached()
        except Exception:
            _host_tray_icon = None

    def _init_secondary_host_ui(*_args):
        if use_inline_splash and _host_window is not None and hasattr(_host_window, "load_url"):
            # Даём WebView2 отрисовать первый кадр встроенного сплэша с темой и иконкой до навигации
            time.sleep(0.16)
            try:
                _host_window.load_url(host_url)
            except Exception as exc:
                log.debug("Не удалось загрузить основной URL в окне Хоста: %s", exc)
        threading.Timer(3.5, lambda: _reveal_host_window("start_fallback")).start()
        time.sleep(0.35)
        if _host_allow_close:
            return
        _start_optional_tray()

    start_kwargs: dict[str, Any] = {
        "storage_path": wd,
    }
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True
    except Exception:
        pass
    try:
        sig = inspect.signature(webview.start)
        if "private_mode" in sig.parameters:
            start_kwargs["private_mode"] = False
    except Exception:
        pass

    try:
        webview.start(_init_secondary_host_ui, **start_kwargs)
    finally:
        tray = _host_tray_icon
        _host_tray_icon = None
        if tray is not None:
            try:
                tray.stop()
            except Exception:
                pass
        if config.runtime_state.get("host_switch_mode_requested"):
            try:
                if getattr(sys, "frozen", False):
                    subprocess.Popen(
                        [sys.executable, "--choose-mode"],
                        close_fds=True,
                        **config._win_subprocess_kwargs(),
                    )
                else:
                    entry_py = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.py")
                    subprocess.Popen(
                        [sys.executable, entry_py, "--choose-mode"],
                        close_fds=True,
                        **config._win_subprocess_kwargs(),
                    )
            except Exception:
                pass
        _clean_exit_host(0)


def _safe_extract_zip(zip_path: str, dest_dir: str):
    dest_real = os.path.realpath(dest_dir)
    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            rel = member.filename.replace("\\", "/")
            if not rel or rel.startswith("/") or ".." in rel.split("/"):
                raise ValueError(f"Небезопасный путь в архиве: {member.filename}")
            target = os.path.realpath(os.path.join(dest_real, rel))
            if target != dest_real and not target.startswith(dest_real + os.sep):
                raise ValueError(f"Выход за пределы каталога распаковки: {member.filename}")
            if member.is_dir():
                os.makedirs(target, exist_ok=True)
            else:
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with zf.open(member, "r") as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst, 256 * 1024)


def _find_extracted_onedir_root(unpack_dir: str) -> str | None:
    candidates = [unpack_dir, os.path.join(unpack_dir, "Catty")]
    try:
        for entry in os.listdir(unpack_dir):
            p = os.path.join(unpack_dir, entry)
            if os.path.isdir(p) and p not in candidates:
                candidates.append(p)
    except OSError:
        pass
    for cand in candidates:
        if os.path.isfile(os.path.join(cand, "Catty.exe")) and os.path.isdir(os.path.join(cand, "_internal")):
            return cand
    return None


def _create_desktop_shortcut(target_exe: str, shortcut_name: str = "Catty Messenger.lnk"):
    try:
        desktop = os.path.join(os.path.expanduser("~"), "Desktop")
        if not os.path.isdir(desktop):
            return
        lnk_path = os.path.join(desktop, shortcut_name)
        work_dir = os.path.dirname(target_exe)
        ps_cmd = (
            "$ws = New-Object -ComObject WScript.Shell; "
            f"$s = $ws.CreateShortcut('{lnk_path.replace(chr(39), chr(39)*2)}'); "
            f"$s.TargetPath = '{target_exe.replace(chr(39), chr(39)*2)}'; "
            f"$s.WorkingDirectory = '{work_dir.replace(chr(39), chr(39)*2)}'; "
            f"$s.IconLocation = '{target_exe.replace(chr(39), chr(39)*2)},0'; "
            "$s.Save()"
        )
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_cmd],
            creationflags=flags,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
    except Exception:
        pass


def _try_self_update_from_host(origin: str, pinned_sha256: str = "") -> bool:
    if not getattr(sys, "frozen", False):
        return False
    cur_exe = getattr(sys, "executable", "") or ""
    if not cur_exe.lower().endswith(".exe") or not os.path.isfile(cur_exe):
        return False
    cur_dir = os.path.dirname(cur_exe)
    is_client_onedir = os.path.isdir(os.path.join(cur_dir, "_internal"))
    try:
        raw_json = _pinned_https_get(
            f"{origin}/updates/check?client_version={config.APP_VERSION}",
            expected_sha256=pinned_sha256,
            timeout=2.5,
            max_bytes=64 * 1024,
        )
        info = json.loads(raw_json.decode("utf-8", errors="replace"))
        if not (info.get("has_host_mismatch") and info.get("has_local_exe")):
            return False
        srv_ver = str(info.get("server_version") or "")
        pkg_mode = str(info.get("package_mode") or "onefile")
        if not messagebox.askyesno(
            "Доступно обновление от Хоста",
            f"У Хоста новая версия Catty v{srv_ver} (у вас v{config.APP_VERSION}).\n\n"
            "Скачать и установить обновление с перезапуском?\n"
            "Все ваши переписки, ключи и настройки полностью сохранятся.",
        ):
            return False

        tmp_dir = tempfile.gettempdir()
        pid = os.getpid()
        expected_sha = str(info.get("sha256") or "").strip().lower()

        if pkg_mode == "onedir":
            tmp_zip = os.path.join(tmp_dir, f"Catty_update_{pid}.zip")
            unpack_dir = os.path.join(tmp_dir, f"catty_unpack_{pid}")
            hdr_sha = _pinned_https_download(f"{origin}/updates/download", tmp_zip, expected_sha256=pinned_sha256, timeout=120.0)
            check_sha = expected_sha or hdr_sha
            if not os.path.isfile(tmp_zip) or os.path.getsize(tmp_zip) < 100 * 1024:
                try:
                    os.remove(tmp_zip)
                except OSError:
                    pass
                messagebox.showerror("Обновление", "Не удалось скачать корректный архив обновления от Хоста.")
                return False
            if check_sha and config._file_sha256(tmp_zip).lower() != check_sha:
                try:
                    os.remove(tmp_zip)
                except OSError:
                    pass
                messagebox.showerror("Обновление", "Контрольная сумма архива обновления не совпала. Попробуйте ещё раз.")
                return False

            if os.path.exists(unpack_dir):
                shutil.rmtree(unpack_dir, ignore_errors=True)
            os.makedirs(unpack_dir, exist_ok=True)
            _safe_extract_zip(tmp_zip, unpack_dir)
            src_root = _find_extracted_onedir_root(unpack_dir)
            if not src_root:
                shutil.rmtree(unpack_dir, ignore_errors=True)
                try:
                    os.remove(tmp_zip)
                except OSError:
                    pass
                messagebox.showerror("Обновление", "В скачанном архиве не найдены Catty.exe и папка _internal.")
                return False

            if is_client_onedir:
                bat_path = os.path.join(tmp_dir, f"catty_apply_update_{pid}.bat")
                target_exe = os.path.join(cur_dir, "Catty.exe")
                _sync_install_metadata(cur_dir, srv_ver, str(info.get("build") or config.APP_BUILD), target_exe)
                bat_content = (
                    "@echo off\r\n"
                    "chcp 65001 >nul\r\n"
                    ":waitloop\r\n"
                    f'tasklist /FI "PID eq {pid}" /FO CSV /NH 2>nul | findstr /R /C:",\\"{pid}\\"," >nul\r\n'
                    "if not errorlevel 1 (\r\n"
                    "  timeout /t 1 /nobreak >nul\r\n"
                    "  goto waitloop\r\n"
                    ")\r\n"
                    f'if exist "{cur_dir}\\_internal_bak" rmdir /S /Q "{cur_dir}\\_internal_bak" >nul 2>&1\r\n'
                    f'if exist "{cur_dir}\\_internal" move /Y "{cur_dir}\\_internal" "{cur_dir}\\_internal_bak" >nul 2>&1\r\n'
                    f'xcopy /E /I /Y /Q "{src_root}\\*" "{cur_dir}\\" >nul 2>&1\r\n'
                    "if errorlevel 1 (\r\n"
                    f'  if not exist "{cur_dir}\\_internal" if exist "{cur_dir}\\_internal_bak" move /Y "{cur_dir}\\_internal_bak" "{cur_dir}\\_internal" >nul 2>&1\r\n'
                    ") else (\r\n"
                    f'  if exist "{cur_dir}\\_internal_bak" rmdir /S /Q "{cur_dir}\\_internal_bak" >nul 2>&1\r\n'
                    ")\r\n"
                    f'rmdir /S /Q "{unpack_dir}" >nul 2>&1\r\n'
                    f'del /F /Q "{tmp_zip}" >nul 2>&1\r\n'
                    f'start "" "{target_exe}"\r\n'
                    'del /F /Q "%~f0"\r\n'
                )
                with open(bat_path, "w", encoding="utf-8") as bf:
                    bf.write(bat_content)
                subprocess.Popen(["cmd.exe", "/c", bat_path], close_fds=True, **config._win_subprocess_kwargs())
                return True

            install_dir = os.path.join(db.APP_DATA, "app")
            backup_dir = install_dir + ".bak"
            if os.path.exists(backup_dir):
                shutil.rmtree(backup_dir, ignore_errors=True)
            moved_old = False
            try:
                if os.path.exists(install_dir):
                    os.replace(install_dir, backup_dir)
                    moved_old = True
                shutil.copytree(src_root, install_dir)
            except Exception:
                if moved_old and os.path.exists(backup_dir):
                    if os.path.exists(install_dir):
                        shutil.rmtree(install_dir, ignore_errors=True)
                    try:
                        os.replace(backup_dir, install_dir)
                    except OSError as exc:
                        log.warning("Не удалось восстановить резервную копию %s: %s", backup_dir, exc)
                raise
            if moved_old and os.path.exists(backup_dir):
                shutil.rmtree(backup_dir, ignore_errors=True)
            shutil.rmtree(unpack_dir, ignore_errors=True)
            try:
                os.remove(tmp_zip)
            except OSError:
                pass
            target_exe = os.path.join(install_dir, "Catty.exe")
            _sync_install_metadata(install_dir, srv_ver, str(info.get("build") or config.APP_BUILD), target_exe)
            _create_desktop_shortcut(target_exe)
            messagebox.showinfo(
                "Обновление установлено",
                f"Catty v{srv_ver} установлен в быструю папку:\n{install_dir}\n\n"
                "На Рабочий стол добавлен ярлык «Catty Messenger».\n"
                "Сейчас запустится обновлённая версия.",
            )
            subprocess.Popen([target_exe], cwd=install_dir, close_fds=True)
            return True

        new_exe = os.path.join(tmp_dir, f"Catty_update_{pid}.exe")
        hdr_sha = _pinned_https_download(f"{origin}/updates/download", new_exe, expected_sha256=pinned_sha256, timeout=60.0)
        check_sha = expected_sha or hdr_sha
        if not os.path.isfile(new_exe) or os.path.getsize(new_exe) < 100 * 1024:
            try:
                os.remove(new_exe)
            except OSError:
                pass
            messagebox.showerror("Обновление", "Не удалось скачать корректный Catty.exe от Хоста.")
            return False
        if check_sha and config._file_sha256(new_exe).lower() != check_sha:
            try:
                os.remove(new_exe)
            except OSError:
                pass
            messagebox.showerror("Обновление", "Контрольная сумма Catty.exe не совпала. Попробуйте ещё раз.")
            return False

        bat_path = os.path.join(tmp_dir, f"catty_apply_update_{pid}.bat")
        bat_content = (
            "@echo off\r\n"
            "chcp 65001 >nul\r\n"
            ":waitloop\r\n"
            f'tasklist /FI "PID eq {pid}" /FO CSV /NH 2>nul | findstr /R /C:",\\"{pid}\\"," >nul\r\n'
            "if not errorlevel 1 (\r\n"
            "  timeout /t 1 /nobreak >nul\r\n"
            "  goto waitloop\r\n"
            ")\r\n"
            f'move /Y "{new_exe}" "{cur_exe}" >nul 2>&1 || copy /Y "{new_exe}" "{cur_exe}" >nul\r\n'
            f'if exist "{new_exe}" del /F /Q "{new_exe}" >nul 2>&1\r\n'
            f'start "" "{cur_exe}"\r\n'
            'del /F /Q "%~f0"\r\n'
        )
        with open(bat_path, "w", encoding="utf-8") as bf:
            bf.write(bat_content)

        subprocess.Popen(["cmd.exe", "/c", bat_path], close_fds=True, **config._win_subprocess_kwargs())
        return True
    except Exception as exc:
        log.warning("Ошибка автообновления от Хоста (%s): %s", origin, exc)
        return False


def _discover_host_port_udp(host: str, timeout: float = 0.4) -> int | None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.settimeout(timeout)
        sock.sendto(b"CATTY_DISCOVER_V1", (host, config.DISCOVERY_UDP_PORT))
        raw, _ = sock.recvfrom(512)
        info = json.loads(raw.decode("utf-8", errors="replace"))
        if isinstance(info, dict) and info.get("app") == "catty":
            p = int(info.get("port", 0))
            if config._is_valid_port_num(p):
                return p
    except Exception as exc:
        log.debug("UDP-обнаружение порта Хоста (%s) не сработало: %s", host, exc)
    finally:
        try:
            sock.close()
        except Exception:
            pass
    return None


def _check_port_tcp_and_tls(
    host: str,
    port: int,
    timeout: float = 1.4,
    beacon_confirmed: bool = False,
) -> str:
    try:
        raw_sock = socket.create_connection((host, port), timeout=timeout)
    except OSError:
        return "offline"
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with ctx.wrap_socket(raw_sock, server_hostname=host) as tls_sock:
            tls_sock.settimeout(timeout)
            peer_cert = b""
            try:
                peer_cert = tls_sock.getpeercert(binary_form=True) or b""
            except Exception:
                pass
            try:
                tls_sock.sendall(
                    f"GET /ping HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\n\r\n".encode("ascii", errors="ignore")
                )
                chunks = []
                total = 0
                while total < 4096:
                    chunk = tls_sock.recv(1024)
                    if not chunk:
                        break
                    chunks.append(chunk)
                    total += len(chunk)
                    if b'"catty"' in b"".join(chunks):
                        break
                resp = b"".join(chunks)
            except (ssl.SSLError, ConnectionResetError, BrokenPipeError, EOFError, TimeoutError, OSError):
                if beacon_confirmed or b"Catty" in peer_cert or b"Kaspersky" in peer_cert:
                    return "ssl_blocked"
                return "offline"

            if b'"app":"catty"' in resp or b'"app": "catty"' in resp:
                return "online"
            low = resp.lower()
            if beacon_confirmed or b"kaspersky" in low or b"Catty" in peer_cert or b"Kaspersky" in peer_cert:
                return "ssl_blocked"
            return "offline"
    except (ssl.SSLEOFError, ssl.SSLZeroReturnError, ConnectionResetError, BrokenPipeError, EOFError, TimeoutError):
        return "ssl_blocked" if beacon_confirmed else "offline"
    except (ssl.SSLError, OSError):
        return "ssl_blocked" if beacon_confirmed else "offline"
    finally:
        try:
            raw_sock.close()
        except Exception:
            pass


def _probe_host_target(
    host: str,
    manual_port: int | None = None,
    saved_port: int | None = None,
) -> dict[str, Any]:
    if not config._is_valid_host_target(host):
        return {"status": "invalid", "port": config.DEFAULT_HTTPS_PORT, "source": ""}
    discovered = _discover_host_port_udp(host, timeout=0.38)
    if manual_port and config._is_valid_port_num(manual_port):
        mp = int(manual_port)
        st = _check_port_tcp_and_tls(host, mp, timeout=1.5, beacon_confirmed=(discovered == mp))
        return {"status": st, "port": mp, "source": "manual"}

    candidates: list[int] = []
    for cand in (discovered, saved_port, config.DEFAULT_HTTPS_PORT, *config.CANDIDATE_HOST_PORTS):
        if cand and config._is_valid_port_num(cand) and int(cand) not in candidates:
            candidates.append(int(cand))

    results: dict[int, str] = {}
    res_lock = threading.Lock()
    threads: list[threading.Thread] = []

    def _worker(p: int):
        st = _check_port_tcp_and_tls(host, p, timeout=1.35, beacon_confirmed=(discovered == p))
        with res_lock:
            results[p] = st

    for p in candidates:
        t = threading.Thread(target=_worker, args=(p,), daemon=True)
        t.start()
        threads.append(t)
    for t in threads:
        t.join(timeout=1.6)

    for p in candidates:
        if results.get(p) == "online":
            src = "beacon" if p == discovered else ("saved" if p == saved_port else "auto")
            return {"status": "online", "port": p, "source": src}
    for p in candidates:
        if results.get(p) == "ssl_blocked":
            return {"status": "ssl_blocked", "port": p, "source": "auto"}
    return {"status": "offline", "port": discovered or saved_port or config.DEFAULT_HTTPS_PORT, "source": "auto"}


def _install_host_cert_windows(host: str, port: int) -> tuple[bool, str]:
    tmp_crt = os.path.join(tempfile.gettempdir(), f"catty_trust_{os.getpid()}.crt")
    try:
        pinned_sha, _ = _verify_host_cert_tofu(host, port)
        if pinned_sha == "REJECTED":
            return False, "Установка сертификата отменена пользователем из-за несовпадения отпечатка."
        data = b""
        is_root_ca = False
        try:
            ca_data = _pinned_https_get(f"https://{host}:{port}/cert/ca", expected_sha256=pinned_sha, timeout=4.0)
            if ca_data and b"CERTIFICATE" in ca_data:
                data = ca_data
                is_root_ca = True
        except Exception:
            data = b""
        if not data:
            data = _pinned_https_get(f"https://{host}:{port}/cert", expected_sha256=pinned_sha, timeout=4.0)
        if not data or b"CERTIFICATE" not in data:
            return False, "Не удалось получить корректный сертификат с Хоста."
        if pinned_sha:
            from cryptography import x509
            from cryptography.hazmat.primitives import serialization
            cert_obj = x509.load_pem_x509_certificate(data)
            pem_sha = hashlib.sha256(cert_obj.public_bytes(serialization.Encoding.DER)).hexdigest().upper()
            if pem_sha != pinned_sha:
                leaf_der = security.fetch_peer_cert_der(host, port, timeout=2.5)
                leaf_pem = (
                    x509.load_der_x509_certificate(leaf_der).public_bytes(serialization.Encoding.PEM)
                    if leaf_der else b""
                )
                if not (is_root_ca and leaf_pem and security.verify_leaf_signed_by_ca(leaf_pem, data)):
                    return False, "Отпечаток скачанного сертификата не совпал с сертификатом TLS-соединения."
        with open(tmp_crt, "wb") as f:
            f.write(data)
        if os.name == "nt":
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            proc = subprocess.run(
                ["certutil", "-user", "-addstore", "Root", tmp_crt],
                capture_output=True,
                text=True,
                creationflags=flags,
                timeout=10,
            )
            if proc.returncode == 0:
                return True, "Сертификат добавлен в доверенные хранилища Windows (Текущий пользователь)."
            msg = (proc.stderr or proc.stdout or "").strip()
            return False, f"Windows вернула ошибку при установке сертификата:\n{msg}"
        return False, "Автоматическая установка сертификата поддерживается только на Windows."
    except Exception as exc:
        log.warning("Ошибка установки сертификата Хоста (%s:%s): %s", host, port, exc)
        return False, (
            f"Антивирус или сеть заблокировали скачивание сертификата ({exc}).\n\n"
            f"Для Касперского: Настройки → Настройки сети → Проверка защищённых соединений → "
            f"Доверенные адреса → добавьте IP {host}, а сеть Radmin VPN отметьте как Доверенную."
        )
    finally:
        try:
            if os.path.isfile(tmp_crt):
                os.remove(tmp_crt)
        except OSError:
            pass


def _ask_client_ip_dialog(parent, prefs: dict[str, Any], default_remember: bool = False) -> tuple[str | None, bool, int | None, bool]:
    saved_client_port = prefs.get("client_port") if prefs.get("client_port_saved") else None
    result: dict[str, Any] = {
        "ip": None,
        "remember": bool(default_remember),
        "manual_port": saved_client_port,
        "save_port": bool(prefs.get("client_port_saved")),
    }
    dlg = tk.Toplevel(parent)
    dlg.title("Подключение к другу — Catty Messenger")
    dlg.geometry("465x345")
    dlg.resizable(False, False)
    dlg.configure(bg="#0b1120")
    dlg.transient(parent)
    dlg.grab_set()
    try:
        ico = config.resource_path("icon.ico")
        if os.path.isfile(ico):
            dlg.iconbitmap(ico)
    except Exception:
        pass

    tk.Label(
        dlg,
        text="🔵 Подключиться к Хосту",
        font=("Segoe UI", 13, "bold"),
        bg="#0b1120",
        fg="#f1f5f9",
        anchor="w",
    ).pack(fill="x", padx=22, pady=(14, 3))
    tk.Label(
        dlg,
        text="Введите IP из Radmin VPN (26.x.x.x), локальный IP или адрес (поддерживается IP:порт):",
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#94a3b8",
        anchor="w",
        wraplength=420,
        justify="left",
    ).pack(fill="x", padx=22, pady=(0, 8))

    row = tk.Frame(dlg, bg="#0b1120")
    row.pack(fill="x", padx=22, pady=(0, 6))

    history = list(prefs.get("ip_history") or [])
    initial_raw = str(prefs.get("last_ip") or (history[0] if history else ""))
    init_host, init_inline_port = config._split_host_and_port(initial_raw)
    ip_var = tk.StringVar(value=initial_raw)

    style = ttk.Style(dlg)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure(
        "Catty.TCombobox",
        fieldbackground="#1a253b",
        background="#23304c",
        foreground="#f1f5f9",
        arrowcolor="#f1f5f9",
        bordercolor="#334155",
    )
    combo = ttk.Combobox(row, textvariable=ip_var, values=history, font=("Consolas", 11), style="Catty.TCombobox")
    combo.pack(side="left", fill="x", expand=True, ipady=4)

    def _do_paste(_evt=None):
        try:
            clip = dlg.clipboard_get().strip()
        except Exception:
            clip = ""
        if clip:
            ip_var.set(clip)
            combo.icursor(tk.END)
            combo.selection_clear()
        return "break"

    def _on_ctrl_key(evt):
        ks = (getattr(evt, "keysym", "") or "").lower()
        kc = getattr(evt, "keycode", 0)
        if kc == 86 or ks in ("v", "cyrillic_em"):
            return _do_paste()
        if kc == 67 or ks in ("c", "cyrillic_es"):
            try:
                val = combo.get().strip()
                if val:
                    dlg.clipboard_clear()
                    dlg.clipboard_append(val)
            except Exception:
                pass
            return "break"
        return None

    combo.bind("<Control-KeyPress>", _on_ctrl_key)
    combo.bind("<Shift-Insert>", _do_paste)

    tk.Button(
        row,
        text="📋 Вставить",
        command=_do_paste,
        font=("Segoe UI", 9, "bold"),
        bg="#1e293b",
        fg="#e2e8f0",
        activebackground="#334155",
        activeforeground="#ffffff",
        relief="flat",
        padx=10,
        pady=5,
        cursor="hand2",
    ).pack(side="left", padx=(8, 0))

    status_row = tk.Frame(dlg, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)
    status_row.pack(fill="x", padx=22, pady=(2, 6))
    status_dot = tk.Label(status_row, text="●", font=("Segoe UI", 11), bg="#131c2e", fg="#64748b")
    status_dot.pack(side="left", padx=(10, 4), pady=5)
    status_lbl = tk.Label(
        status_row,
        text="Введите IP друга для проверки статуса",
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#94a3b8",
        anchor="w",
    )
    status_lbl.pack(side="left", fill="x", expand=True, pady=5)

    last_probe_state: dict[str, Any] = {"status": "idle", "port": config.DEFAULT_HTTPS_PORT, "host": init_host}

    def _on_antivirus_help():
        h = last_probe_state.get("host") or config._split_host_and_port(ip_var.get())[0]
        p = int(last_probe_state.get("port") or config.DEFAULT_HTTPS_PORT)
        if messagebox.askyesno(
            "Помощь при сбросе соединения (SSL / Антивирус)",
            f"Порт {p} на {h} открыт, но антивирус (например, Касперский) или браузер сбрасывает HTTPS.\n\n"
            "1. Установить сертификат Хоста в доверенные Windows прямо сейчас?\n"
            f"2. Если не поможет — в Касперском добавьте {h} в «Доверенные адреса» (Проверка защищённых соединений) и отметьте сеть Radmin VPN как «Доверенная».",
            parent=dlg,
        ):
            ok_cert, msg_cert = _install_host_cert_windows(h, p)
            messagebox.showinfo("Сертификат Catty", msg_cert, parent=dlg)
            _schedule_probe(delay_ms=50)

    av_help_btn = tk.Button(
        status_row,
        text="🛡️ Фикс SSL",
        command=_on_antivirus_help,
        font=("Segoe UI", 8, "bold"),
        bg="#78350f",
        fg="#fde68a",
        activebackground="#92400e",
        activeforeground="#ffffff",
        relief="flat",
        padx=7,
        pady=2,
        cursor="hand2",
    )

    refresh_btn = tk.Button(
        status_row,
        text="🔄",
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#94a3b8",
        activebackground="#1e293b",
        activeforeground="#ffffff",
        relief="flat",
        padx=6,
        pady=2,
        cursor="hand2",
    )
    refresh_btn.pack(side="right", padx=(2, 6))

    use_manual_port_var = tk.BooleanVar(value=bool(saved_client_port or init_inline_port))
    manual_port_var = tk.StringVar(value=str(init_inline_port or saved_client_port or config.DEFAULT_HTTPS_PORT))
    save_port_var = tk.BooleanVar(value=bool(prefs.get("client_port_saved")))

    port_wrap = tk.Frame(dlg, bg="#0b1120")
    port_inner = tk.Frame(port_wrap, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)

    def _toggle_port_box():
        if use_manual_port_var.get():
            port_inner.pack(fill="x", pady=(4, 2))
        else:
            port_inner.pack_forget()
        _schedule_probe(delay_ms=120)

    tk.Checkbutton(
        port_wrap,
        text="Задать порт вручную (Бета) — по умолчанию 8001 или автопоиск",
        variable=use_manual_port_var,
        command=_toggle_port_box,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#cbd5e1",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
        anchor="w",
    ).pack(fill="x")

    tk.Label(port_inner, text="Порт:", font=("Segoe UI", 9), bg="#131c2e", fg="#cbd5e1").pack(side="left", padx=(10, 4), pady=6)
    port_entry = tk.Entry(
        port_inner,
        textvariable=manual_port_var,
        width=8,
        font=("Consolas", 10),
        bg="#1a253b",
        fg="#f1f5f9",
        insertbackground="#f1f5f9",
        relief="flat",
    )
    port_entry.pack(side="left", padx=(0, 10), pady=6, ipady=2)
    tk.Checkbutton(
        port_inner,
        text="Сохранить как постоянный",
        variable=save_port_var,
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#cbd5e1",
        activebackground="#131c2e",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(side="left", pady=6)
    port_wrap.pack(fill="x", padx=20, pady=(2, 4))
    if use_manual_port_var.get():
        port_inner.pack(fill="x", pady=(4, 2))

    err_lbl = tk.Label(dlg, text="", font=("Segoe UI", 9), bg="#0b1120", fg="#f87171", anchor="w")
    err_lbl.pack(fill="x", padx=22, pady=(0, 2))

    rem_var = tk.BooleanVar(value=bool(default_remember))
    tk.Checkbutton(
        dlg,
        text="Запоминать этот IP и подключаться сразу при запуске",
        variable=rem_var,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#cbd5e1",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
        anchor="w",
    ).pack(fill="x", padx=20, pady=(2, 8))

    probe_seq = {"id": 0, "after_id": None}

    def _resolve_current_inputs() -> tuple[str, int | None]:
        raw_val = ip_var.get().strip()
        host_val, inline_p = config._split_host_and_port(raw_val)
        m_port = None
        if use_manual_port_var.get():
            try:
                cand_p = int((manual_port_var.get() or "").strip())
                if config._is_valid_port_num(cand_p):
                    m_port = cand_p
            except ValueError:
                m_port = None
        elif inline_p:
            m_port = inline_p
        return host_val, m_port

    def _run_probe_now():
        probe_seq["after_id"] = None
        if not dlg.winfo_exists():
            return
        host_val, m_port = _resolve_current_inputs()
        if not config._is_valid_host_target(host_val):
            av_help_btn.pack_forget()
            status_dot.config(fg="#64748b")
            status_lbl.config(text="Введите корректный IP (например, 26.x.x.x)", fg="#94a3b8")
            return
        probe_seq["id"] += 1
        cur_id = probe_seq["id"]
        av_help_btn.pack_forget()
        status_dot.config(fg="#60a5fa")
        status_lbl.config(text=f"Проверка {host_val}...", fg="#93c5fd")

        def _bg():
            res = _probe_host_target(host_val, manual_port=m_port, saved_port=saved_client_port)
            def _apply():
                if not dlg.winfo_exists() or probe_seq["id"] != cur_id:
                    return
                st = res.get("status")
                p = res.get("port") or config.DEFAULT_HTTPS_PORT
                last_probe_state.update({"status": st, "port": p, "host": host_val})
                if st == "online":
                    av_help_btn.pack_forget()
                    status_dot.config(fg="#22c55e")
                    tag = "авто" if res.get("source") in ("beacon", "auto") and not m_port else "ручной"
                    status_lbl.config(text=f"В сети · порт {p} ({tag})", fg="#4ade80")
                elif st == "ssl_blocked":
                    status_dot.config(fg="#f59e0b")
                    status_lbl.config(text=f"Порт {p} открыт, но SSL/антивирус рвёт связь", fg="#fbbf24")
                    av_help_btn.pack(side="right", padx=(4, 2))
                else:
                    av_help_btn.pack_forget()
                    status_dot.config(fg="#ef4444")
                    status_lbl.config(text="Не в сети (Catty у Хоста не запущен или нет Radmin VPN)", fg="#f87171")
            try:
                dlg.after(0, _apply)
            except Exception:
                pass

        threading.Thread(target=_bg, daemon=True).start()

    def _schedule_probe(delay_ms: int = 350):
        if probe_seq["after_id"] is not None:
            try:
                dlg.after_cancel(probe_seq["after_id"])
            except Exception:
                pass
            probe_seq["after_id"] = None
        try:
            probe_seq["after_id"] = dlg.after(delay_ms, _run_probe_now)
        except Exception:
            pass

    refresh_btn.config(command=lambda: _schedule_probe(delay_ms=10))
    ip_var.trace_add("write", lambda *_a: _schedule_probe(delay_ms=360))
    manual_port_var.trace_add("write", lambda *_a: _schedule_probe(delay_ms=360))
    combo.bind("<<ComboboxSelected>>", lambda _e: _schedule_probe(delay_ms=40))

    btns = tk.Frame(dlg, bg="#0b1120")
    btns.pack(side="bottom", fill="x", padx=22, pady=(0, 14))

    def _submit(_evt=None):
        host_val, inline_p = config._split_host_and_port(ip_var.get().strip())
        if not config._is_valid_host_target(host_val):
            err_lbl.config(text="Введите корректный IP (например, 26.x.x.x или локальный адрес)")
            return
        chosen_manual_port: int | None = None
        if use_manual_port_var.get():
            raw_p = (manual_port_var.get() or "").strip()
            if not config._is_valid_port_num(raw_p):
                err_lbl.config(text="Порт должен быть от 1024 до 65535 (кроме 8000 и 8002)")
                return
            chosen_manual_port = int(raw_p)
        elif inline_p:
            chosen_manual_port = inline_p

        result["ip"] = host_val
        result["remember"] = bool(rem_var.get())
        result["manual_port"] = chosen_manual_port
        result["save_port"] = bool(use_manual_port_var.get() and save_port_var.get())
        dlg.destroy()

    def _cancel(_evt=None):
        result["ip"] = None
        dlg.destroy()

    combo.bind("<Return>", _submit)
    port_entry.bind("<Return>", _submit)
    dlg.bind("<Escape>", _cancel)

    tk.Button(
        btns,
        text="Отмена",
        command=_cancel,
        font=("Segoe UI", 10, "bold"),
        bg="#1e293b",
        fg="#e2e8f0",
        activebackground="#334155",
        activeforeground="#ffffff",
        relief="flat",
        padx=16,
        pady=7,
        cursor="hand2",
    ).pack(side="left")

    tk.Button(
        btns,
        text="Подключиться →",
        command=_submit,
        font=("Segoe UI", 10, "bold"),
        bg="#2563eb",
        fg="#ffffff",
        activebackground="#1d4ed8",
        activeforeground="#ffffff",
        relief="flat",
        padx=18,
        pady=7,
        cursor="hand2",
    ).pack(side="right")

    if config._is_valid_host_target(init_host):
        _schedule_probe(delay_ms=80)
    combo.focus_set()
    combo.selection_range(0, tk.END)
    dlg.wait_window()
    return result["ip"], result["remember"], result["manual_port"], result["save_port"]


def start_client(root, remember_choice: bool = False, preset_ip: str = "", auto_launched: bool = False) -> bool:
    prefs = config._load_launcher_prefs()
    saved_port = prefs.get("client_port") if prefs.get("client_port_saved") else None
    if preset_ip:
        ip, inline_port = config._split_host_and_port(preset_ip.strip())
        remember_final = remember_choice
        manual_port = inline_port or saved_port
        save_port = bool(prefs.get("client_port_saved"))
    else:
        ip, remember_final, manual_port, save_port = _ask_client_ip_dialog(root, prefs, default_remember=remember_choice)
        if not ip:
            return False

    if not config._is_valid_host_target(ip):
        messagebox.showwarning("Catty", "Введите корректный IP (например, 26.x.x.x) или адрес сервера.")
        return False

    probe = _probe_host_target(ip, manual_port=manual_port, saved_port=saved_port)
    target_port = int(manual_port or probe.get("port") or config.DEFAULT_HTTPS_PORT)
    origin = f"https://{ip}:{target_port}"

    if auto_launched and probe.get("status") == "offline":
        prefs["remember_mode"] = ""
        config._save_launcher_prefs(prefs)
        _native_alert(
            "info",
            "Хост не в сети",
            f"Не удалось подключиться к {ip}:{target_port}.\nОткрываем экран выбора режима.",
        )
        return False

    pinned_sha256, spki_b64 = _verify_host_cert_tofu(ip, target_port)
    if pinned_sha256 == "REJECTED":
        prefs["remember_mode"] = ""
        config._save_launcher_prefs(prefs)
        return False

    _remember_client_ip(ip, remember_final, manual_port=manual_port, save_port=save_port)

    if _try_self_update_from_host(origin, pinned_sha256=pinned_sha256):
        if root is not None:
            try:
                root.destroy()
            except Exception:
                pass
        sys.exit(0)
        return True

    if root is not None:
        try:
            root.destroy()
        except Exception:
            pass

    agent_port, agent_token = remote_desktop.start_client_local_agent(origin, db.APP_DATA)
    agent_hash = f"#catty_agent={agent_port}:{urllib.parse.quote(agent_token, safe='')}"
    url = f"{origin}/?client_v={config.APP_VERSION}{agent_hash}"
    paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        r"C:\Program Files\Yandex\YandexBrowser\Application\browser.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    browser = next((p for p in paths if os.path.exists(p)), None)
    if browser:
        args = [
            browser,
            f"--app={url}",
        ]
        if spki_b64:
            args.append(f"--ignore-certificate-errors-spki-list={spki_b64}")
        else:
            log.warning("SPKI-отпечаток сертификата Хоста %s пуст — используется fallback --ignore-certificate-errors", origin)
            args.append("--ignore-certificate-errors")
        args.extend([
            f"--unsafely-treat-insecure-origin-as-secure={origin}",
            "--autoplay-policy=no-user-gesture-required",
            "--use-fake-ui-for-media-stream",
            "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--disable-popup-blocking",
        ])
        proc = subprocess.Popen(args)
        win_audio.configure_process_context(is_host=False, browser_pid=proc.pid, browser_exe=browser)
    else:
        win_audio.configure_process_context(is_host=False)
        webbrowser.open(url)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        win_audio.stop_call_ducking()
        remote_desktop.release_all_inputs()
    finally:
        win_audio.stop_call_ducking()
    sys.exit(0)
    return True


def _sync_install_metadata(install_dir: str, ver: str, build_str: str, target_exe: str):
    try:
        meta_path = os.path.join(install_dir, "install_meta.json")
        with open(meta_path, "w", encoding="utf-8") as mf:
            json.dump(
                {
                    "app": "Catty Messenger",
                    "publisher": "Simbi4ot",
                    "version": ver,
                    "build": build_str,
                    "installed_at": int(time.time()),
                },
                mf,
                ensure_ascii=False,
                indent=2,
            )
        info_path = os.path.join(db.APP_DATA, "install_info.json")
        with open(info_path, "w", encoding="utf-8") as inf:
            json.dump(
                {
                    "install_dir": install_dir,
                    "version": ver,
                    "build": build_str,
                    "publisher": "Simbi4ot",
                },
                inf,
                ensure_ascii=False,
                indent=2,
            )
        if os.name == "nt":
            import winreg
            reg_key = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CattyMessenger"
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, reg_key) as key:
                winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, "Catty Messenger")
                winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, ver)
                winreg.SetValueEx(key, "Publisher", 0, winreg.REG_SZ, "Simbi4ot")
                winreg.SetValueEx(key, "InstallLocation", 0, winreg.REG_SZ, install_dir)
                winreg.SetValueEx(key, "DisplayIcon", 0, winreg.REG_SZ, f"{target_exe},0")
                winreg.SetValueEx(key, "UninstallString", 0, winreg.REG_SZ, f'"{target_exe}" --uninstall "{install_dir}"')
    except Exception as exc:
        log.warning("Не удалось синхронизировать метаданные установки: %s", exc)


def _run_installed_uninstaller(explicit_dir: str = ""):
    cur_exe = getattr(sys, "executable", "") or os.path.abspath(__file__)
    target_dir = os.path.normpath(explicit_dir.strip()) if explicit_dir.strip() else os.path.dirname(os.path.abspath(cur_exe))
    u_root = tk.Tk()
    u_root.title("Удаление Catty Messenger от Simbi4ot")
    u_root.geometry("500x330")
    u_root.resizable(False, False)
    u_root.configure(bg="#0b1120")
    try:
        ico = config.resource_path("icon.ico")
        if os.path.isfile(ico):
            u_root.iconbitmap(ico)
    except Exception:
        pass

    tk.Label(
        u_root,
        text="Удаление Catty Messenger",
        font=("Segoe UI", 16, "bold"),
        bg="#0b1120",
        fg="#f1f5f9",
    ).pack(pady=(18, 4))
    tk.Label(
        u_root,
        text="Разработчик: Simbi4ot",
        font=("Segoe UI", 10),
        bg="#0b1120",
        fg="#94a3b8",
    ).pack(pady=(0, 14))

    card = tk.Frame(u_root, bg="#1a253b", highlightbackground="#2a3a58", highlightthickness=1)
    card.pack(fill="x", padx=24, pady=4)
    tk.Label(card, text="Папка программы для удаления:", font=("Segoe UI", 9, "bold"), bg="#1a253b", fg="#94a3b8", anchor="w").pack(fill="x", padx=14, pady=(12, 2))
    tk.Label(card, text=target_dir, font=("Consolas", 9), bg="#1a253b", fg="#e2e8f0", anchor="w", wraplength=400).pack(fill="x", padx=14, pady=(0, 12))

    del_data_var = tk.BooleanVar(value=False)
    tk.Checkbutton(
        u_root,
        text="Удалить также переписки, ключи E2EE и настройки (LocalAppData)",
        variable=del_data_var,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#cbd5e1",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(anchor="w", padx=24, pady=(12, 16))

    btn_row = tk.Frame(u_root, bg="#0b1120")
    btn_row.pack(side="bottom", fill="x", padx=24, pady=(0, 18))

    def _do_uninstall():
        del_data = bool(del_data_var.get())
        if del_data and not messagebox.askyesno(
            "Подтверждение",
            "Вы уверены, что хотите безвозвратно удалить также базу переписок и ключи шифрования?",
            parent=u_root,
        ):
            return
        try:
            desk = os.path.join(os.path.expanduser("~"), "Desktop", "Catty Messenger.lnk")
            if os.path.isfile(desk):
                os.remove(desk)
            sm_dir = os.path.join(
                os.environ.get("APPDATA") or os.path.expanduser(r"~\AppData\Roaming"),
                "Microsoft", "Windows", "Start Menu", "Programs", "Catty Messenger",
            )
            if os.path.isdir(sm_dir):
                shutil.rmtree(sm_dir, ignore_errors=True)
            if os.name == "nt":
                import winreg
                try:
                    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CattyMessenger")
                except OSError:
                    pass
            info_path = os.path.join(db.APP_DATA, "install_info.json")
            if not del_data and os.path.isfile(info_path):
                os.remove(info_path)
        except Exception as exc:
            log.warning("Ошибка при удалении ярлыков/реестра: %s", exc)

        if os.name == "nt":
            pid = os.getpid()
            win_kw = config._win_subprocess_kwargs()
            try:
                subprocess.run(
                    ["taskkill", "/F", "/IM", "Catty.exe", "/FI", f"PID ne {pid}"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    **win_kw,
                )
            except Exception:
                pass
            bat_path = os.path.join(tempfile.gettempdir(), f"catty_uninstall_{pid}.bat")
            norm_target = os.path.normpath(target_dir)
            norm_data = os.path.normpath(db.APP_DATA)
            rm_data = f'if exist "{norm_data}" rmdir /S /Q "{norm_data}" >nul 2>&1\r\n' if del_data else ""
            bat_content = (
                "@echo off\r\n"
                "chcp 65001 >nul\r\n"
                ":waitloop\r\n"
                f'tasklist /FI "PID eq {pid}" /FO CSV /NH 2>nul | findstr /R /C:",\\"{pid}\\"," >nul\r\n'
                "if not errorlevel 1 (\r\n"
                "  timeout /t 1 /nobreak >nul\r\n"
                "  goto waitloop\r\n"
                ")\r\n"
                f'taskkill /F /IM Catty.exe /FI "PID ne {pid}" >nul 2>&1\r\n'
                "timeout /t 1 /nobreak >nul\r\n"
                f'if exist "{norm_target}" rmdir /S /Q "{norm_target}" >nul 2>&1\r\n'
                f"{rm_data}"
                'del /F /Q "%~f0"\r\n'
            )
            with open(bat_path, "w", encoding="utf-8") as bf:
                bf.write(bat_content)
            subprocess.Popen(["cmd.exe", "/c", bat_path], close_fds=True, **win_kw)

        messagebox.showinfo("Удаление завершено", "Catty Messenger от Simbi4ot успешно удалён.", parent=u_root)
        u_root.destroy()

    tk.Button(btn_row, text="Отмена", command=u_root.destroy, font=("Segoe UI", 10, "bold"), bg="#1e293b", fg="#e2e8f0", relief="flat", padx=18, pady=8, cursor="hand2").pack(side="left")
    tk.Button(btn_row, text="🗑️ Удалить программу", command=_do_uninstall, font=("Segoe UI", 10, "bold"), bg="#dc2626", fg="#ffffff", relief="flat", padx=18, pady=8, cursor="hand2").pack(side="right")
    u_root.update_idletasks()
    u_root.geometry(f"{max(500, u_root.winfo_reqwidth())}x{max(330, u_root.winfo_reqheight() + 8)}")
    u_root.mainloop()


def _is_shift_held_windows() -> bool:
    if os.name != "nt":
        return False
    try:
        import ctypes
        return bool(ctypes.windll.user32.GetAsyncKeyState(0x10) & 0x8000)
    except Exception:
        return False


def _probe_server_online(host: str, port: int, timeout: float = 1.2) -> bool:
    try:
        with socket.create_connection((host, int(port)), timeout=timeout):
            return True
    except OSError:
        return False


def run_headless_server(argv: list[str] | None = None):
    """Запуск Catty Messenger в режиме выделенного VPS-сервера (--server, Beta)."""
    import argparse

    parser = argparse.ArgumentParser(prog="catty --server", add_help=True)
    parser.add_argument("--server", action="store_true", help="Headless VPS server mode")
    parser.add_argument("--host", default=os.environ.get("CATTY_HOST", "0.0.0.0"), help="Bind host (default 0.0.0.0)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("CATTY_PORT", str(config.DEFAULT_HTTPS_PORT))), help="HTTPS port (default 8001)")
    args, _ = parser.parse_known_args(argv if argv is not None else sys.argv[1:])

    https_port = args.port if config._is_valid_port_num(args.port) else config.DEFAULT_HTTPS_PORT
    config.runtime_state["https_port"] = https_port
    config.runtime_state["http_port"] = 0

    ok = security.generate_ssl_certs()
    cert_path = os.path.join(db.APP_DATA, "cert.pem")
    fullchain_path = os.path.join(db.APP_DATA, "fullchain.pem")
    ssl_cert_path = fullchain_path if os.path.isfile(fullchain_path) else cert_path
    key_path = os.path.join(db.APP_DATA, "key.pem")
    if not ok or not (os.path.exists(ssl_cert_path) and os.path.exists(key_path)):
        print("[Catty VPS] ERROR: не удалось создать SSL-сертификаты.", flush=True)
        sys.exit(1)

    import main as main_mod
    net_info = config.get_network_candidates()
    print(f"========================================================", flush=True)
    print(f" Catty Messenger v{config.APP_VERSION} — Headless VPS Server (Beta)", flush=True)
    print(f" Listen: https://{args.host}:{https_port}", flush=True)
    if net_info.get("radmin"):
        print(f" Radmin VPN IP: {net_info['radmin']}:{https_port}", flush=True)
    if net_info.get("lan"):
        print(f" LAN IP:        {net_info['lan']}:{https_port}", flush=True)
    print(f" Data dir:      {db.APP_DATA}", flush=True)
    print(f"========================================================", flush=True)

    uvicorn.run(
        main_mod.app,
        host=args.host,
        port=https_port,
        ssl_keyfile=key_path,
        ssl_certfile=ssl_cert_path,
        log_level="info",
        ws_max_size=16 * 1024 * 1024,
    )


def _open_saved_servers_dialog(root, remember_choice: bool = False):
    win = tk.Toplevel(root)
    win.title("🖥️ Мои серверы (VPS / Radmin)")
    win.configure(bg="#0b1120")
    win.geometry("460x440")
    win.resizable(False, False)
    win.transient(root)
    win.grab_set()

    tk.Label(win, text="🖥️ Мои серверы", font=("Segoe UI", 14, "bold"), bg="#0b1120", fg="#f1f5f9").pack(pady=(12, 2))
    tk.Label(
        win,
        text="Сохраняйте свой VPS (Beta) или ПК друга (Radmin VPN) для входа в 1 клик.",
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#94a3b8",
    ).pack(pady=(0, 8))

    form = tk.Frame(win, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)
    form.pack(fill="x", padx=18, pady=(0, 8))

    name_var = tk.StringVar()
    host_var = tk.StringVar()
    port_var = tk.StringVar(value=str(config.DEFAULT_HTTPS_PORT))

    r1 = tk.Frame(form, bg="#131c2e")
    r1.pack(fill="x", padx=10, pady=(8, 4))
    tk.Label(r1, text="Имя:", width=6, anchor="w", font=("Segoe UI", 9), bg="#131c2e", fg="#cbd5e1").pack(side="left")
    tk.Entry(r1, textvariable=name_var, font=("Segoe UI", 9), bg="#1a253b", fg="#f1f5f9", insertbackground="#f1f5f9", relief="flat").pack(side="left", fill="x", expand=True, ipady=3)

    r2 = tk.Frame(form, bg="#131c2e")
    r2.pack(fill="x", padx=10, pady=(0, 8))
    tk.Label(r2, text="Адрес:", width=6, anchor="w", font=("Segoe UI", 9), bg="#131c2e", fg="#cbd5e1").pack(side="left")
    tk.Entry(r2, textvariable=host_var, font=("Consolas", 9), bg="#1a253b", fg="#f1f5f9", insertbackground="#f1f5f9", relief="flat").pack(side="left", fill="x", expand=True, ipady=3)
    tk.Label(r2, text="Порт:", font=("Segoe UI", 9), bg="#131c2e", fg="#cbd5e1").pack(side="left", padx=(8, 3))
    tk.Entry(r2, textvariable=port_var, width=6, font=("Consolas", 9), bg="#1a253b", fg="#f1f5f9", insertbackground="#f1f5f9", relief="flat").pack(side="left", ipady=3)

    list_frame = tk.Frame(win, bg="#0b1120")
    list_frame.pack(fill="both", expand=True, padx=18, pady=(2, 8))

    status_labels: dict[int, tk.Label] = {}

    def _refresh_list():
        for w in list_frame.winfo_children():
            w.destroy()
        status_labels.clear()
        prefs = config._load_launcher_prefs()
        servers = prefs.get("saved_servers") or []
        if not servers:
            tk.Label(list_frame, text="Пока пусто — добавьте первый сервер выше.", font=("Segoe UI", 9), bg="#0b1120", fg="#64748b").pack(pady=18)
            return
        for idx, srv in enumerate(servers):
            row = tk.Frame(list_frame, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)
            row.pack(fill="x", pady=3)
            st_lbl = tk.Label(row, text="🟡", font=("Segoe UI", 10), bg="#131c2e", fg="#facc15")
            st_lbl.pack(side="left", padx=(8, 4), pady=6)
            status_labels[idx] = st_lbl
            tk.Label(
                row,
                text=f"{srv['name']}  ({srv['host']}:{srv['port']})",
                font=("Segoe UI", 9, "bold"),
                bg="#131c2e",
                fg="#f1f5f9",
                anchor="w",
            ).pack(side="left", fill="x", expand=True, padx=4)

            def _connect_srv(s=srv):
                try:
                    win.destroy()
                except Exception:
                    pass
                start_client(root, remember_choice=remember_choice, preset_ip=f"{s['host']}:{s['port']}")

            def _del_srv(i=idx):
                p = config._load_launcher_prefs()
                cur = list(p.get("saved_servers") or [])
                if 0 <= i < len(cur):
                    cur.pop(i)
                    p["saved_servers"] = cur
                    config._save_launcher_prefs(p)
                _refresh_list()

            tk.Button(row, text="Войти", command=_connect_srv, bg="#2563eb", fg="white", font=("Segoe UI", 8, "bold"), relief="flat", padx=8, pady=3, cursor="hand2").pack(side="right", padx=(2, 6), pady=4)
            tk.Button(row, text="✕", command=_del_srv, bg="#1a253b", fg="#f87171", font=("Segoe UI", 8, "bold"), relief="flat", padx=6, pady=3, cursor="hand2").pack(side="right", padx=2, pady=4)

        def _probe_worker(snapshot):
            for i, s in enumerate(snapshot):
                online = _probe_server_online(s["host"], s["port"])
                def _apply(idx_i=i, is_on=online):
                    lbl = status_labels.get(idx_i)
                    if lbl is not None and lbl.winfo_exists():
                        lbl.config(text="🟢" if is_on else "🔴", fg="#22c55e" if is_on else "#ef4444")
                try:
                    win.after(0, _apply)
                except Exception:
                    break

        threading.Thread(target=_probe_worker, args=(list(servers),), daemon=True).start()

    def _add_server():
        raw_h = (host_var.get() or "").strip()
        h, parsed_p = config._split_host_and_port(raw_h)
        if not config._is_valid_host_target(h):
            messagebox.showwarning("Адрес сервера", "Введите корректный IP или домен.", parent=win)
            return
        raw_p = (port_var.get() or "").strip()
        p_val = int(raw_p) if config._is_valid_port_num(raw_p) else (parsed_p or config.DEFAULT_HTTPS_PORT)
        nm = (name_var.get() or "").strip()[:36] or h
        prefs = config._load_launcher_prefs()
        servers = list(prefs.get("saved_servers") or [])
        servers.insert(0, {"name": nm, "host": h, "port": p_val})
        prefs["saved_servers"] = servers[:20]
        config._save_launcher_prefs(prefs)
        name_var.set("")
        host_var.set("")
        port_var.set(str(config.DEFAULT_HTTPS_PORT))
        _refresh_list()

    tk.Button(form, text="➕ Добавить сервер", command=_add_server, bg="#16a34a", fg="white", font=("Segoe UI", 9, "bold"), relief="flat", pady=4, cursor="hand2").pack(fill="x", padx=10, pady=(0, 8))
    _refresh_list()


def run_launcher():
    if sys.platform.startswith("win"):
        import warnings
        warnings.filterwarnings("ignore", category=DeprecationWarning)
        policy_cls = getattr(asyncio, "WindowsSelectorEventLoopPolicy", None)
        if policy_cls is not None:
            asyncio.set_event_loop_policy(policy_cls())

    if "--server" in sys.argv[1:]:
        run_headless_server(sys.argv[1:])
        sys.exit(0)

    if len(sys.argv) >= 2 and sys.argv[1] == "--uninstall":
        _run_installed_uninstaller(sys.argv[2] if len(sys.argv) >= 3 else "")
        sys.exit(0)

    if tk is None:
        print("GUI (tkinter) недоступен в этой среде. Для VPS-сервера запустите: python main.py --server", flush=True)
        sys.exit(1)

    force_choose_mode = "--choose-mode" in sys.argv[1:] or _is_shift_held_windows()
    l_prefs = config._load_launcher_prefs()
    if force_choose_mode and l_prefs.get("remember_mode"):
        l_prefs["remember_mode"] = ""
        config._save_launcher_prefs(l_prefs)

    if not force_choose_mode and l_prefs.get("remember_mode") == "host":
        _warmup_webview_async()
        start_host(None, auto_launched=True)
        sys.exit(0)

    if not force_choose_mode and l_prefs.get("remember_mode") == "client" and l_prefs.get("last_ip"):
        ok_client = start_client(
            None,
            remember_choice=True,
            preset_ip=l_prefs["last_ip"],
            auto_launched=True,
        )
        if ok_client:
            sys.exit(0)

    _warmup_webview_async()

    root = tk.Tk()
    root.withdraw()
    root.title(f"Catty Messenger v{config.APP_VERSION} (Pre-release)")
    root.configure(bg="#0b1120")

    try:
        icon_path = config.resource_path("icon.ico")
        root.iconbitmap(icon_path)
    except Exception as exc:
        log.warning("Иконка окна не загружена: %s", exc)

    root.resizable(False, False)

    tk.Label(root, text="🐱 Catty Messenger", font=("Segoe UI", 18, "bold"), bg="#0b1120", fg="#f1f5f9").pack(pady=(18, 2))
    tk.Label(root, text=f"Версия v{config.APP_VERSION} Beta ({config.APP_BUILD}) · от Simbi4ot", font=("Segoe UI", 9), bg="#0b1120", fg="#94a3b8").pack(pady=(0, 12))

    net_info = config.get_network_candidates()
    net_lines = []
    if net_info.get("radmin"):
        net_lines.append(f"🟢 Radmin VPN: {net_info['radmin']}")
    else:
        net_lines.append("⚠️ Radmin VPN (26.x.x.x) не найден")

    card = tk.Frame(root, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)
    card.pack(fill="x", padx=28, pady=(0, 14))
    tk.Label(
        card,
        text="По умолчанию используется Radmin VPN (26.x.x.x).\nТакже поддерживается выделенный VPS-сервер (--server, Beta).\n" + "\n".join(net_lines),
        justify="center",
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#cbd5e1",
    ).pack(padx=14, pady=11)

    remember_var = tk.BooleanVar(value=False)
    host_custom_port_var = tk.BooleanVar(value=bool(l_prefs.get("host_port_saved")))
    host_port_var = tk.StringVar(value=str(l_prefs.get("host_port") or config.DEFAULT_HTTPS_PORT))
    host_save_port_var = tk.BooleanVar(value=bool(l_prefs.get("host_port_saved")))

    def _on_host_click():
        prefs = config._load_launcher_prefs()
        chosen_port = config.DEFAULT_HTTPS_PORT
        if host_custom_port_var.get():
            raw_hp = (host_port_var.get() or "").strip()
            if not config._is_valid_port_num(raw_hp):
                messagebox.showwarning(
                    "Порт Хоста",
                    "Укажите порт от 1024 до 65535 (кроме служебных 8000 и 8002).",
                    parent=root,
                )
                return
            chosen_port = int(raw_hp)
            if host_save_port_var.get():
                prefs["host_port"] = chosen_port
                prefs["host_port_saved"] = True
            else:
                prefs["host_port"] = config.DEFAULT_HTTPS_PORT
                prefs["host_port_saved"] = False
        else:
            prefs["host_port"] = config.DEFAULT_HTTPS_PORT
            prefs["host_port_saved"] = False
        prefs["remember_mode"] = "host" if remember_var.get() else ""
        config._save_launcher_prefs(prefs)
        start_host(root, auto_launched=False, host_port=chosen_port)

    def _on_client_click():
        start_client(root, remember_choice=bool(remember_var.get()))

    def _on_servers_click():
        _open_saved_servers_dialog(root, remember_choice=bool(remember_var.get()))

    btn_box = tk.Frame(root, bg="#0b1120")
    btn_box.pack(fill="x", padx=28)

    host_btn = tk.Button(
        btn_box,
        text="🟢 Создать чат (Я Хост)",
        command=_on_host_click,
        bg="#16a34a",
        fg="white",
        activebackground="#15803d",
        activeforeground="white",
        font=("Segoe UI", 11, "bold"),
        relief="flat",
        pady=10,
        cursor="hand2",
    )
    host_btn.pack(fill="x", pady=(0, 4))

    host_port_panel = tk.Frame(btn_box, bg="#131c2e", highlightbackground="#23304c", highlightthickness=1)

    def _fit_launcher_window():
        root.update_idletasks()
        w = 468
        h = max(448, root.winfo_reqheight() + 6)
        try:
            sw = root.winfo_screenwidth()
            sh = root.winfo_screenheight()
            x = max(0, (sw - w) // 2)
            y = max(0, (sh - h) // 2 - 20)
            root.geometry(f"{w}x{h}+{x}+{y}")
        except Exception:
            root.geometry(f"{w}x{h}")

    def _toggle_host_port_ui():
        if host_custom_port_var.get():
            host_port_panel.pack(fill="x", pady=(2, 8), before=client_btn)
        else:
            host_port_panel.pack_forget()
        _fit_launcher_window()

    tk.Checkbutton(
        btn_box,
        text="Ручной порт Хоста (Бета) — по умолчанию 8001",
        variable=host_custom_port_var,
        command=_toggle_host_port_ui,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#94a3b8",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(pady=(2, 4))

    tk.Label(host_port_panel, text="Порт:", font=("Segoe UI", 9), bg="#131c2e", fg="#cbd5e1").pack(side="left", padx=(10, 4), pady=6)
    tk.Entry(
        host_port_panel,
        textvariable=host_port_var,
        width=7,
        font=("Consolas", 10),
        bg="#1a253b",
        fg="#f1f5f9",
        insertbackground="#f1f5f9",
        relief="flat",
    ).pack(side="left", padx=(0, 8), pady=6, ipady=2)
    tk.Checkbutton(
        host_port_panel,
        text="Сохранить как постоянный",
        variable=host_save_port_var,
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#cbd5e1",
        activebackground="#131c2e",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(side="left", pady=6)

    client_btn = tk.Button(
        btn_box,
        text="🔵 Подключиться по IP (Я Клиент)",
        command=_on_client_click,
        bg="#2563eb",
        fg="white",
        activebackground="#1d4ed8",
        activeforeground="white",
        font=("Segoe UI", 11, "bold"),
        relief="flat",
        pady=10,
        cursor="hand2",
    )
    client_btn.pack(fill="x", pady=(4, 8))

    servers_btn = tk.Button(
        btn_box,
        text="🖥️ Мои серверы (VPS)",
        command=_on_servers_click,
        bg="#1e293b",
        fg="#f1f5f9",
        highlightbackground="#334155",
        highlightthickness=1,
        activebackground="#334155",
        activeforeground="white",
        font=("Segoe UI", 11, "bold"),
        relief="flat",
        pady=9,
        cursor="hand2",
    )
    servers_btn.pack(fill="x", pady=(0, 6))

    if host_custom_port_var.get():
        host_port_panel.pack(fill="x", pady=(2, 8), before=client_btn)

    tk.Checkbutton(
        root,
        text="Запоминать выбор и сразу открывать при запуске",
        variable=remember_var,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#cbd5e1",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(pady=(10, 3))
    tk.Label(
        root,
        text="Подсказка: зажмите Shift при запуске, чтобы вернуться в это меню",
        font=("Segoe UI", 8),
        bg="#0b1120",
        fg="#64748b",
    ).pack(pady=(0, 16))
    _fit_launcher_window()
    root.deiconify()
    root.mainloop()
