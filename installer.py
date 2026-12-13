import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

APP_NAME = "Catty Messenger"
APP_PUBLISHER = "Simbi4ot"
INSTALLER_VERSION = "2.6.0"
INSTALLER_BUILD = "13.12.2026"
UNINSTALL_REG_SUBKEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CattyMessenger"
INSTALL_META_FILE = "install_meta.json"

if os.name == "nt":
    APP_DATA_DIR = os.path.join(
        os.environ.get("LOCALAPPDATA") or os.path.expanduser(r"~\AppData\Local"),
        "CattyMessenger",
    )
else:
    APP_DATA_DIR = os.path.join(os.path.expanduser("~/.local/share"), "CattyMessenger")

DEFAULT_INSTALL_DIR = os.path.join(APP_DATA_DIR, "app")
INSTALL_INFO_PATH = os.path.join(APP_DATA_DIR, "install_info.json")


def _parse_semver(ver: str) -> tuple[int, ...]:
    cleaned = re.sub(r"^[vV]", "", (ver or "").strip())
    parts = re.findall(r"\d+", cleaned)
    return tuple(int(p) for p in parts) if parts else (0,)


def _compare_versions(ver_a: str, ver_b: str) -> int:
    a = _parse_semver(ver_a)
    b = _parse_semver(ver_b)
    max_len = max(len(a), len(b))
    ap = a + (0,) * (max_len - len(a))
    bp = b + (0,) * (max_len - len(b))
    if ap > bp:
        return 1
    if ap < bp:
        return -1
    return 0


def _resource_path(relative_path: str) -> str:
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        return os.path.join(str(meipass), relative_path)
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), relative_path)


def _find_payload_dir() -> str | None:
    meipass = getattr(sys, "_MEIPASS", None)
    base_dir = os.path.dirname(os.path.abspath(__file__))
    cwd = os.getcwd()
    candidates = []
    if meipass:
        candidates.append(os.path.join(str(meipass), "payload"))
    candidates.extend([
        os.path.join(base_dir, "payload"),
        os.path.join(base_dir, "dist", "Catty"),
        os.path.join(cwd, "dist", "Catty"),
        os.path.join(base_dir, "Catty"),
    ])
    for cand in candidates:
        if (
            cand
            and os.path.isdir(cand)
            and os.path.isfile(os.path.join(cand, "Catty.exe"))
            and os.path.isdir(os.path.join(cand, "_internal"))
        ):
            return cand
    return None


def _find_payload_source() -> tuple[str, str] | None:
    meipass = getattr(sys, "_MEIPASS", None)
    base_dir = os.path.dirname(os.path.abspath(__file__))
    cwd = os.getcwd()
    zip_candidates = []
    if meipass:
        zip_candidates.append(os.path.join(str(meipass), "payload.zip"))
    zip_candidates.extend([
        os.path.join(base_dir, "payload.zip"),
        os.path.join(base_dir, "build", "payload.zip"),
        os.path.join(cwd, "payload.zip"),
        os.path.join(cwd, "build", "payload.zip"),
    ])
    for zpath in zip_candidates:
        if zpath and os.path.isfile(zpath):
            try:
                with zipfile.ZipFile(zpath, "r") as zf:
                    names = {n.replace("\\", "/").lower() for n in zf.namelist()}
                    if "catty.exe" in names or "catty/catty.exe" in names:
                        return ("zip", zpath)
            except Exception:
                pass
    pdir = _find_payload_dir()
    if pdir:
        return ("dir", pdir)
    return None


def _read_json_safe(path: str) -> dict | None:
    try:
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
                return data if isinstance(data, dict) else None
    except Exception:
        pass
    return None


def _write_json_safe(path: str, data: dict):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _get_registry_install_dir() -> str:
    if os.name != "nt":
        return ""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL_REG_SUBKEY) as key:
            val, _ = winreg.QueryValueEx(key, "InstallLocation")
            if isinstance(val, str) and val.strip():
                return val.strip()
    except Exception:
        pass
    return ""


def _resolve_initial_install_dir() -> str:
    info = _read_json_safe(INSTALL_INFO_PATH)
    if info and isinstance(info.get("install_dir"), str) and info["install_dir"].strip():
        cand = os.path.normpath(info["install_dir"].strip())
        if os.path.isdir(cand) or os.path.isfile(os.path.join(cand, "Catty.exe")):
            return cand
    reg_dir = _get_registry_install_dir()
    if reg_dir:
        cand = os.path.normpath(reg_dir)
        if os.path.isdir(cand) or os.path.isfile(os.path.join(cand, "Catty.exe")):
            return cand
    return DEFAULT_INSTALL_DIR


def inspect_install_dir(target_dir: str, installer_ver: str = INSTALLER_VERSION) -> dict:
    norm_dir = os.path.normpath((target_dir or "").strip() or DEFAULT_INSTALL_DIR)
    exe_path = os.path.join(norm_dir, "Catty.exe")
    internal_dir = os.path.join(norm_dir, "_internal")
    meta = _read_json_safe(os.path.join(norm_dir, INSTALL_META_FILE))
    has_exe = os.path.isfile(exe_path)
    has_internal = os.path.isdir(internal_dir)

    if not has_exe and not (meta and has_internal):
        return {
            "state": "fresh",
            "installed_version": "",
            "install_dir": norm_dir,
            "exe_path": exe_path,
        }

    installed_ver = ""
    if meta and isinstance(meta.get("version"), str) and meta["version"].strip():
        installed_ver = meta["version"].strip().lstrip("vV")
    else:
        info = _read_json_safe(INSTALL_INFO_PATH)
        if (
            info
            and isinstance(info.get("install_dir"), str)
            and os.path.normcase(os.path.normpath(info["install_dir"])) == os.path.normcase(norm_dir)
            and isinstance(info.get("version"), str)
        ):
            installed_ver = info["version"].strip().lstrip("vV")

    if not installed_ver:
        return {
            "state": "upgrade",
            "installed_version": "неизвестна",
            "install_dir": norm_dir,
            "exe_path": exe_path,
        }

    cmp_res = _compare_versions(installer_ver, installed_ver)
    if cmp_res > 0:
        state = "upgrade"
    elif cmp_res < 0:
        state = "downgrade"
    else:
        state = "same"

    return {
        "state": state,
        "installed_version": installed_ver,
        "install_dir": norm_dir,
        "exe_path": exe_path,
    }


def _create_windows_shortcut(lnk_path: str, target_exe: str, args: str = "", icon_path: str = "", desc: str = ""):
    if os.name != "nt":
        return
    os.makedirs(os.path.dirname(lnk_path), exist_ok=True)
    work_dir = os.path.dirname(target_exe)
    ico = icon_path or f"{target_exe},0"

    try:
        import win32com.client  # type: ignore
        shell = win32com.client.Dispatch("WScript.Shell")
        shortcut = shell.CreateShortCut(lnk_path)
        shortcut.TargetPath = target_exe
        shortcut.WorkingDirectory = work_dir
        shortcut.IconLocation = ico
        if args:
            shortcut.Arguments = args
        if desc:
            shortcut.Description = desc
        shortcut.Save()
        return
    except Exception:
        pass

    def _q(val: str) -> str:
        return val.replace("'", "''")

    ps_lines = [
        "$ws = New-Object -ComObject WScript.Shell;",
        f"$s = $ws.CreateShortcut('{_q(lnk_path)}');",
        f"$s.TargetPath = '{_q(target_exe)}';",
        f"$s.WorkingDirectory = '{_q(work_dir)}';",
        f"$s.IconLocation = '{_q(ico)}';",
    ]
    if args:
        ps_lines.append(f"$s.Arguments = '{_q(args)}';")
    if desc:
        ps_lines.append(f"$s.Description = '{_q(desc)}';")
    ps_lines.append("$s.Save()")
    ps_cmd = " ".join(ps_lines)

    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_cmd],
        creationflags=flags,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=8,
    )


def _desktop_shortcut_path() -> str:
    return os.path.join(os.path.expanduser("~"), "Desktop", f"{APP_NAME}.lnk")


def _start_menu_folder_path() -> str:
    appdata = os.environ.get("APPDATA") or os.path.expanduser(r"~\AppData\Roaming")
    return os.path.join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", APP_NAME)


def _register_windows_uninstall(install_dir: str, target_exe: str, version: str):
    if os.name != "nt":
        return
    try:
        import winreg
        total_bytes = 0
        for root_d, _dirs, files in os.walk(install_dir):
            for fn in files:
                try:
                    total_bytes += os.path.getsize(os.path.join(root_d, fn))
                except OSError:
                    pass
        est_kb = max(1024, total_bytes // 1024)
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_REG_SUBKEY) as key:
            winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, APP_NAME)
            winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, version)
            winreg.SetValueEx(key, "Publisher", 0, winreg.REG_SZ, APP_PUBLISHER)
            winreg.SetValueEx(key, "InstallLocation", 0, winreg.REG_SZ, install_dir)
            winreg.SetValueEx(key, "DisplayIcon", 0, winreg.REG_SZ, f"{target_exe},0")
            winreg.SetValueEx(key, "UninstallString", 0, winreg.REG_SZ, f'"{target_exe}" --uninstall "{install_dir}"')
            winreg.SetValueEx(key, "QuietUninstallString", 0, winreg.REG_SZ, f'"{target_exe}" --uninstall "{install_dir}"')
            winreg.SetValueEx(key, "EstimatedSize", 0, winreg.REG_DWORD, int(est_kb))
            winreg.SetValueEx(key, "NoModify", 0, winreg.REG_DWORD, 1)
            winreg.SetValueEx(key, "NoRepair", 0, winreg.REG_DWORD, 1)
    except Exception:
        pass


def _unregister_windows_uninstall():
    if os.name != "nt":
        return
    try:
        import winreg
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, UNINSTALL_REG_SUBKEY)
    except Exception:
        pass


def _stop_running_catty():
    if os.name != "nt":
        return
    try:
        from ctypes import wintypes

        TH32CS_SNAPPROCESS = 0x00000002
        PROCESS_TERMINATE = 0x0001
        SYNCHRONIZE = 0x00100000
        INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
        WM_CLOSE = 0x0010

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.POINTER(ctypes.c_ulong)),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", wintypes.LONG),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        k32 = ctypes.windll.kernel32
        u32 = ctypes.windll.user32
        cur_pid = os.getpid()

        def _find_catty_pids() -> list[int]:
            pids: list[int] = []
            snap = k32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
            if snap == INVALID_HANDLE_VALUE:
                return pids
            try:
                entry = PROCESSENTRY32W()
                entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
                if k32.Process32FirstW(snap, ctypes.byref(entry)):
                    while True:
                        if entry.th32ProcessID != cur_pid and entry.szExeFile.lower() == "catty.exe":
                            pids.append(int(entry.th32ProcessID))
                        if not k32.Process32NextW(snap, ctypes.byref(entry)):
                            break
            finally:
                k32.CloseHandle(snap)
            return pids

        target_pids = set(_find_catty_pids())
        if not target_pids:
            return

        WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def _enum_cb(hwnd, _lp):
            wpid = wintypes.DWORD(0)
            u32.GetWindowThreadProcessId(hwnd, ctypes.byref(wpid))
            if wpid.value in target_pids:
                u32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
            return True

        try:
            u32.EnumWindows(WNDENUMPROC(_enum_cb), 0)
        except Exception:
            pass

        deadline = time.monotonic() + 1.2
        while time.monotonic() < deadline:
            remaining = _find_catty_pids()
            if not remaining:
                return
            time.sleep(0.15)

        terminated = False
        for pid in _find_catty_pids():
            proc = k32.OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, False, pid)
            if proc:
                try:
                    k32.TerminateProcess(proc, 0)
                    terminated = True
                finally:
                    k32.CloseHandle(proc)
        if terminated:
            time.sleep(0.5)
    except Exception:
        pass


def _collect_copy_plan(payload_dir: str) -> list[tuple[str, str]]:
    items: list[tuple[str, str]] = []
    for root_d, _dirs, files in os.walk(payload_dir):
        rel_root = os.path.relpath(root_d, payload_dir)
        for fn in files:
            src = os.path.join(root_d, fn)
            rel = fn if rel_root == "." else os.path.join(rel_root, fn)
            items.append((src, rel))
    return items


def _extract_payload_zip(zip_path: str, target_dir: str, on_progress=None):
    target_abs = os.path.abspath(target_dir)
    with zipfile.ZipFile(zip_path, "r") as zf:
        entries = [info for info in zf.infolist() if not info.is_dir()]
        has_catty_prefix = any(
            info.filename.replace("\\", "/").lower().startswith("catty/")
            for info in entries
        ) and all(
            info.filename.replace("\\", "/").lower().startswith("catty/")
            for info in entries
        )
        total = max(1, len(entries))
        for idx, info in enumerate(entries, 1):
            rel = info.filename.replace("\\", "/").lstrip("/")
            if has_catty_prefix and rel.lower().startswith("catty/"):
                rel = rel[6:]
            if not rel:
                continue
            dst = os.path.abspath(os.path.join(target_abs, rel))
            if not (dst == target_abs or dst.startswith(target_abs + os.sep)):
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(info, "r") as src_f, open(dst, "wb") as dst_f:
                shutil.copyfileobj(src_f, dst_f, 256 * 1024)
            if on_progress and (idx % 12 == 0 or idx == total):
                pct = 12 + int((idx / total) * 73)
                on_progress(pct, f"Распаковка файлов ({idx}/{total})...")


def _perform_install(
    payload_source,
    target_dir: str,
    add_desktop: bool,
    add_start_menu: bool,
    on_progress=None,
):
    if isinstance(payload_source, str):
        kind = "zip" if payload_source.lower().endswith(".zip") else "dir"
        payload_path = payload_source
    else:
        kind, payload_path = payload_source

    target_dir = os.path.normpath(target_dir)
    os.makedirs(target_dir, exist_ok=True)
    if shutil.disk_usage(target_dir).free < 200 * 1024 * 1024:
        raise RuntimeError("Недостаточно свободного места на диске (требуется минимум 200 МБ).")
    if on_progress:
        on_progress(5, "Закрытие запущенного Catty Messenger...")
    _stop_running_catty()

    old_internal = os.path.join(target_dir, "_internal")
    bak_internal = os.path.join(target_dir, "_internal_old_bak")
    if os.path.isdir(bak_internal):
        shutil.rmtree(bak_internal, ignore_errors=True)
    moved_bak = False
    if os.path.isdir(old_internal):
        if on_progress:
            on_progress(10, "Подготовка системных файлов...")
        try:
            os.replace(old_internal, bak_internal)
            moved_bak = True
        except OSError:
            shutil.rmtree(old_internal, ignore_errors=True)

    try:
        if kind == "zip":
            _extract_payload_zip(payload_path, target_dir, on_progress=on_progress)
        else:
            plan = _collect_copy_plan(payload_path)
            total = max(1, len(plan))
            for idx, (src, rel) in enumerate(plan, 1):
                dst = os.path.join(target_dir, rel)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copy2(src, dst)
                if on_progress and (idx % 12 == 0 or idx == total):
                    pct = 12 + int((idx / total) * 73)
                    on_progress(pct, f"Копирование файлов ({idx}/{total})...")

        target_exe = os.path.join(target_dir, "Catty.exe")
        if not os.path.isfile(target_exe):
            raise RuntimeError("После копирования не найден Catty.exe")
    except Exception:
        if moved_bak and os.path.isdir(bak_internal):
            try:
                if os.path.isdir(old_internal):
                    shutil.rmtree(old_internal, ignore_errors=True)
                os.replace(bak_internal, old_internal)
            except OSError:
                pass
        raise
    else:
        if moved_bak and os.path.isdir(bak_internal):
            shutil.rmtree(bak_internal, ignore_errors=True)

    if on_progress:
        on_progress(88, "Сохранение информации о версии...")
    meta = {
        "app": APP_NAME,
        "publisher": APP_PUBLISHER,
        "version": INSTALLER_VERSION,
        "build": INSTALLER_BUILD,
        "installed_at": int(time.time()),
    }
    _write_json_safe(os.path.join(target_dir, INSTALL_META_FILE), meta)
    _write_json_safe(
        INSTALL_INFO_PATH,
        {
            "install_dir": target_dir,
            "version": INSTALLER_VERSION,
            "build": INSTALLER_BUILD,
            "publisher": APP_PUBLISHER,
        },
    )

    if on_progress:
        on_progress(92, "Регистрация деинсталлятора в Windows...")
    _register_windows_uninstall(target_dir, target_exe, INSTALLER_VERSION)

    if add_desktop:
        if on_progress:
            on_progress(95, "Создание ярлыка на Рабочем столе...")
        _create_windows_shortcut(
            _desktop_shortcut_path(),
            target_exe,
            desc=f"{APP_NAME} от {APP_PUBLISHER}",
        )

    if add_start_menu:
        if on_progress:
            on_progress(98, "Добавление ярлыка в меню «Пуск»...")
        sm_dir = _start_menu_folder_path()
        old_uninst_lnk = os.path.join(sm_dir, f"Удалить {APP_NAME}.lnk")
        if os.path.isfile(old_uninst_lnk):
            try:
                os.remove(old_uninst_lnk)
            except OSError:
                pass
        _create_windows_shortcut(
            os.path.join(sm_dir, f"{APP_NAME}.lnk"),
            target_exe,
            desc=f"{APP_NAME} от {APP_PUBLISHER}",
        )
        _create_windows_shortcut(
            os.path.join(sm_dir, "Выбор режима запуска.lnk"),
            target_exe,
            args="--choose-mode",
            desc=f"Открыть выбор режима Хост/Клиент ({APP_NAME})",
        )

    if on_progress:
        on_progress(100, f"Catty Messenger v{INSTALLER_VERSION} от {APP_PUBLISHER} успешно установлен!")
    return target_exe


def _remove_shortcuts():
    try:
        desk = _desktop_shortcut_path()
        if os.path.isfile(desk):
            os.remove(desk)
    except OSError:
        pass
    try:
        sm_dir = _start_menu_folder_path()
        if os.path.isdir(sm_dir):
            shutil.rmtree(sm_dir, ignore_errors=True)
    except OSError:
        pass


def _launch_uninstall_cleanup(target_dir: str, remove_user_data: bool):
    _stop_running_catty()
    _remove_shortcuts()
    _unregister_windows_uninstall()
    if not remove_user_data and os.path.isfile(INSTALL_INFO_PATH):
        try:
            os.remove(INSTALL_INFO_PATH)
        except OSError:
            pass

    if os.name == "nt":
        tmp_dir = tempfile.gettempdir()
        pid = os.getpid()
        bat_path = os.path.join(tmp_dir, f"catty_uninstall_{pid}.bat")
        norm_target = os.path.normpath(target_dir)
        norm_data = os.path.normpath(APP_DATA_DIR)
        remove_data_cmd = ""
        if remove_user_data:
            remove_data_cmd = f'if exist "{norm_data}" rmdir /S /Q "{norm_data}" >nul 2>&1\r\n'
        bat_content = (
            "@echo off\r\n"
            "chcp 65001 >nul\r\n"
            ":waitloop\r\n"
            f'tasklist /FI "PID eq {pid}" /FO CSV /NH 2>nul | findstr /R /C:",\\"{pid}\\"," >nul\r\n'
            "if not errorlevel 1 (\r\n"
            "  timeout /t 1 /nobreak >nul\r\n"
            "  goto waitloop\r\n"
            ")\r\n"
            "timeout /t 1 /nobreak >nul\r\n"
            f'if exist "{norm_target}" rmdir /S /Q "{norm_target}" >nul 2>&1\r\n'
            f"{remove_data_cmd}"
            'del /F /Q "%~f0"\r\n'
        )
        with open(bat_path, "w", encoding="utf-8") as bf:
            bf.write(bat_content)
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.Popen(["cmd.exe", "/c", bat_path], creationflags=flags, close_fds=True)


def run_uninstaller_ui(explicit_dir: str = ""):
    target_dir = os.path.normpath(explicit_dir.strip()) if explicit_dir.strip() else _resolve_initial_install_dir()
    root = tk.Tk()
    root.title(f"Удаление {APP_NAME} от {APP_PUBLISHER}")
    root.geometry("500x330")
    root.resizable(False, False)
    root.configure(bg="#0b1120")

    try:
        ico = _resource_path("icon.ico")
        if os.path.isfile(ico):
            root.iconbitmap(ico)
    except Exception:
        pass

    tk.Label(
        root,
        text=f"Удаление {APP_NAME}",
        font=("Segoe UI", 16, "bold"),
        bg="#0b1120",
        fg="#f1f5f9",
    ).pack(pady=(18, 4))

    tk.Label(
        root,
        text=f"Разработчик: {APP_PUBLISHER}",
        font=("Segoe UI", 10),
        bg="#0b1120",
        fg="#94a3b8",
    ).pack(pady=(0, 14))

    card = tk.Frame(root, bg="#1a253b", highlightbackground="#2a3a58", highlightthickness=1)
    card.pack(fill="x", padx=24, pady=4)

    tk.Label(
        card,
        text="Папка программы для удаления:",
        font=("Segoe UI", 9, "bold"),
        bg="#1a253b",
        fg="#94a3b8",
        anchor="w",
    ).pack(fill="x", padx=14, pady=(12, 2))

    tk.Label(
        card,
        text=target_dir,
        font=("Consolas", 9),
        bg="#1a253b",
        fg="#e2e8f0",
        anchor="w",
        wraplength=400,
    ).pack(fill="x", padx=14, pady=(0, 12))

    del_data_var = tk.BooleanVar(value=False)
    tk.Checkbutton(
        root,
        text="Удалить также переписки, ключи E2EE и настройки (LocalAppData)",
        variable=del_data_var,
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#cbd5e1",
        activebackground="#0b1120",
        activeforeground="#ffffff",
        selectcolor="#1a253b",
    ).pack(anchor="w", padx=24, pady=(12, 16))

    btn_row = tk.Frame(root, bg="#0b1120")
    btn_row.pack(side="bottom", fill="x", padx=24, pady=(0, 18))

    def _on_uninstall():
        del_data = bool(del_data_var.get())
        if del_data:
            if not messagebox.askyesno(
                "Подтверждение",
                "Вы уверены, что хотите безвозвратно удалить также базу переписок и ключи шифрования?",
                parent=root,
            ):
                return
        _launch_uninstall_cleanup(target_dir, del_data)
        messagebox.showinfo(
            "Удаление завершено",
            f"{APP_NAME} успешно удалён с компьютера.",
            parent=root,
        )
        root.destroy()

    tk.Button(
        btn_row,
        text="Отмена",
        command=root.destroy,
        font=("Segoe UI", 10, "bold"),
        bg="#1e293b",
        fg="#e2e8f0",
        activebackground="#334155",
        activeforeground="#ffffff",
        relief="flat",
        padx=18,
        pady=8,
        cursor="hand2",
    ).pack(side="left")

    tk.Button(
        btn_row,
        text="🗑️ Удалить программу",
        command=_on_uninstall,
        font=("Segoe UI", 10, "bold"),
        bg="#dc2626",
        fg="#ffffff",
        activebackground="#b91c1c",
        activeforeground="#ffffff",
        relief="flat",
        padx=18,
        pady=8,
        cursor="hand2",
    ).pack(side="right")

    root.update_idletasks()
    root.geometry(f"{max(500, root.winfo_reqwidth())}x{max(330, root.winfo_reqheight() + 8)}")
    root.mainloop()


def run_installer_ui():
    payload_source = _find_payload_source()
    root = tk.Tk()
    root.title(f"Установщик {APP_NAME} от {APP_PUBLISHER} v{INSTALLER_VERSION}")
    root.geometry("600x560")
    root.resizable(False, False)
    root.configure(bg="#0b1120")

    try:
        ico = _resource_path("icon.ico")
        if os.path.isfile(ico):
            root.iconbitmap(ico)
    except Exception:
        pass

    style = ttk.Style(root)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure(
        "Catty.Horizontal.TProgressbar",
        troughcolor="#0d1526",
        background="#3b82f6",
        bordercolor="#1a253b",
        lightcolor="#3b82f6",
        darkcolor="#2563eb",
        thickness=10,
    )

    # Header (auto-height so multi-line titles never push or clip)
    hdr = tk.Frame(root, bg="#131c2e")
    hdr.pack(fill="x")

    tk.Label(
        hdr,
        text=f"🐱 Вас приветствует установщик {APP_NAME} от {APP_PUBLISHER}",
        font=("Segoe UI", 13, "bold"),
        bg="#131c2e",
        fg="#f1f5f9",
        anchor="w",
        justify="left",
        wraplength=556,
    ).pack(fill="x", padx=22, pady=(16, 4))

    tk.Label(
        hdr,
        text=f"Официальный установщик от разработчика {APP_PUBLISHER} · Версия v{INSTALLER_VERSION} ({INSTALLER_BUILD})",
        font=("Segoe UI", 9),
        bg="#131c2e",
        fg="#94a3b8",
        anchor="w",
    ).pack(fill="x", padx=22, pady=(0, 14))

    # Action buttons pinned at bottom BEFORE body so they are never clipped
    footer = tk.Frame(root, bg="#0b1120")
    footer.pack(side="bottom", fill="x", padx=22, pady=(6, 18))

    body = tk.Frame(root, bg="#0b1120")
    body.pack(fill="both", expand=True, padx=22, pady=(14, 6))

    # Status Banner
    status_card = tk.Frame(body, bg="#1a253b", highlightbackground="#2a3a58", highlightthickness=1)
    status_card.pack(fill="x", pady=(0, 12))

    status_badge_lbl = tk.Label(
        status_card,
        text="Проверка папки установки...",
        font=("Segoe UI", 10, "bold"),
        bg="#1a253b",
        fg="#3b82f6",
        anchor="w",
    )
    status_badge_lbl.pack(fill="x", padx=14, pady=(10, 2))

    status_desc_lbl = tk.Label(
        status_card,
        text="Выберите папку ниже и нажмите кнопку действия.",
        font=("Segoe UI", 9),
        bg="#1a253b",
        fg="#cbd5e1",
        anchor="w",
        wraplength=488,
    )
    status_desc_lbl.pack(fill="x", padx=14, pady=(0, 10))

    # Install Path
    tk.Label(
        body,
        text="Папка установки (по умолчанию LocalAppData):",
        font=("Segoe UI", 9, "bold"),
        bg="#0b1120",
        fg="#cbd5e1",
        anchor="w",
    ).pack(fill="x", pady=(0, 4))

    path_row = tk.Frame(body, bg="#0b1120")
    path_row.pack(fill="x", pady=(0, 12))

    path_var = tk.StringVar(value=_resolve_initial_install_dir())
    path_entry = tk.Entry(
        path_row,
        textvariable=path_var,
        font=("Segoe UI", 10),
        bg="#0d1526",
        fg="#f1f5f9",
        insertbackground="#f1f5f9",
        relief="flat",
        highlightbackground="#2a3a58",
        highlightthickness=1,
    )
    path_entry.pack(side="left", fill="x", expand=True, ipady=6, padx=(0, 8))

    def _browse_dir():
        chosen = filedialog.askdirectory(
            parent=root,
            initialdir=path_var.get() or APP_DATA_DIR,
            title=f"Выберите папку для установки {APP_NAME}",
        )
        if chosen:
            chosen_norm = os.path.normpath(chosen)
            if os.path.basename(chosen_norm).lower() not in ("catty", "cattymessenger", "app"):
                if not os.path.isfile(os.path.join(chosen_norm, "Catty.exe")):
                    chosen_norm = os.path.join(chosen_norm, "CattyMessenger")
            path_var.set(chosen_norm)

    browse_btn = tk.Button(
        path_row,
        text="Обзор…",
        command=_browse_dir,
        font=("Segoe UI", 9, "bold"),
        bg="#1a253b",
        fg="#f1f5f9",
        activebackground="#23304c",
        activeforeground="#ffffff",
        relief="flat",
        padx=14,
        pady=6,
        cursor="hand2",
    )
    browse_btn.pack(side="right")

    # Options
    opts_frame = tk.Frame(body, bg="#131c2e", highlightbackground="#2a3a58", highlightthickness=1)
    opts_frame.pack(fill="x", pady=(0, 14))

    var_desktop = tk.BooleanVar(value=True)
    var_start_menu = tk.BooleanVar(value=True)
    var_autolaunch = tk.BooleanVar(value=True)

    chk_cfg = {
        "font": ("Segoe UI", 9),
        "bg": "#131c2e",
        "fg": "#e2e8f0",
        "activebackground": "#131c2e",
        "activeforeground": "#ffffff",
        "selectcolor": "#0b1120",
        "anchor": "w",
    }
    cb_desktop = tk.Checkbutton(opts_frame, text="Создать ярлык на Рабочем столе", variable=var_desktop, **chk_cfg)
    cb_desktop.pack(fill="x", padx=12, pady=(8, 2))
    cb_start = tk.Checkbutton(opts_frame, text="Добавить ярлык в меню «Пуск»", variable=var_start_menu, **chk_cfg)
    cb_start.pack(fill="x", padx=12, pady=2)
    cb_launch = tk.Checkbutton(opts_frame, text=f"Запустить {APP_NAME} после завершения", variable=var_autolaunch, **chk_cfg)
    cb_launch.pack(fill="x", padx=12, pady=(2, 6))

    tk.Label(
        opts_frame,
        text="🔒 Все переписки и ключи хранятся отдельно в LocalAppData и не пропадут.",
        font=("Segoe UI", 8),
        bg="#131c2e",
        fg="#94a3b8",
        anchor="w",
    ).pack(fill="x", padx=14, pady=(0, 8))

    # Progress
    progress_var = tk.IntVar(value=0)
    progress_lbl = tk.Label(
        body,
        text="Готово к действию.",
        font=("Segoe UI", 9),
        bg="#0b1120",
        fg="#94a3b8",
        anchor="w",
    )
    progress_lbl.pack(fill="x", pady=(0, 4))

    progress_bar = ttk.Progressbar(
        body,
        orient="horizontal",
        mode="determinate",
        maximum=100,
        variable=progress_var,
        style="Catty.Horizontal.TProgressbar",
    )
    progress_bar.pack(fill="x", pady=(0, 6))

    is_busy = {"val": False}
    current_info = {"data": inspect_install_dir(path_var.get())}

    close_btn = tk.Button(
        footer,
        text="Закрыть",
        command=root.destroy,
        font=("Segoe UI", 10),
        bg="#1a253b",
        fg="#cbd5e1",
        activebackground="#23304c",
        activeforeground="#ffffff",
        relief="flat",
        padx=16,
        pady=8,
        cursor="hand2",
    )
    close_btn.pack(side="left")

    secondary_btn = tk.Button(
        footer,
        text="Переустановить",
        font=("Segoe UI", 9, "bold"),
        bg="#1e293b",
        fg="#e2e8f0",
        activebackground="#334155",
        activeforeground="#ffffff",
        relief="flat",
        padx=14,
        pady=8,
        cursor="hand2",
    )

    primary_btn = tk.Button(
        footer,
        text="Установить",
        font=("Segoe UI", 10, "bold"),
        bg="#3b82f6",
        fg="#ffffff",
        activebackground="#2563eb",
        activeforeground="#ffffff",
        relief="flat",
        padx=22,
        pady=8,
        cursor="hand2",
    )
    primary_btn.pack(side="right")

    def _refresh_state(*_args):
        if is_busy["val"]:
            return
        info = inspect_install_dir(path_var.get())
        current_info["data"] = info
        st = info["state"]
        iv = info["installed_version"]

        secondary_btn.pack_forget()

        if not payload_source:
            status_badge_lbl.config(text="⚠️ Не найден пакет файлов Catty", fg="#f87171")
            status_desc_lbl.config(text="Для сборки установщика сначала соберите dist\\Catty (--onedir).")
            primary_btn.config(text="Нет файлов", state="disabled", bg="#334155")
            return

        primary_btn.config(state="normal")
        if st == "fresh":
            status_badge_lbl.config(text=f"✨ Новая установка v{INSTALLER_VERSION}", fg="#60a5fa")
            status_desc_lbl.config(text=f"{APP_NAME} ещё не установлен в эту папку. Нажмите «Установить».")
            primary_btn.config(text="Установить", bg="#3b82f6", activebackground="#2563eb")
        elif st == "upgrade":
            status_badge_lbl.config(text=f"⬆️ Доступно обновление (установлена v{iv})", fg="#34d399")
            status_desc_lbl.config(
                text=f"Будет выполнено обновление до v{INSTALLER_VERSION}. Все переписки и ключи сохранятся."
            )
            primary_btn.config(text="Обновить", bg="#10b981", activebackground="#059669")
        elif st == "same":
            status_badge_lbl.config(text=f"✅ Уже установлена актуальная версия v{iv}", fg="#34d399")
            status_desc_lbl.config(
                text=f"В этой папке уже стоит {APP_NAME} v{iv} от {APP_PUBLISHER}. Можно сразу открыть или переустановить."
            )
            primary_btn.config(text="Открыть", bg="#3b82f6", activebackground="#2563eb")
            secondary_btn.pack(side="right", padx=(0, 8))
        else:
            status_badge_lbl.config(text=f"⚠️ Установлена более новая версия v{iv}", fg="#fbbf24")
            status_desc_lbl.config(
                text=f"Этот установщик содержит более старую версию v{INSTALLER_VERSION}. Нажмите «Откат версии» при необходимости."
            )
            primary_btn.config(text="Откат версии", bg="#d97706", activebackground="#b45309")

    def _set_controls_enabled(enabled: bool):
        st = "normal" if enabled else "disabled"
        for w in (path_entry, browse_btn, cb_desktop, cb_start, cb_launch, primary_btn, secondary_btn, close_btn):
            w.config(state=st)

    def _start_install_action(force_reinstall: bool = False):
        if is_busy["val"] or not payload_source:
            return
        info = current_info["data"]
        if info["state"] == "same" and not force_reinstall:
            exe = info["exe_path"]
            if os.path.isfile(exe):
                subprocess.Popen([exe], cwd=info["install_dir"], close_fds=True)
                root.destroy()
                return
        if info["state"] == "downgrade":
            ok = messagebox.askyesno(
                "Откат версии",
                f"Сейчас установлена более новая версия v{info['installed_version']}.\n\n"
                f"Точно выполнить откат версии до v{INSTALLER_VERSION}?\n"
                "Чаты и ключи сохранятся.",
                parent=root,
            )
            if not ok:
                return

        target_dir = info["install_dir"]
        add_desk = bool(var_desktop.get())
        add_sm = bool(var_start_menu.get())
        auto_run = bool(var_autolaunch.get())

        is_busy["val"] = True
        _set_controls_enabled(False)
        progress_var.set(2)
        progress_lbl.config(text="Начинаем установку...", fg="#e2e8f0")

        def _worker():
            try:
                def _cb(pct: int, msg: str):
                    root.after(0, lambda p=pct, m=msg: (progress_var.set(p), progress_lbl.config(text=m)))

                exe_out = _perform_install(payload_source, target_dir, add_desk, add_sm, on_progress=_cb)

                def _done():
                    is_busy["val"] = False
                    _set_controls_enabled(True)
                    _refresh_state()
                    if auto_run and os.path.isfile(exe_out):
                        subprocess.Popen([exe_out], cwd=target_dir, close_fds=True)
                        root.destroy()
                    else:
                        messagebox.showinfo(
                            "Готово",
                            f"{APP_NAME} v{INSTALLER_VERSION} от {APP_PUBLISHER} установлен!",
                            parent=root,
                        )

                root.after(0, _done)
            except Exception as err:
                def _fail():
                    is_busy["val"] = False
                    _set_controls_enabled(True)
                    progress_lbl.config(text=f"Ошибка: {err}", fg="#f87171")
                    messagebox.showerror("Ошибка установки", str(err), parent=root)

                root.after(0, _fail)

        threading.Thread(target=_worker, daemon=True).start()

    primary_btn.config(command=lambda: _start_install_action(force_reinstall=False))
    secondary_btn.config(command=lambda: _start_install_action(force_reinstall=True))
    path_var.trace_add("write", _refresh_state)
    _refresh_state()

    root.update_idletasks()
    req_w = max(600, root.winfo_reqwidth())
    req_h = max(550, root.winfo_reqheight() + 8)
    root.geometry(f"{req_w}x{req_h}")
    root.mainloop()


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--uninstall":
        explicit = sys.argv[2] if len(sys.argv) >= 3 else ""
        run_uninstaller_ui(explicit)
    else:
        run_installer_ui()
