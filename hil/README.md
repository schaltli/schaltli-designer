# Hardware-in-the-loop (HIL) test tooling

Compares what a real device actually renders against what the designer's
own headless render harness (`app/test-render`) says it *should* render,
for a given exported project - the same methodology that took the e-paper
firmware's label rendering from 15177/18008 differing pixels down to exact
0/0 (see memory: `project-pixel-perfect-mismatch`). One orchestrator per
render target, sharing a report format and combination-generation logic so
results are directly comparable:

- `conformance/run.js` - any device, generated from its own DDF. See its
  own section below; the orchestrators under it are per-device.
- `waveshare/orchestrator.js` - schaltli-firmware firmware (Waveshare ESP32-S3-Knob-Touch-LCD-1.8, 360x360 color).
- `android/orchestrator.js` - the Schaltli Android app (schaltli-android repo).
- `stalled-snapshot.js`, `radio-awake.js`, `late-wifi.js` - any board with
  the shared test interface: a snapshot client that stops reading must not
  take the board offline (one held a 4.3B's loop for 278s, 2026-09-14), the
  radio's power save must be off (both the 4.3B and PaperS3 ports had
  forgotten the knob's setting), and a boot whose WiFi takes longer than ten
  seconds must still start serving (`?set=latewifi=<s>` restarts the board
  with WiFi held back; the same ports used to come up with nothing on port
  80). Each takes `--device <ip>`; `test:all` runs them against every board
  it knows.
- `firmware-upload.js` - a firmware upload over WiFi (`POST /api/firmware`)
  must land. On 2026-09-15 one to the PaperS3 got no answer and the board
  came back on its old firmware; twelve uploads afterwards all landed. It
  re-uploads the image the board already runs, only if the
  `schaltli-firmware` checkout's `.pio/build/<env>/firmware.bin` has the
  running MD5 (otherwise exit 3, skipped). Because the MD5 cannot change, it
  checks the app slot instead - an update always boots from the other one -
  plus the success answer and a last reset by software, read from the
  `last reset …, running from …` line in `/api/debug`. Takes `--device` and
  `--env`; `test:all` runs it twice each on the 4.3B, the PaperS3 and the knob. With
  `--foreign-env <env>` it first sends another board's build, which must be
  refused without a restart (`test:all` sends each board the other's).
- `firmware-ota.js`, `firmware-designer.js` - firmware updates the way the
  designer does them (`docs/2026-09-15-firmware-ota.md`). `firmware-ota.js`
  serves images from this machine and publishes the retained
  `schaltli/<clientId>/firmware` trigger: up to date, another device, a bad
  checksum and a foreign image are each refused without a restart, then a
  forced update of the running image goes through every `deploy-status`
  state into the other slot, and no retained trigger is left behind. Needs
  the broker. `firmware-designer.js` clicks through the Deploy dialog's
  Firmware section in a real browser against the real board and checks the
  board then runs exactly what the designer served. `--source file` sends the
  running image (what `test:all` runs); `--source release` installs the
  release the designer ships, which changes the board's firmware and is run
  deliberately - a dev server started with `SCHALTLI_FIRMWARE_DIR` pointing
  at a release directory (a `manifest.json` plus `bin/`) serves one without
  touching `firmware/`. Needs the dev server and the broker; on a missing
  "Rebooting" it saves a screenshot of the dialog. `--source updates` does
  the same from the update page `/updates` (`docs/2026-12-05-update-page.md`):
  the board's row, «Update to <release>», confirmed, until the row says it
  is back - it needs the board on a build older than the release and leaves
  it on the release, so it is run deliberately too.
- `papers3/refresh-rule.js`, `papers3/hold-countdown.js` - the M5Stack
  PaperS3's e-ink refresh rule and the setup hold's countdown, neither of
  which any pixel comparison can see. See their section below.
- `waveshare4v3b/hold-countdown.js` - the setup hold's countdown on the 4.3B
  and the 4" (`--device`): it fits the panel and lights a dark one. Also in
  the section below. Until 2026-11-28 it was `setup-screen.js` and checked
  the access point's setup screen and its QR code too, as
  `papers3/setup-screen.js` did on the PaperS3; both went with the access
  point (docs/2026-11-18-device-settings.md decision 1).
- `waveshare4v3b/restart-counts.js` - the device settings' restart count on
  the 4.3B and the 4" (`--device`, #86): `?set=crash=panic` panics on
  purpose; the board has to come back with «last reset panic», one crash
  more on the main page's «Starts: …» line, and the last crash's address in
  the firmware's own code (0x42…) from a dump of the loop task
  (`?set=coredump`). Resolve such an address with the toolchain's
  `xtensa-esp32s3-elf-addr2line -pfiaC -e firmware.elf <address>` against
  the build whose ELF SHA the line names.
- `waveshare4v3b/wake-cycles.js` - the panel reset on the 4.3B and the 7"
  (#94, step `4v3b-wake-cycles`): pulsed at boot, then 25
  display-off/display-on cycles over MQTT in «Normal» and «Panel restart»,
  one reset per wake, none failed, no restart; none under «Keep backlight».
  Skipped on a board with no panel reset line (the 4"). It cannot show the
  reset cures #86's colour cycle - our 4.3B never had it - only that it
  does no harm.
- `touch-corners.js --device <ip>` - with a person in it, so not in
  `test:all`: five buttons, the four corners and the middle, each sending
  its name over MQTT, tapped by hand in order; each must arrive in its turn.
  The one check of a touch panel's coordinates against the display's -
  `/api/touch`, which every other touch check uses, hands the firmware
  coordinates that never went through the controller. Run it on a new board
  and after any change to the touch path. The RGB boards also log
  `[touch] down x,y` and `up` on serial, for a tap that hit nothing.
- `placeholder-redraw.js --device <ip>` - a text whose placeholder names a
  topic (`Tank {topic:…:F1} %`) follows it through the partial redraw of
  the knob and the 4.3B, beside an object bound to the same topic and alone,
  held to the designer at 0 px; the board's own report must say it drew
  regions. Installs its own project; needs the dev server and the broker.
- `live-value-redraw.js --device <ip> [--full]` - live values and combined
  topics (docs/2026-10-07-live-values.md, generation 1.4): a text with three
  live values (yes/no, a countdown empty at 0, a number with its own No
  value yet), a threshold icon and an icon on a combined topic two levels
  deep, walked from nothing arrived to a change of only a combined topic's
  input. Each picture is held to the designer at 0 px, the board's
  `combined:alarm` in `/api/topic-values` to what it must read, and every
  change after the first must be drawn as regions (`--full` drops that, for
  the PaperS3). Installs its own project; needs the dev server and the broker.
- `navigator.js --device <ip> [--e-ink]` - the navigator
  (docs/2026-10-08-navigator.md, generation 1.5): a master's strip over
  twelve screens, S1 hidden; the board starts on S2, a tap opens an entry,
  a drag along the strip scrolls it and pages nothing, a swipe beside it
  pages while the strip's pixels on the glass (`/panel.bmp`) stay, paging
  passes over the hidden screen, a live screen icon in an entry is redrawn
  as a region, a value under the strip leaves it whole - each picture held
  to the designer at 0 px. Installs its own project; needs the dev server
  and the broker.
- `screen-graph.js --device <ip>` - the screen graph
  (docs/2026-10-17-screen-graph.md, device contract 2.10, generation 1.9):
  a master's strip over the main row A, (H hidden), B, C, with A1 below A
  and C1 below C, cut off by C's own swipe up. The board starts on A; a
  swipe up brings A1 up from below while the strip stays (`/panel.bmp`
  mid-swipe); the navigator's way back and a swipe down return; next from
  A1 goes on from A's place past H; on C the swipe up publishes its message.
  Every picture, pull tabs and the way back included, held to the designer
  at 0 px (`pullTabs` in test-render). The nudge stands still while the
  test interface is on. SKIPPED on a board that does not declare
  `screen-graph`. Installs its own project; needs the dev server and the
  broker.
- `popup.js --device <ip>` - popups (docs/2026-10-06-popup-screens.md) on
  a board that announces generation 1.3: a tap opens one, the screen
  underneath is set back (halved on an RGB board, left on e-ink), the
  popup's button group and slider work and a drag leaves it open, a tap on
  its empty area does not reach the screen underneath, and a tap beside it,
  a swipe (which must not page) and its own «Close this popup» close it -
  each time back to the screen at 0 px. A board below 1.3 is checked as an
  older device instead: it lists only the two main screens, the popup's
  button does nothing, and paging wraps without ever reaching the popup.
  Installs its own project; needs the dev server and the broker.
- `size-scale/text-styles.js` - the four text styles (Caption, Label, Title,
  Display), regular and bold, on the Knob, the 4.3B or the PaperS3, resolved
  by the designer's own scale (docs/2026-09-30-size-scale.md), plus a screen
  of the device's glyphs wider than 32 px, and four screens of size steps:
  bar and slider, gauge, three nested dials and switch, button group and
  button, each at S, M and L. `--upload` installs it, `--device <ip>`
  overrides the address, `--typography <name>` picks a typography.
  `test:all` installs it on the 4.3B and compares every screen with
  `waveshare4v3b/orchestrator.js --project`: the wide glyphs were cut off
  by designer and firmware alike until 2026-09-30. Needs the dev server and
  schaltli-firmware next to this repo.
- `font-budget.js --device <ip> --project <zip> --report <dir>` - the
  text-styles project once more with the font cache's reserve set beyond
  the PSRAM (`?set=fontreserve=`): fonts let go on every screen change,
  every screen still exact. `test:all` runs it after text-styles on the 4"
  and the 4.3B.
- `redraw-time.js --device <ip>` - a screen of 32 texts the board draws
  itself (each with a value in it), installed once in the old 1-bit fonts
  and once in the 4-bit ones that replace them, timed with the board's own
  `/api/debug?set=render=1`; fails when the 4-bit one is more than 20 %
  slower (docs/2026-11-01-4bit-fonts.md T11). `test:all` runs it on the
  4.3B. Needs the dev server and the broker.
- `layout/containers.js` - layout containers (docs/2026-10-02-layout.md) on
  the Knob and the 4.3B: one screen with a stack, a «Name and control» grid
  and a row of buttons, at the size steps S, M and L, sized and laid out by
  the designer itself (`__applyScaleForTest`, `__layoutProjectForTest`),
  each screen's root in its master's content area - the square inside the
  circle on the Knob. Fails when two objects of a container overlap; what
  does not fit is reported, not failed (on the Knob's 32 mm square this
  screen does not fit at any step, on the 4.3B at all three). `--upload`
  installs it. `test:all` then compares every screen pixel for pixel, on the
  Knob with `waveshare/orchestrator.js --project ... --screens-only` - the
  flag that skips the checks bound to the smoke-test fixture's own objects.
  Needs the dev server and schaltli-firmware next to this repo.
- `report-template.js` - shared HTML report builder (dark theme, one
  collapsible section per test case, expected | actual | blinking-diff
  columns).
- `combinations.js` - shared wrap-around MQTT-value combination generation
  (see its own header comment for the exact strategy).

**Every HIL run replaces the project installed on the device under test.**
Each orchestrator (and `waveshare/verify-smoke-test.js`) uploads its own
fixture and leaves it there - that is the point, but it means `npm run
test:all` silently discards whatever you had deployed, on every board it
can reach. Redeploy your own project from the designer afterwards. Bit us
on 2026-08-21: a device was mid-investigation with a hand-built project on
it, and several test runs later the bezel produced no screen changes at
all, because the fixture that had replaced it binds the knob to something
else entirely.

**Lanes, and the quick run (2026-10-13).** `test:all` runs a lane per
device - host (typecheck, e2e, the firmware's host checks), knob, 4.3B,
the 4" (`ws4`, since 2026-10-31), PaperS3 and Android - at the same time,
each its steps one after another. The 4" runs the 4.3B's firmware, so it
runs the 4.3B's suites too, at `HIL_WAVESHARE_4_DEVICE` (192.168.1.122);
where the two would share a report folder, the 4"'s writes its own
(`waveshare4/report`, `conformance/report-ws4`, through the orchestrator's
and conformance's `--report`). Its pixel-clock check compares with 12 MHz,
not 16, at which its WiFi drops altogether. Left out: the internal-heap check
under a large project of its own, which leaves a board without WiFi until its
LittleFS is erased over USB.
The LilyGO T-Encoder Pro (`tenc`, since 2026-11-22,
`tasks/lilygo-t-encoder-pro-plan.md`) runs the knob's firmware on a 390 px
AMOLED, at `HIL_TENCODER_DEVICE` (192.168.1.58, COM9). Its lane has the suites
that build their project from the board's own DDF - deploy, placeholders, live
values, popups, the screen graph, local topics, the charts, the text and time
fields, scaled values, the install gate, firmware upload and OTA; the knob's
smoke fixture and layout screens are the knob's. The scripts tell the round
firmware by the DDF's round screen, never by an id: `/knob/` once took the
T-Encoder Pro for a board without a ring. Its ring and push key need a hand on
it, so they are checked by `node -r ./hil/device-auth.js
hil/tencoder/input-check.js --device <ip>` and not in test:all: the board
shows each step itself (turn right, turn left, press, tap, swipe up, go dark
and wake) with «OBEN» marking the top of the round screen, and the script
moves on once the input reached the project as its MQTT action; `--only
s-dark` repeats one step. Run it after any change to the board's input path.
Each lane writes `hil/test-all-logs/<lane>.log`, the console shows every line
marked with its lane, and the summary lists the steps by lane with their
seconds. One after another the run took 50 min. Before the lanes it builds
the designer for production (`hil/e2e-prod.js`, into `.next-e2e`, served on
3100): the e2e suite runs against it, with a broker of its own (1884/9002),
and every HIL script renders through it, since `next dev` serves one request
at a time. Steps that touch something every device shares - the navigator,
which sets `schaltli/state/theme` - and the `@alone` timing specs run after
the lanes.

`npm run test:quick` (`test:all --quick`) runs only the e2e suite and each
device's core checks - deploy, placeholders, live values, popups, local
topics, conformance, the Android HIL - in about seven minutes. It is the run
for every change; `test:all` is for before a release.

A script that runs on several boards at once keeps them apart through
`hil/device-tag.js`: its topic prefix, temp zip and report folder carry the
device.

`npm run test:all` opens with `npm run typecheck` (`tsc` over the whole
tree, using `tsconfig.typecheck.json`). It is first because it is the one
step that needs no device, no broker and not even the dev server, so it
fails immediately rather than after several minutes of setup. It is also
the only place the whole tree gets type-checked in practice: `next dev`
compiles on demand and never sees it all, and nothing else here runs
`next build`. Zero errors as of 2026-08-22, and `next.config.mjs` no longer
ignores them at build time either.

Every orchestrator needs the designer dev server running (`npm run dev`,
`http://localhost:3000`) - they drive `app/test-render` via Playwright to
get the reference image. They all also need an MQTT broker reachable by
both this machine and the device under test - see below.

## The test interface, and its password

Since 2026-10-14 a device's test interface is off from the factory and,
switched on, wants a password (docs/device-contract.md §6, #70). The suites
send it on every request to a device - `hil/device-auth.js` wraps fetch,
node's http and every `curl`, and `npm run test:all` loads it into each step
through `NODE_OPTIONS`. A script run by hand loads it with `node -r
./hil/device-auth.js hil/<script>.js`. The password is `HIL_PASSWORD` in
`.env.local`.

Switched on once per device, by someone who has it in hand:

```
node hil/test-interface.js on            # the boards, over USB (COM3, COM5, COM10); writes HIL_PASSWORD if there is none
node hil/test-interface.js check --device 192.168.1.117   # 401 without it and with a wrong one, 200 with it
node hil/test-interface.js usb-only --device 192.168.1.117 --port COM3   # on over USB only, off from the main page
node hil/android/test-interface.js on    # the app, over the cable
```

On a board, USB is the only way on since 2026-11-27
(docs/2026-11-18-device-settings.md decision 15): the setup portal's switch
is gone. While it is on, the device settings' main page shows a red «Test
interface on»; a tap switches it off. A device with it on says where it answers on its retained
`schaltli/<id>/test-interface` topic, which is how the suites find a board's
or the phone's address now that a hello names none (`hil/device-mqtt.js`).

### The device settings' scripts on any rgbpanel board

`hil/waveshare4v3b/{status-screen,test-pattern,settings-*}.js` read the
board's device id and panel size from its DDF (`boardOf` in
`hil/device-settings-ui.js`) and scale what they tap and look at to it. They
run on the 4.3B (COM3) and the 4" (COM10, `HIL_WAVESHARE_4_PORT`), steps
`4v3b-*` and `ws4-*`.

On the round boards - the Knob (COM4, `HIL_WAVESHARE_PORT`) and the LiliGo
(COM9, `HIL_TENCODER_PORT`) - `status-screen.js` and `test-pattern.js` run
too (steps `knob-*` and `tenc-*`): no colour frame there, one finger on the
pattern (their touch chips report one). `boardOf` says `round` from the
DDF's `screen.shape`.

On the PaperS3 (COM5, `HIL_PAPERS3_PORT`) `status-screen.js`,
`test-pattern.js` and `settings-wifi-late.js` run as steps `papers3-*`: its
settings are black on white with no colour frame (`boardOf` says `paper`
from the DDF's `colorDepth`), two fingers on the pattern. `/snapshot.bmp`
reads the canvas, so the pattern's colours are checked there as on any board;
the glass shows them as greys. `settings-wifi.js` and `settings-mqtt.js` (steps
`papers3-settings-wifi`, `-mqtt`) type on its keyboard by taps;
`first-setup.js --device-id m5stack-papers3` (step `papers3-first-setup`,
armed as the others) sets it up from an erased chip. `settings-display.js`,
`settings-open.js`, `settings-pin.js` and `test-interface.js usb-only
--hold 422,108 --hold-ms 11000` too: its hold is ten seconds in the top left
quarter, beside the 360×360 project (`boardOf().empty` and `.holdMs`), and
its Display page has the keyboard alone.

`hil/settings-keyboard.js` (steps `ws4-`, `knob-`, `tenc-`,
`papers3-settings-keyboard`) puts a finger beside keys of the settings'
keyboard, over USB: the nearest key types as it lands, the serial log names
no key, and a cursor blinks after the text (`--still` on e-paper, where it
stands); a finger on the line moves it, and keys act there. On the name page, left by «Cancel»; nothing is changed.

`hil/settings-wifi-late.js` (steps `knob-settings-wifi-late`,
`tenc-settings-wifi-late`) restarts a board with its WiFi held back
(`/api/debug?set=latewifi=<s>`, longer than the boot waits) and checks the
settings' main page shows meanwhile, no access point, and that the project
comes back by itself with the WiFi - the stand-in for a router switched off.
Any board with that hook; the 4.3B has had it since 2026-09-14.

`hil/settings-wifi-away.js` (steps `*-settings-wifi-away`) takes a board to
another place (#96): it stores a network that does not exist, so the board
is connecting all the time - which `settings-wifi-late.js` does not do - and
checks the WiFi page's search finds the networks that are there, that the
board goes on trying after the page is left in the middle of a search, and
that the network picked is still its own after a restart. It needs
`SCHALTLI_HOME_WIFI_PASSWORD`; a run stopped halfway leaves the board without
its network, and the next one brings it back through the page.

`settings-wifi.js`, `settings-mqtt.js` and `settings-display.js` run on the
round boards by the ring (steps `knob-settings-*`, `tenc-settings-*`): with
`--ring tap` or `--ring key`, `hil/device-settings-ui.js` moves the focus
onto each item and each key with `hil-turn n` over USB and confirms it - by
a tap beside every item on the knob, which has no key, by `hil-press` on the
LiliGo. `first-setup.js --device-id <id> --ring tap|key` does a first setup
from an erased chip that way (steps `knob-first-setup`, `tenc-first-setup`,
armed by `SCHALTLI_FIRST_SETUP=1` and `SCHALTLI_FIRST_SETUP_BROKER` like the
4.3B's). `settings-open.js`, `settings-pin.js` and `test-interface.js
usb-only --hold <x>,60` run on them the same way (steps
`knob-settings-open`, `-settings-pin`, `-test-interface-usb-only`, and
`tenc-*`).

### Touch over USB

A finger on a board through its serial port, with no network and no
password (docs/2026-11-18-device-settings.md; firmware
`TestInterfaceSwitch.h`): how HIL drives a first setup, before the board
knows a WiFi. No password because whoever is on USB can flash the board
anyway; a tap meets a PIN pad as a finger does. The 4.3B first (2026-11-27).

```
node hil/usb-touch.js tap 120 200 --port COM3
node hil/usb-touch.js hold 120 200 1500 --port COM3
node hil/usb-touch.js touch 100 100 300 200 --port COM3     # up to five fingers, held
node hil/usb-touch.js release --port COM3
node -r ./hil/device-auth.js hil/usb-touch.js check --port COM3 --device 192.168.1.117
```

`check` (step `4v3b-usb-touch` in test:quick and test:all) reads the board's
serial log: a tap over USB and one through `/api/touch` must each come
`[touch] down` and `up` where they were sent. A first tap on a dark display
only wakes it, so `check` spends one on that. Scripts take the functions with
`require("./usb-touch")` (`tap`, `hold`, `touch`, `release`).

### The screen over USB

`/snapshot.bmp` for a board with no network (firmware `hil-snap`,
TestInterfaceSwitch.h; 2026-12-07): how a first setup is filmed and checked
from an erased chip on, before the board knows a WiFi. No password, as the
touch lines.

```
node hil/usb-snap.js out.png --port COM10
```

The board answers one line a row, RGB565 in base64 with the row's CRC-32,
written only as fast as its USB send buffer has room: past that the S3's own
USB drops bytes (a row at once broke every row, pieces of 256 bytes most of
them). A frame with a row missing is asked for again, never stitched from
two. About 3-4 s for the 4"'s 480 x 480; the board's loop stands still
meanwhile. Scripts take `snap(port)`, `snapPng(port, file)` and
`sameAsHttp(port, device)`.

`first-setup.js` checks it in step 2, with no network, and in step 5 against
`/snapshot.bmp`, pixel for pixel. For the installation video
(docs/video/installation-drehbuch.md, chapter 8) it takes a picture after
every tap: `--frames <dir>` (numbered PNGs and `frames.json` with each tap),
`--no-flash` for a board just flashed by the flasher page, `--network camper`
for the van's WiFi, `--stop-after 4` once MQTT is green.

## MQTT broker

Every orchestrator used the public `test.mosquitto.org` broker until
2026-08-01, when it started refusing every connection outright
(`ECONNRESET`, reproduced independently via a plain MQTT Explorer client
too - a block/rate-limit on this network's public IP after a day of heavy
HIL use, not anything wrong with our own client code). The orchestrators all
default to a **local broker** instead - matches this project's own
"local-first, no cloud" stance (see memory: `project-local-first-no-cloud`)
and removes an external service's availability from the critical path
entirely. Bonus: it also turned out to be *faster and more reliable* than
the public one, incidentally resolving a previously-documented flaky first-
combination race (see below).

```
npm run hil:broker
```

Starts `hil/local-broker.js` (`aedes`, pure JS, already a devDependency -
no system Mosquitto install or Docker needed) listening on `0.0.0.0:1883`,
printing every reachable address. Leave it running for the whole work
session, same convention as the dev server - no orchestrator starts it
automatically, since each is just as often run standalone (iterating on one
HIL case) as through `npm run test:all`.

Override the broker an orchestrator connects to via `HIL_MQTT_URL`
(e.g. a real HiveMQ instance) if you don't want the local one.

### Devices announcing themselves

The Block menu lists what devices announce in Home Assistant's discovery
format. To see it with devices other than the van's on the local broker:

```
npm run hil:discovery            # announce, answer commands; Ctrl+C clears
npm run hil:discovery -- --clear # clear what an earlier run left
```

`hil/discovery-devices.js` publishes a Zigbee2MQTT plug and thermostat, an
ESPHome sensor, select and button, a fan and a light from Home Assistant's
docs, and a Shelly switch the designer cannot place - the configs from
`e2e/fixtures/ha-discovery/`, retained under `homeassistant/`, each with a
value. It answers every command with the new state, so a placed switch or
slider can be tried in the preview.

### Closing the loop without the vehicle

A broker alone is not enough to test an *interaction*. A Switch only ever
changes what it shows when its **read** topic changes, and a tap only
publishes to its **write** topic - in between sits whatever automation owns
the thing (Node-RED, Tasmota, a Zigbee bridge). On a desk nothing sits
there, so a tap publishes, nothing answers, and since the 2026-08-25 marker
rebuild the bar sits visibly hollow until the 3s timeout rolls it back.
Every interaction test therefore had to happen at the real installation.

```
npm run hil:mock -- <projekt.zip> [--delay ms] [--drop match] [--seed] [--list]
```

`hil/simulate-project.js` derives the missing half **from the project
itself**. Every Switch already declares both sides - `topic` (read),
`writeTopic` (write), and per state a `readValue`/`writeValue` pair - so

```
writeTopic + writeValue  ->  topic = readValue
```

needs no configuration to write and, more to the point, keeps no second
copy of a fact that could drift from the first. Rename a state's value in
the designer and the mock follows on the next run. It prints the table it
derived at startup; a Switch whose command it cannot map is listed rather
than skipped quietly, and two Switches claiming the same command are
reported as a conflict instead of resolved by a coin flip.

Three things it can do that the real installation cannot:

- `--delay 800` answers late, which is the only practical way to *see* the
  hollow unconfirmed marker at all - a real automation replies in
  milliseconds.
- `--drop <match>` never answers, so the 3s rollback becomes observable
  without unplugging hardware.
- `--seed` publishes one retained value per read topic at startup, so a
  freshly booted device shows state instead of `?` - or leave it off to
  look at exactly that case.

It answers **retained**, like the real thing: a device reads its state back
off the broker after a reconnect, and a non-retained answer would leave
every reboot at `?`.

**What it cannot derive is declared** on the command topic, as
`topics[].mock` - edited in Project Settings > Topics beside Examples. Two
cases forced it and neither is describable any other way:

- A `SoftwareButton`'s `send-mqtt` action. A button publishing `"aus"` to a
  command topic says nothing, anywhere, about which state topic that
  changes - that rule lives only in the real automation.
- A rotary encoder publishing `"up"`. That is not a mapping at all but
  arithmetic on a value no object in the project names, which is why a
  plain value table could never have expressed it.

A rule matches one payload exactly (trimmed, same comparison a Switch state
uses - `"up"` never accidentally matches `"wakeup"`) and carries any number
of effects, so one command can move several topics at once. An effect
either **sets** a literal payload or **adds** a signed number to the topic's
current value, clamped to an optional min/max. An unknown topic starts at
its lower bound, or at zero: the first turn of a knob has to do something
visible, or the mock looks like it is not running.

Declared rules win over the derived table for the same payload - derivation
is a convenience, a declaration is a decision. A half-written rule (no
payload, or no effects) is reported at startup rather than dropped
quietly; it is the shape of a rule someone started and did not finish, and
it would otherwise leave a command that looks configured and answers
nothing. Anything neither derived nor declared is still listed as
unanswered.

`mock` travels in the device export like `examples` does, and no firmware
reads either. Stripping it would mean the HIL tooling - which reads the
exported project - needed a second, divergent copy.

It refuses a non-local broker without `--allow-remote`. It answers commands
with retained state, so on a broker that already has a real automation on
it both would answer and the two would disagree - an hour of debugging for
a flag that costs nothing.

The decisions themselves live in `lib/mock-engine.js`, not in the script:
the designer's preview is about to need exactly the same answers, and a rule
that behaved differently there than on the wire would send someone hunting
through firmware for a difference that lives in the designer. The engine is
pure - it returns what *should* be published and never publishes - so the
script hands its result to MQTT while the preview will apply it to its own
value map. Plain `.js` in a TypeScript `lib/` because this script is plain
Node and the repo has no TypeScript runner; `allowJs` lets the app import it
and infer its types from the JSDoc.

**The designer's preview uses the same engine** (2026-08-25). A Switch tap
there had never been wired up at all, and a SoftwareButton's `send-mqtt`
wrote its payload onto the *command* topic, which no object on screen reads
- so preview could not tell you whether a Switch was configured correctly:
a wrong `writeValue` looked exactly like a right one, inert. Both taps now
publish and let the engine answer, against the project that is *open*,
unsaved edits included. No broker and no process are involved: on a desk
with nothing running, preview is the mock.

Covered by `e2e/mock-simulator.spec.ts` (derivation, conflicts, the round
trip, `--drop`, `--delay`, the remote guard, and every half of the rules -
set, accumulate-and-clamp, one command moving several topics, a rule
overriding a derived mapping, and a half-written one being reported)
against the real script and a real broker - a unit test of the table alone
would have passed while nothing ever answered. The editor half, a rule
surviving the topic form and coming back on reopen, is in
`e2e/topic-selector.spec.ts`: a rule that does not survive Save is a rule
nobody would ever find missing. The engine on its own - purity, clamping,
effect ordering, nested objects - is pinned in `e2e/mock-engine.spec.ts`,
where neither caller's plumbing can hide a difference.

The local broker also listens for **WebSocket** connections on
`ws://localhost:9001` (`HIL_MQTT_WS_PORT` to override) - the orchestrators
themselves don't need this (plain TCP, `mqtt://`), but the designer's own
browser-side MQTT features do (MQTT Discovery, and the deploy flow below) -
browsers can't open a raw TCP socket. `e2e/deploy-dialog.spec.ts` connects
here directly.

A board is pointed at this broker with `hil/boards-network.js home` (below).

### Moving every board to the camper and back

```
node hil/boards-network.js camper        # WiFi and broker of the camper
node hil/boards-network.js home          # back to datentrampolin and this PC's broker
node hil/boards-network.js camper --only knob,4v3b
node hil/boards-network.js home --dry-run
```

For trying a design by hand on the camper's real broker, then bringing the
boards back for the suites here. It finds each board by the retained hello it
left on either broker (the camper's is reached over Tailscale), checks with
`GET /api/scan` that the board can hear the target network - one sent to a
network it cannot reach ends up in its device settings - and then sets the
broker (`POST /api/mqtt`) and the network (`POST /api/wifi`, which reboots).
A board counts as arrived when its status or hello comes in live on the
target broker. The WiFi passwords come from `.env.local`
(`SCHALTLI_HOME_WIFI_PASSWORD`, `SCHALTLI_CAMPER_WIFI_PASSWORD`; the other
settings and their defaults are at the top of the script). Needs firmware
from 2026-09-27 on: `/api/wifi` and `/api/scan` outside the setup portal are
that new.

An Android phone on the USB cable goes along (`--only android` for it
alone), half by hand: Android 10 lets no computer change its WiFi. The script
sets the app's broker over adb (`BrokerConfigReceiver`, guarded by
`android.permission.DUMP` so nothing but adb can send it), tells you which
WiFi to switch the phone to, and brings Schaltli back to the front once the
phone is on it - the app reconnects only there. Installing a newer app over
the one on the phone needs the debug key it was signed with,
`~/.android/debug.keystore` from the PC that built it.

## The fake camera (docs/2026-11-09-camera.md)

`hil/camera-server.js` is a camera for the Camera object's tests: `GET /shot.jpg`
gives the frame of a looping video that is due at this moment, with its number
as blocks in the top left corner, so a test can read the delay off `/panel.bmp`.
`node hil/camera-server.js [--port 8090]` runs it by hand; a test uses
`startCameraServer()` and its `mode({ slowMs, contentLength, keepAlive, basic,
garbage, oversize })`, `stop()`, `start()` and `requests(from?)`. Count by the
device's address: a board still showing a camera project from an earlier run
asks too.

The runs against it, in `npm run test:all`: `hil/waveshare4v3b/camera.js
--device <ip>` for the 4", the 4.3B and the Knob (`--baseline` measures the
same screen without the Camera, `--long` soaks five minutes against a slow
camera), and `hil/android/camera.js` for the app, through its test interface.

`--soak [minutes]` (30 if none given) is not part of `test:all`: it runs by hand
before a release that touches the Camera. It installs the screen with a chart fed
over MQTT, first without the Camera for the internal heap that screen needs,
then with it for the whole run: no restart, at least 20 KB internal heap left, no
more than 6 KB lost between the first and last ten minutes, pictures at 5/s in
nine windows of ten, the picture live at the end.

The video is footage that stays out of this public repo: `SCHALTLI_CAMERA_VIDEO`,
or the file named in the script in Downloads. Frames are prepared once with
ffmpeg into `hil/.camera-frames/`. Without the video it falls back to ffmpeg's
`testsrc` and warns: those frames are smaller, so frame rates come out too good.
`hil/camera-server-check.js` proves all of it, in `npm run test:quick`.

## The recorder (charts, 2026-10-29)

`node hil/recorder.js` (host lane of test:quick) runs the chart recorder
(`recorder/`, `docs/2026-10-16-charts.md`) as its own process against the
bench's broker, as it runs on a Pekaway: it lays a want the way Deploy does
(`schaltli/history/wants/hil-recorder`), sends a level with a JSON field and
a heater state, and reads the history back retained - the level under its
`~` name, today's day, the heater's period, `schaltli/history/now`. Then it
kills the recorder, clears the broker's copy of the day and starts it again:
the day comes back from its file. Everything it laid is cleared at the end.

SKIPPED without a broker on `HIL_MQTT_URL` (default `mqtt://localhost:1883`),
and when another recorder is recording on that broker - two would write the
same topics.

### A board's install gate

`node hil/install-gate.js --device <ip>` (each board's lane, quick) uploads
two projects to the test interface that must not install: one whose
project.json does not match its zip's CRC, so its deviceId cannot be read,
and one for another device. Both are to be refused at the gate - the answer
names the reason - before /PROJECT is touched, and the board must not
restart. Added 2026-11-01: «could not read» passed as «names no device» and
the 4.3B under load installed a project for another device; on the 4" the
unreadable one got past the gate and wiped the board's project when its
install then failed.

### A board's chart, pixel for pixel

`node hil/charts-draw.js --device <ip>` (each board's lane, quick) lays a
recorder's history on the bench's broker - a level falling through the day,
a heater on twice - installs a chart of it (a fixed axis, a zone, a line, a
band, a legend), makes the board draw it at a clock just laid, and compares
the board's snapshot with test-render's drawing of the same history at the
same clock (`__renderScreenForTest` with `chartLive`). 0 px apart on the
4.3B, the knob and the PaperS3 since 2026-10-29; the report with the diff
mask lands in `hil/charts-draw-report/<device>/`.

### A board's charts' history

`node hil/charts-history.js --device <ip>` (each board's lane, quick) lays
on the bench's broker what a recorder would - its presence, its clock with
the table of days, one day of a topic's history - and installs a project of
two screens, one with a chart of that topic. Through the board's
`/api/debug?set=charts` it checks the board holds that day while the chart's
screen is shown, nothing on the other screen, the day again on return, and
the recorder's presence, clock and days. Needs a firmware with the charts
(schaltli-firmware `ChartFeed`); SKIPPED where a real recorder records on
the broker, whose clock the board would take. Clears what it laid.

## E-paper (retired 2026-10-12)

The XIAO-ESP32S3 1-bit e-paper (GDEY042T81, firmware `schaltli-eink`) is no
longer supported (the user, 2026-10-06 and 2026-10-12). `hil/epaper/`, its
fixtures and its place in `npm run test:all` are gone. Its DDF stays in
`public/ddf/`, marked `"retired": true`: projects made for it still open,
no picker offers it, and the e2e suite keeps using it as its device without
touch, with 1-bit colour and hardware buttons (`COMBINED_TEST_PROJECT`).
The M5Stack PaperS3, e-paper too, stays - see its own sections.

## M5 Dial (retired 2026-09-10)

The device was dropped: no PSRAM, so it was never going to ship. `hil/m5dial/`
and its fixtures are gone, and nothing below is runnable any more.

The section is kept because most of what was learned here was never about
this device. The icon-cache bug, the RGB565 quantization reasoning and the
always-on-endpoint precedent all still describe how the color targets work,
and the Waveshare boards inherited every one of them. Its MQTT deploy check
outlived it too and now runs against the knob - see that section.

Covers box (rounded corners + inset border), label, MqttDataField,
level-indicator, line, icon, and MQTTIconField - 7 of the 8 types
the M5 Dial DDF declares (`screenbee-m5dial/ddf-source/device.json`, since
2026-08-16 - see docs/device-contract.md). **Not** covered: SoftwareButton
(`ColorScreenRenderer::renderSoftwareButton()` draws a bitmap the designer's
export pipeline bakes with shadow/border/label text already composited in -
reproducing that byte-for-byte by hand isn't tractable the way the other
object types are; would need driving a real "Export Project"/deploy flow
through Playwright instead, see `e2e/master-screen.spec.ts`'s own comment on
`buildDeviceProjectZip` being "the only real path that serializes a project
for a device to read"). The fixture's own `line` object is also
deliberately limited to a single straight 2-point segment (strokeWidth 1,
no fillet, no arrows) - `ColorScreenRenderer::renderLine()` doesn't
implement fillet/arrowhead/thick-line yet, unlike the e-paper firmware, so
testing those here would just assert a known, already-documented firmware
gap as a failure.

Unlike the e-paper target, **every** endpoint (project upload, screen
switch, snapshot, topic-values) lives on one always-on port 80 once WiFi
connects - no setup-mode gating, no split 80/8080 between an upload server
and a snapshot server (see `TestInterfaceServer.h`'s own header comment in
the firmware repo for why: this device has no field-hardening story yet, so
there's no safety property being traded away by leaving upload always
reachable). The same "connection dies with zero bytes on a *successful*
upload, because the device restarts itself before replying" behavior
applies here too - see `uploadProjectToDevice()`'s comment in the
orchestrator.

Color quantization matters here in a way it doesn't for the e-paper target:
the M5 Dial DDF declares `colorDepth: "24bit"` (meaning "don't restrict the
user's color palette"), but the actual hardware canvas is genuinely RGB565
internally, truncated on the way in and bit-replication-expanded on the way
out for a snapshot. There's no "16bit"/"rgb565" quantization mode in this
codebase's shared renderer the way there is for the e-paper target's
`"1bit"`, so `m5dial/fixtures/build-comprehensive-test.js` pre-quantizes
every fixture color through that exact transform by hand instead (see its
own header comment) - not a workaround, just supplying colors that were
always going to survive the hardware's real color depth unchanged.

**Found and fixed while building this fixture (2026-08-10): every icon or
MQTTIconField object rendered as blank in the headless reference render**
(`app/test-render/page.tsx`) - `renderIcon()`/`renderIconFromAsset()`/`renderSoftwareButton()`'s own inline
icon-drawing block only draw an icon already sitting in
`iconImageCache` with `img.complete`/`naturalWidth` set; on a cache miss
they kick off `new Image(); img.src = <svg data url>` and return without
drawing, relying on `img.onload` to `requestRedraw()` on a *later* paint.
That's fine for the live interactive canvas (there's always another
frame), but `__renderScreenForTest` calls `renderScreenObjects` exactly
once per invocation and takes a synchronous `canvas.toDataURL()` snapshot
immediately after, with a **fresh** `iconImageCache` every single call - so
every icon-bearing object rendered blank, on every call, unconditionally.
This was already latent in the (since retired) e-paper fixture's own
MQTTIconField coverage too, just never noticed. Fixed by
walking the screen for every icon asset it references and pre-loading +
`await img.decode()`-ing each one into `iconImageCache` before the
synchronous render pass, so every renderer's already-proven cache-*hit*
path is what runs here.

**Pointing the device's MQTT broker at this machine's local broker**
(`hil:broker`, see above) is a one-time step per device, same reasoning as
the e-paper target's `/api/mqtt` (also documented above) - except this
device's is reachable over its normal WiFi connection, no setup-mode AP
needed at all:

```
curl -X POST http://<device-ip>/api/mqtt \
  --data-urlencode "protocol=mqtt://" \
  --data-urlencode "host=<this-machine's-LAN-IP>" \
  --data-urlencode "port=1883" \
  --data-urlencode "username=" \
  --data-urlencode "password="
```

Takes effect on the next reboot (any project upload triggers one), same as
the e-paper target. Added 2026-08-10 as a new endpoint on
`TestInterfaceServer` specifically because the `M5Dial-Setup` AP page
(`http://192.168.4.1`, the only other way to set this) turned out to be
unreliable on real hardware - the AP accepted a client connection but every
page load aborted (`ERR_CONNECTION_ABORTED`), consistent with
`WiFi.mode(WIFI_AP_STA)`'s AP+STA radio-sharing being a known ESP32 sharp
edge. This device already has no field-hardening story gating any other
endpoint on this server (see this section's earlier note), so there was no
consistency reason to gate this one differently - matches the e-paper
firmware's own precedent of exposing `/api/mqtt` outside setup mode too.

## Waveshare Knob-1.8

```
node hil/waveshare/orchestrator.js --device <ip> [--project <zip>] [--skip-upload] [--screens-only]
```

`--screens-only` compares only the screens (and the retained hello) - for a
project of its own, such as `layout/containers.js`'s; the other checks
(input actions, blanking, taps, the settable bar, partial redraws, the idle
screen) need the smoke-test fixture's objects and topics.

Same test interface shape as the M5 Dial (everything on port 80), so the
orchestrator is the same strategy: publish MQTT values, poll
`GET /api/topic-values` until the device reports them back rather than
sleeping, force a render with `POST /api/screen`, and pixel-diff
`GET /snapshot.bmp` against the designer's own headless render. `--project`
defaults to `waveshare/fixtures/smoke-test.zip`, rebuildable with:

```
node hil/waveshare/fixtures/build-smoke-test.js
```

**That builder needs the dev server** (`npm run dev`), unlike every other
fixture builder here. Since 2026-08-25 it produces the zip by driving the
designer's own export (`app/test-render`'s `__buildDeviceZipForTest`)
instead of writing `project.json` by hand.

The reason is `SoftwareButton`. It is the one object type nothing renders
live: the export composites its border, shadow and label into a bitmap and
ships that, and the firmware blits the bitmap or draws nothing at all. A
hand-built fixture therefore described a state no real deploy can produce -
the device drew nothing while the reference renderer drew the button - and
the first HIL run that ever looked at it reported 11710 differing pixels
against a device behaving perfectly correctly. Baking the bitmap in the
builder would have put a second, drifting copy of `asset-export.ts` next to
the first, which is exactly why the m5dial fixture excluded SoftwareButton
from coverage instead.

Two things the switch exposed, both now derived rather than restated:

- **Button ids.** The export only emits a screen's `buttonActions` for ids
  listed in `project.hardwareButtons`. Writing that list by hand dropped the
  knob on the first attempt - the fixture still built, still uploaded, and
  the loss surfaced only as `knob actions: FAIL (published [])` on hardware.
  It is now collected from the bindings themselves, and the builder fails
  if any id does not survive the export.
- **Font bytes.** The bake needs the real BDF, not the metrics a project
  carries. Without it the reference drew real glyphs while the baked bitmap
  fell back to a generic canvas font - 698 pixels on the word "SENDEN".
  Both the builder and the orchestrator now read them through
  `hil/waveshare/ddf-fonts.js`, so there is one answer to "where do the
  fonts come from". `path` stays unset, so no font file ships: the device
  already has them from its own DDF.


It also asserts one thing the pixel diff can't see: the knob's two
directions, fired through `POST /api/input`, publish the `send-mqtt` actions
the fixture binds them to. That check needs a broker to observe, which is why
it lives here and not in the verifier below. Because it has no image pair, it
never reaches `results.json` - the orchestrator's own exit code carries it,
and `test-all.js` reads both.

### MQTT deploy check

```
node hil/deploy-check.js --device <ip>
```

Separate from the orchestrators because it drives a completely different
code path. They install projects over HTTP (`POST /api/project`), so they
never reach the firmware's `DeployManager` at all — the MQTT deploy flow
(download from a URL, CRC32 verify, install, reboot) had no coverage until
this existed.

Any board with the shared test interface: it builds a one-screen project
from the board's own DDF with `hil/conformance/build-project.js` and exports
it through the designer's real export, with a screen id new to every run.
It serves the zip itself, publishes the deploy trigger the designer would,
and asserts the whole `deploy-status` sequence to `rebooting`, the board
back by a software restart, `/api/device-settings` listing exactly the
deployed screen, and the retained trigger cleared with no second deploy.
Needs the dev server, the broker (`npm run hil:broker`) and a LAN address
the device can route to (auto-detected; override with `HIL_LAN_IP`).
`npm run test:all` runs it on the knob, the 4.3B and the PaperS3.

Until 2026-09-15 it was `hil/waveshare/deploy-check.js`, bound to the knob's
device id and fixture, and only checked that the board came back - so the
4.3B and PaperS3 had never been deployed to over MQTT by any test, and a
board still running an older project would have passed.

Added 2026-08-14 alongside two guards in `DeployManager::downloadToFile()`
against a disk-full download silently reporting success. The risk those
carry is the *happy* path — a wrong guard fails every deploy, not just the
rare out-of-space one — which is exactly what this asserts. It ran against
the M5 Dial until 2026-09-10; `DeployManager` is shared firmware (`src/`,
not `src/boards/`), so the knob exercises the same code.

### Smoke-test verifier

```
node hil/waveshare/verify-smoke-test.js <device-ip> [--skip-upload]
```

Installs the fixture and checks what the device drew by counting exact RGB565
colors in the snapshot - no designer, no broker, device HTTP only. It also
fires `swipe-up` through `POST /api/input` and asserts the screen menu is
actually rendered (the `showScreenMenu` device action, see
`docs/device-contract.md` section 5), then that it times out on its own.

Neither script simulates the physical gesture or the knob's pulse decoding -
those still need a human. Dispatching by input id is deliberately the seam:
it leaves the half that changes most often, action resolution, under
automated test.

Both are included in `npm run test:all`, which runs the verifier *after* the
orchestrator: the screen menu dismisses itself on a timer, and a snapshot
taken while it is still up would look like a rendering bug.

## Deploy flow (MQTT self-deploy)

Designer-triggered live deploy (2026-08-01) - "Deploy to Device" in the
File menu, for every board (see `components/deploy-dialog.tsx`'s
header comment for the full design rationale). No device HTTP endpoint is
involved: the designer's own backend stores the exported zip
(`app/api/deploy`), the browser publishes a **retained** MQTT trigger
naming that zip's URL + a CRC32, and the device downloads/verifies/applies
it itself. Topics, all under `schaltli/<clientId>/...` (`clientId` is
the board's own client id, its model and MAC):

- `status` - retained, `online`/`offline` (the `offline` half is an MQTT
  Last Will, published by the broker itself the moment the device's
  connection drops, not something the device sends deliberately).
- `hello` - retained, `{ deviceId, firmwareVersion }`, (re-)published on
  every connect/reconnect.
- `deploy` - retained, `{ deployId, url, crc32 }`, published by the
  browser.
- `deploy-status` - `{ deployId, state, percent?, error? }`, published by
  the device through `downloading → download_complete → verifying →
  applying → rebooting`, or `error`/`busy`/`up_to_date`.

`e2e/deploy-dialog.spec.ts` covers the designer side (device-picker
filtering, offline labeling, live status UI) against the local broker's
WebSocket listener, with a fake device (just another MQTT client
publishing the same messages a real one would) - no hardware needed there.
The firmware side needs real hardware: `npm run test:all` deploys to each
reachable board over MQTT (see «MQTT deploy check» above). The e-paper's
`--deploy-flow` mode, which also checked the rollback on a refused project,
went with it on 2026-10-12.

### Pekaway prerequisite

A real Mosquitto broker (unlike the local HIL broker, which already has
one out of the box) needs a WebSocket listener added for the browser side
of this to work at all - a one-time `/etc/mosquitto/conf.d/websockets.conf`
addition:

```
listener 9001
protocol websockets
```

## Android

```
node hil/android/orchestrator.js --project hil/android/fixtures/comprehensive-test.zip [--device <adb-serial>]
```

Needs the app installed, started and in front on an unlocked phone, its
broker set to this machine's and its test interface switched on (`node
hil/android/test-interface.js on`). The project is *not* put there by hand:
the run installs it over MQTT, the way the designer's deploy dialog does.

Since 2026-10-14 the run drives the phone through the app's own test
interface on port 8080 (`hil/android/phone.js`): the app's window as drawn
for a picture, taps and swipes dispatched into it, a restart, its settings.
adb only installs the app - and starts it after an install, since an install
leaves it stopped. The picture is the app's window, not the screen, so a
notification banner is not in it; it was pixel-identical to `adb screencap`
on the P20. With more than one phone's test interface on the broker,
`HIL_PHONE_ID` picks one.

### Android 6 on the emulator

The app runs from Android 6.0 (minSdk 23) on; the P20 on the desk is
Android 10. The oldest version is checked on an emulator, set up once
(`sdkmanager`/`avdmanager` come with the SDK's command-line tools, Java as in
the Gradle note):

```
sdkmanager "system-images;android-23;google_apis;x86_64"
avdmanager create avd -n api23 -k "system-images;android-23;google_apis;x86_64" -d pixel
```

In `~/.android/avd/api23.avd/config.ini`, set `hw.lcd.width=1080`,
`hw.lcd.height=2253` and `hw.lcd.density=480`: that is the 360x679 the
fixture is built for, after Android 6's status and navigation bars. `adb shell
wm size` is no substitute, because a screenshot keeps the emulator's own
resolution. Then start it, install the debug APK, set the broker to this
machine's LAN address (`adb -s emulator-5554 shell am broadcast -n
com.schaltli.android/.data.BrokerConfigReceiver -a
com.schaltli.android.SET_BROKER --es host 192.168.1.120`) and run the suite
with `--device emulator-5554`. Last run 2026-10-09: 16/16.

### The install has to reach the screen

Before a single pixel is compared, the run installs twice. First a marker -
the fixture bundle with every screen background replaced by flat red, and
`project.json` left byte for byte as it is - then the fixture itself. If the
two device captures come out the same, the run stops there.

This is a check about caching, and it is the only place that can make it.
Each case below compares one installed project against its own reference, so
a background left over from the *previous* project is invisible to all of
them: the objects on top are the new ones, and they are what the comparison
mostly looks at. On 2026-09-21 a phone showed an earlier project's blue frame
and black field under the current project's objects for exactly that reason -
the background was cached under `assets/<screenId>.png`, a name every project
shares - and the deploy reported `applied` the whole time.

The marker's untouched `project.json` is the second half: an install counts
even when the parsed project is identical, because the bundle around it can
be entirely different. A StateFlow of that parsed project drops such an
install without a sound.

Failures leave `hil/android/report/images/install-marker.png` and
`install-fixture.png` to look at.

### Paging follows the finger

Then a deliberately slow `adb input swipe`, looked at part of the way
through - the carrying of the picture under the finger only exists while the
finger is still down (`docs/2026-09-21-android-follow-the-finger.md`). Four
claims: the picture is somewhere else mid-gesture, a long drag leaves a
different screen behind, a drag that stops short comes back to *exactly*
where it was, and swiping back lands exactly on the screen the fixture opens
with.

The third one is the half that is easy to get wrong - a follow that never
returns is a screen stuck at an angle - and the fourth is also the tidying
up, since every case below it compares screen 0 against screen 0's reference.

Failures leave `swipe-during.png`, `swipe-after.png`,
`swipe-short-during.png` and `swipe-returned.png` in the report's images.

### The fixture

`fixtures/comprehensive-test.zip` is committed, and is rebuilt with:

```
node hil/android/fixtures/build-android-test.js     # needs npm run dev
```

It covers every object type the Android DDF declares - and since 2026-09-22
that is checked against the phone's own list rather than against a list kept
here, which is how it came out that it had covered thirteen of sixteen for
weeks: slider, dial and a static icon had never been in a fixture at all, so
the suite reported nothing about them, which reads exactly like three types
that work. A declared type with no object in the fixture now stops the build.
Every screen sits under a master screen, so inheritance is exercised on every
run. It is
built through the designer's real export rather than written by hand, for
the same reason the Waveshare fixture is: the bundle contains a flattened
background PNG per screen and per-usage tinted icon SVGs, neither of which a
hand-written project.json can produce. The builder then checks the bundle it
got back - every icon path resolves to a file that is actually in the zip,
the master is gone as a screen of its own, and its swipe bindings and
`{screen}` placeholders arrived resolved - and refuses to leave a fixture
behind that would make a correct app look broken.

It also carries a popup (docs/2026-10-06-popup-screens.md), opened by the
«Timer» button on «Switches»; the builder checks it left the screens for
`popups[]` with a fence. After the screens the run drags the first screen's
slider sideways - it must not page, which the app's swipe navigation let
happen until 2026-10-06 - and then opens the popup on «Switches»: its button
group and slider publish and the drag leaves it open, and a tap beside it, a
swipe (no paging) and its own «Close this popup» each bring the screen back
as it was.

### The rules that are written twice, without hardware

The parts of Android rendering that do not need a phone to verify - the
rules this repo and the app both implement, recorded here and checked there:

```
node hil/android/fixtures/build-arc-golden.js       # needs npm run dev
node hil/android/fixtures/build-level-golden.js     # needs npm run dev
node hil/android/fixtures/build-pill-golden.js      # needs npm run dev
cd ../schaltli-android && gradle testDebugUnitTest
```

The arc-level rasterizer exists three times over (`lib/arc-raster.ts` here,
`ArcRaster.cpp` in each firmware, `ArcRaster.kt` in the Android app) and is
written in integer arithmetic precisely so the copies cannot disagree. The
generator records what the designer's copy produces for eight geometries -
sub-pixel band counts and the colour they mix to - into the Android repo,
where a plain JVM test holds its copy to the same numbers. `npm run test:all`
runs that test itself, because the golden is generated from this repo and a
change here is what invalidates it.

Small rings are recorded pixel by pixel, and one case puts every sector
boundary at a fraction of a degree. That case exists because of a mutation
test: dropping the rounding term from the sine interpolation - the single
most likely thing for a port to leave out - changed nothing in any of the
other cases, because they all sat on whole degrees where that term cannot
matter, and every test passed against a rasterizer that measurably was not
the reference.

`build-level-golden.js` does the same for the level indicator
(`lib/level-shape.ts` here, `LevelShape.kt` there): twelve cases of
geometry *and* colour, because on this control they are not separable - the
unfilled track is the fill's own colour mixed into the background the whole
thing stands on, so a port that gets the background wrong changes only the
colours and a geometry-only check sees nothing. Each case is a branch: the
two segments either side of the fill's edge and the degenerate ends, a
handle with the track split around it, vertical and filled-from-the-far-end,
a thickness the object is too small to honour, and three that carry a real
project font - the header line is exactly one line of THAT font, and a TTF's
line is *not* the ascent the DDF declares but what the browser measured when
the font was added. Mutating `LEVEL_PADDING_ALONG` from 4 to 5 in the Kotlin
copy fails it with `layout.track.x expected:<24> but was:<25>`, which is the
sort of sentence a HIL percentage cannot produce.

`build-pill-golden.js` is the arc's sibling for the shapes a bar and a switch
are made of (`lib/pill-raster.ts` here, `PillRaster.kt` there): eleven runs -
round at both ends, round at one, vertical, a radius that has to clamp, a run
shorter than it is thick, a group button with two different radii, and three
where two runs overlap and the ORDER decides which of them owns each
sub-sample. That last kind is the whole reason the rasterizer exists, so the
recorder proves it rather than assuming it: for each of those cases it also
asks the lower run on its own and refuses to write a file unless that run
really did lose sub-samples to the one above it. It refuses a degenerate
recording on four other counts too - nothing covered, nothing PARTIALLY
covered (which would pass against a port with no anti-aliasing at all),
nothing sampled outside the runs, or a run that claims no sub-sample
anywhere. The arc's colour recording sat broken through four re-recordings
because the recorder only ever reported that it had written a file.

**And the same recordings hold the firmware, since 2026-09-22.** The rules are
written three times over, not twice - this repo, the C++ firmware, one Kotlin
app - so the boards' own source is compiled for this machine behind a handful
of Arduino shims and held to the very files the Android test is held to:

```
cd ../schaltli-firmware   && node tools/arc-raster/run.js
cd ../schaltli-firmware   && node tools/level-shape/run.js
cd ../schaltli-firmware   && node tools/switch-shape/run.js
```

They need no device, no broker and no dev server - only a desktop C++ compiler
(g++/clang++ on PATH, or Visual Studio Build Tools) - and `npm run test:all`
runs them all. What they check is the code the board runs rather than a copy of
it: each compiles the real `src/project/*.{h,cpp}` out of the firmware
checkout. Without a compiler each leaves with **exit code 2** and is reported
SKIPPED, loudly, the same as a board nobody plugged in; a real disagreement
leaves with 1 and fails the run.

Why they earn their place: the four-way port of 2026-09-22 took an afternoon,
and every defect it turned up was found here in seconds rather than on glass
after three flashes. `tools/level-shape` also carries a hand-written invariant
the recording cannot express - it squeezes every recorded slider to three
widths in turn and demands that nothing along the bar moves - which is how the
handle-from-the-clamped-slot defect was caught in the first place.


**Precondition**: the app is in the foreground with its test interface on,
and its own MQTT broker (configured in-app via its Settings screen, stored
via DataStore - separate from the orchestrator's `HIL_MQTT_URL`) is this
machine's: the run refuses a phone pointed anywhere else, which is what
keeps a test run off a real installation's topics. The fixture itself is
installed by the run: since 2026-09-21 the app takes a deploy over MQTT like
any board, so nothing is imported by hand any more.

For each MQTT-value combination on **every screen**: swipes there, publishes
the values, waits, and
captures the app's window through its test interface (`GET /snapshot.png`; `adb exec-out screencap` until 2026-10-14). That
screenshot is at the phone's own resolution/density, not the reference's
pixel grid, so it's cropped to the detected screen-content region and
resized down to match before comparing - and because that resampling
alone introduces a few points of per-channel noise even for a perfect
visual match, comparison uses a **tolerance** (a pixel counts as differing
only if any RGB channel is off by more than 24, and the case passes below
`ANDROID_MISMATCH_LIMIT`), not the e-paper target's strict any-pixel-fails
rule.

**The two families are measured by different rules, and the difference is not
a concession.** A board is held to *every* pixel: it draws bitmap fonts with
no anti-aliasing, so there are no in-between tones for two implementations to
disagree about, and conformance against the 4.3B reads 0/384000. A 480 dpi
phone draws soft edges because that is what it is for, and demanding zero
there would mean taking that away. So Android is measured on layout and
geometry - is the control the right size, in the right place, in the right
colours - and the residue that is left is Skia's edges against the browser's.

That limit is a **measured** number and is meant to be re-measured, not
inherited. It stood at 2% from before anything had been ported, which was
loose enough to hide a switch drawn by an old app (2.26% read as a pass on
2026-09-22). Two runs on 2026-09-23, with the ring, the bar and the switch
ported, came out identical to the pixel in all twelve cases, worst 0.54%;
the limit is 0.8. Raising it is a decision somebody makes on purpose, with
the new measurement written into the constant's comment.

Two things in an Android bundle are pictures rather than instructions, and
for the same reason: a Switch's state icons and a SoftwareButton, both baked
by `lib/android-export.ts` through the preview's own rasteriser. Each is
drawn in colours derived from the control's one colour and what it stands on,
at a size derived from the project's font, with an icon trimmed to its own
ink - rules the designer owns, whose second implementation would be a second
set of pixels to keep in step, and whose anti-aliased edges would be Skia's
rather than the browser's. Every firmware already gets its buttons this way
(lib/asset-export.ts); since 2026-09-22 the app does too, and its own drawing
code for them is gone.

Once per screen the run also **taps** something: the first control a finger
can do anything with, at a point it works out, and then it waits for what the
phone publishes. Everything else here is a picture, and a picture cannot show
what a finger means - a Switch that draws perfectly and writes the wrong
state, or a bar whose track is a pixel off so that the middle of it publishes
49, pass every comparison. What the tap is checked against is the designer's
own mapping, asked of the harness at the moment of the tap
(`__tapMeaningForTest`), not a copy of the rule kept in the suite: two copies
of a rule can only prove that two guesses agree. A nested control is tapped
where it really is - its own coordinates are relative to the container it
sits in, its rules work in those, and the glass does not.

Getting to a screen is a real swipe, because the app has no screen-switch
API (the firmware's `/api/screen`). That is the more honest instrument - a
run says both that the picture is right and that it can be reached - but a
swipe cannot report where it landed, so navigation is checked from both
ends: every swipe has to change the picture by more than 5% and then settle
into two identical captures, and a case that fails by more than 10% is
measured against every other screen's reference before it is reported, so
"you are on the wrong screen" is never filed as "this screen is drawn
wrong". The run swipes back to the first screen when it is done, which makes
the way back an assertion too.

`ANDROID_ADB_PATH` env var overrides the default
`%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` location if adb lives
somewhere else. `--report-only` works the same as the e-paper script.

## PaperS3 refresh rule and setup hold

```
node hil/papers3/refresh-rule.js --device <ip>     # default 192.168.1.118, or HIL_PAPERS3_DEVICE
node hil/papers3/hold-countdown.js --device <ip>
```

Every redraw on the PaperS3 is a partial e-ink update; once ten have piled
up, the panel cleans itself with one full refresh as soon as nobody has
touched it for ten seconds (decision 6 in
`docs/2026-09-13-papers3-grilling.md`). Conformance cannot see any of that -
its snapshot is the canvas, identical whichever mode painted it - so this
asserts the rule through `/api/debug`: no ceiling while someone keeps
touching, no clean-up before ten seconds, a clean-up after it without any
paint to trigger it, nothing below the threshold, and immediate clean-up for
a dashboard nobody touches. Partials come from `?set=repaint=1`, touches from
`POST /api/touch` as a diagonal drag that neither taps nor swipes.

Non-destructive: it switches to screen 0 but leaves the project alone. It
needs no broker and no dev server. Whether the glass then actually *looks*
clean is still a manual check.

`setup-screen.js` checked the access point's setup screen here - its QR
code, and a countdown that redrew partially - until the access point went
(2026-11-28).

`hold-countdown.js` checks the setup hold's countdown box (2026-09-15): ten
seconds in the top left used to show nothing at all. It draws the box through
`?set=holdcountdown=<s>` and checks it changes only a centred region and that
`?set=repaint=1` puts the screen back exactly. Then it holds for real through
`POST /api/touch`, re-posted every 400ms since an injected touch lasts two
seconds, and follows `/api/debug`: nothing before three seconds, the countdown
up and painted partially after, gone on release with the board still
answering, and a full clean-up ten seconds after the release even with fewer
than ten partials behind it. The last snapshot must equal the one taken before. No
snapshot is taken during the hold - it would block the loop past the touch's
two seconds. How the box reads on the glass stays a manual check.

```
node hil/waveshare4v3b/hold-countdown.js --device <ip>   # default 192.168.1.117, or HIL_WAVESHARE_4V3B_DEVICE
```

On the 4.3B and the 4" the setup hold's countdown is a whole screen of text.
`?set=holdcountdown=<s>` draws it and holds it until `?set=aspect=0`, so an
arriving MQTT value cannot paint the project over it before the snapshot.
It asserts that nothing is drawn within 16px of the panel's edge (its second
line ran off both sides of the 4"'s 480 on 2026-10-31) and, when the board
blanks within 30 s, that drawing it on a dark panel turns the backlight on.
Until 2026-11-28 this was `setup-screen.js`, which checked the access
point's setup screen and its QR code as well.

## Conformance (generated from the DDF)

```
node hil/conformance/run.js --device <ip> [--ddf <dir|zip>]
                                 [--only <type,type>] [--batch <n>] [--keep]
```

Contacts the board, fetches its DDF, builds a project with one screen per
object type the DDF declares, exports it through the real designer, installs
it, and compares every screen against the designer's own renderer.

The point is that none of that is written down per device. `supportedObjectTypes`
says what to draw, `testInterface` says where to upload, switch and snapshot,
and the DDF's own font entries carry both the metrics and the BDF bytes - so a
new board needs no fixture, no orchestrator and no entry in any table here.
`--ddf` reads a local directory instead, for a board whose HTTP server is not
serving one yet.

What it proves: the device draws what the designer draws. What it does not:
that either is right. A control the designer draws wrongly and the firmware
copies faithfully passes here. For bringing a new board up against an
established reference that is the correct question; for the reference itself
it is not one.

**Why it exists.** Every other suite here compares a hand-built fixture, so a
type is covered on a board only if someone remembered to put it in that
board's fixture. Coverage was an accident of authoring rather than a property
of the device - and the 4.3B had no fixture at all, comparing whatever project
happened to be installed on it.

The first run on the 4.3B put 13 types on the glass and found two
disagreements that no fixture had ever exercised on this renderer:

- **A fractional coordinate was read as 0.** `ProjectLoader` took every
  geometry field with ArduinoJson's `value | 0`, which returns the fallback
  unless the number already is an integer - so 400.5 became 0 rather than
  400. The line specimen's apex sits at the midpoint of an odd width, so the
  board dragged that vertex into the screen corner and drew a loop: 2669
  differing pixels. It applied to x, y, width, height and the rest alike.
- **`Switch` segments were laid out by integer division.** With a 555px
  switch across two states the boundary falls at x.5; integer division put
  it at 400 and the designer's `Math.round` at 401, so every divider and
  marker bar sat a pixel off. The knob's fixture never showed it because its
  switch is 280px wide across two states, which divides exactly.

Neither was a regression; they were places nothing looked. Both are fixed in
the firmware now (see its own commit), and the run is 25/25 with zero
differing pixels. One residual is worth knowing about: the firmware
rasterises on whole pixels, so a genuinely fractional vertex still costs
around 97 pixels against the designer's float rasterisation. That is a limit,
not a bug, and it is why the specimens stay on whole pixels.

**One screen per type, and installs in batches.** A screen with two objects
on it answers a question worth asking, but when it fails someone still has to
work out which object moved - so each specimen gets a screen to itself and the
screen is named after the type. The cost is storage: the export flattens each
screen's static content into a full-screen 24-bit bitmap, which on this panel
is 1.15MB per screen against a filesystem of a few megabytes. It therefore
installs in chunks sized by a byte budget rather than a fixed count,
since a 360x360 panel fits five screens where this one fits one. `--batch`
overrides it.

That constraint bites quietly if ignored: the upload's reply never arrives
even on success (the board reboots mid-request), so a project the device
rejects looks exactly like one it accepted, and the run then compares against
whatever was already installed. The first run here did precisely that, for a
different reason - the export writes `deviceId` from `project.settings`, and
the generator had set it at the top level, so the zip carried none and the
board refused it.

`specimens.js` is the only file that knows what a control needs to be worth
photographing, and it is device-independent. A type declared by a DDF with no
specimen there is reported loudly and counts as a failure, because that is the
most useful thing a conformance run can say: the designer grew a control and
nothing covers it.

### The 4.3B gets flaky in a long run, and it is not memory

Since 2026-09-23 the run covers all sixteen declared types rather than seven,
and each screen is its own install with its own reboot. Seven runs that night:

| | result |
|---|---|
| four runs | 52/52, every case 0/384000 |
| two runs (inside `test:all`) | 51/52 - one `did not apply published values within 30000ms`, on `live-line` once and `bar` the next time |
| one run (right after a `test:all`) | 48/52 - every snapshot of the `bar` screen hung, the first at 118s, then the board restarted itself (`last reset software`) |

**Each failing case passes on its own, at zero differing pixels** - `--only
bar` is 4/4 - so it is not the specimen and not the rendering.

**It is not memory either, which was the obvious suspect and is now ruled
out.** Polling `/api/debug` every 3s through a whole run (94 samples): free
heap 129-134 KB start to finish, free PSRAM 4290-4420 KB, no drift, and
exactly 16 restarts - one per install, as designed. Whatever the board is
doing, it is not running down.

Two things were done about it rather than three:

- **A published value is re-sent while the run waits for it.** `qos: 1`
  promises delivery to the *broker*, not to a board that is not subscribed;
  after an install the board's HTTP server answers again before its MQTT
  client has reconnected, so a value published into that window is gone and
  polling for 30s cannot bring it back. `waitForTopicValuesApplied` now takes
  a `resend` and repeats the publish every 5s. This is reasoned rather than
  demonstrated - the failure is too rare to have caught in the act - but it
  costs nothing when the value did arrive, because the poll returns first.
- **The hung snapshots are left open.** The first failing case there publishes
  nothing at all, so MQTT is not involved: the board simply stopped finishing
  a snapshot it had begun. That is the same shape as the stalled-reader guard
  in `hil/stalled-snapshot.js`, on a board that had just been through the
  firmware upload, OTA and designer-deploy suites - about twenty reboots -
  which is where every one of these appeared. Worth its own session with a
  serial cable, not a guess at 2am.

**The «did not apply» timeouts were the other lane (2026-11-02).** Once
`test:quick` ran the 4" and the 4.3B in parallel lanes, both conformance runs
used the same topics (`hil-conformance/gauge/level`, the button a fixed
`hil-conformance/button`). While one board was asked to report "" before any
value, the other lane published values on those very topics, and it reported
them: 4/64 cases on the 4.3B in a run without any 4-bit font, 7/68 on the 4"
in another, every case green alone. Each board's project now names its topics
under `hil-conformance/<deviceId>/`, and `e2e/hil-conformance-topics.spec.ts`
fails when two boards' projects share one. The next run was 68/68 on both.

## Factory flash over USB (armed by hand)

`hil/factory-flash/run.js` writes a factory image onto a board over the USB
cable, the way a buyer's browser does, and checks that the board comes up from
it. Unlike every other suite here it is **destructive**: it erases the whole
chip first, which is the entire point - nothing left on the flash can be what
makes the board work - and that throws away its WiFi and MQTT credentials.

So it is armed by hand, and skips itself otherwise:

```
SCHALTLI_FACTORY_FLASH=1 node hil/factory-flash/run.js \
  --device waveshare-touch-lcd-4v3b --port COM7
```

`npm run test:all` lists it and skips it unless `SCHALTLI_FACTORY_FLASH=1`,
`SCHALTLI_FACTORY_FLASH_DEVICE` and `SCHALTLI_FACTORY_FLASH_PORT` are all
set - a nightly run must never wipe the van's panel.

What it needs: a board on USB (list ports with
`python -m serial.tools.list_ports`), and either `--image <path>` or a firmware
checkout whose board has been built, since it merges the image itself from
`.pio/build/<env>` with the designer's `lib/factory-image.mjs` - the same module
the release tool merges with, so what is tested is the real thing. esptool comes
from PlatformIO's own packages; no separate install.

What each step proves, in order: the merged image carries this board's marker
and nothing else; `erase_flash` leaves a chip as empty as a new one;
`write_flash 0x0` takes one file at one address; the boot output names the
firmware; and the board, asked over USB (`hil-ui`), shows the device
settings' main page, which it opens by itself only when the firmware really
ran and found no credentials and no project. Until 2026-11-28 that last step
looked for the access point `<device-id>-setup` in a WiFi scan; the access
point went on every board. The verdict lands in
`hil/factory-flash/results.json`.

Run it after changing how the image is merged. It is not a check that wants
repeating on a schedule - it is the answer to "does a blank chip boot from
this", and that answer changes only when the merge does.
See `docs/2026-09-18-factory-image.md`.

## Extending

If Android ever gains a debug intent (or similar) for remote screen
switching, `android/orchestrator.js`'s `si !== 0: skip` branch is the only
place that needs to change - everything else (combination generation,
capture, compare, report) already handles multiple screens.

**The device name and the commands (2026-12-02, #87 and #88).**
`node hil/device-name.js --device <ip> --port <COM> [--ring tap|key]` (each
board's lane, quick, after its deploy) checks a board's own name
(docs/2026-12-02-device-name-and-commands.md): name/set back to the default
`schaltli-<mac>`, its refusals with the board's reasons, a good name in
`hello` and as the DHCP hostname without a restart - hard from `hil-diag`
(the station's own hostname), soft from `nslookup <ip>` at the router (the
bench's Fritzbox took every new name in the first runs, but a router may
keep one it learnt by MAC: a warning, never a failure) - another device
online refused and shown, an offline one's name taken, the name typed on
the board's keyboard, and `hello.project`. A name/set sent right after a
rename can be lost while the board reconnects for its new hostname; the
script asks up to three times. `node hil/device-commands.js --device <ip>
--port <COM>` sends display-off/on, dim, dim 0/100, a touch on the dark
panel, `.../all`, restart, a retained restart (runs once live, as MQTT
delivers it, then is emptied and does not loop) and a rename that moves the
topics, each answered on the retained state topic; `dim n` is checked only
where the DDF declares `dimming`, the PaperS3 takes restart only. Both put
the default name back. `node hil/android/device-name.js` is the app's of
both (android lane). Dimming is checked by the state and, on the app, the
window's brightness - not by eye.
