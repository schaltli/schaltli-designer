#!/usr/bin/env bash
# Schaltli Designer - install/update script for a Pekaway system.
#
# Safe to re-run: this is the same script for a first install and for
# pulling updates later (git pull + npm ci + rebuild + restart the
# service). It only ever adds to nginx/mosquitto config, never touches
# anything that predates it, so other Pekaway services aren't affected.
#
# Assumes "a Pekaway system" already has Node.js, npm, nginx and
# mosquitto installed and running, and that this user has passwordless
# sudo (all true for the reference Pekaway image) - if any of that
# isn't the case, this script aborts with a clear error rather than
# trying to install/patch those itself.
#
# Usage: ./pekaway-install.sh   (run as the "pi" user, not via sudo -
# it invokes sudo itself only for the specific system-level steps)
#
#   ./pekaway-install.sh --ref fw-2026.09.27.2-pre.knob_crash
#
# installs exactly that version instead: a pre-release built for one person
# to try (the firmware's tools/release-firmware.js --prerelease), or any tag
# or branch - --ref main is the newest state of development. Without --ref it
# is the newest official release: the newest tag fw-YYYY.MM.DD.N without
# "-pre.", whose designer names its own firmware - which is also how to go
# back from a pre-release. Until 2026-10-08 it was main, so whatever had just
# been committed went to every installation along with a firmware from the
# last release. Through curl:
#
#   curl -fsSL .../pekaway-install.sh | bash -s -- --ref <tag>

set -euo pipefail

# Everything below is one function, called on the last line: run as
# `curl … | bash`, bash reads this script from the pipe as it goes, and a
# command in it that read stdin would swallow the lines that follow - a step
# lost without a word. With the body in a function bash has read all of it
# before the first command runs. (Put in on 2026-10-09 for closing lines that
# ran together into "Schaltli Designer: http://…:9001"; that turned out to be
# an apostrophe, see the end, but the guard stays: it costs nothing.)
main() {

REF=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="${2:-}"; [ -n "$REF" ] || { echo "[pekaway-install] ERROR: --ref needs a tag or branch" >&2; exit 1; }; shift 2 ;;
    *) echo "[pekaway-install] ERROR: unknown option $1" >&2; exit 1 ;;
  esac
done

INSTALL_DIR="/home/pi/schaltli-designer"
REPO_URL="https://github.com/schaltli/schaltli-designer.git"
APP_PORT=3000
DOMAIN="schaltli.peka.way"
MQTT_WS_PORT=9001
SERVICE_NAME="schaltli-designer"
SERVICE_USER="pi"

log() { echo "[pekaway-install] $*"; }
fail() { echo "[pekaway-install] ERROR: $*" >&2; exit 1; }

# Everything this run prints, also in a file of its own, whatever the caller
# does with stdout (a terminal, nohup into /tmp, an SSH session that ends):
# the progress page below reads it, and it is where to look afterwards.
# Begun anew for each install.
INSTALL_LOG="/home/${SERVICE_USER}/.schaltli/install.log"
mkdir -p "$(dirname "$INSTALL_LOG")"
: > "$INSTALL_LOG"
exec > >(tee -a "$INSTALL_LOG") 2>&1

# set -e ends the script at the first command that fails, without a word of
# its own; the progress page shows the failure by this line. Whatever the
# build leaves behind is taken away here too (end_build, section 3a), also
# when it is broken off with Ctrl+C.
BUILDING=""
on_exit() {
  local rc=$?
  [ -z "$BUILDING" ] || end_build
  if [ "$rc" -ne 0 ]; then
    echo "[pekaway-install] FAILED (exit $rc) - the designer is not running. The log: $INSTALL_LOG"
  fi
}
trap on_exit EXIT

# --- 1. Preflight: fail loudly if this doesn't look like a Pekaway system ---
command -v node >/dev/null 2>&1 || fail "node not found - this script assumes a Pekaway system with Node.js already installed."
# Next.js 16 runs on Node.js 20.9 or newer (#61). Checked here, before
# anything is touched, so an older Node leaves the installed designer running.
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)' \
  || fail "Node.js $(node --version) is too old - the designer needs Node.js 20.9 or newer."
command -v npm >/dev/null 2>&1 || fail "npm not found - this script assumes a Pekaway system with npm already installed."
command -v git >/dev/null 2>&1 || fail "git not found."
systemctl list-unit-files nginx.service >/dev/null 2>&1 || fail "nginx.service not found - this script assumes a Pekaway system with nginx already installed."
systemctl list-unit-files mosquitto.service >/dev/null 2>&1 || fail "mosquitto.service not found - this script assumes a Pekaway system with mosquitto already installed."
sudo -n true 2>/dev/null || fail "passwordless sudo not available for this user - required to install the systemd service and edit nginx/mosquitto config."

# --- 1a. The designer stopped, a progress page in its place ---
# Before anything in its folder changes: a designer still running while git
# replaced its files under it - or started by a visit just then, through its
# socket - came up half old, half new, with an empty project list, and looked
# as if the projects were gone (the user, 2026-12-05, who had opened it from
# the dashboard's button right after starting the update). Its socket too, so
# a visit or a device fetching a deploy cannot start it again mid-build: it holds some 180 MB the
# build needs, and on an update it was still running beside npm ci and next
# build (tester Arno's Pi ran out of memory there, 2026-10-09). Nobody can use
# it while its files are replaced anyway; section 5 starts the socket again.
# On a first install there is nothing to stop.
sudo systemctl stop "${SERVICE_NAME}.socket" "${SERVICE_NAME}-proxy.service" "${SERVICE_NAME}.service" 2>/dev/null || true

# Until section 5 starts the designer again, a page on APP_PORT shows how far
# the install is (tasks/install-status-plan.md): the version once section 2
# has logged it, the step, the log's end, reloading itself; a failure stays on it. Everything else - the
# API a device asks - gets 503 with Retry-After, so it tries again later. Its
# own transient unit, so it outlives the SSH session the install was started
# from, as the install must; section 5 stops it before the socket takes the
# port, and after a failure the next install or a restart ends it. Plain
# Node, no packages: npm ci has not run yet.
# STATUS-PAGE-BEGIN
STATUS_UNIT="${SERVICE_NAME}-install-status"
STATUS_JS="/home/${SERVICE_USER}/.schaltli/install-status.js"
start_status_page() {
  cat > "$STATUS_JS" <<'STATUSJS'
const http = require("http")
const fs = require("fs")
const [port, logFile] = process.argv.slice(2)
const PREFIX = "[pekaway-install] "
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
function state() {
  let text = ""
  try { text = fs.readFileSync(logFile, "utf8") } catch {}
  // npm's colours out, and of a line it redrew with \r only what it ended as.
  const lines = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split("\n").map((l) => l.split("\r").filter(Boolean).pop() || "").filter((l) => l.trim())
  const steps = lines.filter((l) => l.startsWith(PREFIX))
  const failed = steps.some((l) => l.startsWith(PREFIX + "FAILED") || l.startsWith(PREFIX + "ERROR"))
  const step = steps.length ? steps[steps.length - 1].slice(PREFIX.length) : "Starting..."
  // Which version: section 2 logs it once it has looked, after the page starts,
  // as "Installing <ref> (<describe>)" - not "Installing dependencies (npm ci)...".
  const named = steps.map((l) => /^Installing (\S+) \(\S+\)$/.exec(l.slice(PREFIX.length))).filter(Boolean).pop()
  return { failed, step, version: named ? named[1] : "", tail: lines.slice(-40) }
}
http.createServer((req, res) => {
  const s = state()
  // The update page too (docs/2026-12-05-update-page.md, decision 7): it
  // reloads /updates once the designer is gone, and lands on this page.
  const page = req.url === "/" || req.url.startsWith("/?") || req.url === "/updates" || req.url.startsWith("/updates?")
  res.writeHead(503, { "Content-Type": page ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", "Retry-After": "30", "Cache-Control": "no-store" })
  if (!page) return res.end("Schaltli is being updated - try again shortly.\n")
  const title = s.failed ? "The update of Schaltli failed" : "Schaltli is being updated"
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="3"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px 16px;background:#f1f5f9;color:#0f172a}main{max-width:900px;margin:0 auto}h1{font-size:1.4rem;margin:0 0 4px}p{margin:0 0 16px;color:#64748b}.step{color:${s.failed ? "#dc2626" : "#0284c7"};font-weight:600}pre{background:#101318;color:#f1f5f9;padding:12px;border-radius:8px;overflow-x:auto;font-size:12px;line-height:1.45;white-space:pre-wrap;word-break:break-all}</style></head>
<body><main><h1>${title}</h1><p>${s.version ? "Version " + esc(s.version) + "." : "Looking for the newest version."} ${s.failed ? "The designer is not running." : "The designer is back when this is done; this page reloads by itself."}</p>
<p class="step">${esc(s.step)}</p><pre>${esc(s.tail.join("\n"))}</pre><p>The whole log: ${esc(logFile)}</p></main></body></html>`)
}).listen(Number(port))
STATUSJS
  sudo systemctl stop "$STATUS_UNIT" 2>/dev/null || true
  sudo systemctl reset-failed "$STATUS_UNIT" 2>/dev/null || true
  if sudo systemd-run --quiet --collect --unit "$STATUS_UNIT" --uid "$SERVICE_USER" "$(command -v node)" "$STATUS_JS" "$APP_PORT" "$INSTALL_LOG" >/dev/null 2>&1; then
    log "Progress on port ${APP_PORT} until the designer is back."
  else
    log "WARNING: no progress page - port ${APP_PORT} stays closed until the designer is back."
  fi
}
stop_status_page() {
  sudo systemctl stop "$STATUS_UNIT" 2>/dev/null || true
}
# STATUS-PAGE-END
start_status_page

# --- 2. Clone or update ---
if [ -d "$INSTALL_DIR/.git" ]; then
  log "Existing install found at $INSTALL_DIR, updating..."
  cd "$INSTALL_DIR"
  if [ -n "$(git status --porcelain)" ]; then
    fail "$INSTALL_DIR has uncommitted local changes - resolve manually (git status) before re-running this script."
  fi
  # An install from before the move to the schaltli account (2026-10-06)
  # still fetches from the old address, which no longer leads anywhere.
  git remote set-url origin "$REPO_URL"
else
  log "Cloning into $INSTALL_DIR..."
  git clone "$REPO_URL" "$INSTALL_DIR"
  cd "$INSTALL_DIR"
fi
# Which version: the newest official release unless --ref names another. A
# release or pre-release is a tag, and is checked out as it is (detached); a
# branch follows its remote. Fetched every time, tags included, so a release
# published since the last run is found - and forced, since a pre-release's
# tag may be made again.
git fetch --prune --tags --force origin
if [ -n "$REF" ]; then
  TARGET="$REF"
else
  TARGET="$(git tag -l 'fw-*' --sort=-v:refname | grep -v -e '-pre\.' -e '-dryrun' | head -n 1 || true)"
  [ -n "$TARGET" ] || TARGET="main"
fi
if git show-ref --verify --quiet "refs/remotes/origin/$TARGET"; then
  git checkout -B "$TARGET" "origin/$TARGET"
elif git show-ref --verify --quiet "refs/tags/$TARGET"; then
  git checkout --detach "refs/tags/$TARGET"
else
  fail "no branch or tag $TARGET in $REPO_URL"
fi
log "Installing $TARGET ($(git describe --tags --always))"

# --- 3. .env.local (only written once - never overwrites manual edits) ---
# Before the build, not after it: NEXT_PUBLIC_* values are compiled into the
# build, so a flag written afterwards only takes effect on the next run - and
# a first install came up without Deploy to Device (issue #3).
if [ ! -f "$INSTALL_DIR/.env.local" ]; then
  log "Writing .env.local..."
  echo "NEXT_PUBLIC_DEPLOY_ENABLED=true" > "$INSTALL_DIR/.env.local"
else
  log ".env.local already exists, leaving it untouched."
fi

# --- 3a. Install deps + build ---
# A compressed swap in RAM for npm ci and the build, gone again after them
# (zram; nothing is written to the SD card). Pekaway's image has no swap, and
# a 2 GB Pi with Node-RED had some 770 MB free for the build (tester Arno,
# 2026-10-09). Every install sets it up, also on a Pi with memory to spare -
# there it costs nothing while unused, and the code is exercised on every run
# rather than only on the small Pis. Its own device from `zramctl --find`:
# Pekaway uses /dev/zram0 for /var/log, which this never touches. Without
# zram the build simply runs as before.
# BUILD-SWAP-BEGIN
BUILD_SWAP=""
start_build_swap() {
  sudo -n sh -c 'command -v zramctl && command -v mkswap && command -v swapon' >/dev/null 2>&1 || { log "No zram tools - building without extra swap."; return 0; }
  sudo modprobe zram 2>/dev/null || true
  local ram_mb
  ram_mb="$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo)"
  BUILD_SWAP="$(sudo zramctl --find --size "${ram_mb}M" --algorithm lz4 2>/dev/null || sudo zramctl --find --size "${ram_mb}M" 2>/dev/null || true)"
  if [ -z "$BUILD_SWAP" ]; then log "No free zram device - building without extra swap."; return 0; fi
  if ! { sudo mkswap "$BUILD_SWAP" >/dev/null 2>&1 && sudo swapon --priority 100 "$BUILD_SWAP"; }; then
    log "Could not use $BUILD_SWAP as swap - building without it."
    stop_build_swap
    return 0
  fi
  log "Compressed swap in RAM for the build: $BUILD_SWAP, ${ram_mb} MB."
}
stop_build_swap() {
  [ -n "$BUILD_SWAP" ] || return 0
  sudo swapoff "$BUILD_SWAP" 2>/dev/null || true
  sudo zramctl --reset "$BUILD_SWAP" 2>/dev/null || true
  BUILD_SWAP=""
}
# BUILD-SWAP-END
# Whatever the build leaves behind is taken away also when it fails and set -e
# ends the script, or when it is broken off with Ctrl+C: on_exit calls
# end_build while BUILDING is set.
end_build() {
  rm -f "$INSTALL_DIR/next.config.js"
  stop_build_swap
}
BUILDING=1
start_build_swap

log "Installing dependencies (npm ci)..."
npm ci
log "Building..."
# Without the type check. next build checks every type before it builds, and
# on a Pi with Node-RED beside it that is where the memory runs out: tester
# Arno's install sat at "Checking validity of types" for 45 minutes at 12 %
# CPU (2026-10-09; Pekaway's image has no swap). The types are checked before
# a release exists (test:all), so on the Pi the check proves nothing new. The
# switch is in next.config, which comes with the tag being installed, so a
# next.config.js beside it for the build - read before next.config.mjs, and
# untracked, so the build does not call itself -dirty - takes that config and
# turns the check off.
cat > next.config.js <<'NEXTCONFIG'
module.exports = async (...args) => {
  const base = (await import("./next.config.mjs")).default
  const config = typeof base === "function" ? await base(...args) : base
  return { ...config, typescript: { ...config.typescript, ignoreBuildErrors: true } }
}
NEXTCONFIG
npm run build
end_build
BUILDING=""

# --- 3b. Firmware for the devices (docs/2026-09-15-firmware-ota.md) ---
# The images firmware/manifest.json names, downloaded from this repo's GitHub
# release and checked against their SHA-256. Not fatal: the designer works
# without them, it just cannot offer those firmware updates until a later run
# fetches them - and says so in the device dialog.
log "Fetching firmware images..."
node scripts/fetch-firmware.js || log "WARNING: some firmware images could not be fetched - re-run this script to retry."

# --- 3c. VanPi bridge for live values (docs/2026-09-15-live-data.md) ---
# A Node-RED tab that asks Pekaway's MQTT API for its values every two seconds
# and republishes each retained under schaltli/state, and turns
# schaltli/cmnd commands into Pekaway's. Added or updated as one tab through
# Node-RED's admin API, after saving a copy of all flows; on a system without
# Pekaway's API it does nothing. --verify waits for the values on the broker.
# Not fatal: the designer works without it.
log "Installing the Schaltli VanPi bridge into Node-RED..."
node scripts/install-vanpi-bridge.js --verify || log "WARNING: the VanPi bridge could not be installed or verified - live values will not reach schaltli/state."

# --- 3d. The Schaltli tab of the Pekaway dashboard ---
# Its button installs and updates Schaltli without SSH; the flow behind it is
# deploy/node-red-install-flow.json, which the handbook also gives to import
# by hand. Put on this version's state by every install, also one over SSH.
# Not fatal: the designer works without it.
log "Adding the Schaltli tab to the Pekaway dashboard..."
node scripts/install-schaltli-tab.js || log "WARNING: the Schaltli tab could not be added to Node-RED - install and update over SSH instead."

# --- 5. systemd: started when asked for, stopped when idle ---
# Most of the time nobody designs in the van, and a running designer holds
# some 180 MB (plus 60 MB for an npm around it, until 2026-09-28) for no one.
# So systemd listens on APP_PORT itself (${SERVICE_NAME}.socket); the first
# connection starts a small proxy, which starts the designer on an internal
# port and forwards to it. After IDLE_STOP without a connection the proxy
# exits and the designer stops with it (StopWhenUnneeded). The next visit -
# a browser, or a device fetching a retained deploy - starts it again, a few
# seconds later than a running one would answer. Addresses, nginx and the
# devices notice nothing else.
#
# And quiet on the SD card: node directly rather than through npm (which
# writes its own logs there when anything goes wrong), no telemetry, and
# stdout - the start banner, every start - kept out of the journal, which is
# persistent on Pekaway's image. Errors still go there.
INTERNAL_PORT=3001
IDLE_STOP="30min"
log "Installing systemd units for ${SERVICE_NAME} (socket-activated, stops after ${IDLE_STOP} idle)..."
# The one service of old was enabled and listening on APP_PORT itself.
if systemctl is-enabled "${SERVICE_NAME}.service" >/dev/null 2>&1; then
  sudo systemctl disable --now "${SERVICE_NAME}.service"
fi
sudo systemctl stop "${SERVICE_NAME}.service" 2>/dev/null || true

sudo tee "/etc/systemd/system/${SERVICE_NAME}.socket" > /dev/null <<EOF
[Unit]
Description=Schaltli Designer (listens, starts the designer on demand)

[Socket]
ListenStream=${APP_PORT}
Service=${SERVICE_NAME}-proxy.service

[Install]
WantedBy=sockets.target
EOF

sudo tee "/etc/systemd/system/${SERVICE_NAME}-proxy.service" > /dev/null <<EOF
[Unit]
Description=Schaltli Designer (forwards to the designer, exits when idle)
Requires=${SERVICE_NAME}.service ${SERVICE_NAME}.socket
After=${SERVICE_NAME}.service ${SERVICE_NAME}.socket

[Service]
ExecStart=/lib/systemd/systemd-socket-proxyd --exit-idle-time=${IDLE_STOP} 127.0.0.1:${INTERNAL_PORT}
EOF

sudo tee "/etc/systemd/system/${SERVICE_NAME}.service" > /dev/null <<EOF
[Unit]
Description=Schaltli Designer
After=network.target
StopWhenUnneeded=yes

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${INSTALL_DIR}
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
# The port devices are sent to for downloads: the public one, not INTERNAL_PORT
# (lib/server-lan-address.ts devicePort).
Environment=SCHALTLI_PUBLIC_PORT=${APP_PORT}
ExecStart=$(command -v node) ${INSTALL_DIR}/node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${INTERNAL_PORT}
# Started only once it answers: the proxy is ordered after this unit, and a
# connection forwarded to a port nobody listens on yet would be refused.
ExecStartPost=/bin/bash -c 'until (echo > /dev/tcp/127.0.0.1/${INTERNAL_PORT}) 2>/dev/null; do sleep 0.3; done'
TimeoutStartSec=120
StandardOutput=null
Restart=on-failure
RestartSec=5
EOF
sudo systemctl daemon-reload
# A running proxy and designer from before this run still serve the old build:
# stopped, so the next visit starts the new one.
sudo systemctl stop "${SERVICE_NAME}-proxy.service" "${SERVICE_NAME}.service" 2>/dev/null || true
# The progress page gives the port back; the page in a browser reloads into
# the designer.
stop_status_page
sudo systemctl enable "${SERVICE_NAME}.socket"
sudo systemctl restart "${SERVICE_NAME}.socket"

# --- 5a. The chart recorder: always on (docs/2026-10-16-charts.md) ---
# Unlike the designer it is not started on demand: it records what the
# deployed charts want, day and night, and lays the history on the broker.
# Its file, written every 30 minutes and when stopped, survives updates.
log "Installing the chart recorder (${SERVICE_NAME}-recorder)..."
sudo tee "/etc/systemd/system/${SERVICE_NAME}-recorder.service" > /dev/null <<EOF
[Unit]
Description=Schaltli chart recorder
After=network.target mosquitto.service

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${INSTALL_DIR}
ExecStart=$(command -v node) ${INSTALL_DIR}/recorder/index.js --broker mqtt://localhost:1883 --file /home/${SERVICE_USER}/.schaltli/history.json
Restart=always
RestartSec=10
MemoryMax=256M

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}-recorder.service"
sudo systemctl restart "${SERVICE_NAME}-recorder.service"

# --- 6. nginx site (schaltli.peka.way -> 127.0.0.1:APP_PORT) ---
log "Installing nginx site for ${DOMAIN}..."
sudo tee "/etc/nginx/sites-available/${SERVICE_NAME}" > /dev/null <<EOF
server {
        listen 80;
        server_name ${DOMAIN};

        location / {
                proxy_pass http://127.0.0.1:${APP_PORT}/;
        }
}
EOF
sudo ln -sf "/etc/nginx/sites-available/${SERVICE_NAME}" "/etc/nginx/sites-enabled/${SERVICE_NAME}"
sudo nginx -t
sudo systemctl reload nginx

# --- 7. mosquitto WebSocket listener (browser MQTT needs WS, not raw 1883) ---
MQTT_CONF="/etc/mosquitto/conf.d/schaltli-websockets.conf"
if [ ! -f "$MQTT_CONF" ]; then
  log "Adding mosquitto WebSocket listener on port ${MQTT_WS_PORT}..."
  sudo tee "$MQTT_CONF" > /dev/null <<EOF
listener ${MQTT_WS_PORT}
protocol websockets
allow_anonymous true
EOF
  # mosquitto doesn't pick up a new listener on reload (SIGHUP only
  # reloads logging/ACLs) - a restart is required to actually bind it.
  sudo systemctl restart mosquitto
else
  log "Mosquitto WebSocket listener config already present, leaving it untouched."
fi

# The address that works. ${DOMAIN} has no DNS record anywhere (issue #4), so
# naming it here sent people to a page their browser could not find; the
# nginx site for it stays, for the day Pekaway's zone carries the name.
LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
# No apostrophe in the fallback: inside "${…:-…}" bash takes it as a quote,
# so "<this system's IP>" twice made one string from the first to the second
# and the two lines one - "Schaltli Designer: http://192.168.8.107:9001" on
# every install until 2026-10-09.
LAN_IP="${LAN_IP:-<IP of this Pi>}"
log "Done."
log "Schaltli Designer: http://${LAN_IP}:${APP_PORT}/"
log "MQTT WebSocket broker: ws://${LAN_IP}:${MQTT_WS_PORT}"
log "Chart recorder: systemctl status ${SERVICE_NAME}-recorder - its history in /home/${SERVICE_USER}/.schaltli/history.json"
}

main "$@"
