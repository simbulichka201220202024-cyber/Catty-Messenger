import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing
from datetime import datetime

log = logging.getLogger("catty.db")

_UPLOAD_URL_RE = re.compile(r"/uploads/[^\s\"'<>\\]+")
_SESSION_HASH_RE = re.compile(r"^[0-9a-f]{64}$")


def _extract_upload_urls(text: str | None) -> list[str]:
    if not text or "/uploads/" not in text:
        return []
    found: list[str] = []
    for m in _UPLOAD_URL_RE.findall(text):
        clean = m.split("?", 1)[0].rstrip(".,;)]}")
        if clean.startswith("/uploads/") and clean not in found:
            found.append(clean)
    return found


def _escape_like_literal(value: str) -> str:
    return (value or "").replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

_base = os.getenv("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".local", "share")
APP_DATA = os.path.join(_base, "CattyMessenger")
os.makedirs(APP_DATA, exist_ok=True)
DB = os.path.join(APP_DATA, "chat.db")


def _connect():
    con = sqlite3.connect(DB, timeout=10.0)
    try:
        con.execute("PRAGMA busy_timeout=5000")
        con.execute("PRAGMA foreign_keys=ON")
    except sqlite3.Error as exc:
        log.warning("Ошибка применения PRAGMA при подключении к БД: %s", exc)
    return con


def init_db():
    with closing(_connect()) as con, con:
        try:
            con.execute("PRAGMA journal_mode=WAL")
        except sqlite3.Error as exc:
            log.warning("Не удалось включить WAL режим SQLite: %s", exc)

        # 1. Пользователи
        con.execute("""CREATE TABLE IF NOT EXISTS users (
            username TEXT PRIMARY KEY,
            password TEXT NOT NULL,
            avatar TEXT DEFAULT '',
            bio TEXT DEFAULT '',
            created_at TEXT,
            role TEXT DEFAULT 'user',
            is_banned INTEGER DEFAULT 0)""")

        # 2. Сообщения (1-на-1)
        con.execute("""CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender TEXT NOT NULL,
            receiver TEXT NOT NULL,
            text TEXT NOT NULL,
            msg_type TEXT DEFAULT 'text',
            is_read INTEGER DEFAULT 0,
            is_delivered INTEGER DEFAULT 0,
            created_at TEXT NOT NULL)""")

        # 3. Реакции
        con.execute("""CREATE TABLE IF NOT EXISTS reactions (
            msg_id INTEGER,
            username TEXT,
            emoji TEXT,
            PRIMARY KEY (msg_id, username),
            FOREIGN KEY (msg_id) REFERENCES messages(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 4. Скрытые сообщения (удалить у себя)
        con.execute("""CREATE TABLE IF NOT EXISTS hidden_messages (
            msg_id INTEGER,
            username TEXT,
            PRIMARY KEY (msg_id, username),
            FOREIGN KEY (msg_id) REFERENCES messages(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 5. Публичные ключи для E2EE
        con.execute("""CREATE TABLE IF NOT EXISTS public_keys (
            username TEXT PRIMARY KEY,
            public_key TEXT NOT NULL,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 6. Забаненные IP
        con.execute("""CREATE TABLE IF NOT EXISTS banned_ips (
            ip TEXT PRIMARY KEY)""")

        # 7. Персистентные сессии
        con.execute("""CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            created_at REAL NOT NULL,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 8. Группы
        con.execute("""CREATE TABLE IF NOT EXISTS groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            owner TEXT NOT NULL,
            avatar TEXT DEFAULT '',
            created_at TEXT NOT NULL)""")

        # 9. Участники групп
        con.execute("""CREATE TABLE IF NOT EXISTS group_members (
            group_id INTEGER NOT NULL,
            username TEXT NOT NULL,
            role TEXT DEFAULT 'member',
            joined_at TEXT NOT NULL,
            PRIMARY KEY (group_id, username),
            FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 10. Групповые сообщения
        con.execute("""CREATE TABLE IF NOT EXISTS group_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            group_id INTEGER NOT NULL,
            sender TEXT NOT NULL,
            text TEXT NOT NULL,
            msg_type TEXT DEFAULT 'text',
            created_at TEXT NOT NULL,
            FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE)""")

        # 11. Реакции на групповые сообщения
        con.execute("""CREATE TABLE IF NOT EXISTS group_reactions (
            msg_id INTEGER NOT NULL,
            username TEXT NOT NULL,
            emoji TEXT NOT NULL,
            PRIMARY KEY (msg_id, username),
            FOREIGN KEY (msg_id) REFERENCES group_messages(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 12. Закреплённые сообщения (ЛС и группы)
        con.execute("""CREATE TABLE IF NOT EXISTS pinned_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            scope_type TEXT NOT NULL,
            scope_key TEXT NOT NULL,
            msg_id INTEGER NOT NULL,
            pinned_by TEXT NOT NULL,
            pinned_at TEXT NOT NULL,
            UNIQUE(scope_type, scope_key, msg_id))""")

        # 13. Опросы в группах
        con.execute("""CREATE TABLE IF NOT EXISTS polls (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            group_id INTEGER NOT NULL,
            creator TEXT NOT NULL,
            question TEXT NOT NULL,
            options_json TEXT NOT NULL,
            multi_choice INTEGER DEFAULT 0,
            is_anonymous INTEGER DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE)""")

        # 14. Голоса в опросах
        con.execute("""CREATE TABLE IF NOT EXISTS poll_votes (
            poll_id INTEGER NOT NULL,
            option_idx INTEGER NOT NULL,
            username TEXT NOT NULL,
            PRIMARY KEY (poll_id, option_idx, username),
            FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 15. Прочитанность сообщений в группах (для точных счётчиков непрочитанных)
        con.execute("""CREATE TABLE IF NOT EXISTS group_read_state (
            group_id INTEGER NOT NULL,
            username TEXT NOT NULL,
            last_read_msg_id INTEGER DEFAULT 0,
            PRIMARY KEY (group_id, username),
            FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 16. История публичных ключей для поддержки ротации ключей E2EE
        con.execute("""CREATE TABLE IF NOT EXISTS public_key_history (
            username TEXT NOT NULL,
            kid TEXT NOT NULL,
            public_key TEXT NOT NULL,
            created_at REAL NOT NULL,
            PRIMARY KEY (username, kid),
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 17. Зашифрованная резервная копия связки ключей пользователя (шифруется паролем на клиенте)
        con.execute("""CREATE TABLE IF NOT EXISTS user_key_backups (
            username TEXT PRIMARY KEY,
            backup_json TEXT NOT NULL,
            pub_fingerprint TEXT DEFAULT '',
            updated_at REAL NOT NULL,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 18. Персональные настройки пользователя (тема, шрифты, шумодав, автозагрузка, папки)
        con.execute("""CREATE TABLE IF NOT EXISTS user_settings (
            username TEXT PRIMARY KEY,
            settings_json TEXT NOT NULL,
            updated_at REAL NOT NULL,
            FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE)""")

        # 19. Системные метаданные приложения (ссылка удалённого версионирования и т.п.)
        con.execute("""CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL)""")

        # 20. Учёт владельцев загруженных файлов для контроля доступа
        con.execute("""CREATE TABLE IF NOT EXISTS uploads_meta (
            filename TEXT PRIMARY KEY,
            uploader TEXT NOT NULL,
            created_at REAL NOT NULL)""")

        # Миграция существующих публичных ключей в историю
        now_ts = time.time()
        for uname, pk in con.execute("SELECT username, public_key FROM public_keys").fetchall():
            if pk:
                con.execute(
                    "INSERT OR IGNORE INTO public_key_history (username, kid, public_key, created_at) VALUES (?, ?, ?, ?)",
                    (uname, _compute_kid(pk), pk, now_ts),
                )

        # Миграции для старых баз
        for alter in (
            "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'",
            "ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0",
            "ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''",
            "ALTER TABLE users ADD COLUMN created_at TEXT",
            "ALTER TABLE users ADD COLUMN last_active_at REAL DEFAULT 0",
            "ALTER TABLE users ADD COLUMN inactivity_delete_days INTEGER DEFAULT 0",
            "ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''",
            "ALTER TABLE users ADD COLUMN nickname TEXT DEFAULT ''",
            "ALTER TABLE users ADD COLUMN birthday TEXT DEFAULT ''",
            "ALTER TABLE users ADD COLUMN onboarding_done INTEGER DEFAULT 1",
            "ALTER TABLE users ADD COLUMN last_client_version TEXT DEFAULT ''",
            "ALTER TABLE users ADD COLUMN auto_logout_policy TEXT DEFAULT '7d'",
            "ALTER TABLE sessions ADD COLUMN last_active_at REAL DEFAULT 0",
            "ALTER TABLE groups ADD COLUMN description TEXT DEFAULT ''",
            "ALTER TABLE messages ADD COLUMN msg_type TEXT DEFAULT 'text'",
            "ALTER TABLE messages ADD COLUMN is_read INTEGER DEFAULT 0",
            "ALTER TABLE messages ADD COLUMN is_delivered INTEGER DEFAULT 0",
            "ALTER TABLE messages ADD COLUMN reply_to_id INTEGER DEFAULT NULL",
            "ALTER TABLE messages ADD COLUMN edited_at TEXT DEFAULT NULL",
            "ALTER TABLE messages ADD COLUMN forwarded_from TEXT DEFAULT NULL",
            "ALTER TABLE messages ADD COLUMN expires_at REAL DEFAULT NULL",
            "ALTER TABLE group_messages ADD COLUMN reply_to_id INTEGER DEFAULT NULL",
            "ALTER TABLE group_messages ADD COLUMN edited_at TEXT DEFAULT NULL",
            "ALTER TABLE group_messages ADD COLUMN forwarded_from TEXT DEFAULT NULL",
            "ALTER TABLE group_messages ADD COLUMN expires_at REAL DEFAULT NULL",
        ):
            try:
                con.execute(alter)
            except sqlite3.OperationalError:
                pass
        con.execute("UPDATE users SET last_active_at=? WHERE last_active_at IS NULL OR last_active_at=0", (now_ts,))
        con.execute("UPDATE users SET auto_logout_policy='7d' WHERE auto_logout_policy IS NULL OR auto_logout_policy=''")
        con.execute("UPDATE sessions SET last_active_at=created_at WHERE last_active_at IS NULL OR last_active_at=0")
        con.execute("UPDATE users SET nickname=username WHERE nickname IS NULL OR nickname=''")

        # Индексы
        con.execute("CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(sender, receiver, id)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_msg_receiver ON messages(receiver, is_read)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_msg_exp ON messages(expires_at)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(username)")
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_host ON users(role) WHERE role='host'")
        con.execute("CREATE INDEX IF NOT EXISTS idx_gm_group ON group_messages(group_id, id)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_gm_exp ON group_messages(expires_at)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_gmem_user ON group_members(username)")
        con.execute("CREATE INDEX IF NOT EXISTS idx_pin_scope ON pinned_messages(scope_type, scope_key)")

        # Миграция старых нехешированных токенов сессий в SHA-256 хеши
        raw_sess_rows = con.execute("SELECT token, username, created_at, last_active_at FROM sessions").fetchall()
        for tok, uname, cat, lat in raw_sess_rows:
            if tok and not _SESSION_HASH_RE.match(tok):
                hashed = _hash_session_token(tok)
                con.execute("DELETE FROM sessions WHERE token=?", (tok,))
                con.execute(
                    "INSERT OR REPLACE INTO sessions (token, username, created_at, last_active_at) VALUES (?, ?, ?, ?)",
                    (hashed, uname, cat, lat or cat),
                )


def hash_pass(password: str, salt: bytes | None = None) -> str:
    salt = salt if salt is not None else os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return salt.hex() + "$" + dk.hex()


def verify_pass(password: str, stored: str) -> bool:
    if not stored:
        return False
    if "$" in stored:
        try:
            salt_hex, hash_hex = stored.split("$", 1)
            dk = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 200_000
            )
            return hmac.compare_digest(dk.hex(), hash_hex)
        except Exception:
            return False
    legacy_hash = hashlib.sha256(password.encode("utf-8")).hexdigest()
    return hmac.compare_digest(legacy_hash, stored)


def register_user(username: str, password: str, force_host: bool = False) -> bool:
    pass_hash = hash_pass(password)
    created = datetime.now().strftime("%Y-%m-%d")
    with closing(_connect()) as con:
        try:
            con.execute("BEGIN IMMEDIATE")
            exists = con.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone()
            if exists:
                con.rollback()
                return False
            if force_host:
                has_host = con.execute("SELECT 1 FROM users WHERE role='host'").fetchone()
                role = "user" if has_host else "host"
            else:
                role = "user"
            try:
                con.execute(
                    "INSERT INTO users (username, password, created_at, role, nickname, onboarding_done) VALUES (?, ?, ?, ?, ?, 0)",
                    (username, pass_hash, created, role, username),
                )
            except sqlite3.IntegrityError:
                exists_after = con.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone()
                if exists_after:
                    con.rollback()
                    return False
                con.execute(
                    "INSERT INTO users (username, password, created_at, role, nickname, onboarding_done) VALUES (?, ?, ?, 'user', ?, 0)",
                    (username, pass_hash, created, username),
                )
            con.commit()
            return True
        except sqlite3.IntegrityError:
            con.rollback()
            return False


def ensure_localhost_host(username: str) -> str:
    with closing(_connect()) as con:
        con.execute("BEGIN IMMEDIATE")
        row = con.execute("SELECT role FROM users WHERE username=?", (username,)).fetchone()
        if not row:
            con.rollback()
            return "user"
        if row[0] == "host":
            con.commit()
            return "host"
        existing_host = con.execute("SELECT username FROM users WHERE role='host'").fetchone()
        if existing_host:
            con.commit()
            return row[0] or "user"
        con.execute("UPDATE users SET role='host' WHERE username=?", (username,))
        con.commit()
        return "host"


def authenticate_user(username: str, password: str):
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT password, avatar, role, is_banned FROM users WHERE username=?",
            (username,),
        ).fetchone()
        if not row or not verify_pass(password, row[0]):
            return None
        if row[3] == 1:
            return {"banned": True}
        if "$" not in row[0]:
            with con:
                con.execute(
                    "UPDATE users SET password=? WHERE username=?",
                    (hash_pass(password), username),
                )
        return {"username": username, "avatar": row[1] or "", "role": row[2] or "user"}


def resolve_login_username(identifier: str) -> str | None:
    ident = (identifier or "").strip()
    if not ident:
        return None
    with closing(_connect()) as con:
        row = con.execute("SELECT username FROM users WHERE username=?", (ident,)).fetchone()
        if row:
            return row[0]
        if "@" in ident:
            row_em = con.execute(
                "SELECT username FROM users WHERE LOWER(email)=LOWER(?) AND email!=''",
                (ident,),
            ).fetchone()
            if row_em:
                return row_em[0]
    return None


def is_email_taken(email: str, exclude_username: str = "") -> bool:
    clean = (email or "").strip().lower()
    if not clean:
        return False
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT 1 FROM users WHERE LOWER(email)=? AND username!=?",
            (clean, exclude_username),
        ).fetchone()
        return bool(row)


def change_user_password(username: str, new_password: str):
    pass_hash = hash_pass(new_password)
    with closing(_connect()) as con, con:
        con.execute("UPDATE users SET password=? WHERE username=?", (pass_hash, username))


def user_has_password(username: str) -> bool:
    with closing(_connect()) as con:
        row = con.execute("SELECT password FROM users WHERE username=?", (username,)).fetchone()
        if not row or not row[0]:
            return False
        return not verify_pass("", row[0])


def _hash_session_token(token: str) -> str:
    return hashlib.sha256((token or "").encode("utf-8")).hexdigest()


def create_session(token: str, username: str, created_at: float):
    tok_hash = _hash_session_token(token)
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT OR REPLACE INTO sessions (token, username, created_at, last_active_at) VALUES (?, ?, ?, ?)",
            (tok_hash, username, created_at, created_at),
        )


def get_session(token: str) -> tuple[str, float] | None:
    if not token:
        return None
    tok_hash = _hash_session_token(token)
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT username, COALESCE(NULLIF(last_active_at, 0), created_at) FROM sessions WHERE token=?",
            (tok_hash,),
        ).fetchone()
        return (row[0], float(row[1])) if row else None


def touch_session(token: str, now: float | None = None):
    if not token:
        return
    tok_hash = _hash_session_token(token)
    ts = float(now if now is not None else time.time())
    with closing(_connect()) as con, con:
        con.execute("UPDATE sessions SET last_active_at=? WHERE token=?", (ts, tok_hash))


def delete_session(token: str):
    if not token:
        return
    tok_hash = _hash_session_token(token)
    with closing(_connect()) as con, con:
        con.execute("DELETE FROM sessions WHERE token=?", (tok_hash,))


def delete_user_sessions(username: str, keep_token: str | None = None):
    with closing(_connect()) as con, con:
        if keep_token:
            keep_hash = _hash_session_token(keep_token)
            con.execute("DELETE FROM sessions WHERE username=? AND token!=?", (username, keep_hash))
        else:
            con.execute("DELETE FROM sessions WHERE username=?", (username,))


def cleanup_expired_sessions(ttl: float, now: float):
    policy_ttls = {
        "1h": 3600.0,
        "2h": 7200.0,
        "4h": 14400.0,
        "12h": 43200.0,
        "24h": 86400.0,
        "3d": 259200.0,
        "7d": 604800.0,
        "on_close": 86400.0,
    }
    with closing(_connect()) as con, con:
        rows = con.execute(
            """
            SELECT s.token, COALESCE(NULLIF(s.last_active_at, 0), s.created_at), COALESCE(u.auto_logout_policy, '7d')
            FROM sessions s
            LEFT JOIN users u ON u.username = s.username
            """
        ).fetchall()
        expired = []
        for tok, last_ts, pol in rows:
            if pol == "never":
                continue
            lim = policy_ttls.get(pol, float(ttl))
            if (now - float(last_ts or 0)) > lim:
                expired.append((tok,))
        if expired:
            con.executemany("DELETE FROM sessions WHERE token=?", expired)


def is_banned(username: str) -> bool:
    with closing(_connect()) as con:
        row = con.execute("SELECT is_banned FROM users WHERE username=?", (username,)).fetchone()
        return bool(row and row[0] == 1)


def user_exists(username: str, include_banned: bool = False) -> bool:
    with closing(_connect()) as con:
        sql = "SELECT 1 FROM users WHERE username=?" if include_banned else "SELECT 1 FROM users WHERE username=? AND is_banned=0"
        row = con.execute(sql, (username,)).fetchone()
        return bool(row)


def get_active_upload_filenames() -> set[str]:
    active: set[str] = set()
    with closing(_connect()) as con:
        for (av,) in con.execute("SELECT avatar FROM users WHERE avatar LIKE '/uploads/%'").fetchall():
            for u in _extract_upload_urls(av):
                active.add(os.path.basename(u))
        for (gav,) in con.execute("SELECT avatar FROM groups WHERE avatar LIKE '/uploads/%'").fetchall():
            for u in _extract_upload_urls(gav):
                active.add(os.path.basename(u))
        for (txt,) in con.execute("SELECT text FROM messages WHERE text LIKE '%/uploads/%'").fetchall():
            for u in _extract_upload_urls(txt):
                active.add(os.path.basename(u))
        for (txt,) in con.execute("SELECT text FROM group_messages WHERE text LIKE '%/uploads/%'").fetchall():
            for u in _extract_upload_urls(txt):
                active.add(os.path.basename(u))
    return active


def register_upload(filename: str, uploader: str):
    clean = os.path.basename(filename or "")
    if not clean or not uploader:
        return
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT OR REPLACE INTO uploads_meta (filename, uploader, created_at) VALUES (?, ?, ?)",
            (clean, uploader, time.time()),
        )


def can_access_upload(filename: str, username: str) -> bool:
    clean = os.path.basename(filename or "")
    if not clean or not username:
        return False
    if clean.startswith(("avatar_", "gavatar_")):
        return True
    escaped = _escape_like_literal(clean)
    pattern = f"%/uploads/{escaped}%"
    with closing(_connect()) as con:
        meta = con.execute("SELECT uploader FROM uploads_meta WHERE filename=?", (clean,)).fetchone()
        if meta and meta[0] == username:
            return True
        dm_ref = con.execute(
            "SELECT 1 FROM messages WHERE (sender=? OR receiver=?) AND text LIKE ? ESCAPE '\\' LIMIT 1",
            (username, username, pattern),
        ).fetchone()
        if dm_ref:
            return True
        grp_ref = con.execute(
            """
            SELECT 1 FROM group_messages gm
            JOIN group_members gmem ON gmem.group_id = gm.group_id
            WHERE gmem.username=? AND gm.text LIKE ? ESCAPE '\\'
            LIMIT 1
            """,
            (username, pattern),
        ).fetchone()
        if grp_ref:
            return True
    return False


def is_upload_owner_and_unreferenced(filename: str, username: str) -> bool:
    clean = os.path.basename(filename or "")
    if not clean or not username:
        return False
    escaped = _escape_like_literal(clean)
    pattern = f"%/uploads/{escaped}%"
    with closing(_connect()) as con:
        meta = con.execute("SELECT uploader FROM uploads_meta WHERE filename=?", (clean,)).fetchone()
        if not meta or meta[0] != username:
            return False
        if con.execute("SELECT 1 FROM users WHERE avatar LIKE ? ESCAPE '\\' LIMIT 1", (pattern,)).fetchone():
            return False
        if con.execute("SELECT 1 FROM groups WHERE avatar LIKE ? ESCAPE '\\' LIMIT 1", (pattern,)).fetchone():
            return False
        if con.execute("SELECT 1 FROM messages WHERE text LIKE ? ESCAPE '\\' LIMIT 1", (pattern,)).fetchone():
            return False
        if con.execute("SELECT 1 FROM group_messages WHERE text LIKE ? ESCAPE '\\' LIMIT 1", (pattern,)).fetchone():
            return False
        con.execute("DELETE FROM uploads_meta WHERE filename=?", (clean,))
        con.commit()
    return True


def is_reply_target_valid(scope_type: str, reply_to_id: int | None, u1: str = "", u2: str = "", group_id: int | None = None) -> bool:
    if reply_to_id is None:
        return False
    with closing(_connect()) as con:
        if scope_type == "dm":
            row = con.execute(
                "SELECT 1 FROM messages WHERE id=? AND ((sender=? AND receiver=?) OR (sender=? AND receiver=?))",
                (int(reply_to_id), u1, u2, u2, u1),
            ).fetchone()
            return bool(row)
        if scope_type == "group" and group_id is not None:
            row = con.execute(
                "SELECT 1 FROM group_messages WHERE id=? AND group_id=?",
                (int(reply_to_id), int(group_id)),
            ).fetchone()
            return bool(row)
    return False


def get_profile(username: str, include_private: bool = False):
    with closing(_connect()) as con:
        row = con.execute(
            """SELECT username, avatar, bio, created_at, role, is_banned, nickname, birthday,
                      email, onboarding_done, last_active_at, last_client_version, auto_logout_policy
               FROM users WHERE username=?""",
            (username,),
        ).fetchone()
        if row:
            prof = {
                "username": row[0],
                "avatar": row[1] or "",
                "bio": row[2] or "",
                "created_at": row[3],
                "role": row[4] or "user",
                "is_banned": row[5] or 0,
                "nickname": (row[6] or "").strip() or row[0],
                "birthday": row[7] or "",
                "last_active_at": float(row[10] or 0),
                "last_client_version": row[11] or "",
            }
            if include_private:
                prof["email"] = row[8] or ""
                prof["onboarding_done"] = bool(row[9]) if row[9] is not None else True
                prof["auto_logout_policy"] = (row[12] or "7d").strip() or "7d"
            return prof
    return None


def update_profile(
    username: str,
    avatar: str | None = None,
    bio: str | None = None,
    nickname: str | None = None,
    birthday: str | None = None,
    email: str | None = None,
    onboarding_done: int | None = None,
):
    with closing(_connect()) as con, con:
        if avatar is not None:
            con.execute("UPDATE users SET avatar=? WHERE username=?", (avatar, username))
        if bio is not None:
            con.execute("UPDATE users SET bio=? WHERE username=?", (bio, username))
        if nickname is not None:
            con.execute("UPDATE users SET nickname=? WHERE username=?", (nickname, username))
        if birthday is not None:
            con.execute("UPDATE users SET birthday=? WHERE username=?", (birthday, username))
        if email is not None:
            con.execute("UPDATE users SET email=? WHERE username=?", (email, username))
        if onboarding_done is not None:
            con.execute("UPDATE users SET onboarding_done=? WHERE username=?", (int(onboarding_done), username))


def get_directory_users() -> list[dict]:
    with closing(_connect()) as con:
        rows = con.execute(
            """SELECT username, avatar, bio, nickname, birthday, last_active_at, last_client_version
               FROM users WHERE is_banned=0 ORDER BY username ASC"""
        ).fetchall()
        return [
            {
                "username": r[0],
                "avatar": r[1] or "",
                "bio": r[2] or "",
                "nickname": (r[3] or "").strip() or r[0],
                "birthday": r[4] or "",
                "last_active_at": float(r[5] or 0),
                "last_client_version": r[6] or "",
            }
            for r in rows
        ]


def touch_user_activity(username: str):
    now_ts = time.time()
    with closing(_connect()) as con, con:
        con.execute("UPDATE users SET last_active_at=? WHERE username=?", (now_ts, username))


def set_user_client_version(username: str, client_version: str):
    clean = str(client_version or "").strip()[:24]
    if not clean or clean == "legacy":
        return
    with closing(_connect()) as con, con:
        con.execute(
            "UPDATE users SET last_client_version=?, last_active_at=? WHERE username=?",
            (clean, time.time(), username),
        )


def get_user_auto_logout_policy(username: str) -> str:
    with closing(_connect()) as con:
        row = con.execute("SELECT auto_logout_policy FROM users WHERE username=?", (username,)).fetchone()
        pol = (row[0] or "7d").strip() if row else "7d"
        return pol or "7d"


def set_user_auto_logout_policy(username: str, policy: str):
    clean = (policy or "7d").strip()
    if clean not in ("never", "7d", "3d", "24h", "12h", "4h", "2h", "1h", "on_close"):
        clean = "7d"
    with closing(_connect()) as con, con:
        con.execute("UPDATE users SET auto_logout_policy=? WHERE username=?", (clean, username))


def get_user_inactivity_days(username: str) -> int:
    with closing(_connect()) as con:
        row = con.execute("SELECT inactivity_delete_days FROM users WHERE username=?", (username,)).fetchone()
        return int(row[0] or 0) if row else 0


def set_user_inactivity_days(username: str, days: int):
    clean_days = int(days) if days in (0, 30, 90, 180, 365) else 0
    with closing(_connect()) as con, con:
        con.execute(
            "UPDATE users SET inactivity_delete_days=?, last_active_at=? WHERE username=?",
            (clean_days, time.time(), username),
        )


def find_inactive_users(now_ts: float) -> list[str]:
    with closing(_connect()) as con:
        rows = con.execute(
            """
            SELECT username FROM users
            WHERE inactivity_delete_days > 0
              AND role != 'host'
              AND last_active_at > 0
              AND (? - last_active_at) >= (inactivity_delete_days * 86400.0)
            """,
            (now_ts,),
        ).fetchall()
        return [r[0] for r in rows]


def save_message(
    sender: str,
    receiver: str,
    text: str,
    msg_type: str = "text",
    reply_to_id: int | None = None,
    forwarded_from: str | None = None,
    expires_at: float | None = None,
) -> int:
    with closing(_connect()) as con, con:
        cur = con.execute(
            "INSERT INTO messages (sender, receiver, text, msg_type, is_read, is_delivered, created_at, reply_to_id, forwarded_from, expires_at) "
            "VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?)",
            (
                sender,
                receiver,
                text,
                msg_type,
                datetime.now().isoformat(timespec="seconds"),
                reply_to_id,
                forwarded_from,
                expires_at,
            ),
        )
        return cur.lastrowid


def mark_read(reader: str, sender: str):
    with closing(_connect()) as con, con:
        con.execute(
            "UPDATE messages SET is_read=1 WHERE sender=? AND receiver=? AND is_read=0",
            (sender, reader),
        )


def mark_message_delivered(msg_id: int):
    with closing(_connect()) as con, con:
        con.execute(
            "UPDATE messages SET is_delivered=1 WHERE id=? AND is_delivered=0",
            (msg_id,),
        )


def mark_delivered(receiver: str):
    with closing(_connect()) as con, con:
        cur = con.execute(
            "UPDATE messages SET is_delivered=1 WHERE receiver=? AND is_delivered=0 RETURNING sender, id",
            (receiver,),
        )
        return [{"sender": row[0], "id": row[1]} for row in cur.fetchall()]


def _toggle_reaction_table(rx_table: str, msg_table: str, msg_id: int, username: str, emoji: str) -> bool:
    if (rx_table, msg_table) not in (("reactions", "messages"), ("group_reactions", "group_messages")):
        raise ValueError("Invalid reaction table")
    try:
        with closing(_connect()) as con, con:
            exists = con.execute(f"SELECT 1 FROM {msg_table} WHERE id=?", (msg_id,)).fetchone()
            if not exists:
                return False
            row = con.execute(
                f"SELECT emoji FROM {rx_table} WHERE msg_id=? AND username=?",
                (msg_id, username),
            ).fetchone()
            if row:
                if row[0] == emoji:
                    con.execute(f"DELETE FROM {rx_table} WHERE msg_id=? AND username=?", (msg_id, username))
                else:
                    con.execute(
                        f"UPDATE {rx_table} SET emoji=? WHERE msg_id=? AND username=?",
                        (emoji, msg_id, username),
                    )
            else:
                con.execute(
                    f"INSERT INTO {rx_table} (msg_id, username, emoji) VALUES (?, ?, ?)",
                    (msg_id, username, emoji),
                )
        return True
    except sqlite3.IntegrityError:
        return False


def toggle_reaction(msg_id: int, username: str, emoji: str) -> bool:
    return _toggle_reaction_table("reactions", "messages", msg_id, username, emoji)


def get_reactions(msg_id: int):
    with closing(_connect()) as con:
        rows = con.execute(
            "SELECT username, emoji FROM reactions WHERE msg_id=?",
            (msg_id,),
        ).fetchall()
        return {r[0]: r[1] for r in rows}


def hide_message(msg_id: int, username: str):
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT OR IGNORE INTO hidden_messages (msg_id, username) VALUES (?, ?)",
            (msg_id, username),
        )


def delete_message(msg_id: int) -> list[str]:
    with closing(_connect()) as con, con:
        row = con.execute("SELECT text FROM messages WHERE id=?", (msg_id,)).fetchone()
        removed_urls = _extract_upload_urls(row[0]) if row else []
        con.execute("DELETE FROM reactions WHERE msg_id=?", (msg_id,))
        con.execute("DELETE FROM hidden_messages WHERE msg_id=?", (msg_id,))
        con.execute("DELETE FROM pinned_messages WHERE scope_type='dm' AND msg_id=?", (msg_id,))
        con.execute("DELETE FROM messages WHERE id=?", (msg_id,))
    return removed_urls


def edit_dm_message(msg_id: int, sender: str, new_text: str) -> tuple[str | None, str | None]:
    edited_at = datetime.now().isoformat(timespec="seconds")
    with closing(_connect()) as con, con:
        row = con.execute("SELECT sender, receiver FROM messages WHERE id=?", (msg_id,)).fetchone()
        if not row or row[0] != sender:
            return (None, None)
        con.execute("UPDATE messages SET text=?, edited_at=? WHERE id=?", (new_text, edited_at, msg_id))
        return (row[1], edited_at)


def is_message_participant(msg_id: int, username: str) -> tuple[str | None, str | None]:
    with closing(_connect()) as con:
        row = con.execute("SELECT sender, receiver FROM messages WHERE id=?", (msg_id,)).fetchone()
        if row and (row[0] == username or row[1] == username):
            return (row[0], row[1])
        return (None, None)


def _row_to_msg(r, reactions):
    return {
        "id": r[0],
        "sender": r[1],
        "receiver": r[2],
        "text": r[3],
        "msg_type": r[4],
        "is_read": r[5],
        "is_delivered": r[6],
        "created_at": r[7],
        "reply_to_id": r[8],
        "edited_at": r[9],
        "forwarded_from": r[10],
        "expires_at": r[11],
        "reactions": reactions,
    }


def get_conversation(user1: str, user2: str, limit: int = 300, before_id: int | None = None):
    now_ts = datetime.now().timestamp()
    params: list = [user1, user2, user2, user1, user1, now_ts]
    before_sql = ""
    if before_id is not None:
        before_sql = "AND id < ?"
        params.append(int(before_id))
    params.append(int(limit))
    with closing(_connect()) as con:
        rows = con.execute(
            f"""
            SELECT id, sender, receiver, text, msg_type, is_read, is_delivered, created_at,
                   reply_to_id, edited_at, forwarded_from, expires_at
            FROM messages
            WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?))
            AND id NOT IN (SELECT msg_id FROM hidden_messages WHERE username=?)
            AND (expires_at IS NULL OR expires_at > ?)
            {before_sql}
            ORDER BY id DESC LIMIT ?
            """,
            tuple(params),
        ).fetchall()

        if not rows:
            return []

        msg_ids = [r[0] for r in rows]
        placeholders = ",".join("?" for _ in msg_ids)
        rx_rows = con.execute(
            f"SELECT msg_id, username, emoji FROM reactions WHERE msg_id IN ({placeholders})",
            msg_ids,
        ).fetchall()

    reactions_map: dict[int, dict[str, str]] = {}
    for msg_id, uname, emoji in rx_rows:
        reactions_map.setdefault(msg_id, {})[uname] = emoji

    return [_row_to_msg(r, reactions_map.get(r[0], {})) for r in reversed(rows)]


def get_dm_unread_counts(username: str) -> dict[str, int]:
    now_ts = datetime.now().timestamp()
    with closing(_connect()) as con:
        rows = con.execute(
            """
            SELECT sender, COUNT(*)
            FROM messages
            WHERE receiver=? AND sender!=? AND is_read=0
            AND (expires_at IS NULL OR expires_at > ?)
            AND id NOT IN (SELECT msg_id FROM hidden_messages WHERE username=?)
            GROUP BY sender
            """,
            (username, username, now_ts, username),
        ).fetchall()
    return {r[0]: int(r[1]) for r in rows}


def get_last_messages(username: str):
    now_ts = datetime.now().timestamp()
    with closing(_connect()) as con:
        rows = con.execute(
            """
            WITH conv AS (
                SELECT id, sender, receiver, text, msg_type, created_at,
                       CASE WHEN sender=? THEN receiver ELSE sender END AS partner
                FROM messages
                WHERE (sender=? OR receiver=?)
                AND id NOT IN (SELECT msg_id FROM hidden_messages WHERE username=?)
                AND (expires_at IS NULL OR expires_at > ?)
            ),
            ranked AS (
                SELECT id, sender, receiver, text, msg_type, created_at,
                       ROW_NUMBER() OVER (PARTITION BY partner ORDER BY id DESC) AS rn
                FROM conv
            )
            SELECT id, sender, receiver, text, msg_type, created_at
            FROM ranked
            WHERE rn = 1
            ORDER BY id DESC
            """,
            (username, username, username, username, now_ts),
        ).fetchall()
    return [
        {
            "id": r[0],
            "sender": r[1],
            "receiver": r[2],
            "text": r[3],
            "msg_type": r[4],
            "created_at": r[5],
        }
        for r in rows
    ]


def dm_scope_key(u1: str, u2: str) -> str:
    return ":".join(sorted([u1, u2]))


def delete_conversation(user1: str, user2: str) -> list[str]:
    skey = dm_scope_key(user1, user2)
    removed_urls: list[str] = []
    with closing(_connect()) as con, con:
        rows = con.execute(
            "SELECT text FROM messages WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?)) AND text LIKE '%/uploads/%'",
            (user1, user2, user2, user1),
        ).fetchall()
        for (txt,) in rows:
            removed_urls.extend(_extract_upload_urls(txt))
        con.execute("DELETE FROM pinned_messages WHERE scope_type='dm' AND scope_key=?", (skey,))
        con.execute(
            """
            DELETE FROM reactions WHERE msg_id IN (
                SELECT id FROM messages WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)
            )
            """,
            (user1, user2, user2, user1),
        )
        con.execute(
            """
            DELETE FROM hidden_messages WHERE msg_id IN (
                SELECT id FROM messages WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)
            )
            """,
            (user1, user2, user2, user1),
        )
        con.execute(
            "DELETE FROM messages WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)",
            (user1, user2, user2, user1),
        )
    return removed_urls


# --- ГРУППЫ И ГРУППОВЫЕ СООБЩЕНИЯ ---
def create_group(name: str, owner: str, members: list[str]) -> dict:
    now = datetime.now().isoformat(timespec="seconds")
    clean_members = [owner]
    for m in members:
        if m and m != owner and m not in clean_members:
            clean_members.append(m)

    with closing(_connect()) as con, con:
        cur = con.execute(
            "INSERT INTO groups (name, owner, avatar, created_at) VALUES (?, ?, '', ?)",
            (name, owner, now),
        )
        group_id = cur.lastrowid
        for m in clean_members:
            exists = con.execute("SELECT 1 FROM users WHERE username=? AND is_banned=0", (m,)).fetchone()
            if not exists:
                continue
            role = "owner" if m == owner else "member"
            con.execute(
                "INSERT OR IGNORE INTO group_members (group_id, username, role, joined_at) VALUES (?, ?, ?, ?)",
                (group_id, m, role, now),
            )
    return get_group(group_id)


def get_group(group_id: int) -> dict | None:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT id, name, owner, avatar, created_at, COALESCE(description, '') FROM groups WHERE id=?",
            (group_id,),
        ).fetchone()
        if not row:
            return None
        m_rows = con.execute(
            """
            SELECT gm.username, gm.role
            FROM group_members gm
            JOIN users u ON u.username = gm.username
            WHERE gm.group_id=?
            ORDER BY (gm.role='owner') DESC, (gm.role='admin') DESC, gm.username ASC
            """,
            (group_id,),
        ).fetchall()
    roles = {r[0]: (r[1] or "member") for r in m_rows}
    admins = [r[0] for r in m_rows if r[1] in ("owner", "admin")]
    return {
        "id": row[0],
        "name": row[1],
        "owner": row[2],
        "avatar": row[3] or "",
        "created_at": row[4],
        "description": row[5] or "",
        "members": [r[0] for r in m_rows],
        "admins": admins,
        "roles": roles,
    }


def get_user_groups(username: str) -> list[dict]:
    now_ts = datetime.now().timestamp()
    with closing(_connect()) as con:
        g_rows = con.execute(
            """
            SELECT g.id, g.name, g.owner, g.avatar, g.created_at, COALESCE(g.description, '')
            FROM groups g
            JOIN group_members gm ON gm.group_id = g.id
            WHERE gm.username=?
            ORDER BY g.id DESC
            """,
            (username,),
        ).fetchall()
        if not g_rows:
            return []

        gids = [r[0] for r in g_rows]
        placeholders = ",".join("?" for _ in gids)
        mem_rows = con.execute(
            f"""
            SELECT gm.group_id, gm.username, gm.role
            FROM group_members gm
            JOIN users u ON u.username = gm.username
            WHERE gm.group_id IN ({placeholders})
            ORDER BY (gm.role='owner') DESC, (gm.role='admin') DESC, gm.username ASC
            """,
            gids,
        ).fetchall()
        last_rows = con.execute(
            f"""
            SELECT gm1.group_id, gm1.sender, gm1.text, gm1.msg_type, gm1.created_at
            FROM group_messages gm1
            JOIN (
                SELECT group_id, MAX(id) AS max_id
                FROM group_messages
                WHERE group_id IN ({placeholders})
                AND (expires_at IS NULL OR expires_at > ?)
                GROUP BY group_id
            ) gm2 ON gm1.id = gm2.max_id
            """,
            (*gids, now_ts),
        ).fetchall()
        unread_rows = con.execute(
            f"""
            SELECT gm.group_id, COUNT(*)
            FROM group_messages gm
            LEFT JOIN group_read_state grs ON grs.group_id = gm.group_id AND grs.username = ?
            WHERE gm.group_id IN ({placeholders})
            AND gm.sender != ?
            AND gm.id > COALESCE(grs.last_read_msg_id, 0)
            AND (gm.expires_at IS NULL OR gm.expires_at > ?)
            GROUP BY gm.group_id
            """,
            (username, *gids, username, now_ts),
        ).fetchall()

    members_map: dict[int, list[str]] = {}
    admins_map: dict[int, list[str]] = {}
    roles_map: dict[int, dict[str, str]] = {}
    for gid, uname, role in mem_rows:
        members_map.setdefault(gid, []).append(uname)
        r_clean = role or "member"
        roles_map.setdefault(gid, {})[uname] = r_clean
        if r_clean in ("owner", "admin"):
            admins_map.setdefault(gid, []).append(uname)

    last_map: dict[int, dict] = {}
    for gid, sender, text, msg_type, created_at in last_rows:
        last_map[gid] = {
            "sender": sender,
            "text": text,
            "msg_type": msg_type,
            "time": (created_at or "")[11:16],
        }

    unread_map = {gid: int(cnt) for gid, cnt in unread_rows}

    out = []
    for r in g_rows:
        gid = r[0]
        out.append({
            "id": gid,
            "name": r[1],
            "owner": r[2],
            "avatar": r[3] or "",
            "created_at": r[4],
            "description": r[5] or "",
            "members": members_map.get(gid, []),
            "admins": admins_map.get(gid, []),
            "roles": roles_map.get(gid, {}),
            "last": last_map.get(gid),
            "unread_count": unread_map.get(gid, 0),
        })
    return out


def is_group_member(group_id: int, username: str) -> bool:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT 1 FROM group_members WHERE group_id=? AND username=?",
            (group_id, username),
        ).fetchone()
        return bool(row)


def add_group_member(group_id: int, username: str) -> bool:
    now = datetime.now().isoformat(timespec="seconds")
    with closing(_connect()) as con, con:
        exists = con.execute("SELECT 1 FROM users WHERE username=? AND is_banned=0", (username,)).fetchone()
        if not exists:
            return False
        con.execute(
            "INSERT OR IGNORE INTO group_members (group_id, username, role, joined_at) VALUES (?, ?, 'member', ?)",
            (group_id, username, now),
        )
        return True


def remove_group_member(group_id: int, username: str):
    with closing(_connect()) as con, con:
        con.execute(
            "DELETE FROM group_members WHERE group_id=? AND username=?",
            (group_id, username),
        )
        con.execute(
            "DELETE FROM group_read_state WHERE group_id=? AND username=?",
            (group_id, username),
        )


def get_group_member_role(group_id: int, username: str) -> str | None:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT role FROM group_members WHERE group_id=? AND username=?",
            (group_id, username),
        ).fetchone()
        return (row[0] or "member") if row else None


def update_group_info(group_id: int, name: str | None = None, description: str | None = None, avatar: str | None = None):
    with closing(_connect()) as con, con:
        if name is not None:
            con.execute("UPDATE groups SET name=? WHERE id=?", (name[:50], group_id))
        if description is not None:
            con.execute("UPDATE groups SET description=? WHERE id=?", (description[:200], group_id))
        if avatar is not None:
            con.execute("UPDATE groups SET avatar=? WHERE id=?", (avatar, group_id))


def set_group_member_role(group_id: int, target: str, role: str) -> bool:
    clean_role = "admin" if role == "admin" else "member"
    with closing(_connect()) as con, con:
        row = con.execute(
            "SELECT role FROM group_members WHERE group_id=? AND username=?",
            (group_id, target),
        ).fetchone()
        if not row or row[0] == "owner":
            return False
        con.execute(
            "UPDATE group_members SET role=? WHERE group_id=? AND username=?",
            (clean_role, group_id, target),
        )
        return True


def delete_group(group_id: int) -> list[str]:
    removed_urls: list[str] = []
    with closing(_connect()) as con, con:
        gav = con.execute("SELECT avatar FROM groups WHERE id=?", (group_id,)).fetchone()
        if gav and gav[0]:
            removed_urls.extend(_extract_upload_urls(gav[0]))
        gm_rows = con.execute(
            "SELECT text FROM group_messages WHERE group_id=? AND text LIKE '%/uploads/%'",
            (group_id,),
        ).fetchall()
        for (txt,) in gm_rows:
            removed_urls.extend(_extract_upload_urls(txt))
        con.execute("DELETE FROM pinned_messages WHERE scope_type='group' AND scope_key=?", (str(group_id),))
        con.execute("DELETE FROM groups WHERE id=?", (group_id,))
    return removed_urls


def save_group_message(
    group_id: int,
    sender: str,
    text: str,
    msg_type: str = "text",
    reply_to_id: int | None = None,
    forwarded_from: str | None = None,
    expires_at: float | None = None,
) -> int:
    with closing(_connect()) as con, con:
        cur = con.execute(
            "INSERT INTO group_messages (group_id, sender, text, msg_type, created_at, reply_to_id, forwarded_from, expires_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                group_id,
                sender,
                text,
                msg_type,
                datetime.now().isoformat(timespec="seconds"),
                reply_to_id,
                forwarded_from,
                expires_at,
            ),
        )
        mid = cur.lastrowid
        con.execute(
            """
            INSERT INTO group_read_state (group_id, username, last_read_msg_id)
            VALUES (?, ?, ?)
            ON CONFLICT(group_id, username) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)
            """,
            (group_id, sender, mid),
        )
        return mid


def mark_group_read(group_id: int, username: str, last_msg_id: int | None = None):
    with closing(_connect()) as con, con:
        if last_msg_id is None:
            row = con.execute("SELECT COALESCE(MAX(id), 0) FROM group_messages WHERE group_id=?", (group_id,)).fetchone()
            last_msg_id = int(row[0]) if row else 0
        con.execute(
            """
            INSERT INTO group_read_state (group_id, username, last_read_msg_id)
            VALUES (?, ?, ?)
            ON CONFLICT(group_id, username) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)
            """,
            (group_id, username, last_msg_id),
        )


def edit_group_message(msg_id: int, sender: str, new_text: str) -> tuple[int | None, str | None]:
    edited_at = datetime.now().isoformat(timespec="seconds")
    with closing(_connect()) as con, con:
        row = con.execute("SELECT group_id, sender FROM group_messages WHERE id=?", (msg_id,)).fetchone()
        if not row or row[1] != sender:
            return (None, None)
        con.execute("UPDATE group_messages SET text=?, edited_at=? WHERE id=?", (new_text, edited_at, msg_id))
        return (row[0], edited_at)


def _format_poll_row(row, v_rows: list[tuple[int, str]], viewer: str | None = None) -> dict:
    pid = row[0]
    options = json.loads(row[4])
    counts = [0] * len(options)
    voters_by_opt: list[list[str]] = [[] for _ in options]
    my_votes: list[int] = []
    unique_voters: set[str] = set()
    is_anon = bool(row[6])
    for opt_idx, uname in v_rows:
        if 0 <= opt_idx < len(options):
            counts[opt_idx] += 1
            unique_voters.add(uname)
            if not is_anon:
                voters_by_opt[opt_idx].append(uname)
            if viewer and uname == viewer:
                my_votes.append(opt_idx)
    return {
        "id": pid,
        "group_id": row[1],
        "creator": row[2],
        "question": row[3],
        "options": options,
        "multi_choice": bool(row[5]),
        "is_anonymous": is_anon,
        "created_at": row[7],
        "counts": counts,
        "total_voters": len(unique_voters),
        "voters_by_opt": voters_by_opt,
        "my_votes": my_votes,
    }


def _build_polls_map(con, poll_ids: list[int], viewer: str | None = None) -> dict[int, dict]:
    clean_ids = list(dict.fromkeys(poll_ids))
    if not clean_ids:
        return {}
    placeholders = ",".join("?" for _ in clean_ids)
    p_rows = con.execute(
        f"SELECT id, group_id, creator, question, options_json, multi_choice, is_anonymous, created_at "
        f"FROM polls WHERE id IN ({placeholders})",
        clean_ids,
    ).fetchall()
    v_rows = con.execute(
        f"SELECT poll_id, option_idx, username FROM poll_votes WHERE poll_id IN ({placeholders})",
        clean_ids,
    ).fetchall()
    votes_by_poll: dict[int, list[tuple[int, str]]] = {}
    for pid, opt_idx, uname in v_rows:
        votes_by_poll.setdefault(pid, []).append((opt_idx, uname))

    return {
        row[0]: _format_poll_row(row, votes_by_poll.get(row[0], []), viewer=viewer)
        for row in p_rows
    }


def get_group_messages(group_id: int, limit: int = 300, viewer: str | None = None, before_id: int | None = None) -> list[dict]:
    now_ts = datetime.now().timestamp()
    params: list = [group_id, now_ts]
    before_sql = ""
    if before_id is not None:
        before_sql = "AND id < ?"
        params.append(int(before_id))
    params.append(int(limit))
    with closing(_connect()) as con:
        rows = con.execute(
            f"""
            SELECT id, group_id, sender, text, msg_type, created_at,
                   reply_to_id, edited_at, forwarded_from, expires_at
            FROM group_messages
            WHERE group_id=?
            AND (expires_at IS NULL OR expires_at > ?)
            {before_sql}
            ORDER BY id DESC LIMIT ?
            """,
            tuple(params),
        ).fetchall()
        if not rows:
            return []

        msg_ids = [r[0] for r in rows]
        placeholders = ",".join("?" for _ in msg_ids)
        rx_rows = con.execute(
            f"SELECT msg_id, username, emoji FROM group_reactions WHERE msg_id IN ({placeholders})",
            msg_ids,
        ).fetchall()

        poll_ids: list[int] = []
        for r in rows:
            if r[4] == "poll":
                try:
                    poll_ids.append(int(r[3]))
                except (TypeError, ValueError) as exc:
                    log.debug("Некорректный ID опроса в группе %r: %s", r[3], exc)
        polls_map = _build_polls_map(con, poll_ids, viewer=viewer)

    reactions_map: dict[int, dict[str, str]] = {}
    for msg_id, uname, emoji in rx_rows:
        reactions_map.setdefault(msg_id, {})[uname] = emoji

    out = []
    for r in reversed(rows):
        item = {
            "id": r[0],
            "group_id": r[1],
            "sender": r[2],
            "text": r[3],
            "msg_type": r[4],
            "created_at": r[5],
            "reply_to_id": r[6],
            "edited_at": r[7],
            "forwarded_from": r[8],
            "expires_at": r[9],
            "reactions": reactions_map.get(r[0], {}),
        }
        if r[4] == "poll":
            try:
                pid = int(r[3])
                if pid in polls_map:
                    item["poll"] = polls_map[pid]
            except (TypeError, ValueError) as exc:
                log.debug("Не удалось прикрепить опрос %r: %s", r[3], exc)
        out.append(item)
    return out


def get_group_message_info(msg_id: int) -> tuple[int | None, str | None]:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT group_id, sender FROM group_messages WHERE id=?",
            (msg_id,),
        ).fetchone()
        return (row[0], row[1]) if row else (None, None)


def toggle_group_reaction(msg_id: int, username: str, emoji: str) -> bool:
    return _toggle_reaction_table("group_reactions", "group_messages", msg_id, username, emoji)


def get_group_reactions(msg_id: int) -> dict[str, str]:
    with closing(_connect()) as con:
        rows = con.execute(
            "SELECT username, emoji FROM group_reactions WHERE msg_id=?",
            (msg_id,),
        ).fetchall()
        return {r[0]: r[1] for r in rows}


def delete_group_message(msg_id: int) -> list[str]:
    removed_urls: list[str] = []
    with closing(_connect()) as con, con:
        row = con.execute("SELECT msg_type, text FROM group_messages WHERE id=?", (msg_id,)).fetchone()
        if row:
            if row[0] == "poll":
                try:
                    con.execute("DELETE FROM polls WHERE id=?", (int(row[1]),))
                except (TypeError, ValueError, sqlite3.Error) as exc:
                    log.warning("Не удалось удалить опрос %r при удалении сообщения: %s", row[1], exc)
            elif row[1]:
                removed_urls = _extract_upload_urls(row[1])
        con.execute("DELETE FROM group_reactions WHERE msg_id=?", (msg_id,))
        con.execute("DELETE FROM pinned_messages WHERE scope_type='group' AND msg_id=?", (msg_id,))
        con.execute("DELETE FROM group_messages WHERE id=?", (msg_id,))
    return removed_urls


# --- ЗАКРЕПЫ (PINS) ---
def pin_message(scope_type: str, scope_key: str, msg_id: int, pinned_by: str):
    now = datetime.now().isoformat(timespec="seconds")
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT OR IGNORE INTO pinned_messages (scope_type, scope_key, msg_id, pinned_by, pinned_at) VALUES (?, ?, ?, ?, ?)",
            (scope_type, scope_key, msg_id, pinned_by, now),
        )


def unpin_message(scope_type: str, scope_key: str, msg_id: int):
    with closing(_connect()) as con, con:
        con.execute(
            "DELETE FROM pinned_messages WHERE scope_type=? AND scope_key=? AND msg_id=?",
            (scope_type, scope_key, msg_id),
        )


def get_pinned_messages(scope_type: str, scope_key: str) -> list[dict]:
    now_ts = datetime.now().timestamp()
    with closing(_connect()) as con:
        if scope_type == "dm":
            rows = con.execute(
                """
                SELECT p.msg_id, p.pinned_by, p.pinned_at, m.sender, m.text, m.msg_type
                FROM pinned_messages p
                JOIN messages m ON m.id = p.msg_id
                WHERE p.scope_type='dm' AND p.scope_key=?
                AND (m.expires_at IS NULL OR m.expires_at > ?)
                ORDER BY p.id DESC
                """,
                (scope_key, now_ts),
            ).fetchall()
        else:
            rows = con.execute(
                """
                SELECT p.msg_id, p.pinned_by, p.pinned_at, gm.sender, gm.text, gm.msg_type
                FROM pinned_messages p
                JOIN group_messages gm ON gm.id = p.msg_id AND gm.group_id = CAST(p.scope_key AS INTEGER)
                WHERE p.scope_type='group' AND p.scope_key=?
                AND (gm.expires_at IS NULL OR gm.expires_at > ?)
                ORDER BY p.id DESC
                """,
                (scope_key, now_ts),
            ).fetchall()
    return [
        {
            "msg_id": r[0],
            "pinned_by": r[1],
            "pinned_at": r[2],
            "sender": r[3],
            "text": r[4],
            "msg_type": r[5],
        }
        for r in rows
    ]


# --- ОПРОСЫ (POLLS) ---
def create_poll(
    group_id: int,
    creator: str,
    question: str,
    options: list[str],
    multi_choice: bool = False,
    is_anonymous: bool = False,
) -> tuple[int, dict]:
    import json
    now = datetime.now().isoformat(timespec="seconds")
    raw_q = question.strip()
    clean_q = raw_q[:16384] if raw_q.startswith("GENC1:") else raw_q[:240]
    clean_opts = [o.strip()[:120] for o in options if isinstance(o, str) and o.strip()][:8]
    with closing(_connect()) as con, con:
        cur = con.execute(
            "INSERT INTO polls (group_id, creator, question, options_json, multi_choice, is_anonymous, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (group_id, creator, clean_q, json.dumps(clean_opts, ensure_ascii=False), 1 if multi_choice else 0, 1 if is_anonymous else 0, now),
        )
        poll_id = cur.lastrowid
    msg_id = save_group_message(group_id, creator, str(poll_id), "poll")
    return msg_id, get_poll_details(poll_id, viewer=creator)


def get_poll_details(poll_id: int, viewer: str | None = None) -> dict | None:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT id, group_id, creator, question, options_json, multi_choice, is_anonymous, created_at FROM polls WHERE id=?",
            (poll_id,),
        ).fetchone()
        if not row:
            return None
        v_rows = con.execute(
            "SELECT option_idx, username FROM poll_votes WHERE poll_id=?",
            (poll_id,),
        ).fetchall()
    return _format_poll_row(row, v_rows, viewer=viewer)


def get_poll_group_id(poll_id: int) -> int | None:
    with closing(_connect()) as con:
        row = con.execute("SELECT group_id FROM polls WHERE id=?", (poll_id,)).fetchone()
        return int(row[0]) if row else None


def vote_poll(poll_id: int, username: str, option_idx: int) -> dict | None:
    with closing(_connect()) as con, con:
        row = con.execute("SELECT options_json, multi_choice FROM polls WHERE id=?", (poll_id,)).fetchone()
        if not row:
            return None
        import json
        opts = json.loads(row[0])
        if option_idx < 0 or option_idx >= len(opts):
            return None
        multi = bool(row[1])
        already = con.execute(
            "SELECT 1 FROM poll_votes WHERE poll_id=? AND option_idx=? AND username=?",
            (poll_id, option_idx, username),
        ).fetchone()
        if multi:
            if already:
                con.execute("DELETE FROM poll_votes WHERE poll_id=? AND option_idx=? AND username=?", (poll_id, option_idx, username))
            else:
                con.execute("INSERT OR IGNORE INTO poll_votes (poll_id, option_idx, username) VALUES (?, ?, ?)", (poll_id, option_idx, username))
        else:
            con.execute("DELETE FROM poll_votes WHERE poll_id=? AND username=?", (poll_id, username))
            if not already:
                con.execute("INSERT INTO poll_votes (poll_id, option_idx, username) VALUES (?, ?, ?)", (poll_id, option_idx, username))
    return get_poll_details(poll_id, viewer=username)


# --- АВТОУДАЛЕНИЕ ИСЧЕЗАЮЩИХ СООБЩЕНИЙ (TTL) ---
def cleanup_expired_messages(now_ts: float) -> tuple[list[tuple[int, str, str]], list[tuple[int, int]], list[str]]:
    expired_dm: list[tuple[int, str, str]] = []
    expired_gm: list[tuple[int, int]] = []
    removed_urls: list[str] = []
    with closing(_connect()) as con, con:
        dm_rows = con.execute(
            "SELECT id, sender, receiver, text FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?",
            (now_ts,),
        ).fetchall()
        for mid, s, r, mtext in dm_rows:
            expired_dm.append((mid, s, r))
            removed_urls.extend(_extract_upload_urls(mtext))
            con.execute("DELETE FROM reactions WHERE msg_id=?", (mid,))
            con.execute("DELETE FROM hidden_messages WHERE msg_id=?", (mid,))
            con.execute("DELETE FROM pinned_messages WHERE scope_type='dm' AND msg_id=?", (mid,))
            con.execute("DELETE FROM messages WHERE id=?", (mid,))

        gm_rows = con.execute(
            "SELECT id, group_id, msg_type, text FROM group_messages WHERE expires_at IS NOT NULL AND expires_at <= ?",
            (now_ts,),
        ).fetchall()
        for mid, gid, mtype, mtext in gm_rows:
            expired_gm.append((mid, gid))
            if mtype == "poll":
                try:
                    con.execute("DELETE FROM polls WHERE id=?", (int(mtext),))
                except (TypeError, ValueError, sqlite3.Error) as exc:
                    log.warning("Не удалось удалить истёкший опрос %r: %s", mtext, exc)
            else:
                removed_urls.extend(_extract_upload_urls(mtext))
            con.execute("DELETE FROM group_reactions WHERE msg_id=?", (mid,))
            con.execute("DELETE FROM pinned_messages WHERE scope_type='group' AND msg_id=?", (mid,))
            con.execute("DELETE FROM group_messages WHERE id=?", (mid,))
    return expired_dm, expired_gm, removed_urls


def get_all_users():
    with closing(_connect()) as con:
        rows = con.execute(
            "SELECT username, role, is_banned, created_at FROM users ORDER BY created_at ASC"
        ).fetchall()
        return [
            {"username": r[0], "role": r[1], "is_banned": r[2], "created_at": r[3]}
            for r in rows
        ]


def delete_user(username: str) -> list[str]:
    removed_files: list[str] = []
    with closing(_connect()) as con, con:
        av = con.execute("SELECT avatar FROM users WHERE username=?", (username,)).fetchone()
        if av and av[0]:
            removed_files.append(av[0])

        owned_groups = con.execute("SELECT id, avatar FROM groups WHERE owner=?", (username,)).fetchall()
        for gid, gav in owned_groups:
            if gav:
                removed_files.append(gav)
            for (gtxt,) in con.execute(
                "SELECT text FROM group_messages WHERE group_id=? AND text LIKE '%/uploads/%'",
                (gid,),
            ).fetchall():
                removed_files.extend(_extract_upload_urls(gtxt))
            con.execute("DELETE FROM pinned_messages WHERE scope_type='group' AND scope_key=?", (str(gid),))
            con.execute("DELETE FROM groups WHERE id=?", (gid,))

        for (txt,) in con.execute(
            "SELECT text FROM group_messages WHERE sender=? AND text LIKE '%/uploads/%'",
            (username,),
        ).fetchall():
            removed_files.extend(_extract_upload_urls(txt))
        for (txt,) in con.execute(
            "SELECT text FROM messages WHERE (sender=? OR receiver=?) AND text LIKE '%/uploads/%'",
            (username, username),
        ).fetchall():
            removed_files.extend(_extract_upload_urls(txt))

        con.execute(
            """
            DELETE FROM pinned_messages WHERE pinned_by=? OR (
                scope_type='dm' AND msg_id IN (
                    SELECT id FROM messages WHERE sender=? OR receiver=?
                )
            )
            """,
            (username, username, username),
        )
        con.execute(
            """
            DELETE FROM reactions WHERE username=? OR msg_id IN (
                SELECT id FROM messages WHERE sender=? OR receiver=?
            )
            """,
            (username, username, username),
        )
        con.execute(
            """
            DELETE FROM hidden_messages WHERE username=? OR msg_id IN (
                SELECT id FROM messages WHERE sender=? OR receiver=?
            )
            """,
            (username, username, username),
        )
        for (poll_txt,) in con.execute(
            "SELECT text FROM group_messages WHERE sender=? AND msg_type='poll'",
            (username,),
        ).fetchall():
            try:
                con.execute("DELETE FROM polls WHERE id=?", (int(poll_txt),))
            except (TypeError, ValueError, sqlite3.Error) as exc:
                log.warning("Не удалось удалить опрос %r при удалении пользователя %s: %s", poll_txt, username, exc)
        con.execute("DELETE FROM poll_votes WHERE username=?", (username,))
        con.execute("DELETE FROM group_read_state WHERE username=?", (username,))
        con.execute("DELETE FROM group_reactions WHERE username=?", (username,))
        con.execute(
            """
            DELETE FROM group_reactions WHERE msg_id IN (
                SELECT id FROM group_messages WHERE sender=?
            )
            """,
            (username,),
        )
        con.execute(
            """
            DELETE FROM pinned_messages WHERE scope_type='group' AND msg_id IN (
                SELECT id FROM group_messages WHERE sender=?
            )
            """,
            (username,),
        )
        con.execute("DELETE FROM group_messages WHERE sender=?", (username,))
        con.execute("DELETE FROM group_members WHERE username=?", (username,))
        con.execute("DELETE FROM sessions WHERE username=?", (username,))
        con.execute("DELETE FROM public_key_history WHERE username=?", (username,))
        con.execute("DELETE FROM public_keys WHERE username=?", (username,))
        con.execute("DELETE FROM user_key_backups WHERE username=?", (username,))
        con.execute("DELETE FROM user_settings WHERE username=?", (username,))
        con.execute("DELETE FROM uploads_meta WHERE uploader=?", (username,))
        con.execute("DELETE FROM messages WHERE sender=? OR receiver=?", (username, username))
        con.execute("DELETE FROM users WHERE username=?", (username,))
    return removed_files


def toggle_ban(username: str, banned: bool):
    with closing(_connect()) as con, con:
        con.execute("UPDATE users SET is_banned=? WHERE username=?", (1 if banned else 0, username))
        if banned:
            con.execute("DELETE FROM sessions WHERE username=?", (username,))


def is_host(username: str) -> bool:
    with closing(_connect()) as con:
        row = con.execute("SELECT role FROM users WHERE username=?", (username,)).fetchone()
        return bool(row and row[0] == "host")


def get_admin_stats():
    with closing(_connect()) as con:
        users_count = con.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        msg_count = (
            con.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
            + con.execute("SELECT COUNT(*) FROM group_messages").fetchone()[0]
        )
    return {"users": users_count, "messages": msg_count}


# --- E2EE КЛЮЧИ И НАСТРОЙКИ ---
def _compute_kid(pub_key: str) -> str:
    try:
        p = json.loads(pub_key)
        canon = json.dumps(
            {"crv": p.get("crv"), "kty": p.get("kty"), "x": p.get("x"), "y": p.get("y")},
            separators=(",", ":"),
        )
    except Exception:
        canon = pub_key
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()[:12].upper()


def _validate_public_ec_jwk(pub_key: str) -> dict:
    try:
        parsed = json.loads(pub_key)
    except (TypeError, ValueError) as exc:
        raise ValueError("Публичный ключ должен быть корректным JSON") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Публичный ключ должен быть объектом JWK")
    if "d" in parsed:
        raise ValueError("Запрещено передавать приватную часть ключа")
    if parsed.get("kty") != "EC" or parsed.get("crv") != "P-256":
        raise ValueError("Поддерживается только ключ ECDH P-256")
    x = parsed.get("x")
    y = parsed.get("y")
    if not isinstance(x, str) or not x or not isinstance(y, str) or not y:
        raise ValueError("Отсутствуют координаты публичного ключа")
    return parsed


def save_public_key(username: str, public_key: str, kid: str | None = None):
    _validate_public_ec_jwk(public_key)
    key_id = _compute_kid(public_key)
    if kid and kid.strip().upper() != key_id:
        log.warning("Несовпадение kid при загрузке ключа пользователя %s: %s != %s", username, kid, key_id)
    now_ts = time.time()
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT OR REPLACE INTO public_keys (username, public_key) VALUES (?, ?)",
            (username, public_key),
        )
        con.execute(
            "INSERT OR IGNORE INTO public_key_history (username, kid, public_key, created_at) VALUES (?, ?, ?, ?)",
            (username, key_id, public_key, now_ts),
        )


def get_public_key(username: str):
    with closing(_connect()) as con:
        row = con.execute("SELECT public_key FROM public_keys WHERE username=?", (username,)).fetchone()
        return row[0] if row else None


def get_public_key_history(username: str) -> dict[str, str]:
    with closing(_connect()) as con:
        rows = con.execute(
            "SELECT kid, public_key FROM public_key_history WHERE username=? ORDER BY created_at DESC",
            (username,),
        ).fetchall()
        return {r[0]: r[1] for r in rows}


def get_public_keys_batch(usernames: list[str]) -> dict[str, str]:
    if not usernames:
        return {}
    placeholders = ",".join("?" for _ in usernames)
    with closing(_connect()) as con:
        rows = con.execute(
            f"SELECT username, public_key FROM public_keys WHERE username IN ({placeholders})",
            usernames,
        ).fetchall()
        return {r[0]: r[1] for r in rows}


def get_public_keys_history_batch(usernames: list[str]) -> dict[str, dict[str, str]]:
    if not usernames:
        return {}
    placeholders = ",".join("?" for _ in usernames)
    out: dict[str, dict[str, str]] = {}
    with closing(_connect()) as con:
        rows = con.execute(
            f"SELECT username, kid, public_key FROM public_key_history WHERE username IN ({placeholders}) ORDER BY created_at DESC",
            usernames,
        ).fetchall()
        for uname, kid, pub in rows:
            out.setdefault(uname, {})[kid] = pub
    return out


def save_key_backup(username: str, backup_json: str, pub_fingerprint: str = "", updated_at: float | None = None):
    ts = float(updated_at) if updated_at is not None else time.time()
    with closing(_connect()) as con, con:
        con.execute(
            """
            INSERT INTO user_key_backups (username, backup_json, pub_fingerprint, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
                backup_json=excluded.backup_json,
                pub_fingerprint=excluded.pub_fingerprint,
                updated_at=excluded.updated_at
            """,
            (username, backup_json, pub_fingerprint, ts),
        )


def get_key_backup(username: str) -> dict | None:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT backup_json, pub_fingerprint, updated_at FROM user_key_backups WHERE username=?",
            (username,),
        ).fetchone()
        if not row:
            return None
        return {"backup_json": row[0], "pub_fingerprint": row[1] or "", "updated_at": float(row[2])}


def save_user_settings(username: str, settings_json: str, updated_at: float | None = None):
    ts = float(updated_at) if updated_at is not None else time.time()
    with closing(_connect()) as con, con:
        con.execute(
            """
            INSERT INTO user_settings (username, settings_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
                settings_json=excluded.settings_json,
                updated_at=excluded.updated_at
            """,
            (username, settings_json, ts),
        )


def get_user_settings(username: str) -> dict | None:
    with closing(_connect()) as con:
        row = con.execute(
            "SELECT settings_json, updated_at FROM user_settings WHERE username=?",
            (username,),
        ).fetchone()
        if not row:
            return None
        return {"settings_json": row[0], "updated_at": float(row[1])}


def ban_ip(ip: str):
    with closing(_connect()) as con, con:
        con.execute("INSERT OR IGNORE INTO banned_ips (ip) VALUES (?)", (ip,))


def unban_ip(ip: str):
    with closing(_connect()) as con, con:
        con.execute("DELETE FROM banned_ips WHERE ip=?", (ip,))


def is_ip_banned(ip: str) -> bool:
    if not ip:
        return False
    with closing(_connect()) as con:
        row = con.execute("SELECT ip FROM banned_ips WHERE ip=?", (ip,)).fetchone()
        return bool(row)


def get_banned_ips() -> list[str]:
    with closing(_connect()) as con:
        rows = con.execute("SELECT ip FROM banned_ips ORDER BY ip ASC").fetchall()
        return [r[0] for r in rows]


def get_app_meta(key: str, default: str = "") -> str:
    with closing(_connect()) as con:
        row = con.execute("SELECT value FROM app_meta WHERE key=?", (key,)).fetchone()
        return str(row[0]) if row and row[0] is not None else default


def set_app_meta(key: str, value: str):
    with closing(_connect()) as con, con:
        con.execute(
            "INSERT INTO app_meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, str(value)),
        )


def get_or_create_app_secret(key: str = "media_hmac_secret") -> str:
    with closing(_connect()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        row = con.execute("SELECT value FROM app_meta WHERE key=?", (key,)).fetchone()
        if row and row[0]:
            return str(row[0])
        val = secrets.token_hex(32)
        con.execute(
            "INSERT INTO app_meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, val),
        )
        return val

