#!/usr/bin/env python3
"""Metadata only. Audio URLs are used directly by the phone."""
import re
from collections import OrderedDict
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from vk_music import api, get_token

ORIGINS = {"https://m31c07.github.io", "https://m31-music-lab.m31c07.chatgpt.site"}
PATH = "/api/music/playlist"
LOCK = threading.Lock()
CACHE = OrderedDict()
TOKEN = None
MAX_CACHE = 128
MAX_TRACKS = 1000
RATE = OrderedDict()
RATE_LOCK = threading.Lock()

def https(value):
    if not isinstance(value, str):
        return ""
    try:
        u = urlsplit(value)
        return value if u.scheme == "https" and u.hostname else ""
    except ValueError:
        return ""

def artwork(obj):
    if not isinstance(obj, dict):
        return ""
    for name in ("photo_600", "photo_300", "photo_270", "photo_1200", "photo_135", "url"):
        value = https(obj.get(name))
        if value:
            return value
    return ""

def guest_api(method, **params):
    global TOKEN
    if TOKEN is None:
        TOKEN = get_token()
    try:
        return api(method, TOKEN, **params)
    except RuntimeError as exc:
        message = str(exc).lower()
        if ("user authorization failed" not in message and "token expired" not in message
                and "invalid access token" not in message and "access token has expired" not in message):
            raise
        TOKEN = get_token()
        return api(method, TOKEN, **params)

def rate_allowed(ip):
    now = time.monotonic()
    with RATE_LOCK:
        stamp, count = RATE.get(ip, (now, 0))
        if now - stamp >= 60:
            stamp, count = now, 0
        if count >= 30:
            return False
        RATE[ip] = (stamp, count + 1)
        RATE.move_to_end(ip)
        while len(RATE) > 2048:
            RATE.popitem(last=False)
        return True

def fetch_playlist(owner, playlist_id, key, refresh=False):
    cache_key = (owner, playlist_id, key)
    with LOCK:
        cached = CACHE.get(cache_key)
        if cached and time.monotonic() - cached[0] < (15 if refresh else 120):
            CACHE.move_to_end(cache_key)
            return cached[1]
        pack = guest_api("audio.getPlaylistById", owner_id=owner,
                         playlist_id=playlist_id, access_key=key, extra_fields="audio_ids")
        playlist = pack.get("playlist", {})
        ids = [x["audio_id"] for x in pack.get("audio_ids", [])]
        if len(ids) > MAX_TRACKS:
            raise ValueError("Playlist too large")
        data = []
        for i in range(0, len(ids), 100):
            result = guest_api("audio.getById", audios=",".join(ids[i:i+100]))
            data.extend(result if isinstance(result, list) else result.get("items", []))
        by_id = {str(t.get("owner_id")) + "_" + str(t.get("id")): t for t in data}
        tracks = []
        for n, item in enumerate(ids):
            ident = "_".join(item.split("_")[:2])
            track = by_id.get(ident, {})
            album = track.get("album") or {}
            if not isinstance(album, dict):
                album = {}
            cover = artwork(album.get("thumb")) or artwork(album.get("photo")) or artwork(track.get("photo"))
            tracks.append({
                "id": ident,
                "artist": str(track.get("artist") or "Unknown artist"),
                "title": str(track.get("title") or ("Track " + str(n+1))),
                "duration": int(track.get("duration") or 0),
                "url": https(track.get("url")),
                "cover": cover,
                "album_title": str(album.get("title") or ""),
            })
        photo = playlist.get("photo") or {}
        result = {"title": playlist.get("title") or "Playlist",
                  "cover": https(photo.get("photo_300") or photo.get("photo_600")),
                  "tracks": tracks}
        CACHE[cache_key] = (time.monotonic(), result)
        CACHE.move_to_end(cache_key)
        while len(CACHE) > MAX_CACHE:
            CACHE.popitem(last=False)
        return result

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=None):
        payload = b"" if body is None else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        if self.headers.get("Origin") in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin"))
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
        if self.path != PATH or self.headers.get("Origin") not in ORIGINS:
            self.reply(403, {"error": "Forbidden"})
            return
        self.reply(204)

    def do_POST(self):
        if self.path != PATH:
            self.reply(404, {"error": "Not found"})
            return
        origin = self.headers.get("Origin")
        if origin and origin not in ORIGINS:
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
        owner, playlist_id, key = body.get("owner_id"), body.get("playlist_id"), body.get("access_key", "")
        if (type(owner) is not int or not 0 < abs(owner) < 2**53
                or type(playlist_id) is not int or not 0 < playlist_id < 2**53
                or not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{0,128}", key)):
            self.reply(400, {"error": "Invalid playlist link"})
            return
        ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[-1].strip()
        if not rate_allowed(ip):
            self.reply(429, {"error": "Too many requests; try again in a minute"})
            return
        try:
            data = fetch_playlist(owner, playlist_id, key, body.get("refresh") is True)
        except ValueError as exc:
            self.reply(400, {"error": "Invalid or too large playlist"})
            return
        except Exception as exc:
            print("VK request failed:", type(exc).__name__, flush=True)
            self.reply(502, {"error": "VK did not return the playlist"})
            return
        self.reply(200, data)

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8766), Handler).serve_forever()
