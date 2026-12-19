"""Windows Core Audio utilities for Catty Messenger (pure ctypes, zero external deps).

Provides:
1. AudioDuckingController: lowers other applications' WASAPI session volumes during
   Catty calls while preserving Catty's own audio and restoring exact original
   session volumes when the call ends or Catty exits.
2. WasapiLoopbackCapture: captures pure 48kHz stereo system/application audio using
   Windows 10 21H2+ / Win11 Process Loopback (excluding Catty's own process tree so
   peer voices never echo back) with automatic fallback to standard WASAPI device loopback.
"""

from __future__ import annotations

import array
import atexit
import ctypes
from ctypes import wintypes
import math
import os
import queue
import sys
import threading
import time
from collections.abc import Callable

import config

log = config.get_logger("catty.win_audio")

_IS_WIN = sys.platform == "win32"

# COM / WASAPI constants
_COINIT_MULTITHREADED = 0x0
_CLSCTX_ALL = 0x17
_E_RENDER = 0
_E_MULTIMEDIA = 1
_DEVICE_STATE_ACTIVE = 0x00000001

_AUDCLNT_SHAREMODE_SHARED = 0
_AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000
_AUDCLNT_STREAMFLAGS_EVENTCALLBACK = 0x00040000
_AUDCLNT_BUFFERFLAGS_SILENT = 0x2

_AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1
_PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1
_VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK = "VAD\\Process_Loopback"

_WAVE_FORMAT_PCM = 1
_WAVE_FORMAT_IEEE_FLOAT = 3
_WAVE_FORMAT_EXTENSIBLE = 0xFFFE

_VT_BLOB = 65
_TH32CS_SNAPPROCESS = 0x00000002
_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_STILL_ACTIVE = 259
_WAIT_OBJECT_0 = 0x00000000

TARGET_SAMPLE_RATE = 48000
TARGET_CHANNELS = 2
CHUNK_FRAMES = 960  # 20ms @ 48kHz
CHUNK_BYTES = CHUNK_FRAMES * TARGET_CHANNELS * 2  # 3840 bytes (int16 stereo)


class _GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_ubyte * 8),
    ]


def _guid_from_str(s: str) -> _GUID:
    clean = s.strip().strip("{}")
    parts = clean.split("-")
    d1 = int(parts[0], 16)
    d2 = int(parts[1], 16)
    d3 = int(parts[2], 16)
    tail = bytes.fromhex(parts[3] + parts[4])
    arr = (ctypes.c_ubyte * 8)(*tail)
    return _GUID(d1, d2, d3, arr)


def _guid_bytes(g: _GUID) -> bytes:
    return ctypes.string_at(ctypes.byref(g), ctypes.sizeof(_GUID))


_IID_IUnknown = _guid_from_str("{00000000-0000-0000-C000-000000000046}")
_IID_IAgileObject = _guid_from_str("{94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90}")
_CLSID_MMDeviceEnumerator = _guid_from_str("{BCDE0395-E52F-467C-8E3D-C4579291692E}")
_IID_IMMDeviceEnumerator = _guid_from_str("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
_IID_IAudioClient = _guid_from_str("{1CB9AD4C-DBFA-4C32-B178-C2F568A703B2}")
_IID_IAudioCaptureClient = _guid_from_str("{C8ADBD64-E71E-48A0-A4DE-185C395CD317}")
_IID_IAudioSessionManager2 = _guid_from_str("{77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F}")
_IID_IAudioSessionControl2 = _guid_from_str("{BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D}")
_IID_ISimpleAudioVolume = _guid_from_str("{87CE5498-68D6-44E5-9215-6DA47EF883D8}")
_IID_IActivateAudioInterfaceCompletionHandler = _guid_from_str("{41D949AB-9862-444A-80F6-C261334DA5EB}")

_KSDATAFORMAT_SUBTYPE_PCM_BYTES = _guid_bytes(_guid_from_str("{00000001-0000-0010-8000-00AA00389B71}"))
_KSDATAFORMAT_SUBTYPE_IEEE_FLOAT_BYTES = _guid_bytes(_guid_from_str("{00000003-0000-0010-8000-00AA00389B71}"))


class _WAVEFORMATEX(ctypes.Structure):
    _pack_ = 1
    _fields_ = [
        ("wFormatTag", ctypes.c_uint16),
        ("nChannels", ctypes.c_uint16),
        ("nSamplesPerSec", ctypes.c_uint32),
        ("nAvgBytesPerSec", ctypes.c_uint32),
        ("nBlockAlign", ctypes.c_uint16),
        ("wBitsPerSample", ctypes.c_uint16),
        ("cbSize", ctypes.c_uint16),
    ]


class _AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS(ctypes.Structure):
    _fields_ = [
        ("TargetProcessId", ctypes.c_uint32),
        ("ProcessLoopbackMode", ctypes.c_uint32),
    ]


class _AUDIOCLIENT_ACTIVATION_PARAMS(ctypes.Structure):
    _fields_ = [
        ("ActivationType", ctypes.c_uint32),
        ("ProcessLoopbackParams", _AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS),
    ]


class _BLOB(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint32),
        ("pBlobData", ctypes.c_void_p),
    ]


class _PROPVARIANT_BLOB(ctypes.Structure):
    _fields_ = [
        ("vt", ctypes.c_uint16),
        ("wReserved1", ctypes.c_uint16),
        ("wReserved2", ctypes.c_uint16),
        ("wReserved3", ctypes.c_uint16),
        ("blob", _BLOB),
    ]


class _PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [
        ("dwSize", wintypes.DWORD),
        ("cntUsage", wintypes.DWORD),
        ("th32ProcessID", wintypes.DWORD),
        ("th32DefaultHeapID", ctypes.c_void_p),
        ("th32ModuleID", wintypes.DWORD),
        ("cntThreads", wintypes.DWORD),
        ("th32ParentProcessID", wintypes.DWORD),
        ("pcPriClassBase", ctypes.c_long),
        ("dwFlags", wintypes.DWORD),
        ("szExeFile", wintypes.WCHAR * 260),
    ]


# Windows DLL bindings (initialized lazily on Windows only)
if _IS_WIN:
    _ole32 = ctypes.windll.ole32
    _kernel32 = ctypes.windll.kernel32
    try:
        _mmdevapi = ctypes.windll.mmdevapi
    except Exception:
        _mmdevapi = None
    try:
        _avrt = ctypes.windll.avrt
    except Exception:
        _avrt = None
else:
    _ole32 = None
    _kernel32 = None
    _mmdevapi = None
    _avrt = None


def _com_call(obj_ptr: int, index: int, restype, *argtypes):
    vtbl = ctypes.cast(obj_ptr, ctypes.POINTER(ctypes.c_void_p))[0]
    func_ptr = ctypes.cast(vtbl, ctypes.POINTER(ctypes.c_void_p))[index]
    proto = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)
    return proto(func_ptr)


def _com_release(obj_ptr: int | None):
    if not obj_ptr:
        return
    try:
        fn = _com_call(obj_ptr, 2, ctypes.c_ulong)
        fn(obj_ptr)
    except Exception:
        pass


def _com_qi(obj_ptr: int, iid: _GUID) -> int | None:
    if not obj_ptr:
        return None
    out = ctypes.c_void_p(0)
    fn = _com_call(obj_ptr, 0, ctypes.c_int32, ctypes.POINTER(_GUID), ctypes.POINTER(ctypes.c_void_p))
    hr = fn(obj_ptr, ctypes.byref(iid), ctypes.byref(out))
    if hr >= 0 and out.value:
        return int(out.value)
    return None


def _get_win_build_number() -> int:
    if not _IS_WIN:
        return 0
    try:
        return int(sys.getwindowsversion().build)
    except Exception:
        return 0


def _is_pid_alive(pid: int) -> bool:
    if not _IS_WIN or not pid or pid <= 0:
        return False
    handle = _kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
    if not handle:
        return False
    try:
        code = wintypes.DWORD(0)
        if _kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
            return int(code.value) == _STILL_ACTIVE
        return False
    finally:
        _kernel32.CloseHandle(handle)


def _snapshot_processes() -> tuple[dict[int, list[int]], dict[int, str]]:
    """Returns (parent_to_children, pid_to_exe_lower) via CreateToolhelp32Snapshot."""
    children: dict[int, list[int]] = {}
    names: dict[int, str] = {}
    if not _IS_WIN:
        return children, names
    snap = _kernel32.CreateToolhelp32Snapshot(_TH32CS_SNAPPROCESS, 0)
    if not snap or snap == wintypes.HANDLE(-1).value:
        return children, names
    try:
        pe = _PROCESSENTRY32W()
        pe.dwSize = ctypes.sizeof(_PROCESSENTRY32W)
        if _kernel32.Process32FirstW(snap, ctypes.byref(pe)):
            while True:
                pid = int(pe.th32ProcessID)
                ppid = int(pe.th32ParentProcessID)
                exe = str(pe.szExeFile or "").lower()
                names[pid] = exe
                children.setdefault(ppid, []).append(pid)
                if not _kernel32.Process32NextW(snap, ctypes.byref(pe)):
                    break
    except Exception as exc:
        log.debug("Process snapshot failed: %s", exc)
    finally:
        _kernel32.CloseHandle(snap)
    return children, names


def _collect_pid_tree(root_pids: set[int], children_map: dict[int, list[int]]) -> set[int]:
    result: set[int] = set()
    stack = [int(p) for p in root_pids if p and p > 0]
    while stack:
        cur = stack.pop()
        if cur in result:
            continue
        result.add(cur)
        for ch in children_map.get(cur, ()):
            if ch not in result:
                stack.append(ch)
    return result


def _create_default_enumerator_device(data_flow: int = _E_RENDER, role: int = _E_MULTIMEDIA) -> int:
    """Creates IMMDeviceEnumerator and returns AddRef'd IMMDevice pointer."""
    enum_ptr = ctypes.c_void_p(0)
    hr = _ole32.CoCreateInstance(
        ctypes.byref(_CLSID_MMDeviceEnumerator),
        None,
        _CLSCTX_ALL,
        ctypes.byref(_IID_IMMDeviceEnumerator),
        ctypes.byref(enum_ptr),
    )
    if hr < 0 or not enum_ptr.value:
        raise OSError(f"CoCreateInstance(MMDeviceEnumerator) failed: 0x{hr & 0xFFFFFFFF:08X}")
    try:
        dev_ptr = ctypes.c_void_p(0)
        get_def = _com_call(
            int(enum_ptr.value),
            4,
            ctypes.c_int32,
            ctypes.c_uint32,
            ctypes.c_uint32,
            ctypes.POINTER(ctypes.c_void_p),
        )
        hr2 = get_def(int(enum_ptr.value), data_flow, role, ctypes.byref(dev_ptr))
        if hr2 < 0 or not dev_ptr.value:
            raise OSError(f"GetDefaultAudioEndpoint failed: 0x{hr2 & 0xFFFFFFFF:08X}")
        return int(dev_ptr.value)
    finally:
        _com_release(int(enum_ptr.value))


# ---------------------------------------------------------------------------
# Excluded PIDs & browser info shared between Host/Client launcher and audio
# ---------------------------------------------------------------------------
_excluded_lock = threading.Lock()
_excluded_root_pids: set[int] = {os.getpid()}
_excluded_browser_pid: int | None = None
_excluded_browser_exe: str = ""
_is_host_mode: bool = True


def configure_process_context(
    *,
    is_host: bool,
    extra_pids: set[int] | None = None,
    browser_pid: int | None = None,
    browser_exe: str = "",
):
    global _is_host_mode, _excluded_browser_pid, _excluded_browser_exe
    with _excluded_lock:
        _is_host_mode = bool(is_host)
        _excluded_root_pids.add(os.getpid())
        if extra_pids:
            for p in extra_pids:
                if p and int(p) > 0:
                    _excluded_root_pids.add(int(p))
        if browser_pid and int(browser_pid) > 0:
            _excluded_browser_pid = int(browser_pid)
            _excluded_root_pids.add(int(browser_pid))
        if browser_exe:
            _excluded_browser_exe = os.path.basename(str(browser_exe)).strip().lower()


def _get_process_loopback_exclude_pid() -> int | None:
    """Picks the cleanest process root PID to exclude from WASAPI Process Loopback."""
    with _excluded_lock:
        is_host = _is_host_mode
        browser_pid = _excluded_browser_pid
    if is_host:
        return os.getpid()
    if browser_pid and _is_pid_alive(browser_pid):
        return browser_pid
    return None


# ---------------------------------------------------------------------------
# 1. Windows WASAPI Call Audio Ducking
# ---------------------------------------------------------------------------
class AudioDuckingController:
    """Serializes all COM session volume calls on a single MTA worker thread."""

    def __init__(self):
        self._q: queue.Queue[tuple[str, object]] = queue.Queue()
        self._thread: threading.Thread | None = None
        self._thread_lock = threading.Lock()
        self._enabled = False
        self._target_level = 0.5
        self._saved_orig: dict[str, float] = {}
        self._ducked_keys: set[str] = set()

    def _ensure_thread(self):
        with self._thread_lock:
            if self._thread and self._thread.is_alive():
                return
            self._thread = threading.Thread(target=self._worker_loop, name="CattyAudioDucking", daemon=True)
            self._thread.start()

    def set_ducking(self, enabled: bool, target_pct: int) -> dict[str, object]:
        clamped = max(0, min(100, int(target_pct)))
        if not _IS_WIN:
            return {"ok": True, "supported": False, "enabled": False, "target_pct": clamped, "ducked_count": 0}
        self._ensure_thread()
        ev = threading.Event()
        box: dict[str, object] = {}
        self._q.put(("set", (bool(enabled), clamped / 100.0, ev, box)))
        ev.wait(timeout=2.5)
        return box or {"ok": True, "supported": True, "enabled": bool(enabled), "target_pct": clamped, "ducked_count": len(self._ducked_keys)}

    def stop(self):
        if not _IS_WIN:
            return
        with self._thread_lock:
            t = self._thread
        if not t or not t.is_alive():
            return
        ev = threading.Event()
        box: dict[str, object] = {}
        self._q.put(("set", (False, 1.0, ev, box)))
        ev.wait(timeout=2.0)

    def _build_excluded_set(self) -> tuple[set[int], str]:
        with _excluded_lock:
            roots = set(_excluded_root_pids)
            is_host = _is_host_mode
            browser_pid = _excluded_browser_pid
            browser_exe = _excluded_browser_exe
        children_map, _ = _snapshot_processes()
        excluded = _collect_pid_tree(roots, children_map)
        fallback_exe = ""
        if not is_host and browser_exe:
            if not browser_pid or not _is_pid_alive(browser_pid):
                fallback_exe = browser_exe
        return excluded, fallback_exe

    def _iter_sessions(self):
        """Yields (session_key, pid, exe_name, is_system_sounds, simple_vol_ptr)."""
        dev_ptr = _create_default_enumerator_device(_E_RENDER, _E_MULTIMEDIA)
        mgr_ptr = 0
        enum_ptr = 0
        _, exe_map = _snapshot_processes()
        try:
            mgr_out = ctypes.c_void_p(0)
            activate = _com_call(
                dev_ptr,
                3,
                ctypes.c_int32,
                ctypes.POINTER(_GUID),
                ctypes.c_uint32,
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_void_p),
            )
            hr = activate(dev_ptr, ctypes.byref(_IID_IAudioSessionManager2), _CLSCTX_ALL, None, ctypes.byref(mgr_out))
            if hr < 0 or not mgr_out.value:
                return
            mgr_ptr = int(mgr_out.value)

            enum_out = ctypes.c_void_p(0)
            get_enum = _com_call(mgr_ptr, 5, ctypes.c_int32, ctypes.POINTER(ctypes.c_void_p))
            hr2 = get_enum(mgr_ptr, ctypes.byref(enum_out))
            if hr2 < 0 or not enum_out.value:
                return
            enum_ptr = int(enum_out.value)

            cnt = ctypes.c_int(0)
            get_cnt = _com_call(enum_ptr, 3, ctypes.c_int32, ctypes.POINTER(ctypes.c_int))
            if get_cnt(enum_ptr, ctypes.byref(cnt)) < 0:
                return

            get_sess = _com_call(enum_ptr, 4, ctypes.c_int32, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p))
            for i in range(max(0, int(cnt.value))):
                ctl_out = ctypes.c_void_p(0)
                if get_sess(enum_ptr, i, ctypes.byref(ctl_out)) < 0 or not ctl_out.value:
                    continue
                ctl_ptr = int(ctl_out.value)
                ctl2_ptr = 0
                vol_ptr = 0
                try:
                    ctl2_ptr = _com_qi(ctl_ptr, _IID_IAudioSessionControl2) or 0
                    vol_ptr = _com_qi(ctl_ptr, _IID_ISimpleAudioVolume) or 0
                    if not ctl2_ptr or not vol_ptr:
                        continue

                    pid = ctypes.c_uint32(0)
                    get_pid = _com_call(ctl2_ptr, 14, ctypes.c_int32, ctypes.POINTER(ctypes.c_uint32))
                    get_pid(ctl2_ptr, ctypes.byref(pid))

                    is_sys_fn = _com_call(ctl2_ptr, 15, ctypes.c_int32)
                    is_sys = (is_sys_fn(ctl2_ptr) == 0)

                    inst_id_ptr = ctypes.c_void_p(0)
                    get_inst = _com_call(ctl2_ptr, 13, ctypes.c_int32, ctypes.POINTER(ctypes.c_void_p))
                    sess_key = f"pid:{int(pid.value)}#{i}"
                    if get_inst(ctl2_ptr, ctypes.byref(inst_id_ptr)) >= 0 and inst_id_ptr.value:
                        try:
                            s = ctypes.wstring_at(inst_id_ptr.value)
                            if s:
                                sess_key = s
                        finally:
                            _ole32.CoTaskMemFree(inst_id_ptr.value)

                    exe_name = exe_map.get(int(pid.value), "")
                    yield sess_key, int(pid.value), exe_name, is_sys, vol_ptr
                finally:
                    _com_release(vol_ptr)
                    _com_release(ctl2_ptr)
                    _com_release(ctl_ptr)
        finally:
            _com_release(enum_ptr)
            _com_release(mgr_ptr)
            _com_release(dev_ptr)

    def _apply_once(self) -> int:
        excluded_pids, fallback_exe = self._build_excluded_set()
        target = self._target_level
        ducked = 0
        try:
            for sess_key, pid, exe_name, is_sys, vol_ptr in self._iter_sessions():
                if is_sys or pid in excluded_pids or pid == 0:
                    continue
                if fallback_exe and exe_name == fallback_exe:
                    continue
                cur_vol = ctypes.c_float(1.0)
                get_v = _com_call(vol_ptr, 4, ctypes.c_int32, ctypes.POINTER(ctypes.c_float))
                if get_v(vol_ptr, ctypes.byref(cur_vol)) < 0:
                    continue
                cur_f = float(cur_vol.value)
                if sess_key not in self._saved_orig:
                    if cur_f <= target + 0.005:
                        continue
                    self._saved_orig[sess_key] = cur_f
                if abs(cur_f - target) > 0.01:
                    # Also cap so we never raise above original saved volume
                    orig = self._saved_orig.get(sess_key, cur_f)
                    desired = min(orig, target)
                    set_v = _com_call(vol_ptr, 3, ctypes.c_int32, ctypes.c_float, ctypes.c_void_p)
                    if set_v(vol_ptr, ctypes.c_float(desired), None) >= 0:
                        self._ducked_keys.add(sess_key)
                        ducked += 1
                else:
                    ducked += 1
        except Exception as exc:
            log.warning("Ошибка приглушения громкости других приложений: %s", exc)
        return ducked

    def _restore_all(self):
        if not self._saved_orig:
            self._ducked_keys.clear()
            return
        try:
            for sess_key, _pid, _exe, _is_sys, vol_ptr in self._iter_sessions():
                if sess_key in self._saved_orig:
                    orig = max(0.0, min(1.0, float(self._saved_orig[sess_key])))
                    set_v = _com_call(vol_ptr, 3, ctypes.c_int32, ctypes.c_float, ctypes.c_void_p)
                    set_v(vol_ptr, ctypes.c_float(orig), None)
        except Exception as exc:
            log.warning("Ошибка восстановления громкости приложений: %s", exc)
        finally:
            self._saved_orig.clear()
            self._ducked_keys.clear()

    def _worker_loop(self):
        hr = _ole32.CoInitializeEx(None, _COINIT_MULTITHREADED)
        com_inited = hr in (0, 1)
        try:
            while True:
                timeout = 1.4 if self._enabled else 30.0
                try:
                    cmd, payload = self._q.get(timeout=timeout)
                except queue.Empty:
                    if self._enabled:
                        self._apply_once()
                    continue

                if cmd == "set":
                    enabled, level, ev, box = payload
                    prev_enabled = self._enabled
                    self._enabled = bool(enabled)
                    self._target_level = max(0.0, min(1.0, float(level)))
                    cnt = 0
                    if self._enabled:
                        cnt = self._apply_once()
                    elif prev_enabled or self._saved_orig:
                        self._restore_all()
                    box.update({
                        "ok": True,
                        "supported": True,
                        "enabled": self._enabled,
                        "target_pct": round(self._target_level * 100),
                        "ducked_count": cnt,
                    })
                    ev.set()
        finally:
            try:
                self._restore_all()
            except Exception:
                pass
            if com_inited:
                try:
                    _ole32.CoUninitialize()
                except Exception:
                    pass


_DUCKER = AudioDuckingController()
atexit.register(_DUCKER.stop)


def set_call_ducking(enabled: bool, target_pct: int = 50) -> dict[str, object]:
    return _DUCKER.set_ducking(enabled, target_pct)


def stop_call_ducking():
    _DUCKER.stop()


# ---------------------------------------------------------------------------
# 2. PCM Format Conversion & Linear Resampling -> 48kHz Stereo Int16
# ---------------------------------------------------------------------------
def inspect_wave_format(wfx_ptr: int) -> dict[str, object]:
    wfx = ctypes.cast(wfx_ptr, ctypes.POINTER(_WAVEFORMATEX)).contents
    tag = int(wfx.wFormatTag)
    ch = int(wfx.nChannels)
    sr = int(wfx.nSamplesPerSec)
    bps = int(wfx.wBitsPerSample)
    align = int(wfx.nBlockAlign)
    is_float = (tag == _WAVE_FORMAT_IEEE_FLOAT)
    if tag == _WAVE_FORMAT_EXTENSIBLE and int(wfx.cbSize) >= 22:
        sub_bytes = ctypes.string_at(wfx_ptr + 24, 16)
        if sub_bytes == _KSDATAFORMAT_SUBTYPE_IEEE_FLOAT_BYTES:
            is_float = True
        elif sub_bytes == _KSDATAFORMAT_SUBTYPE_PCM_BYTES:
            is_float = False
    return {
        "tag": tag,
        "channels": ch,
        "sample_rate": sr,
        "bits": bps,
        "block_align": align,
        "is_float": is_float,
    }


def convert_pcm_to_stereo_48k_i16(
    raw: bytes,
    src_rate: int,
    src_channels: int,
    src_bits: int,
    src_is_float: bool,
    resample_state: list[float] | None = None,
) -> bytes:
    """Converts arbitrary WASAPI PCM/float buffer into 48kHz stereo int16 PCM bytes."""
    if not raw or src_channels <= 0 or src_rate <= 0:
        return b""

    bytes_per_sample = max(1, src_bits // 8)
    frame_bytes = src_channels * bytes_per_sample
    num_frames = len(raw) // frame_bytes
    if num_frames <= 0:
        return b""

    # Fast zero-copy path: already 48kHz stereo int16 PCM
    if src_rate == TARGET_SAMPLE_RATE and src_channels == 2 and not src_is_float and src_bits == 16:
        return raw[: num_frames * 4]

    # Decode into float32 stereo interleaved list [L0, R0, L1, R1, ...]
    stereo_floats: list[float] = []
    if src_is_float and src_bits == 32:
        samples = array.array("f")
        samples.frombytes(raw[: num_frames * frame_bytes])
        if src_channels == 2:
            stereo_floats = samples.tolist()
        elif src_channels == 1:
            for v in samples:
                stereo_floats.append(v)
                stereo_floats.append(v)
        else:
            # Downmix multichannel (e.g., 5.1/7.1) using FL, FR + FC*0.707 + surrounds*0.5
            for idx in range(0, len(samples), src_channels):
                fl = samples[idx]
                fr = samples[idx + 1]
                fc = samples[idx + 2] * 0.7071 if src_channels >= 3 else 0.0
                # Skip LFE (idx + 3) or mix minimally; mix surrounds (idx + 4, 5, ...)
                l_out = fl + fc
                r_out = fr + fc
                for ch_i in range(4, src_channels):
                    val = samples[idx + ch_i] * 0.5
                    if ch_i % 2 == 0:
                        l_out += val
                    else:
                        r_out += val
                stereo_floats.append(l_out)
                stereo_floats.append(r_out)
    elif not src_is_float and src_bits == 16:
        samples = array.array("h")
        samples.frombytes(raw[: num_frames * frame_bytes])
        inv = 1.0 / 32768.0
        if src_channels == 2:
            stereo_floats = [s * inv for s in samples]
        elif src_channels == 1:
            for s in samples:
                v = s * inv
                stereo_floats.append(v)
                stereo_floats.append(v)
        else:
            for idx in range(0, len(samples), src_channels):
                l_out = (samples[idx] + (samples[idx + 2] * 0.7071 if src_channels >= 3 else 0.0)) * inv
                r_out = (samples[idx + 1] + (samples[idx + 2] * 0.7071 if src_channels >= 3 else 0.0)) * inv
                stereo_floats.append(l_out)
                stereo_floats.append(r_out)
    elif not src_is_float and src_bits == 32:
        samples = array.array("i")
        samples.frombytes(raw[: num_frames * frame_bytes])
        inv = 1.0 / 2147483648.0
        for idx in range(0, len(samples), src_channels):
            l_out = samples[idx] * inv
            r_out = (samples[idx + 1] if src_channels >= 2 else samples[idx]) * inv
            stereo_floats.append(l_out)
            stereo_floats.append(r_out)
    elif not src_is_float and src_bits == 24:
        inv = 1.0 / 8388608.0
        for fi in range(num_frames):
            base = fi * frame_bytes
            b0 = raw[base : base + 3]
            v0 = int.from_bytes(b0, "little", signed=True) * inv
            if src_channels >= 2:
                b1 = raw[base + 3 : base + 6]
                v1 = int.from_bytes(b1, "little", signed=True) * inv
            else:
                v1 = v0
            stereo_floats.append(v0)
            stereo_floats.append(v1)
    else:
        return b""

    # Resample to 48000 Hz if needed (linear interpolation with fractional + boundary sample carry state)
    if src_rate != TARGET_SAMPLE_RATE and num_frames >= 1:
        ratio = src_rate / float(TARGET_SAMPLE_RATE)
        has_state = resample_state is not None
        if has_state and len(resample_state) >= 4 and resample_state[3] > 0.5:
            work = [resample_state[1], resample_state[2]]
            work.extend(stereo_floats)
            pos = resample_state[0]
            total_frames = num_frames + 1
        else:
            work = stereo_floats
            pos = resample_state[0] if (has_state and resample_state) else 0.0
            total_frames = num_frames

        resampled: list[float] = []
        if has_state:
            max_idx = total_frames - 1
            while pos < max_idx:
                i0 = int(pos)
                frac = pos - i0
                p0 = i0 * 2
                p1 = (i0 + 1) * 2
                l_val = work[p0] * (1.0 - frac) + work[p1] * frac
                r_val = work[p0 + 1] * (1.0 - frac) + work[p1 + 1] * frac
                resampled.append(l_val)
                resampled.append(r_val)
                pos += ratio
            resample_state[:] = [max(0.0, pos - max_idx), work[-2], work[-1], 1.0]
        else:
            last_idx = total_frames - 1
            limit = total_frames - 1e-6
            while pos < limit:
                i0 = int(pos)
                frac = pos - i0
                i1 = i0 + 1 if i0 < last_idx else last_idx
                p0 = i0 * 2
                p1 = i1 * 2
                l_val = work[p0] * (1.0 - frac) + work[p1] * frac
                r_val = work[p0 + 1] * (1.0 - frac) + work[p1 + 1] * frac
                resampled.append(l_val)
                resampled.append(r_val)
                pos += ratio
        stereo_floats = resampled

    out = array.array("h")
    append_h = out.append
    for s in stereo_floats:
        if s >= 1.0:
            append_h(32767)
        elif s <= -1.0:
            append_h(-32768)
        else:
            append_h(round(s * 32767.0))
    return out.tobytes()


# ---------------------------------------------------------------------------
# 3. WASAPI Process Loopback & Device Loopback Capture Streamer
# ---------------------------------------------------------------------------
class _CompletionHandlerVtbl(ctypes.Structure):
    _fields_ = [
        ("QueryInterface", ctypes.c_void_p),
        ("AddRef", ctypes.c_void_p),
        ("Release", ctypes.c_void_p),
        ("ActivateCompleted", ctypes.c_void_p),
    ]


class _CompletionHandlerObj(ctypes.Structure):
    _fields_ = [
        ("lpVtbl", ctypes.POINTER(_CompletionHandlerVtbl)),
    ]


def _activate_process_loopback_client(exclude_pid: int) -> int:
    """Activates IAudioClient using Windows 10 21H2+ / Win11 VAD\\Process_Loopback."""
    if not _mmdevapi or not hasattr(_mmdevapi, "ActivateAudioInterfaceAsync"):
        raise RuntimeError("ActivateAudioInterfaceAsync недоступна на этой версии Windows")

    done_ev = _kernel32.CreateEventW(None, True, False, None)
    if not done_ev:
        raise OSError("CreateEventW failed for Process Loopback")

    result_box: dict[str, object] = {"hr": -1, "client": 0}
    ref_count = [1]

    @ctypes.WINFUNCTYPE(ctypes.c_int32, ctypes.c_void_p, ctypes.POINTER(_GUID), ctypes.POINTER(ctypes.c_void_p))
    def _qi(this_ptr, riid_ptr, ppv_ptr):
        if not riid_ptr or not ppv_ptr:
            return -2147467261  # E_POINTER
        wanted = ctypes.string_at(riid_ptr, ctypes.sizeof(_GUID))
        if wanted in (
            _guid_bytes(_IID_IUnknown),
            _guid_bytes(_IID_IAgileObject),
            _guid_bytes(_IID_IActivateAudioInterfaceCompletionHandler),
        ):
            ref_count[0] += 1
            ppv_ptr[0] = this_ptr
            return 0
        ppv_ptr[0] = 0
        return -2147467262  # E_NOINTERFACE

    @ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
    def _addref(_this_ptr):
        ref_count[0] += 1
        return ref_count[0]

    @ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
    def _release(_this_ptr):
        ref_count[0] = max(0, ref_count[0] - 1)
        return ref_count[0]

    @ctypes.WINFUNCTYPE(ctypes.c_int32, ctypes.c_void_p, ctypes.c_void_p)
    def _completed(_this_ptr, op_ptr):
        try:
            if op_ptr:
                hr_act = ctypes.c_int32(-1)
                activated = ctypes.c_void_p(0)
                get_res = _com_call(
                    op_ptr,
                    3,
                    ctypes.c_int32,
                    ctypes.POINTER(ctypes.c_int32),
                    ctypes.POINTER(ctypes.c_void_p),
                )
                hr_op = get_res(op_ptr, ctypes.byref(hr_act), ctypes.byref(activated))
                if hr_op >= 0 and hr_act.value >= 0 and activated.value:
                    result_box["hr"] = int(hr_act.value)
                    result_box["client"] = int(activated.value)
                else:
                    result_box["hr"] = int(hr_act.value if hr_op >= 0 else hr_op)
        except Exception as exc:
            log.warning("Ошибка в ActivateCompleted: %s", exc)
        finally:
            _kernel32.SetEvent(done_ev)
        return 0

    vtbl = _CompletionHandlerVtbl(
        ctypes.cast(_qi, ctypes.c_void_p).value,
        ctypes.cast(_addref, ctypes.c_void_p).value,
        ctypes.cast(_release, ctypes.c_void_p).value,
        ctypes.cast(_completed, ctypes.c_void_p).value,
    )
    handler_obj = _CompletionHandlerObj(ctypes.pointer(vtbl))

    act_params = _AUDIOCLIENT_ACTIVATION_PARAMS(
        ActivationType=_AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        ProcessLoopbackParams=_AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS(
            TargetProcessId=int(exclude_pid),
            ProcessLoopbackMode=_PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
        ),
    )
    propvar = _PROPVARIANT_BLOB(
        vt=_VT_BLOB,
        wReserved1=0,
        wReserved2=0,
        wReserved3=0,
        blob=_BLOB(
            cbSize=ctypes.sizeof(act_params),
            pBlobData=ctypes.addressof(act_params),
        ),
    )

    op_out = ctypes.c_void_p(0)
    try:
        fn_act = _mmdevapi.ActivateAudioInterfaceAsync
        fn_act.argtypes = [
            wintypes.LPCWSTR,
            ctypes.POINTER(_GUID),
            ctypes.POINTER(_PROPVARIANT_BLOB),
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_void_p),
        ]
        fn_act.restype = ctypes.c_int32

        hr = fn_act(
            _VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            ctypes.byref(_IID_IAudioClient),
            ctypes.byref(propvar),
            ctypes.byref(handler_obj),
            ctypes.byref(op_out),
        )
        if hr < 0:
            raise OSError(f"ActivateAudioInterfaceAsync returned 0x{hr & 0xFFFFFFFF:08X}")

        wait_rc = _kernel32.WaitForSingleObject(done_ev, 4000)
        if wait_rc != _WAIT_OBJECT_0:
            raise TimeoutError("Таймаут ActivateAudioInterfaceAsync для Process_Loopback")
        if int(result_box["hr"]) < 0 or not result_box["client"]:
            raise OSError(f"Process_Loopback GetActivateResult failed: 0x{int(result_box['hr']) & 0xFFFFFFFF:08X}")
        return int(result_box["client"])
    finally:
        # Keep references alive until event completes
        _ = (vtbl, handler_obj, act_params, propvar, _qi, _addref, _release, _completed)
        if op_out.value:
            _com_release(int(op_out.value))
        _kernel32.CloseHandle(done_ev)


class WasapiLoopbackCapture:
    """Streams pure 48kHz stereo int16 PCM frames via callback while active."""

    def __init__(self, on_pcm_chunk: Callable[[bytes], None], on_error: Callable[[str], None] | None = None, mode: str = "auto"):
        self._on_pcm_chunk = on_pcm_chunk
        self._on_error = on_error
        self._mode = mode or "auto"
        self._stop_ev = threading.Event()
        self._ready_ev = threading.Event()
        self._active_mode = ""
        self._init_error = ""
        self._thread: threading.Thread | None = None

    @property
    def active_mode(self) -> str:
        return self._active_mode

    def start(self, timeout_sec: float = 4.5) -> tuple[bool, str]:
        if not _IS_WIN:
            return False, "WASAPI доступен только на Windows"
        self._thread = threading.Thread(target=self._run, name="CattyWasapiLoopback", daemon=True)
        self._thread.start()
        self._ready_ev.wait(timeout=timeout_sec)
        if self._init_error:
            return False, self._init_error
        if not self._active_mode:
            return False, "Не удалось запустить захват звука Windows"
        return True, self._active_mode

    def stop(self):
        self._stop_ev.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _run(self):
        hr_co = _ole32.CoInitializeEx(None, _COINIT_MULTITHREADED)
        com_inited = hr_co in (0, 1)
        mmcss_handle = 0
        if _avrt is not None:
            try:
                task_idx = wintypes.DWORD(0)
                mmcss_handle = _avrt.AvSetMmThreadCharacteristicsW("Pro Audio", ctypes.byref(task_idx))
            except Exception:
                mmcss_handle = 0

        client_ptr = 0
        capture_ptr = 0
        mix_ptr_to_free = 0
        sample_event = 0
        use_event_callback = False

        try:
            exclude_pid = _get_process_loopback_exclude_pid()
            src_rate = TARGET_SAMPLE_RATE
            src_channels = TARGET_CHANNELS
            src_bits = 16
            src_is_float = False

            # 1) Try Windows 10 21H2+ / Win11 Process Loopback (excludes Catty voices)
            if self._mode in ("auto", "process") and exclude_pid and _get_win_build_number() >= 20348:
                try:
                    client_ptr = _activate_process_loopback_client(exclude_pid)
                    wfx = _WAVEFORMATEX(
                        wFormatTag=_WAVE_FORMAT_PCM,
                        nChannels=2,
                        nSamplesPerSec=TARGET_SAMPLE_RATE,
                        nAvgBytesPerSec=TARGET_SAMPLE_RATE * 4,
                        nBlockAlign=4,
                        wBitsPerSample=16,
                        cbSize=0,
                    )
                    init_fn = _com_call(
                        client_ptr,
                        3,
                        ctypes.c_int32,
                        ctypes.c_int,
                        ctypes.c_uint32,
                        ctypes.c_int64,
                        ctypes.c_int64,
                        ctypes.c_void_p,
                        ctypes.c_void_p,
                    )
                    flags = _AUDCLNT_STREAMFLAGS_LOOPBACK | _AUDCLNT_STREAMFLAGS_EVENTCALLBACK
                    hr_init = init_fn(client_ptr, _AUDCLNT_SHAREMODE_SHARED, flags, 200000, 0, ctypes.byref(wfx), None)
                    if hr_init < 0:
                        hr_init = init_fn(client_ptr, _AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, ctypes.byref(wfx), None)
                    if hr_init < 0:
                        # Retry with IEEE float32 48kHz stereo
                        wfx_f = _WAVEFORMATEX(
                            wFormatTag=_WAVE_FORMAT_IEEE_FLOAT,
                            nChannels=2,
                            nSamplesPerSec=TARGET_SAMPLE_RATE,
                            nAvgBytesPerSec=TARGET_SAMPLE_RATE * 8,
                            nBlockAlign=8,
                            wBitsPerSample=32,
                            cbSize=0,
                        )
                        hr_init = init_fn(client_ptr, _AUDCLNT_SHAREMODE_SHARED, flags, 200000, 0, ctypes.byref(wfx_f), None)
                        if hr_init < 0:
                            hr_init = init_fn(client_ptr, _AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, ctypes.byref(wfx_f), None)
                        if hr_init >= 0:
                            src_bits = 32
                            src_is_float = True
                    if hr_init < 0:
                        raise OSError(f"Process_Loopback Initialize failed: 0x{hr_init & 0xFFFFFFFF:08X}")

                    sample_event = _kernel32.CreateEventW(None, False, False, None)
                    if sample_event:
                        set_ev_fn = _com_call(client_ptr, 13, ctypes.c_int32, wintypes.HANDLE)
                        if set_ev_fn(client_ptr, sample_event) >= 0:
                            use_event_callback = True
                    self._active_mode = "process_loopback"
                    log.info("WASAPI Process Loopback запущен (исключён PID %s)", exclude_pid)
                except Exception as exc:
                    log.warning("WASAPI Process Loopback недоступен (%s), переключаемся на Device Loopback", exc)
                    if client_ptr:
                        _com_release(client_ptr)
                        client_ptr = 0
                    if sample_event:
                        _kernel32.CloseHandle(sample_event)
                        sample_event = 0
                    use_event_callback = False

            # 2) Fallback: Standard WASAPI Device Loopback on default render device
            if not client_ptr:
                if self._mode == "process":
                    raise RuntimeError("Process Loopback не поддерживается этой системой")
                dev_ptr = _create_default_enumerator_device(_E_RENDER, _E_MULTIMEDIA)
                try:
                    cli_out = ctypes.c_void_p(0)
                    activate = _com_call(
                        dev_ptr,
                        3,
                        ctypes.c_int32,
                        ctypes.POINTER(_GUID),
                        ctypes.c_uint32,
                        ctypes.c_void_p,
                        ctypes.POINTER(ctypes.c_void_p),
                    )
                    hr_act = activate(dev_ptr, ctypes.byref(_IID_IAudioClient), _CLSCTX_ALL, None, ctypes.byref(cli_out))
                    if hr_act < 0 or not cli_out.value:
                        raise OSError(f"IMMDevice.Activate(IAudioClient) failed: 0x{hr_act & 0xFFFFFFFF:08X}")
                    client_ptr = int(cli_out.value)
                finally:
                    _com_release(dev_ptr)

                mix_out = ctypes.c_void_p(0)
                get_mix = _com_call(client_ptr, 8, ctypes.c_int32, ctypes.POINTER(ctypes.c_void_p))
                hr_mix = get_mix(client_ptr, ctypes.byref(mix_out))
                if hr_mix < 0 or not mix_out.value:
                    raise OSError(f"IAudioClient.GetMixFormat failed: 0x{hr_mix & 0xFFFFFFFF:08X}")
                mix_ptr_to_free = int(mix_out.value)
                fmt = inspect_wave_format(mix_ptr_to_free)
                src_rate = int(fmt["sample_rate"])
                src_channels = int(fmt["channels"])
                src_bits = int(fmt["bits"])
                src_is_float = bool(fmt["is_float"])

                init_fn = _com_call(
                    client_ptr,
                    3,
                    ctypes.c_int32,
                    ctypes.c_int,
                    ctypes.c_uint32,
                    ctypes.c_int64,
                    ctypes.c_int64,
                    ctypes.c_void_p,
                    ctypes.c_void_p,
                )
                hr_init = init_fn(
                    client_ptr,
                    _AUDCLNT_SHAREMODE_SHARED,
                    _AUDCLNT_STREAMFLAGS_LOOPBACK,
                    200000,
                    0,
                    mix_ptr_to_free,
                    None,
                )
                if hr_init < 0:
                    raise OSError(f"Device Loopback Initialize failed: 0x{hr_init & 0xFFFFFFFF:08X}")
                self._active_mode = "device_loopback"
                log.info(
                    "WASAPI Device Loopback запущен (%s Гц, %s кан., %s бит)",
                    src_rate,
                    src_channels,
                    src_bits,
                )

            # Get IAudioCaptureClient & Start stream
            cap_out = ctypes.c_void_p(0)
            get_svc = _com_call(
                client_ptr,
                14,
                ctypes.c_int32,
                ctypes.POINTER(_GUID),
                ctypes.POINTER(ctypes.c_void_p),
            )
            hr_svc = get_svc(client_ptr, ctypes.byref(_IID_IAudioCaptureClient), ctypes.byref(cap_out))
            if hr_svc < 0 or not cap_out.value:
                raise OSError(f"GetService(IAudioCaptureClient) failed: 0x{hr_svc & 0xFFFFFFFF:08X}")
            capture_ptr = int(cap_out.value)

            start_fn = _com_call(client_ptr, 10, ctypes.c_int32)
            hr_start = start_fn(client_ptr)
            if hr_start < 0:
                raise OSError(f"IAudioClient.Start failed: 0x{hr_start & 0xFFFFFFFF:08X}")

            self._ready_ev.set()

            get_next = _com_call(capture_ptr, 5, ctypes.c_int32, ctypes.POINTER(ctypes.c_uint32))
            get_buf = _com_call(
                capture_ptr,
                3,
                ctypes.c_int32,
                ctypes.POINTER(ctypes.c_void_p),
                ctypes.POINTER(ctypes.c_uint32),
                ctypes.POINTER(ctypes.c_uint32),
                ctypes.c_void_p,
                ctypes.c_void_p,
            )
            rel_buf = _com_call(capture_ptr, 4, ctypes.c_int32, ctypes.c_uint32)

            src_frame_bytes = max(1, src_channels * max(1, src_bits // 8))
            resample_state = [0.0]
            pcm_accum = bytearray()

            while not self._stop_ev.is_set():
                if use_event_callback and sample_event:
                    _kernel32.WaitForSingleObject(sample_event, 35)
                else:
                    time.sleep(0.008)

                while not self._stop_ev.is_set():
                    pkt_len = ctypes.c_uint32(0)
                    hr_next = get_next(capture_ptr, ctypes.byref(pkt_len))
                    if hr_next < 0 or pkt_len.value == 0:
                        break

                    data_ptr = ctypes.c_void_p(0)
                    num_frames = ctypes.c_uint32(0)
                    buf_flags = ctypes.c_uint32(0)
                    hr_get = get_buf(
                        capture_ptr,
                        ctypes.byref(data_ptr),
                        ctypes.byref(num_frames),
                        ctypes.byref(buf_flags),
                        None,
                        None,
                    )
                    if hr_get < 0:
                        break

                    frames_read = int(num_frames.value)
                    chunk_out = b""
                    try:
                        if frames_read > 0:
                            if (int(buf_flags.value) & _AUDCLNT_BUFFERFLAGS_SILENT) != 0 or not data_ptr.value:
                                out_frames = frames_read if src_rate == TARGET_SAMPLE_RATE else max(
                                    1, int(math.ceil(frames_read * TARGET_SAMPLE_RATE / float(src_rate)))
                                )
                                chunk_out = b"\x00" * (out_frames * 4)
                            else:
                                raw = ctypes.string_at(int(data_ptr.value), frames_read * src_frame_bytes)
                                chunk_out = convert_pcm_to_stereo_48k_i16(
                                    raw,
                                    src_rate,
                                    src_channels,
                                    src_bits,
                                    src_is_float,
                                    resample_state=resample_state,
                                )
                    finally:
                        rel_buf(capture_ptr, num_frames)

                    if chunk_out:
                        pcm_accum.extend(chunk_out)
                        while len(pcm_accum) >= CHUNK_BYTES:
                            frame_pkt = bytes(pcm_accum[:CHUNK_BYTES])
                            del pcm_accum[:CHUNK_BYTES]
                            self._on_pcm_chunk(frame_pkt)

        except Exception as exc:
            self._init_error = str(exc)
            log.warning("Ошибка захвата WASAPI Loopback: %s", exc)
            self._ready_ev.set()
            if self._on_error:
                try:
                    self._on_error(str(exc))
                except Exception:
                    pass
        finally:
            self._ready_ev.set()
            if client_ptr:
                try:
                    stop_fn = _com_call(client_ptr, 11, ctypes.c_int32)
                    stop_fn(client_ptr)
                except Exception:
                    pass
            _com_release(capture_ptr)
            _com_release(client_ptr)
            if mix_ptr_to_free:
                try:
                    _ole32.CoTaskMemFree(mix_ptr_to_free)
                except Exception:
                    pass
            if sample_event:
                _kernel32.CloseHandle(sample_event)
            if mmcss_handle and _avrt is not None:
                try:
                    _avrt.AvRevertMmThreadCharacteristics(mmcss_handle)
                except Exception:
                    pass
            if com_inited:
                try:
                    _ole32.CoUninitialize()
                except Exception:
                    pass


def get_audio_capabilities() -> dict[str, object]:
    build = _get_win_build_number()
    with _excluded_lock:
        is_host = _is_host_mode
    excl_pid = _get_process_loopback_exclude_pid()
    return {
        "is_windows": _IS_WIN,
        "win_build": build,
        "wasapi_available": _IS_WIN and (_mmdevapi is not None or _ole32 is not None),
        "process_loopback_available": bool(_IS_WIN and build >= 20348 and excl_pid),
        "ducking_available": _IS_WIN,
        "role": "host" if is_host else "client",
    }
