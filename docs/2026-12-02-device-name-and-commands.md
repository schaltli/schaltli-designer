# Device name and device commands

Spec for schaltli-designer#87 (device name, hostname, status in `hello`) and
#88 (display and restart over MQTT), asked for in schaltli/community#2 by a
forum user. Written 2026-12-02, decisions with the user the same day.

Two modules, built in this order:

| Module | What | Depends on |
|---|---|---|
| `device-name` (#87) | the name on the device and in the designer, DHCP hostname, `hello.name`, `hello.project`, `name/set` | - |
| `device-commands` (#88) | `schaltli/cmnd/device/<name>` and `.../all`, the display's state, dimming | `device-name` |

Repos: schaltli-designer, schaltli-firmware (every board: the knob and the
T-Encoder Pro in `src/main.cpp`; the 4", 4.3B and 7" in
`src/boards/rgbpanel/main.cpp`; the PaperS3 in `src/boards/papers3/main.cpp`),
schaltli-android.

## Objective

A person with several Schaltli displays wants to tell them apart on the
network and drive them from Home Assistant or Node-RED: switch them all dark
at night, dim one, restart one that misbehaves, see which project runs where.
When a display breaks, the new one gets the old one's name and every
automation keeps working.

Schaltli speaks one protocol, MQTT. There is no status web page on the
device: other transports (CAN, say) would come later through a bridge, not as
a second interface in every device. The test interface stays HTTP, for HIL
only.

## Part 1: `device-name` (#87)

### Decisions

1. **The name belongs to the device, not to the project.** One project runs
   on several devices (kitchen and bathroom). Stored in NVS on a board
   (`DeviceSettings`, key `devname`), in the app's preferences on Android.
2. **Rules:** `^[a-z0-9]([a-z0-9-]{0,29}[a-z0-9])?$` (1 to 31 characters,
   lower case letters, digits and `-`, no `-` at either end), and not `all`.
   Anything else is refused with the reason, never rewritten silently
   (no lower-casing, no transliteration of «Küche»). One implementation per
   language, each unit-tested against the same table of cases:
   `src/settings/DeviceName.{h,cpp}` (native test `test/test_device_name`),
   Kotlin `settings/DeviceName.kt`, TypeScript `lib/device-name.ts`.
3. **Default: `schaltli-` and the MAC hex of the client id** (what follows
   its last `-`), e.g. `schaltli-e4b0c2a8f1d0`; the app's own client id
   `android-1a2b3c4d`. Unique without input, no table of short codes.
   Storing nothing means the default; storing the default itself stores
   nothing.
   *Changed 2026-12-02 during the build (the user):* the whole client id in
   lower case was the default and 63 the limit, but ESP-IDF cuts a DHCP
   hostname at 31 characters (`ESP_NETIF_HOSTNAME_MAX_SIZE` 32) - the bench's
   4.3B announced `waveshare-touch-lcd-4v3b-d0f74a`. The name is the hostname
   and the address at once, so it is never longer than 31.
4. **The MQTT client id does not change.** `schaltli/<clientId>/...`
   (`hello`, `status`, `deploy`, `ddf`, `recovery`, `firmware`, ...) stays
   bound to the hardware; only the designer reads those and it finds devices
   by `hello`. The name only labels, sets the hostname and addresses the
   commands of part 2.
5. **Set on the device:** the main page of the device settings shows the
   name where it shows the client id today. Tapping it (the ring: focusing
   and confirming it) opens the keyboard page titled «Device name», the
   current name in the line. OK with a valid name saves; an invalid one
   keeps the keyboard open and shows the reason in the message line
   («Only a-z, 0-9 and -», «At most 31 characters», «Not at the start or
   end: -», «"all" is reserved»). An empty line saves the default.
   Guarded by the settings PIN like everything in the settings.
6. **Set from the designer:** in the deploy dialog, on the selected device,
   a «Rename» button next to its name when the device is online and its DDF
   declares `device-name`. It opens an inline field with the current name.
   The designer checks the rules and that **no other device that is online**
   carries the name (a device without `hello.name` counts with its default).
   The name of an **offline** device may be taken: that is how a display is
   replaced, there is no replace wizard. Before sending it says that the
   device's commands move from `schaltli/cmnd/device/<old>` to `<new>`.
7. **`schaltli/<clientId>/name/set`**, not retained, payload
   `{"requestId": "...", "name": "..."}` (empty name: back to the default).
   The device checks the rules, stores, applies (decision 8) and answers on
   `schaltli/<clientId>/name/result`, not retained:
   `{"requestId", "ok": true, "name"}` or `{"requestId", "ok": false, "error"}`
   with the same reason texts as decision 5. Then it republishes `hello`.
   The designer waits 10 s for the result; without one it says the device
   did not answer. The settings PIN does not guard this: whoever may write
   to the broker can deploy a project without a PIN anyway. The handbook says so.
8. **Applying a name, without a restart:** `WiFi.setHostname(name)` before
   every `WiFi.begin()`; a changed name disconnects and reconnects WiFi (as
   saving the WiFi page already does) so DHCP carries the new hostname, and
   MQTT reconnects with it. Android cannot set its hostname; there the name
   is a label and an address only.
9. **`hello` gains `name`** (always, the default included) **and
   `project`**: `{"name": <project.json name>, "exportedAt": <project.json
   exportedAt>}` of the installed project, left out without one. Both are
   read from the installed `project.json` (both fields exist there already,
   `lib/project-zip.ts`). A deploy ends in a restart, so the next `hello`
   carries the new project; Android republishes `hello` after it installed
   one.
10. **Android's `name` changes meaning.** Until now the app put the phone's
    model («HUAWEI P20 Pro») in `name`. From now `name` is the device name
    on every device and the model goes in a new field `model`. The designer
    shows `name`, and for a device that sends `model`, the model small after
    it. An older app still sending its model in `name` is shown as it is;
    it does not declare `device-name`, so it offers no rename.
11. **Duplicates on the device:** every device subscribes to
    `schaltli/+/hello` and `schaltli/+/status` and keeps, per other client
    id, its name and whether it is online (only those two, not the hello).
    When another device that is online carries the same name, the name on
    the main page is drawn in the alarm tone with «Another device is named
    the same». The device also **refuses** to save such a name, typed on it
    or sent by `name/set`, with the reason «Another device is named the
    same» - the same rule as the designer's. The alarm tone stays for a
    duplicate that arises later (a switched-off device with the name comes
    back).
    **A device never renames itself**, not at boot either: no suffix, no
    fallback to another name. The name is an address; one that changes by
    itself breaks automations without anyone seeing why, and would flip
    back on a later boot. Nothing is changed, so nothing has to be undone:
    when the other device is gone or renamed, the warning goes away (on
    its `status` going offline, or its new `hello`), at once or at the
    next boot. A retained `hello` of a device that is offline is no
    duplicate - that is the replacement case.
    DHCP does not help here: a board sends its name as option 12 and is
    told nothing back. A router that already has the name for another
    lease (dnsmasq, for one) keeps the first and gives the second an
    address without a DNS name, silently; there is no «DHCP name» the
    device could learn and take instead.
12. **DDF feature `device-name`** in `supportedFeatures`: the device has the
    name in its settings, sends `hello.name`, sets its hostname (boards) and
    answers `name/set`. The designer offers «Rename» only for it.
13. **No PIN, no name in the project, no migration**: an existing device
    simply announces its default name after the update.

### Contract changes (`docs/device-contract.md`)

- §1: feature `device-name`.
- §4, device topics: `hello.name`, `hello.project`, `hello.model`
  (Android), `name/set` and `name/result`; the client id vs. the name.

## Part 2: `device-commands` (#88)

### Decisions

1. **Addressed by the device name**, so a replacement device with the same
   name takes over every automation.
2. **Topics:**
   - `schaltli/cmnd/device/<name>`, not retained: `restart`, `display-on`,
     `display-off`, `dim <0-100>`.
   - `schaltli/cmnd/device/all`, not retained: the same for every device,
     except `restart`, which is ignored there (logged).
   - `schaltli/state/device/<name>/display`, **retained, published by the
     device**: `on`, `off` or `dim <n>` (lit at n percent, n < 100).
3. **Contract exception:** under `schaltli/state/...` otherwise only the
   integration publishes. Here a device publishes its own state; §4 says so,
   next to the reserved names.
4. **Payloads** are plain text, lower case, surrounding whitespace trimmed.
   `dim` takes an integer 0 to 100. Anything else is logged and ignored.
5. **`display-off`** is what the timeout does (`blankDisplay("command")`):
   backlight off, guards lock, settings close, back to the start screen; a
   touch wakes it and is swallowed as always. **`display-on`** wakes as a
   touch does and restarts the timeout; the configured timeout then applies
   as usual.
6. **`dim n`** sets the brightness for as long as the device runs: a wake
   (touch or `display-on`) comes back at n percent; a restart comes back at
   100. Not stored, no new setting. `dim 0` is `display-off` and leaves the
   level as it was (a following `display-on` lights at the last n, never
   at 0); `dim n` while dark stores n and stays dark. `dim 100` is full,
   state `on`.
7. **Who can dim (DDF feature `dimming`):** the 4" (PWM through the
   CH32V003), the knob (LCD_BL on GPIO 47 through LEDC), the T-Encoder Pro
   (the AMOLED's brightness register), Android (the window's brightness).
   The 4.3B and the 7" cannot (the backlight is a CH422G line): `dim n > 0`
   lights at full and reports `on`, `dim 0` is off. Every device that has
   `device-commands` does on and off.
8. **The PaperS3** keeps its picture without power and has no light: it
   takes `restart`, ignores the display commands (logged) and publishes no
   display state. Its DDF declares `device-commands`, not `dimming`.
9. **The state is published on every change, whatever caused it**
   (timeout, touch, command, settings), and on every MQTT connect.
10. **`restart`** restarts after the state of the publish queue is flushed
    (the existing `restartAtMs`, ~500 ms); Android restarts the app
    (`AppRestart.kt`).
11. **Retained commands are cleared, not obeyed.** PubSubClient 2.8 does not
    tell a callback whether a message was retained, so on every connect,
    *before* subscribing, a board publishes an empty retained message to
    `schaltli/cmnd/device/<name>`, `schaltli/cmnd/device/all` and
    `schaltli/<clientId>/name/set` - as it clears `deploy`. An empty payload
    is ignored. A retained `restart` thus cannot loop the board. Android
    reads the retain flag and ignores retained commands instead.
12. **On a rename** the device unsubscribes the old command topic,
    subscribes the new one, empties its old retained state topic and
    publishes the state under the new name.
13. **The settings PIN does not guard commands** (decision 7 of part 1).
14. **Later, its own issue:** Home Assistant discovery for these topics.
15. **DDF feature `device-commands`.**

### Contract changes

- §1: features `device-commands` and `dimming`.
- §4: the command and state topics, the `all` rule, the exception under
  `state`, the clearing on connect.

## Code structure

Shared rather than written three times (the knob's `main.cpp` adopts the
shared pieces too, not a fourth copy):

- `src/settings/DeviceName.{h,cpp}`: rules, default, reason texts. Pure C++.
- `src/DeviceCommands.{h,cpp}`: parses a command payload into
  `{Restart|DisplayOn|DisplayOff|Dim n|Unknown}`, pure, native-tested
  (`test/test_device_commands`); the boards act on it.
- `src/DeviceProtocol.h`: `hello` with `name` and `project`, `name/result`,
  the display state, the clearing of retained triggers, topic builders.
  `src/main.cpp` moves its own `publishHello()` onto it.
- `src/settings/DeviceUi`: the name on the main page as an entry
  (`Action::EditName`), the keyboard page «Device name», the duplicate tone.
- `src/DeviceSettings`: `deviceName()`, `setDeviceName()`.
- A `PeerNames` table (client id -> name, online) fed by the hello and status
  subscriptions, used by the main page.
- Per board: a brightness function (`setBrightness(percent)`) beside the
  existing lit/dark one.
- Android: `settings/DeviceName.kt`, the field in `SettingsUi.kt`,
  `MqttRepository` (hello, `name/set`, commands, state, peers),
  `ScreenSleep` (off, on, brightness).
- Designer: `lib/device-name.ts`, the deploy dialog (name, model, project,
  «Rename»), `docs/device-contract.md`.

## Commands

```
Designer typecheck:   npm run typecheck
Designer e2e (one):   npx playwright test e2e/<spec> (never beside test:quick)
Firmware build:       pio run -e <env>   (in schaltli-firmware)
Firmware native:      pio test -e native
DDF headers:          node scripts/generate-ddf-header.js <dir>  (4", 4.3B, PaperS3 by hand)
Android unit tests:   gradlew testDebugUnitTest  (in schaltli-android)
Quick run:            npm run test:quick
Full run:             npm run test:all   (started detached, see hil/README.md)
Handbook:             npm run dev --prefix handbuch
```

## Testing

- **Unit:** the name rules and default in all three languages from one table
  of cases; the command parser (native); `DeviceUi` main page with a name, a
  duplicate, the name keyboard page (`test/test_device_ui`).
- **e2e** (`e2e/device-name.spec.ts`), with a simulated device on the test
  broker: the deploy dialog shows `name`, the model and the project; «Rename»
  sends `name/set`, shows the result and the error; refuses an invalid name
  and the name of an online device; accepts the name of an offline one; no
  «Rename» without `device-name`.
- **HIL**, per board in its lane of `test:quick` (4", 4.3B, PaperS3, knob,
  T-Encoder Pro, Android):
  - `device-name.js`: default name in `hello`; `name/set` with a valid name
    -> `name/result` ok, `hello.name`; the hostname: **hard** check of what
    the board set (`WiFi.getHostname()`, reported by the test interface),
    **soft** check of `nslookup <ip>` at the router (the bench's Fritzbox
    registers DHCP names, e.g. `esp32s3-F75EA4.fritz.box`, but may keep a
    name it learnt by MAC): the new name logs ok, the old one a visible
    warning, never a failure; invalid -> the reason; the settings page shows it;
    typing it on the device's keyboard; a duplicate peer -> alarm tone;
    `hello.project` after a deploy.
  - `device-commands.js`: `display-off`/`display-on`/`dim` with the retained
    state; timeout and touch publish state too; `all` reaches the device;
    `restart` (new uptime); a retained `restart` on the broker does not loop
    (the board comes up, clears it, stays up); after a rename the old topic
    is dead and the new one works.
- **The 7"** has no bench unit and no lane: it gets `device-name` and
  `device-commands` (no `dimming`) in its DDF, checked by its build and the
  native tests only; the shared code is proven on the 4.3B and the 4". The
  final report says plainly that the 7" was not tested on hardware.
- Before done: `npm run typecheck`, `npm run test:quick`, then `npm run
  test:all` (firmware and app changed).

## Handbook

- Device settings page (`handbuch/geraete/einrichten.md` or where the
  settings are described): the name, its rules, the duplicate warning.
- `handbuch/designer/deploy.md`: «Rename», the model, the project line.
- `handbuch/betrieb/mqtt.md`: the command and state topics, a night-mode
  example, which devices dim, that the PIN does not guard them, that a
  rename moves the topics, and replacing a device (give the new one the
  old name).
- Device pages: dims or not.
- Once by hand during the build: whether the Fritzbox takes a changed name;
  what it does goes into the handbook (e.g. «delete the old entry in the
  Fritzbox's device list»).

## Boundaries

How the autonomous build runs (the user, 2026-12-02): branch `device-name`
in all three repos, a commit per step, **no push, no merge to main, no
release** (firmware or app). The bench devices may be flashed freely (4",
4.3B, PaperS3, knob, T-Encoder Pro, the Android tablet); **the van's devices
are not touched**. A push notification on a halt and at the end, the state
written to `tasks/todo.md` first. It ends with a summary and the result of
`test:all`; merge, push and release are the user's. It halts and asks when a
decision of this spec does not work out (e.g. the knob's backlight cannot
be dimmed through LEDC without flicker).

- **Always:** one implementation per concern shared across boards; every
  verification becomes a permanent test (CLAUDE.md); handbook in the same
  piece of work; commits per step with the attribution line; stage single
  files only.
- **Ask first:** pushing; releasing firmware or the app; anything touching
  the van's devices; changing a decision of this spec.
- **Never:** change the MQTT client id or the protocol topics; obey a
  retained command; let the designer special-case a device id (device
  knowledge only from the DDF).

## Success criteria

1. Every board and the app announce `name` (default or set) and `project`;
   the designer lists them by name.
2. A name set on the device or from the designer is refused with its reason
   when invalid, applied without a restart when valid, and the board's DHCP
   hostname follows it.
3. The designer refuses the name of an online device and accepts that of an
   offline one; a device shows a duplicate in the alarm tone.
4. `schaltli/cmnd/device/<name>` and `.../all` switch, dim and restart as
   decided; the display state is retained and true after every cause.
5. A retained command never runs.
6. Unit, e2e and HIL tests as listed pass in `test:quick` and `test:all`;
   the handbook and the contract say all of it.

## Open questions

None at writing; the grilling may add some.
