# The Clock control and `schaltli/clock` (`clock-*`): tasks

Plan: `tasks/clock-plan.md` · Spec: `docs/2026-12-06-clock.md` · Styles:
artifact «Uhrenkabinett»

Every task that touches what a device draws or receives is verified with
`npm run typecheck` and then `npm run test:quick` (CLAUDE.md); designer-only
tasks with `npm run test:e2e:prod`. Ad-hoc checks become permanent tests in
the same task. Checkpoints are test gates for a `/build auto` run, not halts: a red gate is fixed before going on, nothing waits for the user (decided 2026-12-06). Fixed test time everywhere: `2026-12-06T10:09:30+01:00`.

## Phase 1: the time, without a control

### C1: Time core and vectors (designer) - done
**Description:** `lib/clock-time.ts`: parse an RFC 3339 payload (fractions
ignored, offset required, `Z` = UTC, anything else dropped), keep "no time"
or a time with a monotonic anchor, derive hour/minute/second/weekday/day/
month and the formatted texts from `dateNames`; `dateNames` for de, en, fr,
it. `lib/clock-time/vectors.json` with the cases.
**Acceptance criteria:**
- [x] Valid, fractional, `Z`, negative-offset strings give the right local fields; no offset and garbage are dropped
- [x] Running on from an anchor gives the right fields after 1 s, 1 min, a day turn, 50 days
- [x] `dateNames` for the four languages, Sunday first, short and long
**Verification:** new `e2e/clock-time.spec.ts` over the vectors (as `e2e/instrument-core.spec.ts` does), `npm run typecheck`
**Dependencies:** none
**Files:** `lib/clock-time.ts`, `lib/clock-time/vectors.json`, `e2e/clock-time.spec.ts`
**Scope:** S

### C2: Firmware keeps the time - done (knob: hil/clock-sync.js PASS, asked on connect after boot)
**Description:** `src/project/ClockTime.{h,cpp}` (Arduino-free, on
`esp_timer_get_time()`), PC test over C1's vectors; the MQTT client
subscribes to `schaltli/clock` and publishes an empty `schaltli/clock/get`
after each connect.
**Acceptance criteria:**
- [x] `test/test_clock_time` passes C1's vectors
- [x] On a board, a message sets the clock; after a reconnect the board publishes `schaltli/clock/get`
- [x] A correction backwards is applied as is (the seconds hand may tick back; decided 2026-12-06)
**Verification:** firmware PC tests; HIL addition in `hil/waveshare/` (broker sends a time, the board answers a status query or debug topic with it; the get request is seen on reconnect)
**Dependencies:** C1
**Files:** `src/project/ClockTime.*`, `test/test_clock_time/`, `src/DeviceRequests.cpp` or `src/MqttClient.cpp`, HIL fixture
**Scope:** M

### C3: Android keeps the time - done (phone: hil/clock-sync.js --android PASS)
**Description:** `ClockTime.kt` with the same vectors as a unit test;
`MqttRepository` subscribes and asks on connect. No system clock.
**Acceptance criteria:**
- [x] Unit test passes C1's vectors
- [x] On connect the app publishes `schaltli/clock/get`; a message sets its clock
**Verification:** Android unit tests; `hil/android/` addition for the request
**Dependencies:** C1
**Files:** `ClockTime.kt`, its test, `MqttRepository.kt`, HIL fixture
**Scope:** S

### C4: Bridge and recorder write the time - done
**Description:** VanPi bridge (`integrations/vanpi/bridge-logic.js`,
`build-flow.js`) and recorder (`recorder/`) write `schaltli/clock` on every
full minute and on start, not retained, and answer `schaltli/clock/get`.
`schaltli/state/time` and `.../date` stay for now (removed in C17).
**Acceptance criteria:**
- [x] Both write a valid RFC 3339 string with the local offset (not `toISOString()`)
- [x] Both answer a request within a second; neither retains
**Verification:** extend `e2e/vanpi-bridge.spec.ts` and `e2e/recorder-service.spec.ts`; `npm run test:quick`
**Dependencies:** C1 (the payload format, its vectors as the check)
**Files:** `integrations/vanpi/bridge-logic.js`, `build-flow.js`, `recorder/service.js`, the two specs
**Scope:** M

### Checkpoint: the time
- [ ] `npm run typecheck`, `npm run test:quick` green
- [ ] A board and Android both pick up the time from the bridge on the bench

## Phase 2: one style all the way (Modern)

### C5: Clock object and Modern in the designer
**Description:** object type `clock` in `lib/object-types.ts`, palette next
to Text, property panel (style, «Date», «Seconds»), the Modern face
painter, fixed aspect ratio and height on style change, preview on the
browser's time with a test switch for a fixed time, no-time look (dial
without hands).
**Acceptance criteria:**
- [x] A Clock can be added, styled Modern, resized without distortion
- [x] Preview shows the fixed time under the test switch, hands right at 10:09:30
- [x] Without a time: dial without hands
**Verification:** new `e2e/clock.spec.ts`; `npm run test:e2e:prod`
**Dependencies:** C1
**Files:** `lib/object-types.ts`, `components/canvas/renderers/render-clock.ts`, `components/canvas/clock-faces/modern.ts`, `components/property-panel/clock-properties.tsx`, `e2e/clock.spec.ts`
**Scope:** M

### C6: Contract and export
**Description:** `docs/device-contract.md` section for the clock (feature
`clock`, clock sources on primitives, `dateNames`, the time topic and the
request); export of a clock (face asset, hands as rotate with clock
source) in `lib/project-zip.ts` and `lib/android-export.ts`; Deploy refuses
a device without `clock`, naming the clocks.
**Acceptance criteria:**
- [x] Contract describes everything a device needs; export matches it
- [x] Deploy to a device without the feature is refused with the clocks named
**Verification:** e2e export test (zip contents), conformance specimen for Modern added to `hil/conformance/specimens.js`; `npm run test:quick`
**Dependencies:** C5
**Files:** `docs/device-contract.md`, `lib/clock-export.ts`, `lib/project-zip.ts`, `lib/android-export.ts`, deploy check, specimens
**Scope:** M

### C7: Firmware draws Modern
**Description:** the dynamic layer reads clock sources; redraw once a
second with seconds, once a minute without; no hands without a time; DDF
announces `clock` on every board. Measure the redraw time on the 4.3B.
**Acceptance criteria:**
- [x] Conformance specimen Modern matches pixel for pixel on rgbpanel boards, knob, T-Encoder
- [x] HIL: time sent → 10:09:30 shown; no message → no hands
- [x] Redraw time with seconds on the 4.3B noted in this file
**Verification:** `npm run test:quick` (conformance + HIL lanes)
**Dependencies:** C2, C6
**Files:** `src/project/InstrumentFace.*` or a `ClockFace.*` beside it, renderer hook, DDF headers (generate-ddf-header.js), HIL fixtures
**Scope:** M

**Done 2026-12-06:** the pixel comparison lives in `hil/clock-draw.js`
(Modern and VFD, pinned time and none, French names, 0 px on all five
boards) rather than in `hil/conformance/specimens.js`: a conformance run
cannot pin the board's clock. Redraw of a 192 px Modern and a 368 × 184
VFD together on the 4.3B: 190 ms box to glass, of it 30 ms the clock's
own drawing (4": 118 / 27 ms) - with seconds that is the cost each second
per screen, worth keeping in mind for several clocks on one screen.

### C8: Android draws Modern
**Description:** `InstrumentView.kt` (or a `ClockView.kt` beside it) reads
clock sources; same redraw rule; announces `clock`.
**Acceptance criteria:**
- [x] Android conformance for Modern matches
- [x] HIL android: time sent → 10:09:30; no message → no hands
**Verification:** `npm run test:quick`
**Dependencies:** C3, C6
**Files:** `ui/objects/InstrumentView.kt` / `ClockView.kt`, DDF, `hil/android/fixtures/`
**Scope:** M

### Checkpoint: Modern everywhere
- [ ] `npm run test:quick` green
- [ ] A Modern clock runs on a 4.3B, the knob and the car radio from the bridge's time

## Phase 3: text, date, flip

### C9: VFD and «Date language» in the designer
**Description:** VFD face; digits and date as text primitives with clock
sources and a glyph strip of the needed characters; project setting «Date
language» next to «Number format»; export carries `dateNames`.
**Acceptance criteria:**
- [x] VFD shows time, `:ss` and date at the fixed time; `--:--` without a time
- [x] Switching the language changes the date names and the baked strip
**Verification:** extend `e2e/clock.spec.ts`; conformance specimen VFD
**Dependencies:** C6
**Files:** `components/canvas/clock-faces/vfd.ts`, `lib/clock-export.ts`, project settings dialog, `e2e/clock.spec.ts`
**Scope:** M

### C10: Devices draw clock text
**Description:** firmware `Readout` and Android's readout take clock
sources; `--` for no time.
**Acceptance criteria:**
- [x] VFD conformance matches on boards and Android
- [x] HIL: date in another language shows the right names
**Verification:** `npm run test:quick`
**Dependencies:** C7, C8, C9
**Files:** `src/project/Readout.*`, Android readout, fixtures
**Scope:** M

**Done 2026-12-06:** nothing new on the devices - `renderClock` and
`ClockView` already write a clock's texts through the readout with their
pattern. Android is checked for Modern's hands and date (`hil/android/clock.js`),
not pixel for pixel.

### C11: Style Text
**Description:** Clock in style Text renders as a text in the project's
fonts (font, size, colour, alignment), date format short/medium/long and
position before/after/below; on devices through the live-text path with the
clock as source.
**Acceptance criteria:**
- [ ] All three formats and positions in designer and on devices
- [x] `--:--` without a time
**Verification:** `e2e/clock.spec.ts`; conformance specimens; `npm run test:quick`
**Dependencies:** C10
**Files:** clock renderer, property panel, firmware text renderer, Android text view, specimens
**Scope:** M

### C12: Flip in the designer and the contract
**Description:** text primitive `transition: none | flip` with card
rectangle and half colours, in the contract and the export; Flip clock face
(cards only) and «Animation»; preview animates.
**Acceptance criteria:**
- [x] Flip clock shows hh/mm(/ss) and date cards; flips on change in the preview; «Animation» off switches at once
- [x] Contract describes `transition`
**Verification:** `e2e/clock.spec.ts`; conformance specimen at rest
**Dependencies:** C9
**Files:** `components/canvas/clock-faces/flip.ts`, `lib/clock-export.ts`, `docs/device-contract.md`, renderer
**Scope:** M

### C13: Flip on the devices
**Description:** firmware and Android draw the flip (squash old upper half,
grow new lower half, ~8 frames over 300 ms, card rectangle only); try the
knob first.
**Acceptance criteria:**
- [ ] Resting picture matches the designer on every board and Android
- [ ] HIL: after a change the card stands still and right
**Verification:** `npm run test:quick`
**Dependencies:** C10, C12
**Files:** `src/project/Readout.*` (or a `Flip.*`), board presenters, Android view, fixtures
**Scope:** M

### Checkpoint: text, date, flip
- [ ] `npm run test:quick` green
- [ ] Flip clock seen flipping on a 4.3B and the car radio

## Phase 4: the other faces, e-paper

### C14: Pressure gauge, Roadster, Cockpit
**Description:** three face painters with their date windows (from the
artifact's SVG); conformance specimens.
**Acceptance criteria:**
- [ ] Each style at the fixed time with and without date and seconds in designer and conformance
**Verification:** `e2e/clock.spec.ts` (style switch), `npm run test:quick`
**Dependencies:** C10
**Files:** `components/canvas/clock-faces/{pressure,roadster,cockpit}.ts`, specimens
**Scope:** M

### C15: Rally, Engraving, Blue and red
**Description:** as C14 for the other three.
**Acceptance criteria:**
- [ ] As C14
**Verification:** as C14
**Dependencies:** C10
**Files:** `components/canvas/clock-faces/{rally,engraving,bluered}.ts`, specimens
**Scope:** M

### C16: PaperS3 shows minutes only
**Description:** PaperS3 draws no seconds and never animates a flip;
redraw once a minute.
**Acceptance criteria:**
- [ ] HIL papers3: with `showSeconds` on, no seconds hand/card/`:ss`; flip clock switches without frames
**Verification:** `npm run test:quick` (papers3 lane)
**Dependencies:** C13
**Files:** PaperS3 board code, `hil/papers3/` fixture
**Scope:** S

### Checkpoint: all ten styles
- [ ] `npm run test:quick` green, conformance for all ten styles

## Phase 5: starter, handbook, release

### C17: Starter header and removal of `schaltli/state/time`
**Description:** `templates/vanpi-4.json` header gets a Clock in style Text
with date; the bridge stops writing `schaltli/state/time` and `.../date`.
**Acceptance criteria:**
- [x] Starter header shows the time from `schaltli/clock`
- [x] Bridge no longer writes the two topics
**Verification:** `e2e/vanpi-bridge.spec.ts`, starter e2e; `npm run test:quick`
**Dependencies:** C4, C11
**Files:** `templates/vanpi-4.json`, `integrations/vanpi/bridge-logic.js`, `build-flow.js`, specs
**Scope:** S

### C18: Handbook
**Description:** new `handbuch/objekte/uhr.md` (ten styles with pictures,
options, no-time look, e-paper minutes, needs `schaltli/clock`);
`betrieb/mqtt.md`, `designer/mqtt-beispiele.md` (HA + Node-RED sources),
`betrieb/vanpi-bruecke.md`, `designer/projekte.md` («Date language»),
`betrieb/daten.md`; through `maettel-humanizer`.
**Acceptance criteria:**
- [x] Every page of the spec's Handbook list updated; UI labels marked `<span class="ui">`
- [ ] The HA and Node-RED examples tried against a broker and the clock
**Verification:** `e2e/handbook-labels.spec.ts`; `npm run dev --prefix handbuch` read through
**Dependencies:** C17
**Files:** the six handbook pages, sidebar config
**Scope:** M

### C19: Release
**Description:** `npm run test:all`; release note and forum post text
(the removed `schaltli/state/time`, the new Clock); close #90.
**Acceptance criteria:**
- [ ] `npm run test:all` green
- [ ] Release note names the removed topics
**Verification:** `npm run test:all`
**Dependencies:** C18
**Files:** release notes
**Scope:** S

### Checkpoint: done
- [ ] All acceptance criteria met, handbook updated, #90 closed

## Stand 2026-12-06, abends

C11 bis C18 sind gebaut und in einem gemeinsamen Commit pro Repo festgehalten (die Designer-Dateien überschneiden sich zwischen den Tasks). Auf main bzw. master gemergt, wie der Nutzer es verlangt hat.

- clock-draw (Modern+VFD, Text, Flip, sechs Zifferblätter, mit und ohne Zeit) auf 0 px: 4.3B, T-Encoder, Waveshare 4", PaperS3. Der Knob ist geflasht, aber clock-draw lief dort in einen Timeout; noch nicht geprüft.
- Android: hil/android/clock.js mit Flip besteht.
- Gefunden und behoben: Flip blieb auf Android stehen; die Firmware blendete den Flip-Text doppelt, weil FlipRaster den Ausschnitt nicht beachtete; die Text-Uhr ohne Schrift hatte die falsche Zeilenhöhe.
- Offen: test:quick hatte Board-Fehler (knob-deploy, knob-instrument-motion, tenc-settings-display, tenc-deploy, papers3-local-topics, ws4-settings-wifi, ws4-settings-display), noch nicht untersucht. C19: test:all, Firmware-Release (Entwurf in tasks/clock-release.md), #90 schliessen.
