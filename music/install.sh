#!/usr/bin/env bash
set -euo pipefail
cd /opt/vk-music
test -f vk_music.py || { echo 'Missing /opt/vk-music/vk_music.py'; exit 1; }
owner="${1:?Usage: install.sh OWNER_ID PLAYLIST_ID}"
playlist="${2:?Usage: install.sh OWNER_ID PLAYLIST_ID}"
[[ "$owner" =~ ^-?[0-9]+$ && "$playlist" =~ ^[0-9]+$ ]] || { echo 'Invalid IDs'; exit 1; }
read -rsp 'Playlist access key: ' key
echo
[[ "$key" =~ ^[A-Za-z0-9_-]+$ ]] || { echo 'Invalid key'; exit 1; }
umask 077
curl -fsSL --max-time 30 https://raw.githubusercontent.com/m31c07/m31c07.github.io/master/music/server.py -o /opt/vk-music/music_server.py
python3 -m py_compile /opt/vk-music/music_server.py
printf 'MUSIC_OWNER=%s\nMUSIC_PLAYLIST=%s\nMUSIC_ACCESS_KEY=%s\n' "$owner" "$playlist" "$key" > /opt/vk-music/music.env
chmod 600 /opt/vk-music/music.env
cat > /etc/systemd/system/m31-music.service <<'UNIT'
[Unit]
Description=M31 Music playlist metadata service
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/vk-music
EnvironmentFile=/opt/vk-music/music.env
ExecStart=/usr/bin/python3 /opt/vk-music/music_server.py
Restart=on-failure
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
chmod 644 /etc/systemd/system/m31-music.service
systemctl daemon-reload
systemctl enable --now m31-music.service
systemctl restart m31-music.service
candidate="$(mktemp /etc/caddy/Caddyfile.music.XXXXXX)"
trap 'rm -f "$candidate"' EXIT
python3 - "$candidate" <<'PY'
from pathlib import Path
import sys
src = Path('/etc/caddy/Caddyfile').read_text()
marker = '77-91-73-75.sslip.io {'
route = '    handle /api/music/playlist {\n        reverse_proxy 127.0.0.1:8766\n    }\n'
if 'handle /api/music/playlist {' in src:
    print('Music route already exists; not modifying it.')
elif src.count(marker) == 1:
    src = src.replace(marker, marker + '\n' + route, 1)
else:
    raise SystemExit('Expected Caddy site block not found; existing Caddyfile unchanged.')
Path(sys.argv[1]).write_text(src)
PY
caddy validate --config "$candidate" --adapter caddyfile
backup="/etc/caddy/Caddyfile.before-music.$(date +%Y%m%d-%H%M%S)"
cp -a /etc/caddy/Caddyfile "$backup"
cat "$candidate" > /etc/caddy/Caddyfile
if ! systemctl reload caddy; then
    cp -a "$backup" /etc/caddy/Caddyfile
    systemctl reload caddy
    echo 'Caddy reload failed; configuration restored.'
    exit 1
fi
echo 'Checking public endpoint (without exposing track URLs)...'
python3 - <<'PY'
import json, urllib.request
env = dict(line.strip().split('=',1) for line in open('/opt/vk-music/music.env') if '=' in line)
req = urllib.request.Request('https://77-91-73-75.sslip.io/api/music/playlist', data=json.dumps({'owner_id':int(env['MUSIC_OWNER']), 'playlist_id':int(env['MUSIC_PLAYLIST']), 'access_key':env['MUSIC_ACCESS_KEY']}).encode(), headers={'Content-Type':'application/json','Origin':'https://m31c07.github.io'})
with urllib.request.urlopen(req, timeout=45) as r:
    j=json.load(r)
    print('HTTP:',r.status,'CORS:',r.headers.get('Access-Control-Allow-Origin'))
    print('Playlist:',j['title'],'Tracks:',len(j['tracks']),'Playable:',sum(bool(t['url']) for t in j['tracks']))
PY
echo 'M31 Music API ready.'
