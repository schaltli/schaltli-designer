# Device settings, status screen, no AP: tasks

Plan: `tasks/device-settings-plan.md` · Spec:
`docs/2026-11-18-device-settings.md` · Issues #80, #81

Test runs (CLAUDE.md): designer-only tasks `npm run test:e2e:prod`;
anything a device draws or receives `npm run typecheck` then
`npm run test:quick`; the release `npm run test:all`. Every task names the
permanent test it adds. All work on branch `device-settings` in
schaltli-designer, schaltli-firmware and schaltli-android.

## Phase 1 - Designer

### D1 - Action «Open device settings» ✓
**Description:** `goto-setup-mode` becomes `open-device-settings`,
labelled «Open device settings», in the software button's and the
hardware button's action lists. Opening a project maps the old id.
Contract §5 describes the new id and that devices understand both.
**Acceptance:**
- [x] both action lists offer «Open device settings», none offers «Enter setup mode»
- [x] a project saved with `goto-setup-mode` opens with `open-device-settings`
- [x] the export carries `open-device-settings`
**Verification:** `e2e/device-settings-action.spec.ts`; `npm run typecheck`. Handbook: `designer/tasten.md`, `objekte/bedienen.md`, `geraete/knob.md`, `geraete/einrichten.md` (label only; H1 rewrites it)
**Dependencies:** none. **Files:** `components/property-panel/software-button-properties.tsx`, `components/hardware-button-action-fields.tsx`, `components/project-editor.tsx`, `docs/device-contract.md`, the new spec. **Scope:** S.

### D2 - «Settings PIN» in the project properties ✓
**Description:** a field in the project settings dialog: digits only, 4
to 6, shown as dots with an eye, empty for none. Exported as
`settingsPin` at the root of `project.json`. Export as a template leaves
it out and says so.
**Acceptance:**
- [x] letters and lengths 1-3 or 7+ refused; empty allowed
- [x] the export carries the PIN; a template export does not, with its line
**Verification:** `e2e/settings-pin.spec.ts`. Handbook: `designer/projekte.md`. Contract §2.16 begun (`settingsPin`)
**Dependencies:** none. **Files:** `components/project-settings-dialog.tsx`, `components/project-editor.tsx` (type, normalizer), `lib/project-zip.ts`, template export, the new spec. **Scope:** M.

### D3 - Deploy: feature `device-settings` and the warning ✓
**Description:** a project that uses the action or a PIN needs the DDF
feature `device-settings` (like `guardFeature` in `lib/guard.ts`, through
`lib/deploy-plan.ts`). Deploy warns, never refuses, when no object or
hardware button carries the action: «No settings button - the device
opens its settings only through its setup hold» (no gesture named: the
designer knows no device's hold). Contract §2.16.
**Acceptance:**
- [x] warning shown without a button, gone with one (software or hardware)
- [x] a device without the feature: Deploy names it and says the button and PIN do nothing there - a note, not a refusal (spec edge case «A new project on an old firmware»; such a firmware still has its AP)
- [x] contract §2.16 written
**Verification:** `e2e/device-settings-deploy.spec.ts` (deploy-plan untouched: no refusal). Handbook: `designer/deploy.md`
**Dependencies:** D1, D2. **Files:** `lib/device-settings.ts` (new), `lib/deploy-plan.ts`, deploy dialog, `docs/device-contract.md`. **Scope:** M.

### D4a - A button with an icon and no text shows the icon alone ✓
**Description:** found while placing D4's gear: a button always drew a
label («Button» when empty). Now an icon and no text lays out the icon
alone, centred, the shorter side less an eighth at each edge, with no label
band (`clipW` 0, lib/button-shape.ts `isIconOnlyButton`). Firmware and app
draw a label only where `clipW > 0` and draw the icon before the clip, so
they need no change; the designer's renderer now draws the icon before the
clip too. Decided by the user 2026-11-27 (option 1 of three).
**Acceptance:**
- [x] layout: icon alone centred, no band; neither icon nor text still «Button»
- [x] the gear shows in the starter's header in the designer
- [ ] boards and app draw the same (conformance, at Checkpoint 1)
**Verification:** `e2e/button-shape.spec.ts` extended; `hil/conformance/specimens.js` button specimen gets an icon-only button. Handbook: `objekte/bedienen.md`. Contract §2.1 button rule 4.
**Dependencies:** none. **Scope:** S.

### D4 - Gear button in the starter and the templates ✓
**Description:** each template and the starter get a gear button with
the action. The place per template is proposed to the user first
(screenshot per template), then built.
**Acceptance:**
- [x] the user approved the places
- [x] no template triggers D3's warning
**Verification:** `e2e/templates.spec.ts` extended (the gear, icon alone, between warnings and flame; no deploy warning). Built: the one shipped template, «VanPi-Starter (4")», place A (master header, x 299, between the warnings and the flame), chosen by the user 2026-11-27. Its golden copy «VanPi-Starter (Fertig)» on the van's designer had fallen behind the repo's template (edits of 2026-11-14/16 made in the repo); it was brought to the template's state with the gear added, then `npm run template:pull` - the pull changes only Master 1, the asset and nextId. Handbook: none beyond D4a (the starter's screens are not described button by button).
**Dependencies:** D3. **Files:** template data, starter. **Scope:** M.

### Checkpoint 1
- [x] `npm run typecheck` green; `npm run test:quick` (2026-11-27, 23 min): 4.3B conformance 128/128 with the icon-only button, tenc, 4.3B and PaperS3 lanes PASS; knob and 4" unreachable (skipped). e2e: 2763 passed, 7 failed - one ours and meant (`areas-nothing-moves`: the starter's gear, baseline rewritten, Camper and CamperUI unchanged), six passed alone (parallel load). Android HIL: the phone did not come back at full size after a restart, then its test interface refused (192.168.1.170:8080) - the phone, not this change
- [x] the user saw the gear places

## Phase 2 - 4.3B

### F1 - The shared core `DeviceUi`, native ✓
**Description:** `src/settings/DeviceUi.{h,cpp}`: pages (main, WiFi,
MQTT, Display, test pattern, PIN), entries with their state lines for a
given WiFi/MQTT state, layout into a rectangle (square and round), hit
testing, scan list, field editing through `Keyboard.h`, PIN pad with the
lock after three wrong (one minute). English texts.
**Acceptance:**
- [x] each entry's line for WiFi none/connecting/up/lost and MQTT none/unreachable/up
- [x] layout fits 800×480, 480×480, 360×360 round and 960×540; hit tests hit
- [x] PIN: right, wrong, three wrong locks a minute, no PIN without project
**Verification:** `pio test -e native -f test_device_ui` (15 cases; firmware commit «Device settings F1»); the knob build compiles it. Also in it: the Display choices step on a tap (no choice list), the test pattern's long press (1 s, 40 px drift), and `describe()` for HIL to tap by label
**Dependencies:** none. **Files:** `src/settings/DeviceUi.h`, `src/settings/DeviceUi.cpp`, `test/test_device_ui/`, `platformio.ini` (source lists). **Scope:** M.

### F2 - Taps over USB ✓
**Description:** serial commands `hil-tap x y`, `hil-hold x y ms`,
`hil-touch x1 y1 … x5 y5` / `hil-release` on the rgbpanel boards, in
`TestInterfaceSwitch` beside `hil-on`; no password, no test interface
needed (USB access can flash the device anyway). A helper in `hil/` to
send them.
**Acceptance:**
- [x] a tap over USB lands where `/api/touch` would, with the test interface off
- [x] a tap on a PIN-guarded entry meets the PIN pad like a finger
**Verification:** `hil/usb-touch.js check` on the 4.3B (COM3), step `4v3b-usb-touch` in test:quick/test:all: a tap over USB and one through /api/touch both log `[touch] down/up` at their point, five fingers held 3 s, released; checked by hand with the test interface off too. Found on the way: `testInterfaceSwitch.service()` stood late in `loop()`, after branches that return while a finger is down - moved to the top
**Dependencies:** none. **Files:** `src/boards/rgbpanel/main.cpp`, `src/TestInterfaceSwitch.*`, `hil/usb-touch.js`, `hil/README.md`. **Scope:** S.

### F3 - 4.3B: the main page with no project (risk task) ✓
**Description:** `DeviceUiPainter` for rgbpanel with its own
`DdfFontStore`: «Schaltli is running», no-project line, name (MQTT client
id), IP, firmware in a corner, entries WiFi/MQTT/Display/Test pattern
with live state, colour frame on all edges. Shown on boot with no project
(fixture no longer loaded) and with no WiFi credentials (instead of
`startAP()`); a stored WiFi that does not answer shows it while
`WiFiSupervisor` keeps trying, the project returns when it comes.
**Acceptance:**
- [x] no project: main page; no credentials: no AP started, the main page with WiFi «Not set up» (built; checked with a board that has none in F5, which can set them again through the page)
- [x] broker stopped: MQTT red within seconds, green again when it runs
- [x] `hil/internal-heap.js` passes with its new «no project» check
**Verification:** `hil/waveshare4v3b/status-screen.js` (new, step `4v3b-status-screen`: lines over USB via `hil-ui`, frame bars and white page from the snapshot, MQTT red at 192.0.2.1 and green back) - 15/15 PASS; `hil/internal-heap.js` PASS unchanged in what it checks (comments updated; erase moved to `hil/usb-erase.js`); `test_font_index` (pickFace), `test_device_ui` (tones in describe). Fonts: the DDF family declared first, tallest line that fits (no font named in code). Handbook: with H1 (the whole of it ships in one release)
**Dependencies:** F1, F2. **Files:** `src/settings/RgbPanelPainter.h`, `src/boards/rgbpanel/main.cpp`, `platformio.ini`, `hil/waveshare4v3b/status-screen.js`, `hil/internal-heap.js`. **Scope:** M.

### F4 - 4.3B: test pattern ✓
**Description:** TV pattern (circle, grid, colour bars, R/G/B ramps, grey
steps, sharpness stripes) with the boxes of the old fixture; every point
the GT911 reports (up to five) as a circle with number and coordinates;
«Long press to go back»; a long press anywhere returns.
**Acceptance:**
- [x] three injected points drawn at their places at once
- [x] long press returns to the main page, a tap does not
**Verification:** `hil/waveshare4v3b/test-pattern.js` (new, step `4v3b-test-pattern`) - 17/17 PASS: bars 8/8, R/G/B ramps, grey steps, the circle over the bars, no old boxes, three fingers each a ring in its colour, three held 3 s stay, a tap stays, a long press goes back; `test_device_ui` (`test_test_pattern_layout`, long press with several fingers). Long press: one finger, 2 s (spec decision 11 amended)
**Dependencies:** F3. **Files:** `src/settings/TestPattern.{h,cpp}`, `src/boards/rgbpanel/Gt911.h`, `src/boards/rgbpanel/main.cpp`, HIL script. **Scope:** M.

### Checkpoint 2
- [x] the user looks at status screen and test pattern on the 4.3B (2026-11-27): the big circle over all of the pattern, the old boxes gone, tappable rows drawn as buttons, «Version:» before the build - done the same day, both HILs PASS again

### F5 - 4.3B: WiFi page ✓
**Description:** scan list with signal, current marked; tap, password on
the keyboard, «Save»: connect, then commit; on failure the old details
stay and «Could not connect to <name>». No restart.
**Acceptance:**
- [x] erased board to WiFi through taps over USB alone
- [x] wrong password: old WiFi kept, message shown
**Verification:** `hil/waveshare4v3b/settings-wifi.js` (new, step `4v3b-settings-wifi`): a wrong password - «Could not connect to …» in red, still on its network; WiFi forgotten - «Not set up» in red, unreachable, no «…-setup» AP (netsh), back through the list and the keyboard alone, MQTT connected again; joins a board left without WiFi first. `test_device_ui`: the keyboard as a page, typing by labels on every screen, the WiFi page's message. Found and fixed: a board with no credentials boot-looped (lwIP asserted on a socket opened before the stack, F3's no-AP path) - station mode is started without joining; the display stays lit while a network is tried. Also closes F3's «no credentials» criterion
**Dependencies:** F3. **Files:** `src/boards/rgbpanel/main.cpp`, `src/WiFiSupervisor.h`, `src/NvsConfigStorage.cpp`, painter, HIL script. **Scope:** M.

### F6 - 4.3B: MQTT page ✓
**Description:** host and port; «More»: user, password (no TLS: boards have no TLS client, #70); «Save»
reconnects, keeps the old on failure.
**Acceptance:**
- [x] a board with no broker to one through the settings alone (WiFi the same in F5)
- [x] wrong host: old broker kept, MQTT red with the reason
**Verification:** `hil/waveshare4v3b/settings-mqtt.js` (new, step `4v3b-settings-mqtt`): 192.0.2.1 typed - «Could not connect to 192.0.2.1:1883» in red, the old broker kept connected, no restart (uptime over USB); broker cleared - «Not set up» in red, the host typed, «Save», connected, no restart. Firmware: `MqttClient::reconfigure`, MQTT wired up with no broker too. HIL helpers shared in `hil/device-settings-ui.js` (the WiFi HIL moved onto it, PASS again)
**Dependencies:** F5. **Files:** `src/boards/rgbpanel/main.cpp`, `src/MqttClient.*`, painter, HIL script. **Scope:** M.

### F7 - 4.3B: Display page, Restart, Close
**Description:** display off after, start screen from the project's
screens, keyboard layout (today in `DeviceSettings`); «Restart»; «Close»
only with a project, back to it. A project arriving while open is shown
on «Close»; the display going dark closes without saving.
**Acceptance:**
- [x] each Display value saved and in effect
- [x] deploy while open: project shown on «Close»
**Done 2026-11-27:** the deploy restarts the board, so «open» is kept over
that restart in RTC memory (gone on a power cycle, on «Restart», «Close» or
dark). The setup hold now opens the settings instead of the AP (needed to
open them over a project; F8 adds the button and the hold rule); its
countdown reads «Settings in 3 s / Let go to cancel». Handbook with H1.
**Verification:** `hil/waveshare4v3b/settings-display.js` (new)
**Dependencies:** F6. **Files:** `src/boards/rgbpanel/main.cpp`, `src/DeviceSettings.*`, painter, HIL script. **Scope:** M.

### F7a - 4.3B: test interface on over USB only
**Description:** spec decision 15. The switch leaves the device's web
page (`/api/test-interface` in `TestInterfaceServer`; the AP page's goes
with R1); `hil-on` over USB stays the only way on. The main page shows a
red line «Test interface on» while it is; a tap switches it off (no PIN).
The HIL helpers that switch it on over HTTP move to USB.
**Acceptance:**
- [x] no route over the network switches it on
- [x] red line shown while on; a tap switches it off and the line goes
- [x] `test:quick` still arms the boards (over USB)
**Done 2026-11-27:** `TestInterfaceServer` never had the route; the only
one was the setup portal's (`WiFiSetupServer`, all boards), behind an AP
whose password is in every firmware - removed now rather than with R1. The
HIL already switched on over USB. Handbook (verbindungen.md
#test-schnittstelle, einrichten.md) with H1.
**Verification:** `hil/test-interface.js` extended (on over USB, refused over HTTP, off from the main page)
**Dependencies:** F3, F2. **Files:** `src/TestInterfaceServer.cpp`, `src/TestInterfaceSwitch.cpp`, `src/boards/rgbpanel/main.cpp`, `hil/test-interface.js`, `hil/README.md`. **Scope:** S.

### F8 - 4.3B: opened from the project
**Description:** `open-device-settings` and `goto-setup-mode` open the
settings; the 5 s hold only in a project without the action; DDF feature
`device-settings`.
**Acceptance:**
- [x] button opens the settings; hold does nothing in that project
- [x] in a project without the button the hold opens them
**Done 2026-11-28:** the loader marks a project whose actions (any button,
key, energy node) open the settings; the hold and its countdown only where
none does. While open over a project, values wait and the motions (energy,
needles, camera, pulses, pull tabs) pause, as with the keyboard; closing
draws it all. The 4.3B DDF declares `device-settings` (before F9's PIN -
same release). Conformance: the icon-only specimen carries the action.
**Verification:** `hil/waveshare4v3b/settings-open.js` (new); conformance specimen for the action in `hil/conformance/specimens.js`
**Dependencies:** F7, D1, D3. **Files:** `src/boards/rgbpanel/main.cpp`, `src/boards/waveshare4v3b/ddf_zip.h` (regenerated, memory «DDF-Header von Hand»), HIL. **Scope:** S.

### F9 - 4.3B: PIN on device and web page
**Description:** the PIN from the installed project kept in NVS; the
settings, the hold and the device's web page ask for it on a number pad;
three wrong lock a minute.
**Acceptance:**
- [x] PIN asked, refused three times, locked, accepted after the minute
- [x] a project without PIN deployed over one with: no PIN
**Done 2026-11-28:** the PIN is read with the project (`ProjectConfig::
settingsPin`), not copied to NVS: the same behaviour - a deploy without one
removes it, no project means no PIN - with one copy fewer to keep right.
No web page asks for it: none is left in normal use (spec decision 8 as
amended). The lock is in RAM: a restart ends it, which costs a guest a
restart of half a minute per three tries.
**Verification:** `hil/waveshare4v3b/settings-pin.js` (new)
**Dependencies:** F8, D2. **Files:** `src/boards/rgbpanel/main.cpp`, `src/project/ProjectInstaller.cpp`, `src/TestInterfaceServer.cpp`, HIL. **Scope:** M.

### Checkpoint 3
- [x] 4.3B: erased chip to WiFi, broker and project with no phone, no AP
  (2026-11-28, `hil/waveshare4v3b/first-setup.js`, step `4v3b-first-setup`, armed by SCHALTLI_FIRST_SETUP=1)
- [x] `npm run typecheck`, `npm run test:quick` green (2026-11-28: every 4.3B step green but
  usb-only, whose `hil?` met the restart - asked again now, green alone;
  knob-charts-draw 11 px at the pulsing NowPoint, green alone; 5 e2e specs
  under parallel load, green with one worker here and on main alike;
  android-HIL: no phone on USB or at 192.168.1.170:8080; T-Encoder not reached)

## Phase 3 - 4" and 7"

### F10 - 4" and 7"
**Description:** the rgbpanel code on 480×480 and 800×480 7"; layouts
checked, the old `TestProjectJson.h` files removed.
**Acceptance:**
- [x] status screen, pattern and settings on both boards
**Done 2026-11-28:** the 4" runs the 4.3B's eight scripts, each reading the
board's device id and panel from its DDF (`boardOf`, hil/device-settings-
ui.js); steps `ws4-*`. No 7" on the bench: it builds, its DDF declares
`device-settings`, its 800×480 is the 4.3B's. On 480 px the name/IP line and
the version were cut: drawText now steps down a face until a line fits, and
status-screen.js checks no line reaches its box's edge. The 4" leaves the
USB on a reset, which pySerial on Windows reports as an error: usb-erase.js
and `test-interface.js reset` take the done erase or reset as done.
**Verification:** `hil/waveshare4/status-screen.js`, the 4.3B scripts parameterised for the 4"
**Dependencies:** F9. **Files:** `src/boards/waveshare4/`, `src/boards/waveshare7/`, HIL. **Scope:** S.

## Phase 4 - knob and T-Encoder Pro

### K1 - Main page and test pattern, round ✓
**Description:** painter through `CanvasPresenter`, round layout, one
touch point on the pattern; `WiFiSupervisor` replaces the blocking 30 s
connect and the AP on failure; USB taps.
**Acceptance:**
- [x] a knob with no project: main page, no AP (LittleFS erased over USB); with no WiFi credentials at all the same path opens them (`WiFi.mode(WIFI_STA)`, no AP) - run end to end from an erased chip in K2's first setup
- [x] WiFi missing at boot (held back 45 s, the stand-in for the router off): main page, «Connecting to …», not on the network; the project back by itself when it comes
**Verification:** done 2026-11-28 on the Knob (COM4, .114) and the LiliGo (COM9, .58), both green: `hil/waveshare4v3b/status-screen.js` and `test-pattern.js` made round-aware (no frame, one finger held by the board for less than the long press), new `hil/settings-wifi-late.js` (`?set=latewifi` on the knob firmware too); steps `knob-*`, `tenc-*` in test:quick, before the MQTT deploy check (the erase takes the recovery copy, that deploy leaves a new one). `test/test_device_ui`: round main page inside the circle, the worst case (no project, test interface on, a long version) too. `hil/waveshare/verify-smoke-test.js`: its last section was the setup portal reached by the hold; now the hold opens the device settings, the test interface keeps answering, «Close» goes back (`?set=settings` returns the page as `hil-ui` does). MQTT deploy check and the knob's smoke test green on the new firmware.
**Built:** the knob's `main.cpp` got the rgbpanel boards' settings code (all pages - WiFi, MQTT, Display, PIN, test interface line - since it is the same core; K2 and K3 test them on the round screen), the hold and both action ids open them (K3 tests it), values and motion wait while they are open. No `CanvasPainter.h`: the knob's canvas is a `ClippedCanvas16` too, so `PanelPainter.h` and `TestPattern.h` draw it unchanged. The round main page has a layout of its own (`layoutMainRound`): each row as wide as the circle at its height, the name alone (the IP is in «WiFi»), a long text on two lines (`Item::lines`) - the LiliGo's smallest DDF face is 13 px against the knob's 8, and the square inside the circle had cut three lines. The knob's own WiFi supervision (2026-08) is now `WiFiSupervisor`, with its `/api/debug` counters kept.
**Dependencies:** F1, F9. **Files:** `src/main.cpp`, `src/settings/DeviceUi.*`, `src/settings/PanelPainter.h`, `src/WiFiSupervisor.h`, HIL. **Scope:** M.

### K2 - Pages with keyboard, ring and key ✓
**Description:** WiFi, MQTT, Display with the keyboard on the round
screen; ring moves focus, touch or key confirms.
**Acceptance:**
- [x] erased knob to WiFi and broker through the settings alone - by the ring alone, and the LiliGo by ring and key
**Verification:** done 2026-11-28 on the Knob (COM4) and the LiliGo (COM9), all green: `hil/waveshare4v3b/first-setup.js --device-id <id> --ring tap|key` (chip erased, factory image, WiFi and broker typed by the ring, a deploy over MQTT); `settings-wifi.js`, `settings-mqtt.js`, `settings-display.js` with `--ring`. Not a new `hil/tencoder/` script as planned: the 4.3B's scripts take `--ring` (`hil/device-settings-ui.js`: `hil-turn` onto the item, a tap beside or `hil-press` to confirm), so the same checks cover touch and ring. Steps `knob-settings-{wifi,mqtt,display}`, `tenc-settings-*` in test:quick, `knob-first-setup`, `tenc-first-setup` armed. `test/test_device_ui`: `test_focus` (round and round over the items that act; a keyboard's every key reached once), the round keyboard inside the circle with «Shift» and «Cancel» wide enough.
**Built:** the ring's focus in the core (`deviceui::moveFocus`, `applyFocus`, `Item::focused`, `"focused":true` in `hil-ui`), drawn as an accent outline (`PanelPainter.h`). A detent shows and moves it; a new page starts without one. The T-Encoder Pro's key confirms; the knob has none, so a tap beside every item confirms, while a tap on an item acts on that item as before (and the ring goes on from there). The first focus on the main page is the red «Test interface on» when it shows - one press beside switches the test interface off, as a tap on it does. USB lines `hil-turn n` and `hil-press` (`TestInterfaceSwitch`) go through the hardware's paths, wake included. The settings' keyboard on a round screen lays each row as wide as the circle there (letters 21 → 31 px on the knob), and keys with long names take width from the key with most to spare: in the square the LiliGo's 13 px face cut «Shift» (read «Shi…»), «123», «Cancel», «ABC»; the project's keyboard keeps `frameFor`'s. HIL fixes on the way: `usb-touch.js` hands on the board's bytes (a cp1252 console made «ü» U+FFFD, so the de-CH check failed) and sends a line again when not one byte came back (the knob, now and then right after a POST to `/api/device-settings`); `settings-display.js` reads the knob's JSON `/api/debug` for «in effect»; `factory-flash/run.js` knows the LiliGo and takes `[settings]` as a boot with no AP.
**Dependencies:** K1. **Files:** `src/main.cpp`, painter, HIL. **Scope:** M.

### K3 - Opened from the project, PIN ✓
**Description:** action, hold rule, PIN, test interface line as F7a/F8/F9.
**Acceptance:** [x] as F7a, F8 and F9 on the knob - and on the LiliGo
**Verification:** done 2026-11-28 on the Knob (COM4) and the LiliGo (COM9), all green and by the ring (`--ring tap` / `--ring key`): `hil/waveshare4v3b/settings-open.js` (the DDF declares `device-settings`; the button opens them with either id, the hold does nothing there, the hold opens them in a project without it), `settings-pin.js` (the PIN typed by the ring, three wrong lock a minute, a project without one removes it), `hil/test-interface.js usb-only --hold <x>,60` (on over USB, 404 over the network, the red line by the ring switches it off). Steps `knob-`/`tenc-settings-open`, `-settings-pin`, `-test-interface-usb-only` in test:quick.
**Built:** nothing in `main.cpp` - K1 brought the code. `device-settings` in `ddf-source/` and `ddf-source-lilygotencoderpro/` `device.json`, headers and the designer's `public/ddf/` copies regenerated.
**Dependencies:** K2. **Files:** `src/main.cpp`, DDF headers. **Scope:** S.

### Checkpoint 4
- [x] knob and T-Encoder from erased to project with no AP (K2's first setups); `npm run test:quick` - without the 4.3B
**Run 2026-11-28** (4.3B unplugged for the LiliGo, to be run separately): every tenc, ws4 (bar conformance), papers3 and android step green. Red and looked into: e2e 6 of 2770 (DELETE timeouts and a list not yet shown under the lanes' load; the four specs alone 63/63 green, 378 leftover «e2e …» projects in `.data/projects` since 2026-10-10 make the list long); the knob's status-screen (snapshot cut off), settings-wifi (MQTT not back in 30 s), settings-open (a fetch timed out, then unreachable) and, in their wake, settings-pin and usb-only - the knob on a weak WiFi (-74 dBm) in the full run; the five alone, one after another, green. ws4-conformance 120/128: `test-interface.js usb-only` left the settings open, they stay open over the next deploy (F7), so conformance photographed them - usb-only now ends with «Close»; 128/128 after. The 4.3B's settings-wifi and usb-only failed on a traceback for the missing COM3 - `usb-touch.js` and `test-interface.js` take a missing port as no answer, the scripts skip.

## Phase 5 - PaperS3

### P1 - Main page and test pattern, e-paper ✓
**Description:** black on white, no motion, a full refresh per page, two
touch points on the pattern; replaces «kein Projekt installiert» and
`enterSetupMode()` on boot; USB taps.
**Acceptance:** [x] erased PaperS3: main page, no AP - its project erased over USB; a chip erased whole, with its WiFi gone, comes with P2's first setup (it needs the keyboard)
**Verification:** done 2026-11-28 on the PaperS3 (COM5, .118), all green: not a new `hil/papers3/` script - `hil/waveshare4v3b/status-screen.js` (no frame on e-paper, `boardOf().paper` from the DDF's `colorDepth`), `test-pattern.js` (two fingers), `hil/settings-wifi-late.js` (main page while the WiFi is held back 45 s, the project back by itself); steps `papers3-*` in test:quick. `deploy-check.js` and `live-value-redraw.js --full` green on the new firmware.
**Built:** the settings block of the knob in `src/boards/papers3/main.cpp`, every page (P2 and P3 test the rest), drawn with `panelpainter::paper()` (black on white, a colour is only a grey there) and no frame; a new page painted clean, a change on the same page partially, the panel's idle clean-up through them too; the pattern repainted at most every 300 ms. They open with no project or no WiFi at boot and close by themselves when both are there; no credentials start the radio for the scan, no AP. MQTT wired with no broker. USB touch (two fingers) and `hil-ui`. «kein Projekt installiert», «WLAN nicht erreichbar» gone, the other German texts English (decision 12) except the hold's countdown, which P3 changes with the hold. The 10 s hold still opens the AP until P3.
**Dependencies:** F1, F9. **Files:** `src/boards/papers3/main.cpp`, `src/boards/papers3/PanelDisplayAdapter.h`, painter, HIL. **Scope:** M.

### P2 - Pages with keyboard ✓
**Acceptance:** [x] erased PaperS3 to WiFi and broker through the settings alone
**Verification:** done 2026-11-28 on the PaperS3 (COM5, .118), all green: `hil/waveshare4v3b/first-setup.js --device-id m5stack-papers3` (chip erased, factory image, WiFi and broker typed, a deploy over MQTT), `settings-wifi.js`, `settings-mqtt.js`; steps `papers3-settings-wifi`, `-mqtt` in test:quick, `papers3-first-setup` armed. A key from tap to glass 222 ms (the whole canvas, partially). The Display page's script opens the settings by the hold, which on this board opened the AP until P3: it runs there. `test/test_device_ui`: the Display page with `goesDark` off.
**Built:** P1 brought the pages. The Display page on a display that never goes dark (`DisplayForm::goesDark`): «Keyboard» alone - e-paper keeps its picture, so «Display off after» and «Start screen» (where a dark display goes back to) would do nothing on it. `factory-flash/run.js`: `read_mac` and `erase_flash` stay in the bootloader (`--after no_reset`), and a write whose hash was verified counts as written - the PaperS3's USB re-enumerates on the reset, and pySerial failed the calls after the chip had done them (it was left erased once, then written by the rerun).
**Dependencies:** P1. **Scope:** M.

### P3 - Opened from the project, PIN, test interface line (hold: 10 s, top-left quarter) ✓
**Acceptance:** [x] as F7a, F8 and F9 on the PaperS3
**Verification:** done 2026-11-28 on the PaperS3 (COM5), all green: `settings-open.js` (DDF `device-settings`, the button with both ids, an 11.5 s hold does nothing there, the hold opens them where there is none), `settings-pin.js`, `settings-display.js` (the keyboard alone, a deploy while open, Restart and Close), `test-interface.js usb-only --hold 422,108 --hold-ms 11000`, `hil/papers3/hold-countdown.js` (the box, now English); steps `papers3-settings-{display,open,pin}`, `papers3-test-interface-usb-only` in test:quick.
**Built:** the hold opens the settings (only in a project without the button), both action ids do; settings opened by hand stay open over a deploy (`settingsKeepMagic`), decided before the project would be drawn so e-paper is not painted twice; a failed firmware update goes back to them; the countdown says «Settings in N s», «Let go to cancel»; `enterSetupMode()` reached by nothing (R1 removes it). `device-settings` in `ddf-source-papers3`, header and the designer's copy. HIL: `boardOf()` gives where and how long the hold lies (`empty`, `holdMs`; the PaperS3 422,108 for 11 s), and the hold helpers wait for the finger to be up before tapping on - the settings opened at 10 s and swallowed the next tap as part of the still-held contact; `settings-display.js` closes settings an earlier run left open.
**Dependencies:** P2. **Scope:** S.

### Checkpoint 5
- [x] PaperS3 from erased to project with no AP; `npm run test:quick`
  (2026-11-28, without the 4.3B: unplugged, its lanes SKIPPED; run them
  once it is back). First run: PaperS3 all new steps green
  (papers3-charts-draw 14 px once, green twice alone); e2e 3/2770 red on
  the DELETE timeout under load, green alone; the knob lost its WiFi in
  settings-wifi (its weak signal missed the SSID in one scan) and every knob
  step after it was unreachable - the WiFi scripts now rescan up to three
  times; 4v3b-usb-touch failed on the missing port - `check` skips now.
  Rerun `HIL_LANES=knob,tenc,ws4` (new: only the named lanes): all green
  but tenc-deploy («rebooting» not heard once), green alone.

## Phase 6 - Android

### A1 - Main page in the app
**Description:** in place of `ImportScreen`: the same main page; «WiFi»
shows network and signal and «Change the WiFi connection in Android
settings»; MQTT opens the broker part of `SettingsScreen`; Display; test
pattern with all touch points; «Load project from file…» stays.
**Acceptance:**
- [x] fresh install: main page, MQTT red, green after setup
  (2026-11-28: `ui/DeviceSettingsPages.kt` main, MQTT and Display pages,
  `ui/TestPatternPage.kt`, the words in `settings/DeviceStatus.kt` with a
  unit test; ImportScreen and SettingsScreen gone. WiFi shows «WiFi - <ip>»
  and the signal - the SSID only where Android hands it out, which needs
  the location permission, not asked for; the row is not tappable. MQTT
  «Save» connects first and keeps the old broker on failure. Display: «Display
  off after», «Start screen» (new on Android: the panel goes there when it
  goes dark), «Home app»; no keyboard layout, the keyboard is Android's.
  The settings close when the panel goes dark. The red line «Test interface
  on» and the switch gone from the app are done here too (A2's second item).)
**Verification:** `hil/android/settings-main.js` (new, an android step in
test:quick), through `/api/debug` «settings» (the page and its items'
places), `/api/type` and `/api/forget` on the app's test interface.
**Dependencies:** none (after Phase 5 by order). **Files:** `ui/ImportScreen.kt` → `ui/MainPage.kt`, `MainActivity.kt`, `ui/SettingsScreen.kt`. **Scope:** M.

### A2 - Opened from the project, PIN
**Acceptance:**
- [x] action and hold rule as on the boards; PIN with lock
  (2026-11-28: both ids open them; `SetupHold` only where no button or
  swipe carries the action; `settings/PinPad.kt` the boards' rule with a
  unit test, the pad kept while the app runs; «Cancel» back to the project.
  The designer's Android export carries `settingsPin` now, e2e in
  `android-export.spec.ts`.)
- [x] test interface on over adb only; the switch leaves `SettingsScreen`; red line on the main page
  (done with A1)
**Verification:** `hil/android/settings-open.js` (new, an android step in
test:quick; deploys go through `hil/android/bundle-deploy.js`, now shared
with `app-guards.js`)
**Dependencies:** A1, D1-D3. **Files:** `MainActivity.kt`, `ui/SetupHold.kt`, project loader. **Scope:** M.

### Checkpoint 6
- [x] every device has the settings; `npm run test:quick`
  (2026-11-29, without the 4.3B. Found: android settings-open assumed no
  settings open (fixed in the script); knob and LiliGo MQTT red up to a
  minute after a WiFi set through the page - MqttClient's backoff, fixed with
  R1; e2e 1/2770 the known DELETE timeout. Knob deploy/charts/settings-open
  failures followed its MQTT; all green after R1, see H2.)

## Phase 7 - AP removed

### R1 - The AP goes on every board
**Description:** `WiFiSetupServer`'s AP, DNS, captive portal, AP setup
screen, countdown and QR code removed; the web page stays in normal
operation. `hil/factory-flash/run.js` checks for the main page instead
of `<device-id>-setup`; `hil/*/setup-screen.js` and
`hil/papers3/hold-countdown.js` retired or rewritten.
**Acceptance:**
- [x] no firmware contains the AP; no device opens it
  (2026-11-29, firmware 46435b7: WiFiSetupServer gone whole - its STA page
  was reached by nothing; QR code and LV_USE_QRCODE gone; flash 10-16 KB
  smaller. With it MqttClient's backoff no longer grows while WiFi is down:
  checkpoint 6 found knob and LiliGo MQTT red up to a minute after a WiFi
  set through the page. Last German device texts in English.)
- [x] factory flash HIL green
  (on the 4": erased, the main page over `hil-ui`, then `first-setup.js`
  to WiFi, broker and project, all green; `setup-screen.js` retired, the
  hold's countdown check lives on in `hil/waveshare4v3b/hold-countdown.js`,
  green on the 4", `hil/papers3/hold-countdown.js` green)
**Verification:** `hil/factory-flash/run.js`; `npm run test:quick`
**Dependencies:** Checkpoint 6. **Files:** `src/WiFiSetupServer.*`, `src/WiFiSetupServerHTML.h`, three `main.cpp`, HIL. **Scope:** M.

## Phase 8 - Handbook and release

### H1 - Handbook
**Description:** `handbuch/geraete/einrichten.md` rewritten (first setup
on the device, status screen, entries, test pattern, PIN, hold); the
device pages (4.3B, 4", 7", knob, T-Encoder, PaperS3, Android) point to
the status screen; designer pages: «Settings PIN», «Open device
settings», the deploy warning. The test interface: switched on over USB only,
the red line on the main page (wherever the handbook describes switching
it on today). Device labels `<span class="ui fw">`,
designer labels `<span class="ui">`. Through `maettel-humanizer`.
**Acceptance:**
- [x] no AP left in the handbook
  (2026-11-29: einrichten.md rewritten, device pages, erste-schritte,
  android, flashen, verbindungen, deploy, projekte. Left for the user:
  betrieb/fehlersuche.md lines 24-28 still name «WLAN nicht erreichbar» -
  the file holds the user's own unsaved changes.)
- [ ] `e2e/handbook-labels.spec.ts` green
**Verification:** `npm run test:e2e:prod`
**Dependencies:** R1. **Scope:** M.

### H2 - Release
**Acceptance:**
- [ ] `npm run test:all` green
  (2026-11-29, firmware 46435b7, without the 4.3B: 13 FAIL in the run; one
  by one green after it: firmware upload and OTA on knob, 4" and PaperS3
  (they lacked the 4.3B build as the foreign image - built now), the 4"
  camera, energy motion, text field and pinch, e2e timing @alone on the
  production build (3 passed). Still open: waveshare-ws4-HIL - it compares
  against the project installed on the 4", which the factory-flash run of
  R1 erased; a stand-in from templates/vanpi-4.json does not apply its
  values, so the 4" needs the user's project deployed again. ws4 pixel
  clock 8 MHz vs 12: 543 vs 494 KB/s, 1.10x against the 1.1 asked - borderline,
  the clock untouched by this work. The 4.3B's lanes still to run.)
- [ ] one firmware release, Android release, branches merged
  (left to the user: nothing pushed, by the standing rule)
- [ ] #80 and #81 closed with a pointer to the release
**Dependencies:** H1.
