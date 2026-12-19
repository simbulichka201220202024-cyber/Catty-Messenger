import asyncio
import os
from typing import Any

import imageio_ffmpeg
from fastapi import HTTPException, UploadFile

import config
import db

log = config.get_logger("catty.media")


def _delete_upload_files(urls: list[str] | None):
    if not urls:
        return
    base_dir = os.path.realpath(config.UPLOAD_DIR)
    try:
        active_files = db.get_active_upload_filenames()
    except Exception as exc:
        log.warning("Не удалось получить список активных файлов: %s", exc)
        active_files = set()
    for raw in urls:
        if not raw or not isinstance(raw, str):
            continue
        if not raw.startswith("/uploads/"):
            continue
        fname = os.path.basename(raw.split("?", 1)[0])
        if not fname or fname in (".", "..") or fname in active_files:
            continue
        target = os.path.realpath(os.path.join(base_dir, fname))
        if target.startswith(base_dir + os.sep) and os.path.isfile(target):
            try:
                os.remove(target)
            except OSError as exc:
                log.debug("Не удалось удалить файл %s: %s", target, exc)


def compress_video(input_path: str, output_path: str) -> bool:
    import subprocess

    try:
        cmd = [
            imageio_ffmpeg.get_ffmpeg_exe(),
            "-i", input_path,
            "-vf", "scale=-2:720",
            "-c:v", "libx264", "-crf", "20", "-preset", "fast",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", "-y", output_path,
        ]
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=180,
            **config._win_subprocess_kwargs(),
        )
        return True
    except Exception as exc:
        log.warning("Ошибка сжатия видео (%s): %s", input_path, exc)
        try:
            if os.path.exists(output_path):
                os.remove(output_path)
        except OSError as rm_exc:
            log.debug("Не удалось удалить битый файл %s: %s", output_path, rm_exc)
        return False


def compress_image(input_path: str, output_path: str) -> bool:
    import subprocess

    try:
        out_ext = os.path.splitext(output_path)[1].lower()
        cmd = [
            imageio_ffmpeg.get_ffmpeg_exe(),
            "-i", input_path,
            "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease",
        ]
        if out_ext == ".png":
            cmd.extend(["-compression_level", "9", "-y", output_path])
        else:
            cmd.extend(["-q:v", "4", "-y", output_path])
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=45,
            **config._win_subprocess_kwargs(),
        )
        return os.path.exists(output_path) and os.path.getsize(output_path) > 0
    except Exception as exc:
        log.warning("Ошибка сжатия изображения (%s): %s", input_path, exc)
        try:
            if os.path.exists(output_path):
                os.remove(output_path)
        except OSError as rm_exc:
            log.debug("Не удалось удалить битый файл %s: %s", output_path, rm_exc)
        return False


def _sanitize_avatar_image(filepath: str, ext: str):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return
    try:
        with Image.open(filepath) as chk:
            chk.verify()
        with Image.open(filepath) as im:
            if ext == ".gif" and getattr(im, "is_animated", False):
                return
            im = ImageOps.exif_transpose(im)
            fmt = "PNG" if ext == ".png" else ("WEBP" if ext == ".webp" else "JPEG")
            if fmt == "JPEG":
                if im.mode not in ("RGB", "L"):
                    im = im.convert("RGB")
            elif im.mode not in ("RGB", "RGBA", "L", "LA"):
                im = im.convert("RGBA")
            im.thumbnail((512, 512), Image.Resampling.LANCZOS)
            save_kw: dict[str, Any] = {}
            if fmt == "JPEG":
                save_kw = {"quality": 90, "optimize": True}
            elif fmt == "WEBP":
                save_kw = {"quality": 90}
            elif fmt == "PNG":
                save_kw = {"optimize": True}
            im.save(filepath, format=fmt, **save_kw)
    except Exception as exc:
        try:
            if os.path.exists(filepath):
                os.remove(filepath)
        except OSError as rm_exc:
            log.debug("Не удалось удалить повреждённый аватар %s: %s", filepath, rm_exc)
        raise HTTPException(400, "Повреждённый файл изображения") from exc


async def _save_upload_streaming(upload: UploadFile, filepath: str, max_size: int | None) -> int:
    import shutil

    total = 0
    since_disk_check = 0
    chunk_size = 1024 * 1024
    buffer = None
    try:
        buffer = await asyncio.to_thread(open, filepath, "wb")
        while True:
            chunk = await upload.read(chunk_size)
            if not chunk:
                break
            total += len(chunk)
            since_disk_check += len(chunk)
            if max_size is not None and total > max_size:
                raise HTTPException(413, f"Файл больше {max_size // (1024 ** 2)} МБ")
            if since_disk_check >= 16 * 1024 * 1024:
                since_disk_check = 0
                free_bytes = (await asyncio.to_thread(shutil.disk_usage, config.UPLOAD_DIR)).free
                if free_bytes < config.MIN_FREE_AFTER:
                    raise HTTPException(507, "Недостаточно свободного места на диске хоста")
            await asyncio.to_thread(buffer.write, chunk)
        await asyncio.to_thread(buffer.close)
        buffer = None
        return total
    except Exception:
        if buffer is not None:
            try:
                await asyncio.to_thread(buffer.close)
            except Exception:
                pass
        try:
            if os.path.exists(filepath):
                os.remove(filepath)
        except OSError as exc:
            log.debug("Не удалось удалить временный файл %s: %s", filepath, exc)
        raise


def cleanup_stale_chunk_uploads(max_age_sec: float = 24 * 3600):
    import shutil
    import time

    chunk_root = os.path.join(config.UPLOAD_DIR, ".chunks")
    if not os.path.isdir(chunk_root):
        return
    now = time.time()
    try:
        for entry in os.listdir(chunk_root):
            p = os.path.join(chunk_root, entry)
            try:
                st = os.stat(p)
                if now - st.st_mtime > max_age_sec:
                    if os.path.isdir(p):
                        shutil.rmtree(p, ignore_errors=True)
                    else:
                        os.remove(p)
            except OSError as exc:
                log.debug("Ошибка очистки временного чанка %s: %s", p, exc)
    except OSError as exc:
        log.debug("Ошибка чтения каталога чанков %s: %s", chunk_root, exc)


def iter_file_range(filepath: str, start: int, end: int, chunk_size: int = 1024 * 1024):
    with open(filepath, "rb") as f:
        f.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = f.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data
