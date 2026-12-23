#!/usr/bin/env python3
"""Metadata only. Audio URLs are used directly by the phone."""
import hmac
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from vk_music import api, get_token

ORIGIN = "https://m31c07.github.io"
OWNER = int(os.environ["MUSIC_OWNER"])
PLAYLIST = int(os.environ["MUSIC_PLAYLIST"])
KEY = os.environ["MUSIC_ACCESS_KEY"]
PATH = "/api/music/playlist"
LOCK = threading.Lock()
CACHE = None
CACHE_AT = 0.0

def https(value):
    if not isinstance(value, str):
        return ""
    try:
        u = urlsplit(value)
        return value if u.scheme == "https" and u.hostname else ""
    except ValueError:
        return ""

def fetch_playlist(refresh=False):
    global CACHE, CACHE_AT
    with LOCK:
        age = time.monotonic() - CACHE_AT
        if CACHE is not None and age < (15 if refresh else 120):
            return CACHE
        token = get_token()
        pack = api("audio.getPlaylistById", token, owner_id=OWNER,
                   playlist_id=PLAYLIST, access_key=KEY, extra_fields="audio_ids")
        playlist = pack.get("playlist", {})
        ids = [x["audio_id"] for x in pack.get("audio_ids", [])]
        data = []
        for i in range(0, len(ids), 100):
            result = api("audio.getById", token, audios=",".join(ids[i:i+100]))
            data.extend(result if isinstance(result, list) else result.get("items", []))
        by_id = {str(t.get("owner_id")) + "_" + str(t.get("id")): t for t in data}
        tracks = []
        for n, item in enumerate(ids):
            ident = "_".join(item.split("_")[:2])
            track = by_id.get(ident, {})
            tracks.append({
                "id": ident,
                "artist": str(track.get("artist") or "Unknown artist"),
                "title": str(track.get("title") or ("Track " + str(n+1))),
                "duration": int(track.get("duration") or 0),
                "url": https(track.get("url")),
            })
        photo = playlist.get("photo") or {}
        result = {"title": playlist.get("title") or "Playlist",
                  "cover": https(photo.get("photo_300") or photo.get("photo_600")),
                  "tracks": tracks}
        CACHE, CACHE_AT = result, time.monotonic()
        return result

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=None):
        payload = b"" if body is None else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if payload:
            self.wfile.write(payload)

    def do_OPTIONS(self):
        if self.path != PATH or self.headers.get("Origin") != ORIGIN:
            self.reply(403, {"error": "Forbidden"})
            return
        self.reply(204)

    def do_POST(self):
        if self.path != PATH:
            self.reply(404, {"error": "Not found"})
            return
        origin = self.headers.get("Origin")
        if origin and origin != ORIGIN:
            self.reply(403, {"error": "Forbidden origin"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                raise ValueError()
            self.connection.settimeout(15)
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError()
        except (ValueError, OSError):
            self.reply(400, {"error": "Invalid JSON"})
            return
        key = body.get("access_key")
        if (body.get("owner_id") != OWNER or body.get("playlist_id") != PLAYLIST
                or not isinstance(key, str)
                or not hmac.compare_digest(KEY.encode(), key.encode())):
            self.reply(403, {"error": "Playlist not configured or incorrect key"})
            return
        try:
            data = fetch_playlist(body.get("refresh") is True)
        except Exception as exc:
            print("VK request failed:", type(exc).__name__, flush=True)
            self.reply(502, {"error": "VK did not return the playlist"})
            return
        self.reply(200, data)

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8766), Handler).serve_forever()
