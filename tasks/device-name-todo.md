# Device name and device commands: tasks

Spec: `docs/2026-12-02-device-name-and-commands.md` · Issues #87, #88 ·
Branch `device-name` in schaltli-designer, schaltli-firmware,
schaltli-android. No push, no merge, no release; bench devices only.

Order: contract → firmware (name, then commands) → Android → designer →
HIL → handbook → `npm run typecheck`, `npm run test:quick`, `npm run test:all`.

## Contract
- [x] K1 `docs/device-contract.md` §1 features `device-name`, `device-commands`, `dimming`; §4 `hello.name/project/model`, `name/set`, `name/result`, command and state topics, `all`, the exception under `state`, clearing on connect.

## Firmware - name (#87)
- [x] F1 `src/settings/DeviceName.{h,cpp}`: rules, reasons, default from the client id; `test/test_device_name` (+ native env filter).
- [x] F2 `DeviceSettings::deviceName/setDeviceName` (NVS `devname`); project name/exportedAt from the loaded project.json; `DeviceProtocol`: hello `name`+`project`, `name/result`, clearing retained triggers; knob `main.cpp` onto DeviceProtocol's hello.
- [x] F3 Hostname: `WiFi.setHostname` before every `WiFi.begin` (WiFiSupervisor); a changed name reconnects WiFi; test interface reports the hostname.
- [x] F4 `PeerNames` (hello+status of others), `name/set` handling in the three mains, refusal of an online duplicate.
- [x] F5 `DeviceUi`: the name as an entry, keyboard page «Device name», reasons, duplicate tone; wired in the three mains; `test/test_device_ui` extended.
- [x] F6 DDF feature `device-name` on every board; headers regenerated.

## Firmware - commands (#88)
- [x] C1 `src/DeviceCommands.{h,cpp}` parser; `test/test_device_commands`.
- [x] C2 Brightness per board: 4" (CH32V003 PWM), knob (LEDC on GPIO 47), T-Encoder Pro (AMOLED 0x51); none on 4.3B/7"/PaperS3.
- [x] C3 Commands, state publishing on every change and connect, rename re-subscribe, `all` without restart, PaperS3 restart only; DDF features `device-commands` (+`dimming`); headers.

## Android
- [x] A1 `DeviceName.kt` + unit test; field in the settings; hello `name`, `model`, `project`; `name/set`/`name/result`; peers and duplicate refusal/tone.
- [x] A2 Commands (retained ignored), `ScreenSleep` off/on/brightness, state; DDF features.

## Designer
- [x] D1 `lib/device-name.ts`; deploy dialog: name, model, project line, «Rename» (feature-gated, online-duplicate refusal, offline allowed, topic note, 10 s result); `e2e/device-name.spec.ts`.

State 2026-12-02: firmware 051e991, app 046d265, designer b1387325 - all six firmware envs build, native and app unit tests pass, e2e/device-name.spec.ts passes. Not yet on hardware.

HALT 2026-12-02: ESP-IDF cuts the DHCP hostname at 31 characters (ESP_NETIF_HOSTNAME_MAX_SIZE 32). Bench boards flashed with 051e991+hil-diag hostname: 4.3B reports `waveshare-touch-lcd-4v3b-d0f74a`, knob `waveshare-knob-1v8-c00f1e13cfd0`, 4" `waveshare-touch-lcd-4-a45ef775d`, PaperS3 `m5stack-papers3-1c051613cfd0` (fits). The default (client id, 37 chars) and the 63-char rule do not fit; asked the user.

Resolved: the user chose at most 31 characters everywhere, default `schaltli-<mac hex>` (the app keeps `android-xxxxxxxx`). Spec decision 3 and the contract changed; firmware, app, designer and their tables follow.

HIL on the bench 2026-12-02: device-name.js and device-commands.js pass on the 4.3B, 4", PaperS3 and knob, hil/android/device-name.js on the P20. The LiliGo was not reachable (not flashed, its lane skips). The Fritzbox took every new name. Dimming checked by state and window brightness, not by eye.

## HIL
- [x] H1 `hil/device-name.js` (hard hostname, soft nslookup), lanes.
- [x] H2 `hil/device-commands.js` (states, all, restart, retained restart, rename moves topics), lanes; Android equivalents.

## Handbook
- [x] B1 device settings page, `designer/deploy.md`, `betrieb/mqtt.md`, device pages (dims or not), Fritzbox note; humanizer.

## Runs
- [x] R1 `npm run typecheck`, `npm run test:quick`. (2026-12-02: the
  commands to all broke parallel lanes - moved after the lanes; the 4.3B's
  status screen check found the name by its action; the DDFs regenerated.
  bausteine.spec.ts flaky on main too.)
- [x] R2 `npm run test:all`; summary (7" not tested on hardware).
  (2026-12-03, 67 min, 12 FAIL, each explained: firmware-designer on four
  boards looked for the row by the client id - by the name now, green on
  the knob; knob device-commands: the old name's state lost with the link
  the new hostname takes down - emptied again on the next connect
  (firmware 57be865), green on the knob; pinch on 4.3B and 4" green alone,
  also after restart-counts (flaky in the 2026-11-29 run too); ws4-HIL no
  recovery copy since the factory flash of 2026-11-29 (known); 4.3B-HIL no
  recovery copy at the time - the name and command tests and restart-counts
  shown to keep it, 2/2 green alone after a deploy; ws4 bandwidth
  ECONNRESET, green alone; e2e bausteine and tree-carry green alone; e2e
  timing red on main too (3 runs). LiliGo unreachable, skipped.)
