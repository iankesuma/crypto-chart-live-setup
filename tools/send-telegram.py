#!/usr/bin/env python3
"""Kirim APK (atau file apa pun) ke Telegram lewat Bot API.

Kenapa Python, bukan curl: di Windows shell MSYS, argumen non-ASCII pada `-F caption=`
dikirim dalam codepage konsol sehingga Telegram menolak dengan
"Bad Request: text must be encoded in UTF-8". Body multipart di sini selalu UTF-8.

Pemakaian:
    python3 tools/send-telegram.py --file dist/crypto-chart-live-setup-v1.0.2.apk
    python3 tools/send-telegram.py --file X.apk --chat 123456 --caption "catatan"

Token dibaca dari HERMES .env (TELEGRAM_BOT_TOKEN) atau env var TELEGRAM_BOT_TOKEN.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import uuid

ENV_DEFAULT = os.path.expanduser(r"~\AppData\Local\hermes\.env")
CHAT_DEFAULT = "1086744374"  # @Miraclemireya_bot


def read_token(explicit: str = "") -> str:
    if explicit:
        return explicit
    if os.environ.get("TELEGRAM_BOT_TOKEN"):
        return os.environ["TELEGRAM_BOT_TOKEN"]
    path = os.environ.get("HERMES_ENV", ENV_DEFAULT)
    try:
        with open(path, encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.startswith("TELEGRAM_BOT_TOKEN="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--chat", default=CHAT_DEFAULT)
    ap.add_argument("--caption", default="")
    ap.add_argument("--caption-file", default="")
    ap.add_argument("--token", default="")
    args = ap.parse_args()

    token = read_token(args.token)
    if not token:
        print("token Telegram tidak ditemukan (TELEGRAM_BOT_TOKEN)", file=sys.stderr)
        return 1
    if not os.path.isfile(args.file):
        print("file tidak ada:", args.file, file=sys.stderr)
        return 1

    caption = args.caption
    if args.caption_file:
        with open(args.caption_file, encoding="utf-8") as f:
            caption = f.read()

    boundary = "----cc" + uuid.uuid4().hex
    chunks = []

    def field(name: str, value: str) -> None:
        chunks.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8")
            + value.encode("utf-8")
            + b"\r\n"
        )

    field("chat_id", str(args.chat))
    if caption:
        field("caption", caption)

    filename = os.path.basename(args.file)
    chunks.append(
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{filename}"\r\n'
            "Content-Type: application/vnd.android.package-archive\r\n\r\n"
        ).encode("utf-8")
    )
    with open(args.file, "rb") as f:
        chunks.append(f.read())
    chunks.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))

    req = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendDocument",
        data=b"".join(chunks),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        d = json.loads(e.read())
    except Exception as e:  # noqa: BLE001
        print("gagal mengirim:", e, file=sys.stderr)
        return 1

    res = d.get("result") or {}
    print(
        "ok:", d.get("ok"),
        "| message_id:", res.get("message_id"),
        "| file:", (res.get("document") or {}).get("file_name"),
        "| bytes:", (res.get("document") or {}).get("file_size"),
        "| err:", d.get("description"),
    )
    return 0 if d.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
