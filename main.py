import asyncio
import logging
import mimetypes
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.staticfiles import StaticFiles

import config
import db
import launcher
import remote_desktop
import routes_api
import security
import ws_server


class _SuppressProactorWindowsNoise(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if "_ProactorBasePipeTransport" not in record.getMessage():
            return True
        if not record.exc_info:
            return True
        exc = record.exc_info[1]
        if not isinstance(exc, ConnectionResetError):
            return True
        return not (getattr(exc, "winerror", None) == 10054 or getattr(exc, "errno", None) == 10054)


logging.getLogger("asyncio").addFilter(_SuppressProactorWindowsNoise())


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cleanup_task = asyncio.create_task(ws_server._session_cleanup_loop())
    ttl_task = asyncio.create_task(ws_server._ttl_cleanup_loop())
    yield
    cleanup_task.cancel()
    ttl_task.cancel()
    for t in (cleanup_task, ttl_task):
        try:
            await t
        except asyncio.CancelledError:
            pass


app = FastAPI(title="Catty Messenger", lifespan=lifespan)
db.init_db()
remote_desktop.register_remote_routes(
    app,
    is_localhost_fn=security._is_localhost_request,
    token_getter=lambda: config._HOST_BRIDGE_TOKEN,
    app_data_dir=db.APP_DATA,
    prefix="/host/remote",
    ws_path="/ws/host_remote",
)


@app.middleware("http")
async def ip_ban_and_security_middleware(request: Request, call_next):
    ip = security._get_client_ip(request)
    if ip and request.url.path not in ("/cert", "/cert/ca", "/cert/leaf"):
        if await config.run_db(db.is_ip_banned, ip):
            resp_ban = Response(content="Твой IP-адрес забанен", status_code=403)
            security.apply_security_headers(resp_ban)
            return resp_ban
    response = await call_next(request)
    path_lower = request.url.path.lower()
    if path_lower.startswith("/static/") and path_lower.endswith((".js", ".css", ".wasm", ".png", ".webp", ".ttf", ".woff2")):
        if "v" in request.query_params:
            response.headers["Cache-Control"] = "private, max-age=86400"
        else:
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
    security.apply_security_headers(response)
    return response


mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/ttf", ".ttf")
mimetypes.add_type("font/woff2", ".woff2")

static_dir = config.resource_path("static")
if os.path.isdir(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")
else:
    print("WARNING: папка static не найдена")

routes_api.register_api_routes(app)
ws_server.register_ws_routes(app)


if __name__ == "__main__":
    launcher.run_launcher()
