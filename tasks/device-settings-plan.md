# Implementation plan: device settings on the device, status screen, no AP

Spec: `docs/2026-11-18-device-settings.md` (approved 2026-11-27). Issues
#80 (status screen) and #81 (setup without AP). Tasks:
`tasks/device-settings-todo.md`. Test pattern draft:
https://claude.ai/artifact/LRhvs6YszPuedykSWwajzN. Chat German, docs
English.

## Overview

Every device gets a settings screen of its own, drawn by the firmware (on
Android by the app): a main page that is the status screen of #80
(«Schaltli is running», name, IP, firmware, colour frame) with the entries
«WiFi», «MQTT», «Display» and «Test pattern», plus «Restart» and «Close».
It opens by itself with no WiFi or no project, from a project button with
the action «Open device settings», or by the 5 s hold in a project without
that button; a PIN set in the project guards it. When every device has it,
the access point goes on every board in the same release.

Order (decision 10): designer, 4.3B, 4" and 7", knob and T-Encoder Pro,
PaperS3, Android, then the AP goes, then handbook and release. All on a
branch `device-settings` in the designer, firmware and Android repos;
nothing ships until the whole set is there.

## Architecture decisions

1. **One shared core for pages, entries and PIN, pure C++.**
   `src/settings/DeviceUi.{h,cpp}` in the firmware: the page model (which
   page, which entry is focused, what each entry shows for a given
   WiFi/MQTT state), the layout of entries into a rectangle (square and
   round), hit testing, the scan list, the field editing (through
   `src/project/Keyboard.h`), the PIN pad and its lock (three wrong, one
   minute). No Arduino types in it, so it is tested natively
   (`test/test_device_ui`), as `Keyboard.h` is. Boards only draw and feed
   touch, ring and clock.
2. **Drawn without a project.** Today the renderer needs a `ProjectLoader`;
   the settings must work with none. Each board gets a `DeviceUiPainter`
   that draws the core's layout into the board's canvas with Adafruit_GFX
   primitives and a `DdfFontStore` of its own over the compiled-in
   `DDF_ZIP` (the store does not need a project, only its one instance
   lives inside `ColorScreenRenderer` today). rgbpanel draws into
   `ClippedCanvas16` and blits, knob and T-Encoder through
   `CanvasPresenter`, PaperS3 into its canvas with a full refresh per page
   and no motion. Light or dark follows the device theme.
3. **The settings own the screen while open.** A board has one more state
   beside «project» and «popup»: «settings». In it touch, ring and key go
   to the core; MQTT, WiFi supervision and the test interface keep
   running; a project that arrives is installed behind it and shown on
   «Close» (spec edge case).
4. **Network changes without restart.** WiFi and MQTT are saved into
   `NvsConfigStorage` only after the new details connected; on failure the
   old ones are restored and the page says «Could not connect to <name>».
   The knob gets `WiFiSupervisor` (as rgbpanel and PaperS3), so a missing
   WiFi never blocks its boot any more.
5. **The PIN travels in the project export,** as `settingsPin` at the
   root of `project.json`, behind a new DDF feature `device-settings`
   (contract §2.16). The device keeps the PIN of the installed project in
   NVS; a device with no project has none. Template export strips it.
6. **Action id `open-device-settings`,** `goto-setup-mode` mapped on open
   in the designer and understood by firmware and app. A firmware without
   the feature skips the unknown action, as today; Deploy warns.
7. **Taps over USB for HIL.** First-time setup has no WiFi, so HIL cannot
   use `/api/touch`. Each board gets a serial line command `hil-tap x y`
   (and `hil-hold x y ms`, `hil-touch` with up to five points for the test
   pattern), with no password and no test interface needed: whoever is on
   USB can flash the device, or switch the test interface on with a
   password of their own (`hil-on`), anyway (the user, 2026-11-27). Taps
   go through the PIN pad like a finger, so they bypass nothing. HIL scripts drive the settings through it
   and read the screen through the existing screenshot route once WiFi is
   up, or over serial before.
8. **Test interface on over USB only** (spec decision 15): the web
   page's and the app's switch go, the main page shows «Test interface
   on» in red with a tap to switch it off. HTTP use unchanged.
9. **The built-in boxes project goes.** `TestProjectJson.h` stops being
   loaded on boot; its boxes are drawn as part of the test pattern.
   `hil/internal-heap.js` checks for «no project» through `/api/debug`
   instead of a missing screen index.

## Dependency graph

```
D1 action ─┬─> D3 deploy warning + feature ─> D4 gear in starter/templates
D2 PIN ────┘          │
                      v
F1 core (native) ─> F2 USB taps ─> F3 4.3B main page ─┬─> F4 test pattern
                                                       ├─> F5 WiFi page ─> F6 MQTT page ─> F7 Display/Restart/Close
                                                       └────────────────────────────────> F8 open from project (D1,D3) ─> F9 PIN (D2)
F3..F9 ─> F10 4" + 7"
F1 ─> K1 knob main page ─> K2 pages ─> K3 open + PIN      (K* after F9: painter pattern settled)
F1 ─> P1 PaperS3 main page ─> P2 pages ─> P3 open + PIN
A1 Android main page ─> A2 open + PIN
all boards + A2 ─> R1 AP removed ─> H1 handbook ─> H2 release
```

## Phases and checkpoints

- **Phase 1 - Designer (D1-D4).** The action, the PIN, the deploy warning
  and feature, the gear buttons. Checkpoint 1: `npm run test:quick`
  (export changes), gear placement shown to the user.
- **Phase 2 - 4.3B (F1-F9).** The whole spec on one board. F3 is the risk
  task (drawing without a project, fonts outside the renderer) and comes
  right after the core. Checkpoint 2 after F4 (status screen and test
  pattern on the board, user looks at it). Checkpoint 3 after F9: the
  4.3B from an erased chip to WiFi, broker and project with no phone and
  no AP; `npm run test:quick`.
- **Phase 3 - 4" and 7" (F10).** Same code, 480×480 and 800×480 layouts.
- **Phase 4 - knob and T-Encoder Pro (K1-K3).** Round layout, one touch
  point, ring and key for focus, `WiFiSupervisor`. Checkpoint 4.
- **Phase 5 - PaperS3 (P1-P3).** No motion, a full refresh per page, ten
  seconds on the top-left quarter for the hold. Checkpoint 5.
- **Phase 6 - Android (A1-A2).** Main page in place of `ImportScreen`,
  «WiFi» only informs. Checkpoint 6: every device has the settings.
- **Phase 7 - AP removed (R1).** Only now, so no device is ever without
  both.
- **Phase 8 - handbook and release (H1-H2).** `npm run test:all`, one
  firmware release, Android release, #80 and #81 closed.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Drawing without a project: fonts and colours live in the renderer | High | F3 first on the board after the core; a `DdfFontStore` of its own; if the internal heap is short (as `hil/internal-heap.js` watches), load the store lazily and free it on «Close» |
| Saving WiFi without restart: the ESP32 WiFi stack after a failed connect | High | F5 tries connect-then-commit on the bench with a wrong password and a WiFi out of reach; fall back to a restart with the old details if the stack wedges, said on screen |
| The 4.3B gets flaky in long runs (hil/README.md) | Med | status screen HIL short and self-contained; COM3 logged (memory «4.3B-Panic unter Last») |
| Knob keyboard over the ring is slow to use | Low | accepted (decision 13); one entry per ring step, the key confirms |
| PaperS3 refresh makes typing a password slow | Low | accepted (decision 13); partial refresh only for the field line |
| Removing the fixture breaks HIL that relies on it | Med | F3 adapts `internal-heap.js`; R1 adapts `factory-flash/run.js` |
| The GT911 reports five points, the firmware reads two | Low | F4 reads all for the pattern only; pinch stays on two |

## Open questions

- None blocking. Protecting Deploy and the designer against whoever is on
  the van's WiFi stays its own piece of work (spec, open questions).
- #81 part 3 (finding the broker) is not in this plan; it fills the MQTT
  page later.
