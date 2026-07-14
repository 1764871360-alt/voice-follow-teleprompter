"""Local-only server for Voice Follow Teleprompter.

The browser records MP4 directly when supported and sends the Blob to this
server. Older browsers may send WebM. Recordings never leave the computer.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
import uuid
from datetime import datetime
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit


APP_VERSION = "1.0.0"
HOST = "127.0.0.1"
DEFAULT_PORT = 18765
MAX_RECORDING_BYTES = 4 * 1024 * 1024 * 1024
COPY_BUFFER_SIZE = 1024 * 1024
MIME_EXTENSIONS = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
}


def application_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def sanitize_recording_name(value: str | None) -> str:
    normalized = unicodedata.normalize("NFKC", value or "").strip()
    normalized = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", normalized)
    normalized = re.sub(r"\s+", " ", normalized).strip(" ._")
    normalized = normalized[:80].rstrip(" ._")
    return normalized or "随声录制"


def media_extension(content_type: str | None) -> str | None:
    if not content_type:
        return None
    return MIME_EXTENSIONS.get(content_type.split(";", 1)[0].strip().lower())


def client_is_local_address(value: str) -> bool:
    try:
        return ipaddress.ip_address(value).is_loopback
    except ValueError:
        return False


def find_ffmpeg() -> str | None:
    return shutil.which("ffmpeg")


class RecordingRequestError(Exception):
    def __init__(self, status: HTTPStatus, message: str) -> None:
        super().__init__(message)
        self.status = status


class TeleprompterServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[SimpleHTTPRequestHandler],
        *,
        web_root: Path,
        recordings_dir: Path,
    ) -> None:
        self.web_root = web_root.resolve()
        self.recordings_dir = recordings_dir.resolve()
        super().__init__(server_address, handler_class)


class TeleprompterHandler(SimpleHTTPRequestHandler):
    server_version = f"VoiceFollowTeleprompter/{APP_VERSION}"

    @property
    def app_server(self) -> TeleprompterServer:
        return self.server  # type: ignore[return-value]

    def _client_is_local(self) -> bool:
        return client_is_local_address(self.client_address[0])

    def _reject_non_local(self) -> bool:
        if self._client_is_local():
            return False
        self.send_error(HTTPStatus.FORBIDDEN, "Local access only")
        return True

    def _origin_is_local(self, origin: str) -> bool:
        try:
            parsed = urlsplit(origin)
            return (
                parsed.scheme in {"http", "https"}
                and parsed.hostname is not None
                and client_is_local_address(parsed.hostname)
            )
        except ValueError:
            return False

    def do_GET(self) -> None:  # noqa: N802
        if self._reject_non_local():
            return
        request_path = urlsplit(self.path).path
        if request_path == "/api/status":
            self._send_status()
            return
        if request_path.startswith("/recordings/"):
            self._serve_recording(request_path)
            return
        super().do_GET()

    def do_HEAD(self) -> None:  # noqa: N802
        if self._reject_non_local():
            return
        request_path = urlsplit(self.path).path
        if request_path.startswith("/recordings/"):
            self._serve_recording(request_path, head_only=True)
            return
        super().do_HEAD()

    def do_POST(self) -> None:  # noqa: N802
        if self._reject_non_local():
            return

        origin = self.headers.get("Origin")
        if origin and not self._origin_is_local(origin):
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"ok": False, "error": "只允许本地提词器保存录像"},
            )
            return

        request = urlsplit(self.path)
        if request.path != "/api/save-recording":
            self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "接口不存在"})
            return

        try:
            result = self._save_recording(request.query)
        except RecordingRequestError as exc:
            self._send_json(exc.status, {"ok": False, "error": str(exc)})
            return
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
            return
        except Exception as exc:  # pragma: no cover - final safety net
            self.log_error("Unexpected save failure: %s", exc)
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"ok": False, "error": f"保存录像时出现错误：{exc}"},
            )
            return

        self._send_json(HTTPStatus.OK, result)

    def end_headers(self) -> None:
        request_path = urlsplit(self.path).path.lower()
        if request_path.endswith((".html", ".htm", ".js", ".mjs", ".css")):
            self.send_header(
                "Cache-Control",
                "no-store, no-cache, must-revalidate, max-age=0",
            )
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(self), microphone=(self)")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()

    def _send_status(self) -> None:
        writable = False
        try:
            self.app_server.recordings_dir.mkdir(parents=True, exist_ok=True)
            writable = os.access(self.app_server.recordings_dir, os.W_OK)
        except OSError:
            writable = False
        self._send_json(
            HTTPStatus.OK,
            {
                "ok": True,
                "version": APP_VERSION,
                "local_only": True,
                "recordings_writable": writable,
                "recordings_directory": str(self.app_server.recordings_dir),
                "ffmpeg_available": bool(find_ffmpeg()),
                "accepted_formats": list(MIME_EXTENSIONS),
            },
        )

    def _save_recording(self, raw_query: str) -> dict[str, object]:
        content_type = self.headers.get_content_type()
        extension = media_extension(content_type)
        if not extension:
            raise RecordingRequestError(
                HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                "只接受浏览器生成的 MP4 或 WebM 录像",
            )

        content_length_header = self.headers.get("Content-Length")
        if not content_length_header:
            raise RecordingRequestError(
                HTTPStatus.LENGTH_REQUIRED,
                "没有收到录像大小信息",
            )
        try:
            content_length = int(content_length_header)
        except ValueError as exc:
            raise RecordingRequestError(
                HTTPStatus.BAD_REQUEST,
                "录像大小信息无效",
            ) from exc
        if content_length <= 0:
            raise RecordingRequestError(HTTPStatus.BAD_REQUEST, "没有收到录像内容")
        if content_length > MAX_RECORDING_BYTES:
            raise RecordingRequestError(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                "录像文件超过 4GB",
            )

        query = parse_qs(raw_query, keep_blank_values=True)
        requested_name = query.get("name", [""])[0]
        base_name = sanitize_recording_name(requested_name)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        unique = uuid.uuid4().hex[:6]
        stem = f"{base_name}_{stamp}_{unique}"

        recordings_dir = self.app_server.recordings_dir
        recordings_dir.mkdir(parents=True, exist_ok=True)
        final_path = recordings_dir / f"{stem}{extension}"
        partial_path = recordings_dir / f"{stem}{extension}.part"

        remaining = content_length
        with partial_path.open("xb") as output:
            while remaining:
                chunk = self.rfile.read(min(COPY_BUFFER_SIZE, remaining))
                if not chunk:
                    raise RecordingRequestError(
                        HTTPStatus.BAD_REQUEST,
                        "录像传输提前中断，已保留不完整文件供排查",
                    )
                output.write(chunk)
                remaining -= len(chunk)
            output.flush()
            os.fsync(output.fileno())

        partial_path.replace(final_path)

        result: dict[str, object] = {
            "ok": True,
            "format": extension.removeprefix("."),
            "filename": final_path.name,
            "saved_path": str(final_path),
            "download_url": f"/recordings/{quote(final_path.name)}",
            "converted": False,
        }

        if extension == ".webm":
            converted = self._convert_webm(final_path)
            if converted:
                result.update(
                    {
                        "converted": True,
                        "mp4_filename": converted.name,
                        "mp4_download_url": f"/recordings/{quote(converted.name)}",
                    }
                )
        return result

    def _convert_webm(self, source: Path) -> Path | None:
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            return None
        target = source.with_suffix(".mp4")
        command = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(source),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(target),
        ]
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=60 * 60,
            check=False,
        )
        if completed.returncode != 0 or not target.is_file():
            self.log_error(
                "Optional FFmpeg conversion failed: %s",
                (completed.stderr or completed.stdout or "unknown error").strip(),
            )
            return None
        return target

    def _serve_recording(self, request_path: str, *, head_only: bool = False) -> None:
        encoded_name = request_path.removeprefix("/recordings/")
        name = unquote(encoded_name)
        if not name or Path(name).name != name:
            self.send_error(HTTPStatus.BAD_REQUEST, "Invalid recording path")
            return
        target = (self.app_server.recordings_dir / name).resolve()
        if target.parent != self.app_server.recordings_dir or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Recording not found")
            return

        content_type = "video/mp4" if target.suffix.lower() == ".mp4" else "video/webm"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(target.stat().st_size))
        self.send_header(
            "Content-Disposition",
            f"attachment; filename*=UTF-8''{quote(target.name)}",
        )
        self.end_headers()
        if not head_only:
            with target.open("rb") as source:
                shutil.copyfileobj(source, self.wfile, COPY_BUFFER_SIZE)

    def _send_json(self, status: HTTPStatus, payload: dict[str, object]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        sys.stderr.write(
            f"[{self.log_date_time_string()}] {self.client_address[0]} {format % args}\n"
        )


def create_server(
    *,
    port: int = DEFAULT_PORT,
    web_root: Path | None = None,
    recordings_dir: Path | None = None,
) -> TeleprompterServer:
    base = application_dir()
    resolved_web = (web_root or base / "web").resolve()
    resolved_recordings = (recordings_dir or base / "recordings").resolve()
    if not (resolved_web / "index.html").is_file():
        raise FileNotFoundError(f"找不到网页文件：{resolved_web / 'index.html'}")
    handler = partial(TeleprompterHandler, directory=str(resolved_web))
    return TeleprompterServer(
        (HOST, port),
        handler,
        web_root=resolved_web,
        recordings_dir=resolved_recordings,
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="随声提词器本地服务器")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--web-root", type=Path)
    parser.add_argument("--recordings", type=Path)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    server = create_server(
        port=args.port,
        web_root=args.web_root,
        recordings_dir=args.recordings,
    )
    print(
        f"随声提词器已启动：http://{HOST}:{server.server_address[1]}/",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
