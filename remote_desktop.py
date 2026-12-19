import asyncio
import base64
import ctypes
import hmac
import io
import os
import re
import secrets
import shutil
import socket
import struct
import sys
import threading
import time
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from pydantic import BaseModel

import config
import win_audio

log = config.get_logger("catty.remote")

_IS_WIN = sys.platform.startswith("win")

_CLIPBOARD_LOCK = threading.Lock()
_INPUT_LOCK = threading.Lock()
_READ_TOKENS_LOCK = threading.Lock()
_READ_FILE_TOKENS: dict[str, tuple[str, float]] = {}

_PRESSED_VKS: set[int] = set()
_PRESSED_MOUSE_BTNS: set[int] = set()

MAX_CLIPBOARD_FILE_BYTES = 100 * 1024 * 1024
MAX_CLIPBOARD_TOTAL_BYTES = 120 * 1024 * 1024

# Virtual-Key map for DOM KeyboardEvent.code
_CODE_TO_VK: dict[str, tuple[int, bool]] = {
    "Backspace": (0x08, False),
    "Tab": (0x09, False),
    "Enter": (0x0D, False),
    "NumpadEnter": (0x0D, True),
    "ShiftLeft": (0xA0, False),
    "ShiftRight": (0xA1, True),
    "ControlLeft": (0xA2, False),
    "ControlRight": (0xA3, True),
    "AltLeft": (0xA4, False),
    "AltRight": (0xA5, True),
    "Pause": (0x13, False),
    "CapsLock": (0x14, False),
    "Escape": (0x1B, False),
    "Space": (0x20, False),
    "PageUp": (0x21, True),
    "PageDown": (0x22, True),
    "End": (0x23, True),
    "Home": (0x24, True),
    "ArrowLeft": (0x25, True),
    "ArrowUp": (0x26, True),
    "ArrowRight": (0x27, True),
    "ArrowDown": (0x28, True),
    "PrintScreen": (0x2C, True),
    "Insert": (0x2D, True),
    "Delete": (0x2E, True),
    "MetaLeft": (0x5B, True),
    "MetaRight": (0x5C, True),
    "ContextMenu": (0x5D, True),
    "NumLock": (0x90, True),
    "ScrollLock": (0x91, False),
    "Semicolon": (0xBA, False),
    "Equal": (0xBB, False),
    "Comma": (0xBC, False),
    "Minus": (0xBD, False),
    "Period": (0xBE, False),
    "Slash": (0xBF, False),
    "Backquote": (0xC0, False),
    "BracketLeft": (0xDB, False),
    "Backslash": (0xDC, False),
    "BracketRight": (0xDD, False),
    "Quote": (0xDE, False),
    "NumpadMultiply": (0x6A, False),
    "NumpadAdd": (0x6B, False),
    "NumpadSubtract": (0x6D, False),
    "NumpadDecimal": (0x6E, False),
    "NumpadDivide": (0x6F, True),
}

for _i in range(26):
    _CODE_TO_VK[f"Key{chr(65 + _i)}"] = (0x41 + _i, False)
for _i in range(10):
    _CODE_TO_VK[f"Digit{_i}"] = (0x30 + _i, False)
    _CODE_TO_VK[f"Numpad{_i}"] = (0x60 + _i, False)
for _i in range(1, 13):
    _CODE_TO_VK[f"F{_i}"] = (0x70 + _i - 1, False)

_KEY_FALLBACK_VK: dict[str, tuple[int, bool]] = {
    "Backspace": (0x08, False),
    "Tab": (0x09, False),
    "Enter": (0x0D, False),
    "Shift": (0x10, False),
    "Control": (0x11, False),
    "Alt": (0x12, False),
    "Pause": (0x13, False),
    "CapsLock": (0x14, False),
    "Escape": (0x1B, False),
    " ": (0x20, False),
    "PageUp": (0x21, True),
    "PageDown": (0x22, True),
    "End": (0x23, True),
    "Home": (0x24, True),
    "ArrowLeft": (0x25, True),
    "ArrowUp": (0x26, True),
    "ArrowRight": (0x27, True),
    "ArrowDown": (0x28, True),
    "PrintScreen": (0x2C, True),
    "Insert": (0x2D, True),
    "Delete": (0x2E, True),
    "Meta": (0x5B, True),
}

_MODIFIER_VKS = {0x10, 0x11, 0x12, 0x5B, 0x5C, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5}


if _IS_WIN:
    from ctypes import wintypes

    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _shell32 = ctypes.WinDLL("shell32", use_last_error=True)

    _ULONG_PTR = ctypes.c_size_t

    class _MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", _ULONG_PTR),
        ]

    class _KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", _ULONG_PTR),
        ]

    class _HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", wintypes.DWORD),
            ("wParamL", wintypes.WORD),
            ("wParamH", wintypes.WORD),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", _MOUSEINPUT),
            ("ki", _KEYBDINPUT),
            ("hi", _HARDWAREINPUT),
        ]

    class _INPUT(ctypes.Structure):
        _fields_ = [
            ("type", wintypes.DWORD),
            ("union", _INPUT_UNION),
        ]

    _user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(_INPUT), ctypes.c_int)
    _user32.SendInput.restype = wintypes.UINT
    _user32.MapVirtualKeyW.argtypes = (wintypes.UINT, wintypes.UINT)
    _user32.MapVirtualKeyW.restype = wintypes.UINT
    _user32.GetSystemMetrics.argtypes = (ctypes.c_int,)
    _user32.GetSystemMetrics.restype = ctypes.c_int

    _user32.OpenClipboard.argtypes = (wintypes.HWND,)
    _user32.OpenClipboard.restype = wintypes.BOOL
    _user32.CloseClipboard.argtypes = ()
    _user32.CloseClipboard.restype = wintypes.BOOL
    _user32.EmptyClipboard.argtypes = ()
    _user32.EmptyClipboard.restype = wintypes.BOOL
    _user32.IsClipboardFormatAvailable.argtypes = (wintypes.UINT,)
    _user32.IsClipboardFormatAvailable.restype = wintypes.BOOL
    _user32.GetClipboardData.argtypes = (wintypes.UINT,)
    _user32.GetClipboardData.restype = ctypes.c_void_p
    _user32.SetClipboardData.argtypes = (wintypes.UINT, ctypes.c_void_p)
    _user32.SetClipboardData.restype = ctypes.c_void_p

    _kernel32.GlobalAlloc.argtypes = (wintypes.UINT, ctypes.c_size_t)
    _kernel32.GlobalAlloc.restype = ctypes.c_void_p
    _kernel32.GlobalFree.argtypes = (ctypes.c_void_p,)
    _kernel32.GlobalFree.restype = ctypes.c_void_p
    _kernel32.GlobalLock.argtypes = (ctypes.c_void_p,)
    _kernel32.GlobalLock.restype = ctypes.c_void_p
    _kernel32.GlobalUnlock.argtypes = (ctypes.c_void_p,)
    _kernel32.GlobalUnlock.restype = wintypes.BOOL
    _kernel32.GlobalSize.argtypes = (ctypes.c_void_p,)
    _kernel32.GlobalSize.restype = ctypes.c_size_t

    _shell32.DragQueryFileW.argtypes = (ctypes.c_void_p, wintypes.UINT, wintypes.LPWSTR, wintypes.UINT)
    _shell32.DragQueryFileW.restype = wintypes.UINT

    _INPUT_MOUSE = 0
    _INPUT_KEYBOARD = 1

    _MOUSEEVENTF_MOVE = 0x0001
    _MOUSEEVENTF_LEFTDOWN = 0x0002
    _MOUSEEVENTF_LEFTUP = 0x0004
    _MOUSEEVENTF_RIGHTDOWN = 0x0008
    _MOUSEEVENTF_RIGHTUP = 0x0010
    _MOUSEEVENTF_MIDDLEDOWN = 0x0020
    _MOUSEEVENTF_MIDDLEUP = 0x0040
    _MOUSEEVENTF_XDOWN = 0x0080
    _MOUSEEVENTF_XUP = 0x0100
    _MOUSEEVENTF_WHEEL = 0x0800
    _MOUSEEVENTF_HWHEEL = 0x1000
    _MOUSEEVENTF_ABSOLUTE = 0x8000

    _KEYEVENTF_EXTENDEDKEY = 0x0001
    _KEYEVENTF_KEYUP = 0x0002
    _KEYEVENTF_UNICODE = 0x0004

    _GMEM_MOVEABLE = 0x0002
    _GMEM_ZEROINIT = 0x0040
    _GHND = _GMEM_MOVEABLE | _GMEM_ZEROINIT

    _CF_DIB = 8
    _CF_UNICODETEXT = 13
    _CF_HDROP = 15

    _CATTY_EXTRA_INFO = 0x43415459  # "CATY"

    _WH_KEYBOARD_LL = 13
    _WH_MOUSE_LL = 14
    _WM_MOUSEMOVE = 0x0200
    _WM_QUIT = 0x0012
    _LLMHF_INJECTED = 0x00000001
    _LLMHF_LOWER_IL_INJECTED = 0x00000002
    _LLKHF_INJECTED = 0x00000010
    _LLKHF_LOWER_IL_INJECTED = 0x00000020

    class _MSLLHOOKSTRUCT(ctypes.Structure):
        _fields_ = [
            ("pt", wintypes.POINT),
            ("mouseData", wintypes.DWORD),
            ("flags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", _ULONG_PTR),
        ]

    class _KBDLLHOOKSTRUCT(ctypes.Structure):
        _fields_ = [
            ("vkCode", wintypes.DWORD),
            ("scanCode", wintypes.DWORD),
            ("flags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", _ULONG_PTR),
        ]

    _HOOKPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)

    _user32.SetWindowsHookExW.argtypes = (ctypes.c_int, _HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD)
    _user32.SetWindowsHookExW.restype = ctypes.c_void_p
    _user32.UnhookWindowsHookEx.argtypes = (ctypes.c_void_p,)
    _user32.UnhookWindowsHookEx.restype = wintypes.BOOL
    _user32.CallNextHookEx.argtypes = (ctypes.c_void_p, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
    _user32.CallNextHookEx.restype = ctypes.c_ssize_t
    _user32.GetMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT)
    _user32.GetMessageW.restype = wintypes.BOOL
    _user32.TranslateMessage.argtypes = (ctypes.POINTER(wintypes.MSG),)
    _user32.DispatchMessageW.argtypes = (ctypes.POINTER(wintypes.MSG),)
    _user32.GetForegroundWindow.argtypes = ()
    _user32.GetForegroundWindow.restype = wintypes.HWND
    _user32.GetCursorPos.argtypes = (ctypes.POINTER(wintypes.POINT),)
    _user32.GetCursorPos.restype = wintypes.BOOL

    def _send_inputs(items: list[_INPUT]) -> int:
        if not items:
            return 0
        arr = (_INPUT * len(items))(*items)
        return int(_user32.SendInput(len(items), arr, ctypes.sizeof(_INPUT)))

    def _make_mouse_input(dx: int = 0, dy: int = 0, mouse_data: int = 0, flags: int = 0) -> _INPUT:
        inp = _INPUT()
        inp.type = _INPUT_MOUSE
        inp.union.mi = _MOUSEINPUT(
            dx=int(dx),
            dy=int(dy),
            mouseData=wintypes.DWORD(mouse_data & 0xFFFFFFFF),
            dwFlags=wintypes.DWORD(flags),
            time=0,
            dwExtraInfo=_CATTY_EXTRA_INFO,
        )
        return inp

    def _make_vk_input(vk: int, is_up: bool = False, extended: bool = False) -> _INPUT:
        scan = int(_user32.MapVirtualKeyW(vk & 0xFF, 0))
        flags = 0
        if extended:
            flags |= _KEYEVENTF_EXTENDEDKEY
        if is_up:
            flags |= _KEYEVENTF_KEYUP
        inp = _INPUT()
        inp.type = _INPUT_KEYBOARD
        inp.union.ki = _KEYBDINPUT(
            wVk=wintypes.WORD(vk & 0xFF),
            wScan=wintypes.WORD(scan & 0xFFFF),
            dwFlags=wintypes.DWORD(flags),
            time=0,
            dwExtraInfo=_CATTY_EXTRA_INFO,
        )
        return inp

    def _make_unicode_input(code_unit: int, is_up: bool = False) -> _INPUT:
        flags = _KEYEVENTF_UNICODE | (_KEYEVENTF_KEYUP if is_up else 0)
        inp = _INPUT()
        inp.type = _INPUT_KEYBOARD
        inp.union.ki = _KEYBDINPUT(
            wVk=0,
            wScan=wintypes.WORD(code_unit & 0xFFFF),
            dwFlags=wintypes.DWORD(flags),
            time=0,
            dwExtraInfo=_CATTY_EXTRA_INFO,
        )
        return inp

    _comdlg32 = ctypes.WinDLL("comdlg32", use_last_error=True)

    class _OPENFILENAMEW(ctypes.Structure):
        _fields_ = [
            ("lStructSize", wintypes.DWORD),
            ("hwndOwner", wintypes.HWND),
            ("hInstance", wintypes.HINSTANCE),
            ("lpstrFilter", wintypes.LPCWSTR),
            ("lpstrCustomFilter", wintypes.LPWSTR),
            ("nMaxCustFilter", wintypes.DWORD),
            ("nFilterIndex", wintypes.DWORD),
            ("lpstrFile", wintypes.LPWSTR),
            ("nMaxFile", wintypes.DWORD),
            ("lpstrFileTitle", wintypes.LPWSTR),
            ("nMaxFileTitle", wintypes.DWORD),
            ("lpstrInitialDir", wintypes.LPCWSTR),
            ("lpstrTitle", wintypes.LPCWSTR),
            ("Flags", wintypes.DWORD),
            ("nFileOffset", wintypes.WORD),
            ("nFileExtension", wintypes.WORD),
            ("lpstrDefExt", wintypes.LPCWSTR),
            ("lCustData", ctypes.c_ssize_t),
            ("lpfnHook", ctypes.c_void_p),
            ("lpTemplateName", wintypes.LPCWSTR),
            ("pvReserved", ctypes.c_void_p),
            ("dwReserved", wintypes.DWORD),
            ("FlagsEx", wintypes.DWORD),
        ]

    _comdlg32.GetSaveFileNameW.argtypes = (ctypes.POINTER(_OPENFILENAMEW),)
    _comdlg32.GetSaveFileNameW.restype = wintypes.BOOL



def _clamp01(v: Any) -> float:
    try:
        num = float(v)
    except (TypeError, ValueError):
        return 0.5
    if num != num:
        return 0.5
    return max(0.0, min(1.0, num))


def get_screen_metrics() -> dict[str, int]:
    if not _IS_WIN:
        return {"width": 1920, "height": 1080, "supported": 0}
    try:
        w = max(1, int(_user32.GetSystemMetrics(0) or 1920))
        h = max(1, int(_user32.GetSystemMetrics(1) or 1080))
        return {"width": w, "height": h, "supported": 1}
    except Exception:
        return {"width": 1920, "height": 1080, "supported": 0}


_OWNER_LOCK_DURATION_SEC = 1.1


class _OwnerPriorityGuard:
    """Monitors physical mouse/keyboard input and blocks remote injection briefly when owner interacts."""

    def __init__(self):
        self._lock = threading.Lock()
        self._active = False
        self._lock_until = 0.0
        self._last_busy_sent = False
        self._last_ping_at = 0.0
        self._callbacks: list[Callable[[bool, int], None]] = []
        self._callbacks_lock = threading.Lock()
        self._wake_event = threading.Event()
        self._threads_started = False
        self._anchor_x = 0
        self._anchor_y = 0
        self._anchor_at = 0.0
        self._mouse_cb = None
        self._kbd_cb = None

    def register_listener(self, fn: Callable[[bool, int], None]):
        with self._callbacks_lock:
            if fn not in self._callbacks:
                self._callbacks.append(fn)

    def _ensure_started(self):
        with self._lock:
            if self._threads_started:
                return
            self._threads_started = True
        threading.Thread(target=self._notifier_loop, daemon=True).start()
        if _IS_WIN:
            threading.Thread(target=self._win_hook_loop, daemon=True).start()

    def set_active(self, active: bool):
        if active:
            self._ensure_started()
        emit_clear = False
        with self._lock:
            self._active = bool(active)
            if not active:
                self._lock_until = 0.0
                if self._last_busy_sent:
                    self._last_busy_sent = False
                    emit_clear = True
        if emit_clear:
            self._notify(False, 0)
        self._wake_event.set()

    def is_locked(self) -> bool:
        with self._lock:
            if not self._active:
                return False
            return time.monotonic() < self._lock_until

    def trigger_from_hook(self):
        now = time.monotonic()
        with self._lock:
            if not self._active:
                return
            self._lock_until = now + _OWNER_LOCK_DURATION_SEC
        self._wake_event.set()

    def _notify(self, busy: bool, remaining_ms: int):
        with self._callbacks_lock:
            listeners = list(self._callbacks)
        for fn in listeners:
            try:
                fn(busy, remaining_ms)
            except Exception:
                pass

    def _notifier_loop(self):
        while True:
            self._wake_event.wait(timeout=0.25)
            self._wake_event.clear()
            now = time.monotonic()
            action: tuple[bool, int, bool] | None = None
            with self._lock:
                locked = self._active and (now < self._lock_until)
                rem_ms = max(0, int((self._lock_until - now) * 1000)) if locked else 0
                if locked and (not self._last_busy_sent or now - self._last_ping_at >= 0.7):
                    first_enter = not self._last_busy_sent
                    self._last_busy_sent = True
                    self._last_ping_at = now
                    action = (True, rem_ms, first_enter)
                elif not locked and self._last_busy_sent:
                    self._last_busy_sent = False
                    self._last_ping_at = now
                    action = (False, 0, False)
            if action is not None:
                busy, rem_ms, first_enter = action
                if first_enter:
                    release_all_inputs()
                self._notify(busy, rem_ms)

    def _win_hook_loop(self):
        if not _IS_WIN:
            return
        try:
            def _mouse_proc(nCode, wParam, lParam):
                if nCode >= 0 and lParam and self._active:
                    try:
                        st = ctypes.cast(lParam, ctypes.POINTER(_MSLLHOOKSTRUCT)).contents
                        injected = (st.flags & (_LLMHF_INJECTED | _LLMHF_LOWER_IL_INJECTED)) != 0
                        if not injected and int(st.dwExtraInfo or 0) != _CATTY_EXTRA_INFO:
                            if int(wParam) != _WM_MOUSEMOVE:
                                self.trigger_from_hook()
                            else:
                                now = time.monotonic()
                                x, y = int(st.pt.x), int(st.pt.y)
                                if self._anchor_at == 0.0 or (now - self._anchor_at) > 0.35:
                                    self._anchor_x, self._anchor_y, self._anchor_at = x, y, now
                                elif abs(x - self._anchor_x) >= 8 or abs(y - self._anchor_y) >= 8:
                                    self._anchor_x, self._anchor_y, self._anchor_at = x, y, now
                                    self.trigger_from_hook()
                    except Exception:
                        pass
                return _user32.CallNextHookEx(None, nCode, wParam, lParam)

            def _kbd_proc(nCode, wParam, lParam):
                if nCode >= 0 and lParam and self._active:
                    try:
                        st = ctypes.cast(lParam, ctypes.POINTER(_KBDLLHOOKSTRUCT)).contents
                        injected = (st.flags & (_LLKHF_INJECTED | _LLKHF_LOWER_IL_INJECTED)) != 0
                        if not injected and int(st.dwExtraInfo or 0) != _CATTY_EXTRA_INFO:
                            self.trigger_from_hook()
                    except Exception:
                        pass
                return _user32.CallNextHookEx(None, nCode, wParam, lParam)

            self._mouse_cb = _HOOKPROC(_mouse_proc)
            self._kbd_cb = _HOOKPROC(_kbd_proc)
            h_mouse = _user32.SetWindowsHookExW(_WH_MOUSE_LL, self._mouse_cb, None, 0)
            h_kbd = _user32.SetWindowsHookExW(_WH_KEYBOARD_LL, self._kbd_cb, None, 0)
            msg = wintypes.MSG()
            while _user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                _user32.TranslateMessage(ctypes.byref(msg))
                _user32.DispatchMessageW(ctypes.byref(msg))
            if h_mouse:
                _user32.UnhookWindowsHookEx(h_mouse)
            if h_kbd:
                _user32.UnhookWindowsHookEx(h_kbd)
        except Exception:
            pass


_OWNER_GUARD = _OwnerPriorityGuard()


def handle_mouse_event(ev: dict[str, Any]) -> bool:
    if not _IS_WIN or not isinstance(ev, dict) or _OWNER_GUARD.is_locked():
        return False
    action = str(ev.get("action") or "").lower()
    with _INPUT_LOCK:
        items: list[Any] = []
        has_coords = ("x" in ev) and ("y" in ev)
        abs_x = round(_clamp01(ev.get("x", 0.5)) * 65535)
        abs_y = round(_clamp01(ev.get("y", 0.5)) * 65535)

        if action == "move":
            items.append(_make_mouse_input(abs_x, abs_y, 0, _MOUSEEVENTF_MOVE | _MOUSEEVENTF_ABSOLUTE))
        elif action in ("down", "up"):
            if has_coords:
                items.append(_make_mouse_input(abs_x, abs_y, 0, _MOUSEEVENTF_MOVE | _MOUSEEVENTF_ABSOLUTE))
            try:
                btn = int(ev.get("button", 0) or 0)
            except (TypeError, ValueError):
                btn = 0
            is_down = action == "down"
            if btn == 0:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_LEFTDOWN if is_down else _MOUSEEVENTF_LEFTUP))
            elif btn == 1:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_MIDDLEDOWN if is_down else _MOUSEEVENTF_MIDDLEUP))
            elif btn == 2:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_RIGHTDOWN if is_down else _MOUSEEVENTF_RIGHTUP))
            elif btn in (3, 4):
                xdata = 1 if btn == 3 else 2
                items.append(_make_mouse_input(0, 0, xdata, _MOUSEEVENTF_XDOWN if is_down else _MOUSEEVENTF_XUP))
            if is_down:
                _PRESSED_MOUSE_BTNS.add(btn)
            else:
                _PRESSED_MOUSE_BTNS.discard(btn)
        elif action == "wheel":
            if has_coords:
                items.append(_make_mouse_input(abs_x, abs_y, 0, _MOUSEEVENTF_MOVE | _MOUSEEVENTF_ABSOLUTE))
            try:
                dy = float(ev.get("dy", 0) or 0)
            except (TypeError, ValueError):
                dy = 0.0
            try:
                dx = float(ev.get("dx", 0) or 0)
            except (TypeError, ValueError):
                dx = 0.0
            if abs(dy) > 0.01:
                ticks = max(-10.0, min(10.0, -dy / 100.0))
                amt = round(ticks * 120)
                if amt == 0:
                    amt = -120 if dy > 0 else 120
                items.append(_make_mouse_input(0, 0, amt, _MOUSEEVENTF_WHEEL))
            if abs(dx) > 0.01:
                ticks_x = max(-10.0, min(10.0, dx / 100.0))
                amtx = round(ticks_x * 120)
                if amtx == 0:
                    amtx = 120 if dx > 0 else -120
                items.append(_make_mouse_input(0, 0, amtx, _MOUSEEVENTF_HWHEEL))

        if items:
            _send_inputs(items)
            return True
    return False


def handle_key_event(ev: dict[str, Any]) -> bool:
    if not _IS_WIN or not isinstance(ev, dict) or _OWNER_GUARD.is_locked():
        return False
    action = str(ev.get("action") or "").lower()
    if action not in ("down", "up"):
        return False
    is_up = action == "up"
    code = str(ev.get("code") or "")
    key = str(ev.get("key") or "")
    ctrl = bool(ev.get("ctrl", False))
    alt = bool(ev.get("alt", False))
    meta = bool(ev.get("meta", False))

    with _INPUT_LOCK:
        vk_info = _CODE_TO_VK.get(code) or _KEY_FALLBACK_VK.get(key)
        is_special = False
        if vk_info:
            vk = vk_info[0]
            if (
                vk in _MODIFIER_VKS
                or vk in (0x08, 0x09, 0x0D, 0x13, 0x14, 0x1B, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2C, 0x2D, 0x2E, 0x5D, 0x90, 0x91)
                or (0x70 <= vk <= 0x7B)
                or ctrl
                or alt
                or meta
            ):
                is_special = True

        if not is_special and len(key) >= 1 and len(key) <= 4 and key not in ("Unidentified", "Dead", "Process"):
            utf16 = key.encode("utf-16-le")
            items = []
            for idx in range(0, len(utf16), 2):
                cu = int.from_bytes(utf16[idx:idx + 2], "little")
                items.append(_make_unicode_input(cu, is_up=is_up))
            if items:
                _send_inputs(items)
                return True

        if vk_info:
            vk, ext = vk_info
            if is_up:
                _PRESSED_VKS.discard(vk)
            else:
                _PRESSED_VKS.add(vk)
            _send_inputs([_make_vk_input(vk, is_up=is_up, extended=ext)])
            return True
    return False


def send_paste_shortcut() -> bool:
    if not _IS_WIN or _OWNER_GUARD.is_locked():
        return False
    with _INPUT_LOCK:
        ctrl_held = (0xA2 in _PRESSED_VKS) or (0xA3 in _PRESSED_VKS)
        seq = []
        if not ctrl_held:
            seq.append(_make_vk_input(0xA2, is_up=False, extended=False))
        seq.append(_make_vk_input(0x56, is_up=False, extended=False))
        seq.append(_make_vk_input(0x56, is_up=True, extended=False))
        if not ctrl_held:
            seq.append(_make_vk_input(0xA2, is_up=True, extended=False))
        _send_inputs(seq)
    return True


def release_all_inputs():
    if not _IS_WIN:
        return
    with _INPUT_LOCK:
        items: list[Any] = []
        for btn in list(_PRESSED_MOUSE_BTNS):
            if btn == 0:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_LEFTUP))
            elif btn == 1:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_MIDDLEUP))
            elif btn == 2:
                items.append(_make_mouse_input(0, 0, 0, _MOUSEEVENTF_RIGHTUP))
            elif btn in (3, 4):
                items.append(_make_mouse_input(0, 0, 1 if btn == 3 else 2, _MOUSEEVENTF_XUP))
        _PRESSED_MOUSE_BTNS.clear()

        for vk in list(_PRESSED_VKS):
            items.append(_make_vk_input(vk, is_up=True, extended=(vk in (0xA1, 0xA3, 0xA5, 0x5B, 0x5C, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E))))
        _PRESSED_VKS.clear()
        if items:
            try:
                _send_inputs(items)
            except Exception:
                pass


def _open_clipboard_retry(retries: int = 8, delay_s: float = 0.015) -> bool:
    if not _IS_WIN:
        return False
    for _ in range(retries):
        if _user32.OpenClipboard(None):
            return True
        time.sleep(delay_s)
    return False


def _prune_read_tokens():
    now = time.time()
    with _READ_TOKENS_LOCK:
        expired = [k for k, (_, ts) in _READ_FILE_TOKENS.items() if now - ts > 600]
        for k in expired:
            _READ_FILE_TOKENS.pop(k, None)


def _register_read_file_token(path: str) -> str:
    _prune_read_tokens()
    tok = secrets.token_urlsafe(16)
    with _READ_TOKENS_LOCK:
        _READ_FILE_TOKENS[tok] = (path, time.time())
    return tok


def resolve_read_file_token(tok: str) -> str | None:
    _prune_read_tokens()
    with _READ_TOKENS_LOCK:
        entry = _READ_FILE_TOKENS.get(tok)
        if not entry:
            return None
        path, _ = entry
    return path if os.path.isfile(path) else None


def read_local_clipboard() -> dict[str, Any]:
    if not _IS_WIN:
        return {"kind": "empty", "supported": False}

    with _CLIPBOARD_LOCK:
        if not _open_clipboard_retry():
            raise RuntimeError("Буфер обмена временно занят другим приложением.")
        try:
            if _user32.IsClipboardFormatAvailable(_CF_HDROP):
                hdrop = _user32.GetClipboardData(_CF_HDROP)
                if hdrop:
                    count = int(_shell32.DragQueryFileW(hdrop, 0xFFFFFFFF, None, 0) or 0)
                    files_out: list[dict[str, Any]] = []
                    skipped_dirs = 0
                    total_bytes = 0
                    for i in range(min(count, 40)):
                        chars = int(_shell32.DragQueryFileW(hdrop, i, None, 0) or 0)
                        if chars <= 0:
                            continue
                        buf = ctypes.create_unicode_buffer(chars + 2)
                        _shell32.DragQueryFileW(hdrop, i, buf, chars + 2)
                        fpath = buf.value
                        if os.path.isdir(fpath):
                            skipped_dirs += 1
                            continue
                        if os.path.isfile(fpath):
                            sz = os.path.getsize(fpath)
                            if sz > MAX_CLIPBOARD_FILE_BYTES:
                                continue
                            if total_bytes + sz > MAX_CLIPBOARD_TOTAL_BYTES:
                                break
                            total_bytes += sz
                            files_out.append({
                                "name": os.path.basename(fpath) or "file",
                                "size": sz,
                                "token": _register_read_file_token(fpath),
                            })
                    if files_out:
                        return {
                            "kind": "files",
                            "files": files_out,
                            "total_bytes": total_bytes,
                            "skipped_dirs": skipped_dirs,
                        }
                    if skipped_dirs > 0:
                        return {"kind": "empty", "note": "В буфере выбрана папка — выберите один или несколько файлов."}

            if _user32.IsClipboardFormatAvailable(_CF_UNICODETEXT):
                hdata = _user32.GetClipboardData(_CF_UNICODETEXT)
                if hdata:
                    ptr = _kernel32.GlobalLock(hdata)
                    if ptr:
                        try:
                            text = ctypes.wstring_at(ptr)
                        finally:
                            _kernel32.GlobalUnlock(hdata)
                        if text:
                            return {"kind": "text", "text": text[:512 * 1024]}
        finally:
            _user32.CloseClipboard()

    # Check image via PIL.ImageGrab outside OpenClipboard lock
    try:
        from PIL import Image, ImageGrab
        grabbed = ImageGrab.grabclipboard()
        if isinstance(grabbed, Image.Image):
            buf = io.BytesIO()
            grabbed.save(buf, format="PNG")
            raw = buf.getvalue()
            if len(raw) <= 25 * 1024 * 1024:
                return {
                    "kind": "image",
                    "mime": "image/png",
                    "data_b64": base64.b64encode(raw).decode("ascii"),
                    "size": len(raw),
                }
    except Exception:
        pass

    return {"kind": "empty"}


def _set_clipboard_bytes(cf_format: int, raw: bytes):
    hmem = _kernel32.GlobalAlloc(_GHND, len(raw))
    if not hmem:
        raise MemoryError("GlobalAlloc failed")
    ptr = _kernel32.GlobalLock(hmem)
    if not ptr:
        _kernel32.GlobalFree(hmem)
        raise MemoryError("GlobalLock failed")
    try:
        ctypes.memmove(ptr, raw, len(raw))
    finally:
        _kernel32.GlobalUnlock(hmem)

    if not _open_clipboard_retry():
        _kernel32.GlobalFree(hmem)
        raise RuntimeError("Не удалось открыть буфер обмена Windows.")
    try:
        _user32.EmptyClipboard()
        res = _user32.SetClipboardData(cf_format, hmem)
        if not res:
            _kernel32.GlobalFree(hmem)
            raise RuntimeError("SetClipboardData вернул ошибку.")
    finally:
        _user32.CloseClipboard()


def write_local_clipboard_text(text: str):
    if not _IS_WIN:
        return
    raw = (str(text or "") + "\x00").encode("utf-16-le")
    with _CLIPBOARD_LOCK:
        _set_clipboard_bytes(_CF_UNICODETEXT, raw)


def write_local_clipboard_image(img_bytes: bytes):
    if not _IS_WIN:
        return
    from PIL import Image
    im = Image.open(io.BytesIO(img_bytes))
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGB")
    elif im.mode == "RGBA":
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[3])
        im = bg
    out = io.BytesIO()
    im.save(out, "BMP")
    bmp_data = out.getvalue()
    if len(bmp_data) <= 14:
        raise ValueError("Некорректное изображение")
    dib_data = bmp_data[14:]
    with _CLIPBOARD_LOCK:
        _set_clipboard_bytes(_CF_DIB, dib_data)


def write_local_clipboard_files(paths: list[str]):
    if not _IS_WIN:
        return
    valid = [os.path.abspath(p) for p in paths if p and os.path.isfile(p)]
    if not valid:
        raise ValueError("Нет файлов для записи в буфер обмена.")
    # DROPFILES struct: DWORD pFiles (20), POINT pt (0,0), BOOL fNC (0), BOOL fWide (1)
    header = struct.pack("<IiiII", 20, 0, 0, 0, 1)
    joined = ("\x00".join(valid) + "\x00\x00").encode("utf-16-le")
    raw = header + joined
    with _CLIPBOARD_LOCK:
        _set_clipboard_bytes(_CF_HDROP, raw)


_SAFE_NAME_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def sanitize_filename(name: str, fallback: str = "file.bin") -> str:
    base = os.path.basename(str(name or "").strip().replace("\\", "/"))
    clean = _SAFE_NAME_RE.sub("_", base).strip(". ")
    if not clean or clean in (".", ".."):
        clean = fallback
    return clean[:180]


def cleanup_old_clipboard_files(app_data_dir: str, max_age_sec: float = 86400.0):
    root = os.path.join(app_data_dir, "remote_clipboard")
    if not os.path.isdir(root):
        return
    now = time.time()
    try:
        for name in os.listdir(root):
            p = os.path.join(root, name)
            try:
                st = os.stat(p)
                if now - st.st_mtime > max_age_sec:
                    if os.path.isdir(p):
                        shutil.rmtree(p, ignore_errors=True)
                    else:
                        os.remove(p)
            except OSError:
                pass
    except OSError:
        pass


class ClipboardTextIn(BaseModel):
    text: str = ""
    auto_paste: bool = False


class ClipboardImageIn(BaseModel):
    data_b64: str = ""
    auto_paste: bool = False


class ClipboardFilesCommitIn(BaseModel):
    batch_id: str = ""
    paths: list[str] = []
    auto_paste: bool = False


class RemoteInputIn(BaseModel):
    kind: str = ""
    payload: dict[str, Any] = {}


class SavePickIn(BaseModel):
    suggested_name: str = "file.bin"
    total_size: int = 0


class AudioDuckingIn(BaseModel):
    enabled: bool = False
    target_pct: int = 50


def _native_pick_save_path(suggested_name: str) -> str | None:
    clean_name = sanitize_filename(suggested_name or "file.bin")
    downloads_dir = os.path.join(os.path.expanduser("~"), "Downloads")
    if not os.path.isdir(downloads_dir):
        downloads_dir = os.path.expanduser("~")
    if _IS_WIN:
        try:
            buf = ctypes.create_unicode_buffer(clean_name, 4096)
            ofn = _OPENFILENAMEW()
            ofn.lStructSize = ctypes.sizeof(_OPENFILENAMEW)
            ofn.hwndOwner = _user32.GetForegroundWindow() or None
            ofn.lpstrFilter = "Все файлы (*.*)\x00*.*\x00\x00"
            ofn.nFilterIndex = 1
            ofn.lpstrFile = ctypes.cast(buf, wintypes.LPWSTR)
            ofn.nMaxFile = 4096
            ofn.lpstrInitialDir = downloads_dir
            ofn.lpstrTitle = "Сохранить файл через Catty"
            ofn.Flags = 0x00080000 | 0x00000002 | 0x00000800 | 0x00000008
            ok = _comdlg32.GetSaveFileNameW(ctypes.byref(ofn))
            if ok and buf.value:
                return buf.value
            return None
        except Exception:
            pass
    try:
        import tkinter as tk
        from tkinter import filedialog
        t = tk.Tk()
        t.withdraw()
        try:
            t.attributes("-topmost", True)
        except Exception:
            pass
        picked = filedialog.asksaveasfilename(
            parent=t,
            initialdir=downloads_dir,
            initialfile=clean_name,
            title="Сохранить файл через Catty",
        )
        t.destroy()
        return picked or None
    except Exception:
        return None


def register_remote_routes(
    target_app: FastAPI,
    *,
    is_localhost_fn: Callable[[Request | WebSocket], bool],
    token_getter: Callable[[], str],
    app_data_dir: str,
    prefix: str = "/host/remote",
    ws_path: str = "/ws/host_remote",
    on_ws_connect: Callable[..., None] | None = None,
    on_ws_disconnect: Callable[..., None] | None = None,
):
    cleanup_old_clipboard_files(app_data_dir)
    rc_dir = os.path.join(app_data_dir, "remote_clipboard")
    os.makedirs(rc_dir, exist_ok=True)

    local_ws_clients: dict[int, tuple[WebSocket, asyncio.AbstractEventLoop]] = {}
    local_ws_lock = threading.Lock()
    save_sessions: dict[str, dict[str, Any]] = {}
    save_sessions_lock = threading.Lock()

    def _broadcast_local_ws(payload: dict[str, Any]):
        with local_ws_lock:
            targets = list(local_ws_clients.values())
        for ws_conn, loop in targets:
            try:
                asyncio.run_coroutine_threadsafe(ws_conn.send_json(payload), loop)
            except Exception:
                pass

    def _on_owner_busy_change(busy: bool, remaining_ms: int):
        _broadcast_local_ws({
            "t": "owner_busy",
            "busy": bool(busy),
            "duration_ms": int(remaining_ms),
        })

    _OWNER_GUARD.register_listener(_on_owner_busy_change)

    def _auth_check(request: Request):
        if not is_localhost_fn(request):
            raise HTTPException(403, "Локальный доступ запрещён")
        tok = request.headers.get("X-Catty-Agent-Token") or request.query_params.get("token") or ""
        expected = token_getter()
        if not expected or not hmac.compare_digest(str(tok), str(expected)):
            raise HTTPException(403, "Неверный локальный токен агента")

    @target_app.get(f"{prefix}/status")
    async def remote_status(request: Request):
        _auth_check(request)
        metrics = await asyncio.to_thread(get_screen_metrics)
        return {
            "status": "ok",
            "platform": sys.platform,
            "is_windows": _IS_WIN,
            "screen": metrics,
            "audio": win_audio.get_audio_capabilities(),
        }

    @target_app.get(f"{prefix}/audio/capabilities")
    async def remote_audio_capabilities(request: Request):
        _auth_check(request)
        return await asyncio.to_thread(win_audio.get_audio_capabilities)

    @target_app.post(f"{prefix}/audio/ducking")
    async def remote_audio_ducking(data: AudioDuckingIn, request: Request):
        _auth_check(request)
        return await asyncio.to_thread(win_audio.set_call_ducking, bool(data.enabled), int(data.target_pct))

    @target_app.websocket(f"{prefix}/audio_stream")
    async def remote_audio_stream_ws(websocket: WebSocket, token: str = "", mode: str = "auto"):
        if not is_localhost_fn(websocket):
            await websocket.close(code=4003)
            return
        expected = token_getter()
        if not expected or not hmac.compare_digest(str(token or ""), str(expected)):
            await websocket.close(code=4003)
            return
        await websocket.accept()
        loop = asyncio.get_running_loop()
        pcm_queue: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=24)

        def _enqueue_pcm(chunk: bytes):
            def _push():
                if pcm_queue.full():
                    try:
                        pcm_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                try:
                    pcm_queue.put_nowait(chunk)
                except asyncio.QueueFull:
                    pass
            try:
                loop.call_soon_threadsafe(_push)
            except Exception:
                pass

        def _on_cap_err(_msg: str):
            try:
                loop.call_soon_threadsafe(pcm_queue.put_nowait, None)
            except Exception:
                pass

        cap = win_audio.WasapiLoopbackCapture(_enqueue_pcm, on_error=_on_cap_err, mode=str(mode or "auto"))
        ok, detail = await asyncio.to_thread(cap.start)
        if not ok:
            try:
                await websocket.send_json({"t": "error", "error": detail})
            except Exception:
                pass
            await websocket.close(code=1011)
            return

        await websocket.send_json({
            "t": "started",
            "mode": detail,
            "sample_rate": win_audio.TARGET_SAMPLE_RATE,
            "channels": win_audio.TARGET_CHANNELS,
        })

        async def _recv_ctrl():
            try:
                while True:
                    txt = await websocket.receive_text()
                    if txt.strip().lower() == "stop":
                        break
            except Exception:
                pass

        recv_task = asyncio.create_task(_recv_ctrl())
        try:
            while not recv_task.done():
                get_task = asyncio.create_task(pcm_queue.get())
                done, _ = await asyncio.wait(
                    {get_task, recv_task},
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if recv_task in done:
                    get_task.cancel()
                    break
                pkt = get_task.result()
                if pkt is None:
                    break
                await websocket.send_bytes(pkt)
        except WebSocketDisconnect:
            pass
        except Exception as exc:
            log.warning("Ошибка потока WASAPI audio_stream: %s", exc)
        finally:
            if not recv_task.done():
                recv_task.cancel()
            try:
                await asyncio.to_thread(cap.stop)
            except RuntimeError:
                cap.stop()
            except Exception as exc:
                log.debug("Ошибка остановки WASAPI при закрытии WS: %s", exc)

    @target_app.post(f"{prefix}/save/pick")
    async def remote_save_pick(data: SavePickIn, request: Request):
        _auth_check(request)
        picked = await asyncio.to_thread(_native_pick_save_path, data.suggested_name)
        if not picked:
            return {"cancelled": True}
        final_path = os.path.abspath(picked)
        os.makedirs(os.path.dirname(final_path), exist_ok=True)
        part_path = final_path + f".cattypart.{secrets.token_hex(4)}"
        fh = await asyncio.to_thread(open, part_path, "wb")
        save_id = secrets.token_urlsafe(16)
        now_mono = time.monotonic()
        stale_sessions: list[dict[str, Any]] = []
        with save_sessions_lock:
            for sid, info in list(save_sessions.items()):
                if now_mono - float(info.get("created_at") or now_mono) > 7200.0:
                    stale_sessions.append(save_sessions.pop(sid))
            save_sessions[save_id] = {
                "final_path": final_path,
                "part_path": part_path,
                "fh": fh,
                "written": 0,
                "total_size": max(0, int(data.total_size or 0)),
                "lock": threading.Lock(),
                "created_at": now_mono,
            }
        if stale_sessions:
            def _cleanup_stale(items: list[dict[str, Any]]):
                for s in items:
                    with s["lock"]:
                        old_fh = s.get("fh")
                        if old_fh and not old_fh.closed:
                            try:
                                old_fh.close()
                            except Exception as exc:
                                log.debug("Не удалось закрыть устаревший файл сохранения: %s", exc)
                        pp = s.get("part_path")
                        if pp and os.path.exists(pp):
                            try:
                                os.remove(pp)
                            except OSError as exc:
                                log.debug("Не удалось удалить устаревший part-файл %s: %s", pp, exc)

            await asyncio.to_thread(_cleanup_stale, stale_sessions)
        return {
            "cancelled": False,
            "save_id": save_id,
            "name": os.path.basename(final_path),
            "dir": os.path.dirname(final_path),
        }

    @target_app.post(f"{prefix}/save/chunk")
    async def remote_save_chunk(request: Request, save_id: str = "", offset: int = Query(default=0, ge=0)):
        _auth_check(request)
        with save_sessions_lock:
            sess = save_sessions.get(save_id)
        if not sess:
            raise HTTPException(404, "Сессия сохранения не найдена")
        raw = await request.body()
        if len(raw) > 64 * 1024 * 1024:
            raise HTTPException(413, "Фрагмент записи слишком велик")

        def _write():
            with sess["lock"]:
                fh = sess.get("fh")
                if not fh or fh.closed:
                    raise HTTPException(409, "Файл уже закрыт")
                if offset != sess["written"]:
                    fh.seek(offset)
                fh.write(raw)
                sess["written"] = max(sess["written"], offset + len(raw))
                return sess["written"]

        written = await asyncio.to_thread(_write)
        return {"ok": True, "written_bytes": written}

    @target_app.post(f"{prefix}/save/finish")
    async def remote_save_finish(request: Request, save_id: str = ""):
        _auth_check(request)
        with save_sessions_lock:
            sess = save_sessions.pop(save_id, None)
        if not sess:
            raise HTTPException(404, "Сессия сохранения не найдена")

        def _finish():
            with sess["lock"]:
                fh = sess.get("fh")
                if fh and not fh.closed:
                    fh.flush()
                    fh.close()
                os.replace(sess["part_path"], sess["final_path"])
                return sess["final_path"], sess["written"]

        final_path, written = await asyncio.to_thread(_finish)
        return {"ok": True, "path": final_path, "bytes": written}

    @target_app.post(f"{prefix}/save/abort")
    async def remote_save_abort(request: Request, save_id: str = ""):
        _auth_check(request)
        with save_sessions_lock:
            sess = save_sessions.pop(save_id, None)
        if not sess:
            return {"ok": True}

        def _abort():
            with sess["lock"]:
                fh = sess.get("fh")
                if fh and not fh.closed:
                    try:
                        fh.close()
                    except Exception:
                        pass
                try:
                    if os.path.exists(sess["part_path"]):
                        os.remove(sess["part_path"])
                except OSError:
                    pass

        await asyncio.to_thread(_abort)
        return {"ok": True}

    @target_app.post(f"{prefix}/input")
    async def remote_input_http(data: RemoteInputIn, request: Request):
        _auth_check(request)
        k = data.kind
        if k == "mouse":
            ok = await asyncio.to_thread(handle_mouse_event, data.payload)
            return {"ok": ok}
        if k == "key":
            ok = await asyncio.to_thread(handle_key_event, data.payload)
            return {"ok": ok}
        if k == "release_all":
            await asyncio.to_thread(release_all_inputs)
            return {"ok": True}
        if k == "paste_shortcut":
            ok = await asyncio.to_thread(send_paste_shortcut)
            return {"ok": ok}
        return {"ok": False}

    @target_app.get(f"{prefix}/clipboard/read")
    async def remote_clipboard_read(request: Request):
        _auth_check(request)
        try:
            res = await asyncio.to_thread(read_local_clipboard)
            return res
        except Exception as e:
            raise HTTPException(409, str(e))

    @target_app.get(f"{prefix}/clipboard/file/{{file_token}}")
    async def remote_clipboard_read_file(file_token: str, request: Request):
        _auth_check(request)
        fpath = resolve_read_file_token(file_token)
        if not fpath:
            raise HTTPException(404, "Файл не найден или срок ссылки истёк")
        sz = os.path.getsize(fpath)
        if sz > MAX_CLIPBOARD_FILE_BYTES:
            raise HTTPException(413, "Файл слишком большой")
        return FileResponse(fpath, media_type="application/octet-stream")

    @target_app.post(f"{prefix}/clipboard/write_text")
    async def remote_clipboard_write_text(data: ClipboardTextIn, request: Request):
        _auth_check(request)
        await asyncio.to_thread(write_local_clipboard_text, data.text)
        if data.auto_paste:
            await asyncio.sleep(0.05)
            await asyncio.to_thread(send_paste_shortcut)
        return {"status": "ok"}

    @target_app.post(f"{prefix}/clipboard/write_image")
    async def remote_clipboard_write_image(data: ClipboardImageIn, request: Request):
        _auth_check(request)
        b64_str = (data.data_b64 or "").strip()
        max_img_bytes = 50 * 1024 * 1024
        if len(b64_str) > (max_img_bytes * 4) // 3 + 16:
            raise HTTPException(413, "Изображение превышает лимит 50 МБ")
        try:
            raw = base64.b64decode(b64_str.encode("ascii"), validate=True)
        except Exception:
            raise HTTPException(400, "Некорректные base64-данные изображения")
        if len(raw) > max_img_bytes:
            raise HTTPException(413, "Изображение превышает лимит 50 МБ")
        await asyncio.to_thread(write_local_clipboard_image, raw)
        if data.auto_paste:
            await asyncio.sleep(0.05)
            await asyncio.to_thread(send_paste_shortcut)
        return {"status": "ok"}

    @target_app.post(f"{prefix}/clipboard/upload_file")
    async def remote_clipboard_upload_file(request: Request):
        _auth_check(request)
        batch_id = re.sub(r"[^a-zA-Z0-9_-]", "", request.query_params.get("batch_id") or "")[:40] or secrets.token_hex(6)
        raw_name = request.query_params.get("filename") or "file.bin"
        safe_name = sanitize_filename(raw_name)
        raw = await request.body()
        if len(raw) > MAX_CLIPBOARD_FILE_BYTES:
            raise HTTPException(413, "Файл превышает лимит 100 МБ")
        batch_dir = os.path.join(rc_dir, batch_id)
        os.makedirs(batch_dir, exist_ok=True)
        target_path = os.path.join(batch_dir, safe_name)
        if os.path.exists(target_path):
            stem, ext = os.path.splitext(safe_name)
            target_path = os.path.join(batch_dir, f"{stem}_{secrets.token_hex(3)}{ext}")
        with open(target_path, "wb") as f:
            f.write(raw)
        return {"status": "ok", "path": target_path, "name": os.path.basename(target_path)}

    @target_app.post(f"{prefix}/clipboard/commit_files")
    async def remote_clipboard_commit_files(data: ClipboardFilesCommitIn, request: Request):
        _auth_check(request)
        safe_paths = []
        base_abs = os.path.abspath(rc_dir)
        for p in data.paths:
            ap = os.path.abspath(str(p or ""))
            if ap.startswith(base_abs + os.sep) and os.path.isfile(ap):
                safe_paths.append(ap)
        if not safe_paths:
            raise HTTPException(400, "Нет сохранённых файлов")
        await asyncio.to_thread(write_local_clipboard_files, safe_paths)
        if data.auto_paste:
            await asyncio.sleep(0.08)
            await asyncio.to_thread(send_paste_shortcut)
        return {"status": "ok", "count": len(safe_paths)}

    @target_app.websocket(ws_path)
    async def remote_control_ws(websocket: WebSocket, token: str = ""):
        if not is_localhost_fn(websocket):
            await websocket.close(code=4003)
            return
        expected = token_getter()
        if not expected or not hmac.compare_digest(str(token or ""), str(expected)):
            await websocket.close(code=4003)
            return
        await websocket.accept()
        loop = asyncio.get_running_loop()
        with local_ws_lock:
            local_ws_clients[id(websocket)] = (websocket, loop)
        if on_ws_connect:
            try:
                on_ws_connect(websocket, loop)
            except TypeError:
                try:
                    on_ws_connect()
                except Exception:
                    pass
            except Exception:
                pass
        try:
            while True:
                msg = await websocket.receive_json()
                if not isinstance(msg, dict):
                    continue
                t = msg.get("t")
                if t == "rc_guard":
                    _OWNER_GUARD.set_active(bool(msg.get("active")))
                elif t == "m":
                    await asyncio.to_thread(handle_mouse_event, msg)
                elif t == "k":
                    await asyncio.to_thread(handle_key_event, msg)
                elif t == "rel":
                    await asyncio.to_thread(release_all_inputs)
                elif t == "paste":
                    await asyncio.to_thread(send_paste_shortcut)
                elif t == "ping":
                    await websocket.send_json({"t": "pong"})
        except WebSocketDisconnect:
            pass
        except Exception as exc:
            log.warning("Ошибка WebSocket агента удалённого управления: %s", exc)
        finally:
            _OWNER_GUARD.set_active(False)
            try:
                await asyncio.to_thread(release_all_inputs)
            except RuntimeError:
                release_all_inputs()
            except Exception as exc:
                log.debug("Ошибка сброса клавиш при закрытии WS: %s", exc)
            with local_ws_lock:
                local_ws_clients.pop(id(websocket), None)
            if on_ws_disconnect:
                try:
                    on_ws_disconnect(websocket)
                except TypeError:
                    try:
                        on_ws_disconnect()
                    except Exception:
                        pass
                except Exception:
                    pass


def _pick_free_port() -> int:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])
    finally:
        try:
            s.close()
        except Exception:
            pass


def _focus_catty_client_browser_window() -> bool:
    if not _IS_WIN:
        return False
    try:
        user32 = ctypes.windll.user32
        matched: list[int] = []

        @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        def _enum_cb(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value or ""
            if "Catty" in title and "Уведомление" not in title and "(Хост)" not in title and "Звонок — Catty" not in title:
                matched.append(int(hwnd))
                return False
            return True

        user32.EnumWindows(_enum_cb, 0)
        if not matched:
            return False
        hwnd = matched[0]
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        else:
            user32.ShowWindow(hwnd, 5)  # SW_SHOW
        user32.SetForegroundWindow(hwnd)
        return True
    except Exception:
        return False


def _get_workarea_xy(w_px: int = 370, h_px: int = 116) -> tuple[int, int]:
    if _IS_WIN:
        try:
            from ctypes import wintypes
            rect = wintypes.RECT()
            if ctypes.windll.user32.SystemParametersInfoW(48, 0, ctypes.byref(rect), 0):  # SPI_GETWORKAREA
                return max(16, int(rect.right) - w_px - 18), max(16, int(rect.bottom) - h_px - 16)
        except Exception:
            pass
    m = get_screen_metrics()
    sw = int(m.get("width") or 1920)
    sh = int(m.get("height") or 1080)
    return max(16, sw - w_px - 18), max(16, sh - h_px - 56)


class _ClientPopupUI:
    """Thread-safe Windows topmost floating toast popup for IP Client mode (works even when browser minimizes)."""

    def __init__(self, on_action: Callable[[dict[str, Any]], None]):
        import queue
        self._queue: queue.Queue[tuple[str, Any]] = queue.Queue()
        self._on_action = on_action
        self._started = False
        self._last_show_at = 0.0
        self._lock = threading.Lock()

    def _ensure_started(self):
        with self._lock:
            if self._started:
                return
            self._started = True
        t = threading.Thread(target=self._run_loop, daemon=True)
        t.start()

    def show(self, payload: dict[str, Any]):
        self._ensure_started()
        with self._lock:
            self._last_show_at = time.monotonic()
        self._queue.put(("show", payload))

    def hide(self, force: bool = False):
        if not self._started:
            return
        if not force:
            with self._lock:
                elapsed = time.monotonic() - self._last_show_at
            if elapsed < 0.6:
                return
        self._queue.put(("hide", None))

    def _run_loop(self):
        try:
            import queue
            import tkinter as tk
        except Exception:
            return
        try:
            root = tk.Tk()
            root.withdraw()
        except Exception:
            return

        win = tk.Toplevel(root)
        win.withdraw()
        win.overrideredirect(True)
        try:
            win.attributes("-topmost", True)
        except Exception:
            pass
        win.configure(bg="#334155")

        card = tk.Frame(win, bg="#0f172a", padx=12, pady=10)
        card.pack(fill="both", expand=True, padx=1, pady=1)

        av_lbl = tk.Label(
            card,
            text="C",
            width=3,
            font=("Segoe UI", 14, "bold"),
            bg="#2563eb",
            fg="#ffffff",
        )
        av_lbl.pack(side="left", padx=(0, 10), ipady=6)

        info_box = tk.Frame(card, bg="#0f172a")
        info_box.pack(side="left", fill="both", expand=True)

        title_lbl = tk.Label(
            info_box,
            text="Catty",
            font=("Segoe UI", 10, "bold"),
            bg="#0f172a",
            fg="#f8fafc",
            anchor="w",
        )
        title_lbl.pack(fill="x")

        body_lbl = tk.Label(
            info_box,
            text="",
            font=("Segoe UI", 9),
            bg="#0f172a",
            fg="#94a3b8",
            anchor="w",
        )
        body_lbl.pack(fill="x", pady=(2, 0))

        act_box = tk.Frame(card, bg="#0f172a")
        act_box.pack(side="right", padx=(8, 0))

        state: dict[str, Any] = {"data": None, "hide_after": None}

        def _do_hide():
            if state["hide_after"] is not None:
                try:
                    root.after_cancel(state["hide_after"])
                except Exception:
                    pass
                state["hide_after"] = None
            try:
                win.withdraw()
            except Exception:
                pass

        def _trigger(act: str):
            d = state["data"] or {}
            _do_hide()
            if act in ("accept_call", "accept_group_call", "open_chat", "open_group", "focus"):
                threading.Thread(target=_focus_catty_client_browser_window, daemon=True).start()
            try:
                self._on_action({
                    "t": "popup_action",
                    "act": act,
                    "peer": str(d.get("peer") or ""),
                    "group_id": d.get("group_id"),
                })
            except Exception as exc:
                log.debug("Ошибка отправки popup_action: %s", exc)

        def _on_card_click(_evt=None):
            d = state["data"] or {}
            if d.get("kind") in ("call", "group_call"):
                _trigger("focus")
            elif d.get("group_id"):
                _trigger("open_group")
            else:
                _trigger("open_chat")

        for w in (card, av_lbl, info_box, title_lbl, body_lbl):
            w.bind("<Button-1>", _on_card_click)

        def _apply_show(d: dict[str, Any]):
            if state["hide_after"] is not None:
                try:
                    root.after_cancel(state["hide_after"])
                except Exception:
                    pass
                state["hide_after"] = None

            state["data"] = d
            kind = str(d.get("kind") or "")
            is_call_kind = kind in ("call", "group_call")
            ttl = str(d.get("title") or "Catty")[:42]
            bdy = str(d.get("body") or "")[:90]
            glyph = (ttl[:1] or "C").upper()
            av_lbl.config(text=glyph, bg="#16a34a" if is_call_kind else "#2563eb")
            title_lbl.config(text=ttl)
            body_lbl.config(text=bdy)

            for ch in act_box.winfo_children():
                ch.destroy()

            if is_call_kind:
                rej_act = "reject_group_call" if kind == "group_call" else "reject_call"
                acc_act = "accept_group_call" if kind == "group_call" else "accept_call"
                tk.Button(
                    act_box,
                    text="✖",
                    command=lambda a=rej_act: _trigger(a),
                    font=("Segoe UI", 10, "bold"),
                    bg="#ef4444",
                    fg="#ffffff",
                    activebackground="#dc2626",
                    activeforeground="#ffffff",
                    relief="flat",
                    width=3,
                    pady=4,
                    cursor="hand2",
                ).pack(side="left", padx=(0, 6))
                tk.Button(
                    act_box,
                    text="📞",
                    command=lambda a=acc_act: _trigger(a),
                    font=("Segoe UI", 10, "bold"),
                    bg="#22c55e",
                    fg="#ffffff",
                    activebackground="#16a34a",
                    activeforeground="#ffffff",
                    relief="flat",
                    width=3,
                    pady=4,
                    cursor="hand2",
                ).pack(side="left")
            else:
                tk.Button(
                    act_box,
                    text="✖",
                    command=_do_hide,
                    font=("Segoe UI", 9, "bold"),
                    bg="#1e293b",
                    fg="#94a3b8",
                    activebackground="#334155",
                    activeforeground="#ffffff",
                    relief="flat",
                    padx=6,
                    pady=2,
                    cursor="hand2",
                ).pack(side="left")
                state["hide_after"] = root.after(4600, _do_hide)

            w_px, h_px = 370, 96
            px, py = _get_workarea_xy(w_px, h_px)
            win.geometry(f"{w_px}x{h_px}+{px}+{py}")
            win.deiconify()
            win.update_idletasks()
            try:
                win.lift()
                win.attributes("-topmost", True)
                if _IS_WIN:
                    windll = getattr(ctypes, "windll", None)
                    user32 = getattr(windll, "user32", None) if windll is not None else None
                    if user32 is not None:
                        hwnd = int(user32.GetParent(win.winfo_id()) or win.winfo_id())
                        user32.ShowWindow(hwnd, 4)  # SW_SHOWNOACTIVATE
                        user32.SetWindowPos(hwnd, -1, px, py, w_px, h_px, 0x0010 | 0x0040)
            except Exception as exc:
                log.debug("Ошибка позиционирования клиентского popup-окна: %s", exc)

        def _poll():
            try:
                while True:
                    cmd, payload = self._queue.get_nowait()
                    if cmd == "show" and isinstance(payload, dict):
                        _apply_show(payload)
                    elif cmd == "hide":
                        _do_hide()
            except queue.Empty:
                pass
            except Exception as exc:
                log.debug("Ошибка цикла клиентского popup: %s", exc)
            try:
                root.after(60, _poll)
            except Exception:
                pass

        root.after(60, _poll)
        try:
            root.mainloop()
        except Exception as exc:
            log.debug("Цикл Tkinter popup остановлен: %s", exc)


def start_client_local_agent(origin: str, app_data_dir: str) -> tuple[int, str]:
    """Starts a lightweight loopback agent for Client mode so incoming/outgoing remote control, Explorer file paste, and Windows popups work without Host."""
    import uvicorn

    agent_port = _pick_free_port()
    agent_token = secrets.token_urlsafe(24)

    state = {
        "active_ws": 0,
        "ever_connected": False,
        "last_disconnect": time.monotonic(),
        "started_at": time.monotonic(),
    }
    state_lock = threading.Lock()
    ws_clients: dict[int, tuple[WebSocket, asyncio.AbstractEventLoop]] = {}
    ws_clients_lock = threading.Lock()

    def _broadcast_ws_event(payload: dict[str, Any]):
        with ws_clients_lock:
            targets = list(ws_clients.values())
        for ws_conn, loop in targets:
            try:
                asyncio.run_coroutine_threadsafe(ws_conn.send_json(payload), loop)
            except Exception:
                pass

    popup_ui = _ClientPopupUI(_broadcast_ws_event)

    agent_app = FastAPI()

    @agent_app.middleware("http")
    async def _cors_pna_middleware(request: Request, call_next):
        headers = {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, X-Catty-Agent-Token",
            "Access-Control-Allow-Private-Network": "true",
            "Vary": "Origin",
        }
        if request.method == "OPTIONS":
            return Response(status_code=204, headers=headers)
        resp = await call_next(request)
        for k, v in headers.items():
            resp.headers[k] = v
        return resp

    def _is_local(conn: Request | WebSocket) -> bool:
        host = conn.client.host if conn.client else ""
        return host in ("127.0.0.1", "::1", "localhost")

    def _on_conn(ws_conn: WebSocket | None = None, loop: asyncio.AbstractEventLoop | None = None):
        with state_lock:
            state["active_ws"] += 1
            state["ever_connected"] = True
        if ws_conn is not None and loop is not None:
            with ws_clients_lock:
                ws_clients[id(ws_conn)] = (ws_conn, loop)

    def _on_disc(ws_conn: WebSocket | None = None):
        if ws_conn is not None:
            with ws_clients_lock:
                ws_clients.pop(id(ws_conn), None)
        with state_lock:
            state["active_ws"] = max(0, state["active_ws"] - 1)
            state["last_disconnect"] = time.monotonic()

    register_remote_routes(
        agent_app,
        is_localhost_fn=_is_local,
        token_getter=lambda: agent_token,
        app_data_dir=app_data_dir,
        prefix="/agent/remote",
        ws_path="/ws/agent_remote",
        on_ws_connect=_on_conn,
        on_ws_disconnect=_on_disc,
    )

    @agent_app.post("/agent/remote/popup/show")
    async def agent_popup_show(request: Request):
        if not _is_local(request):
            raise HTTPException(403, "Локальный доступ запрещён")
        tok = request.headers.get("X-Catty-Agent-Token") or request.query_params.get("token") or ""
        if not hmac.compare_digest(str(tok), str(agent_token)):
            raise HTTPException(403, "Неверный локальный токен агента")
        try:
            body = await request.json()
        except Exception:
            body = {}
        if isinstance(body, dict):
            popup_ui.show(body)
        return {"status": "ok"}

    @agent_app.post("/agent/remote/popup/hide")
    async def agent_popup_hide(request: Request, force: bool = False):
        if not _is_local(request):
            raise HTTPException(403, "Локальный доступ запрещён")
        tok = request.headers.get("X-Catty-Agent-Token") or request.query_params.get("token") or ""
        if not hmac.compare_digest(str(tok), str(agent_token)):
            raise HTTPException(403, "Неверный локальный токен агента")
        popup_ui.hide(force=bool(force))
        return {"status": "ok"}

    def _serve():
        try:
            cfg = uvicorn.Config(
                agent_app,
                host="127.0.0.1",
                port=agent_port,
                log_level="error",
                log_config=None,
                ws_max_size=16 * 1024 * 1024,
            )
            srv = uvicorn.Server(cfg)
            srv.install_signal_handlers = lambda: None
            asyncio.run(srv.serve())
        except Exception as exc:
            log.warning("Ошибка запуска локального HTTP-агента: %s", exc)

    threading.Thread(target=_serve, daemon=True).start()

    # Wait briefly for port to listen
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.settimeout(0.25)
            s.connect(("127.0.0.1", agent_port))
            break
        except OSError:
            time.sleep(0.05)
        finally:
            try:
                s.close()
            except Exception:
                pass

    def _watchdog():
        while True:
            time.sleep(3.0)
            now = time.monotonic()
            with state_lock:
                active = state["active_ws"]
                ever = state["ever_connected"]
                last_disc = state["last_disconnect"]
                started = state["started_at"]
            if active > 0:
                continue
            if ever and (now - last_disc > 25.0):
                popup_ui.hide()
                win_audio.stop_call_ducking()
                release_all_inputs()
                os._exit(0)
            if not ever and (now - started > 90.0):
                popup_ui.hide()
                win_audio.stop_call_ducking()
                release_all_inputs()
                os._exit(0)

    threading.Thread(target=_watchdog, daemon=True).start()
    return agent_port, agent_token
