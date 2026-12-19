import base64
import hashlib
import hmac
import ipaddress
import json
import os
import socket
import ssl
import time
from typing import Any

from fastapi import Cookie, Depends, Header, HTTPException, Query, Request, Response

import config
import db

log = config.get_logger("catty.security")

_TRUSTED_HOST_PINS_PATH = os.path.join(db.APP_DATA, "trusted_hosts.json")
_MEDIA_TOKEN_TTL = 24 * 3600
_media_secret_cache: str | None = None

_CSP_POLICY = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "media-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*; "
    "worker-src 'self' blob:; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "frame-ancestors 'self'"
)


def apply_security_headers(response: Response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault(
        "Permissions-Policy",
        "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()",
    )
    response.headers.setdefault("Content-Security-Policy", _CSP_POLICY)


def _get_media_hmac_secret() -> bytes:
    global _media_secret_cache
    if not _media_secret_cache:
        _media_secret_cache = db.get_or_create_app_secret("media_hmac_secret")
    return _media_secret_cache.encode("utf-8")


def sign_media_token(username: str, ttl: int = _MEDIA_TOKEN_TTL) -> str:
    """Выпускает ограниченный по времени и области действия токен только для чтения медиафайлов (/uploads/*)."""
    if not username:
        return ""
    exp = int(time.time()) + max(60, int(ttl))
    body_raw = f"media:{username}:{exp}".encode("utf-8")
    body_b64 = base64.urlsafe_b64encode(body_raw).decode("ascii").rstrip("=")
    sig = hmac.new(_get_media_hmac_secret(), body_b64.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{body_b64}.{sig}"


def verify_media_token(mt: str | None) -> str | None:
    if not mt or "." not in mt:
        return None
    try:
        body_b64, sig = mt.split(".", 1)
        expected_sig = hmac.new(_get_media_hmac_secret(), body_b64.encode("ascii"), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(sig, expected_sig):
            return None
        pad = "=" * (-len(body_b64) % 4)
        decoded = base64.urlsafe_b64decode((body_b64 + pad).encode("ascii")).decode("utf-8")
        parts = decoded.split(":")
        if len(parts) != 3 or parts[0] != "media":
            return None
        username = parts[1]
        exp = int(parts[2])
        if not username or time.time() > exp:
            return None
        return username
    except (ValueError, UnicodeDecodeError) as exc:
        log.debug("Некорректный media-токен: %s", exc)
        return None


def _get_client_ip(request: Request) -> str:
    client = request.client
    return client.host if client is not None else ""


def _is_localhost_request(request: Request) -> bool:
    ip = _get_client_ip(request)
    return ip in ("127.0.0.1", "::1", "localhost")


def _check_rate_limit(ip: str):
    if not ip:
        return
    now = time.monotonic()
    if len(config._auth_attempts) > 512:
        stale = [
            k for k, dq in list(config._auth_attempts.items())
            if not dq or (now - dq[-1]) > config.AUTH_RATE_WINDOW
        ]
        for k in stale:
            config._auth_attempts.pop(k, None)
    q = config._auth_attempts[ip]
    while q and now - q[0] > config.AUTH_RATE_WINDOW:
        q.popleft()
    if len(q) >= config.AUTH_RATE_LIMIT:
        raise HTTPException(429, "Слишком много попыток. Подождите минуту.")
    q.append(now)


async def _validate_token(token: str | None) -> str:
    if not token:
        raise HTTPException(401, "Не авторизован")
    entry = await config.run_db(db.get_session, token)
    if not entry:
        raise HTTPException(401, "Не авторизован")
    username, last_ts = entry
    policy = await config.run_db(db.get_user_auto_logout_policy, username)
    ttl_sec = config._policy_ttl_seconds(policy)
    if ttl_sec is not None and (time.time() - last_ts > ttl_sec):
        await config.run_db(db.delete_session, token)
        raise HTTPException(401, "Сессия истекла")
    if await config.run_db(db.is_banned, username):
        await config.run_db(db.delete_session, token)
        raise HTTPException(403, "Ты забанен")
    return username


async def current_user(
    x_token: str | None = Header(default=None),
    catty_token: str | None = Cookie(default=None),
) -> str:
    return await _validate_token(x_token or catty_token)


async def current_user_media(
    x_token: str | None = Header(default=None),
    mt: str | None = Query(default=None),
    token: str | None = Query(default=None),
    catty_token: str | None = Cookie(default=None),
) -> str:
    if mt:
        uname = verify_media_token(mt)
        if uname:
            if await config.run_db(db.is_banned, uname):
                raise HTTPException(403, "Ты забанен")
            if await config.run_db(db.user_exists, uname):
                return uname
    return await _validate_token(x_token or catty_token or token)


async def require_host(request: Request, user: str = Depends(current_user)) -> str:
    if await config.run_db(db.is_host, user):
        return user
    raise HTTPException(403, "Доступ только для Хоста")


def _set_auth_cookie(response: Response, request: Request, token: str, policy: str = "7d"):
    clean = (policy or "7d").strip()
    kwargs: dict[str, Any] = {
        "key": "catty_token",
        "value": token,
        "httponly": True,
        "samesite": "lax",
        "secure": (request.url.scheme == "https"),
    }
    if clean == "never":
        kwargs["max_age"] = 10 * 365 * 24 * 3600
    elif clean != "on_close":
        kwargs["max_age"] = config._policy_ttl_seconds(clean) or config.SESSION_TTL
    response.set_cookie(**kwargs)


def _collect_local_ipv4s() -> list[str]:
    ips: list[str] = ["127.0.0.1"]
    try:
        radmin_ip = config.get_radmin_ip()
        if radmin_ip and radmin_ip not in ips:
            ips.append(radmin_ip)
    except Exception as exc:
        log.debug("Не удалось получить Radmin IP для SAN: %s", exc)
    try:
        for addr in socket.getaddrinfo(socket.gethostname(), None, family=socket.AF_INET):
            ip = addr[4][0]
            if ip and ip not in ips:
                ips.append(ip)
    except OSError as exc:
        log.debug("Не удалось получить локальные IPv4 адреса хоста: %s", exc)
    return ips


def _cert_matches_expected_ips(cert_path: str, expected_ips: list[str], ca_cert_path: str = "", fullchain_path: str = "") -> bool:
    try:
        import datetime as dt
        from cryptography import x509

        if ca_cert_path and not os.path.exists(ca_cert_path):
            return False
        if fullchain_path and not os.path.exists(fullchain_path):
            return False

        with open(cert_path, "rb") as f:
            cert = x509.load_pem_x509_certificate(f.read())

        now = dt.datetime.now(dt.timezone.utc)
        exp = getattr(cert, "not_valid_after_utc", None) or cert.not_valid_after.replace(tzinfo=dt.timezone.utc)
        if exp <= now + dt.timedelta(days=14):
            return False

        try:
            bc = cert.extensions.get_extension_for_class(x509.BasicConstraints).value
            if bc.ca:
                return False
        except x509.ExtensionNotFound:
            return False

        if ca_cert_path:
            with open(ca_cert_path, "rb") as cf:
                ca_cert = x509.load_pem_x509_certificate(cf.read())
            ca_exp = getattr(ca_cert, "not_valid_after_utc", None) or ca_cert.not_valid_after.replace(tzinfo=dt.timezone.utc)
            if ca_exp <= now + dt.timedelta(days=30):
                return False
            if cert.issuer != ca_cert.subject:
                return False

        try:
            san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
            cert_ips = {str(ip) for ip in san.get_values_for_type(x509.IPAddress)}
        except x509.ExtensionNotFound:
            return False
        return all(ip in cert_ips for ip in expected_ips)
    except Exception:
        return False


def _load_or_create_root_ca(ca_cert_path: str, ca_key_path: str):
    import datetime as dt
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID

    now = dt.datetime.now(dt.timezone.utc)
    if os.path.exists(ca_cert_path) and os.path.exists(ca_key_path):
        try:
            with open(ca_key_path, "rb") as kf:
                ca_key = serialization.load_pem_private_key(kf.read(), password=None)
            with open(ca_cert_path, "rb") as cf:
                ca_cert = x509.load_pem_x509_certificate(cf.read())
            ca_bc = ca_cert.extensions.get_extension_for_class(x509.BasicConstraints).value
            ca_exp = getattr(ca_cert, "not_valid_after_utc", None) or ca_cert.not_valid_after.replace(tzinfo=dt.timezone.utc)
            if ca_bc.ca and ca_exp > now + dt.timedelta(days=30):
                return ca_key, ca_cert
        except Exception as exc:
            log.warning("Перевыпуск локального Root CA после ошибки чтения: %s", exc)

    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    ca_name = x509.Name([
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Simbi4ot Catty Messenger"),
        x509.NameAttribute(NameOID.COMMON_NAME, "Catty Messenger Local Root CA"),
    ])
    ski = x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key())
    ca_cert = (
        x509.CertificateBuilder()
        .subject_name(ca_name)
        .issuer_name(ca_name)
        .public_key(ca_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(days=1))
        .not_valid_after(now + dt.timedelta(days=3650))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=False,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=True,
                crl_sign=True,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(ski, critical=False)
        .add_extension(x509.AuthorityKeyIdentifier.from_issuer_subject_key_identifier(ski), critical=False)
        .sign(ca_key, hashes.SHA256())
    )
    with open(ca_key_path, "wb") as kf:
        kf.write(
            ca_key.private_bytes(
                encoding=serialization.Encoding.PEM,
                format=serialization.PrivateFormat.TraditionalOpenSSL,
                encryption_algorithm=serialization.NoEncryption(),
            )
        )
    with open(ca_cert_path, "wb") as cf:
        cf.write(ca_cert.public_bytes(serialization.Encoding.PEM))
    return ca_key, ca_cert


def generate_ssl_certs() -> bool:
    cert_path = os.path.join(db.APP_DATA, "cert.pem")
    key_path = os.path.join(db.APP_DATA, "key.pem")
    ca_cert_path = os.path.join(db.APP_DATA, "ca_cert.pem")
    ca_key_path = os.path.join(db.APP_DATA, "ca_key.pem")
    fullchain_path = os.path.join(db.APP_DATA, "fullchain.pem")
    expected_ips = _collect_local_ipv4s()
    if os.path.exists(key_path) and os.path.exists(cert_path):
        if _cert_matches_expected_ips(cert_path, expected_ips, ca_cert_path=ca_cert_path, fullchain_path=fullchain_path):
            return True
    try:
        import datetime as dt
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

        ca_key, ca_cert = _load_or_create_root_ca(ca_cert_path, ca_key_path)

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        with open(key_path, "wb") as f:
            f.write(
                key.private_bytes(
                    encoding=serialization.Encoding.PEM,
                    format=serialization.PrivateFormat.TraditionalOpenSSL,
                    encryption_algorithm=serialization.NoEncryption(),
                )
            )
        leaf_name = x509.Name([
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Simbi4ot Catty Messenger"),
            x509.NameAttribute(NameOID.COMMON_NAME, "Catty Messenger Local"),
        ])
        san_entries: list[x509.GeneralName] = [x509.DNSName("localhost")]
        for ip_str in expected_ips:
            try:
                san_entries.append(x509.IPAddress(ipaddress.ip_address(ip_str)))
            except ValueError:
                log.debug("Пропущен некорректный SAN IP: %s", ip_str)
        now = dt.datetime.now(dt.timezone.utc)
        ca_ski = ca_cert.extensions.get_extension_for_class(x509.SubjectKeyIdentifier).value
        cert = (
            x509.CertificateBuilder()
            .subject_name(leaf_name)
            .issuer_name(ca_cert.subject)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - dt.timedelta(days=1))
            .not_valid_after(now + dt.timedelta(days=825))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=True,
                    content_commitment=False,
                    key_encipherment=True,
                    data_encipherment=False,
                    key_agreement=False,
                    key_cert_sign=False,
                    crl_sign=False,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(x509.SubjectAlternativeName(san_entries), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_subject_key_identifier(ca_ski), critical=False)
            .sign(ca_key, hashes.SHA256())
        )
        leaf_pem = cert.public_bytes(serialization.Encoding.PEM)
        ca_pem = ca_cert.public_bytes(serialization.Encoding.PEM)
        with open(cert_path, "wb") as f:
            f.write(leaf_pem)
        with open(fullchain_path, "wb") as f:
            f.write(leaf_pem.rstrip() + b"\n" + ca_pem)
        return True
    except Exception as exc:
        log.exception("Ошибка генерации SSL-сертификата: %s", exc)
        return False


def verify_leaf_signed_by_ca(leaf_pem: bytes, ca_pem: bytes) -> bool:
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives.asymmetric import padding

        leaf = x509.load_pem_x509_certificate(leaf_pem)
        ca = x509.load_pem_x509_certificate(ca_pem)
        if leaf.issuer != ca.subject:
            return False
        bc = ca.extensions.get_extension_for_class(x509.BasicConstraints).value
        if not bc.ca:
            return False
        ca.public_key().verify(
            leaf.signature,
            leaf.tbs_certificate_bytes,
            padding.PKCS1v15(),
            leaf.signature_hash_algorithm,
        )
        return True
    except Exception as exc:
        log.warning("Проверка подписи сертификата Root CA не пройдена: %s", exc)
        return False


def get_cert_fingerprints(der_cert: bytes) -> tuple[str, str]:
    """Возвращает (sha256_hex_fingerprint, spki_sha256_base64) из DER-сертификата."""
    if not der_cert:
        return ("", "")
    cert_sha256 = hashlib.sha256(der_cert).hexdigest().upper()
    spki_b64 = ""
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import serialization

        cert = x509.load_der_x509_certificate(der_cert)
        spki_der = cert.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        spki_b64 = base64.b64encode(hashlib.sha256(spki_der).digest()).decode("ascii")
    except Exception as exc:
        log.debug("Не удалось извлечь SPKI-отпечаток: %s", exc)
        spki_b64 = ""
    return (cert_sha256, spki_b64)


def _load_trusted_pins_map() -> dict[str, dict[str, Any]]:
    try:
        if os.path.isfile(_TRUSTED_HOST_PINS_PATH):
            with open(_TRUSTED_HOST_PINS_PATH, encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return data
    except (OSError, ValueError, TypeError) as exc:
        log.warning("Ошибка чтения trusted_hosts.json: %s", exc)
    return {}


def _save_trusted_pins_map(pins: dict[str, dict[str, Any]]):
    try:
        os.makedirs(os.path.dirname(_TRUSTED_HOST_PINS_PATH), exist_ok=True)
        tmp = f"{_TRUSTED_HOST_PINS_PATH}.tmp.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(pins, f, ensure_ascii=False, indent=2)
        os.replace(tmp, _TRUSTED_HOST_PINS_PATH)
    except OSError as exc:
        log.warning("Ошибка записи trusted_hosts.json: %s", exc)


def get_trusted_host_pin(host: str, port: int | None = None) -> dict[str, Any] | None:
    pins = _load_trusted_pins_map()
    if port is not None:
        entry = pins.get(f"{host}:{int(port)}")
        if isinstance(entry, dict):
            return entry
    entry = pins.get(host)
    return entry if isinstance(entry, dict) else None


def save_trusted_host_pin(host: str, cert_sha256: str, spki_b64: str, port: int | None = None):
    if not host or not cert_sha256:
        return
    pins = _load_trusted_pins_map()
    pin_key = f"{host}:{int(port)}" if port is not None else host
    pins[pin_key] = {
        "cert_sha256": cert_sha256.upper(),
        "spki_b64": spki_b64,
        "updated_at": int(time.time()),
    }
    _save_trusted_pins_map(pins)


def fetch_peer_cert_der(host: str, port: int, timeout: float = 2.0) -> bytes:
    """Получает DER-сертификат удалённого Хоста для TOFU / Pinning проверки."""
    raw = socket.create_connection((host, port), timeout=timeout)
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with ctx.wrap_socket(raw, server_hostname=host) as tls:
            tls.settimeout(timeout)
            return tls.getpeercert(binary_form=True) or b""
    finally:
        try:
            raw.close()
        except Exception:
            pass


def format_fingerprint_short(hex_fp: str) -> str:
    clean = (hex_fp or "").upper()[:16]
    return ":".join(clean[i:i + 2] for i in range(0, len(clean), 2))
