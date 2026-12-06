# Night screen (#91): tasks

From docs/2026-12-06-night-screen.md. Branch `night-screen` in designer,
firmware and android. Gate per task: `npm run typecheck`, then
`npm run test:quick` detached (device lanes, the change is on devices);
firmware `pio test -e native` where a native test exists. One commit per
task, single files staged. HIL only on the boards on the table, no van.

## Phase 1: firmware core

### N1: Settings and the Display page
Firmware: DeviceSettings `idleShowId` (NVS `idleShowId`), `idleBrightness`
(`idleBright`, default 25); DeviceUi Display page rows «Idle after»,
«Then», «Idle brightness», «On wake» with visibility rules and fallbacks
(test/test_device_ui); `/api/device-settings` and the web form
(DeviceSettingsHTML.h) with the same labels.
- [x] Native tests for rows, cycles, visibility, missing screens
- [x] All envs build

### N2: The idle state machine
Firmware: a plain `IdleState` class (awake, night, saver, dark; wake
target; wake mode only from dark; 24 h saver for AMOLED) with a native
test; no board wiring yet.
- [x] Native test covers every transition of the spec's state machine

## Phase 2: boards

### N3: rgbpanel (4", 4.3B, 7")
Wire IdleState into src/boards/rgbpanel/main.cpp: night screen at idle
brightness (full on 4.3B/7"), first touch swallowed then «On wake»,
«Last screen», boot on «On wake» else main row start, wake mode only from
dark; DeviceNameService state `idle`, command `idle` (DeviceCommands).
- [x] HIL hil/night-screen.js on 4.3B and 4": night screen, `idle`, touch,
      fallback, boot

### N4: knob and T-Encoder Pro
Same in src/main.cpp; T-Encoder screen saver «Screen saver» / «touch to
wake», moving every minute; `?set=saver=<s>` to shorten it for the HIL.
- [x] HIL night-screen.js on knob and T-Encoder, saver on the T-Encoder

### N5: PaperS3
Rows «Idle after», «Then», «On wake»; «Display off» leaves the picture;
never `off`.
- [x] HIL night-screen.js on the PaperS3

### Checkpoint: boards
- [x] `npm run test:quick` green on what this touches

## Phase 3: Android, contract, handbook

### N6: Android
ScreenSleep/MainActivity: night screen at idle brightness, state `idle`,
command `idle`, «Last screen», boot on «On wake»; DeviceSettingsPages
rows; DataStore keys.
- [x] hil/android night-screen check passes on the phone

### N7: Contract and handbook
docs/device-contract.md, docs/2026-11-18-device-settings.md;
handbuch geraete/einrichten.md (rows, section «Nachtscreen»), android.md,
knob.md, waveshare-4.md, waveshare-4-3b.md, waveshare-7.md,
lilygo-t-encoder-pro.md, papers3.md, betrieb/mqtt.md; picture of a night
screen from e2e/handbook-screenshots.spec.ts; humanizer pass.
- [x] handbook-labels spec and handbook build pass

### Checkpoint: done
- [x] `npm run test:quick` green, HIL night-screen on all five boards and
      Android, handbook updated; #91 left open for the user to close
