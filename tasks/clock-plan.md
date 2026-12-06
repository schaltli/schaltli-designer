# Implementation plan: the Clock control and `schaltli/clock` (`clock-*`)

Spec: `docs/2026-12-06-clock.md` (approved 2026-12-06). Tasks:
`tasks/clock-todo.md`. Styles drawn in the artifact «Uhrenkabinett»
(https://claude.ai/artifact/2bbTEVL9bDbbBBB3evh8yT), whose SVG is the
drawing reference for every face. Chat German, docs English.

`tasks/plan.md` / `tasks/todo.md` belong to `theme-topic` and are left
alone; this plan follows the `<name>-plan.md` convention.

## Overview

Two things: **a time on every device** (topic `schaltli/clock`, RFC 3339
with offset, every minute plus on request, run on by the device) and **a
Clock control** in ten styles with date and seconds as options, on every
display target: designer, ESP32 firmwares (rgbpanel 4.3B/4"/7", knob,
T-Encoder, PaperS3) and Android.

The order follows risk. First the time itself, end to end, without any
control: parse, run on, ask, answer. Then **one style all the way**:
**Modern**, the plainest dial, needs only the existing *rotate* primitive
driven by the clock instead of a topic, so it proves the new source through
designer, contract, firmware and Android with the fewest parts. Then each
new capability arrives with the style that needs it: *text* with clock
sources and the date names with **VFD**, the project-font text with
**Text**, *flip* with **Flip clock**. After that the remaining six faces
are designer work only. The starter switch and the removal of
`schaltli/state/time` come last, together, so the starter header is never
empty.

## Architecture decisions

1. **One pure time core, written to be ported**, as `lib/instrument.ts`
   and `lib/energy-diagram.ts`: `lib/clock-time.ts` parses the payload,
   holds "no time" vs a time plus a monotonic anchor, and derives what the
   primitives read (hour, minute, second, weekday, day, month, the formatted
   texts) from a project's `dateNames`. Cases in
   `lib/clock-time/vectors.json`; the firmware's `src/project/ClockTime`
   and Android's `ClockTime.kt` run the same vectors.
2. **The clock reuses the instrument's two layers.** Face baking goes
   through `lib/instrument-bake.ts`'s machinery (hash-named face assets,
   RGB565 for boards, PNG for Android); hands are the existing rotate
   primitives (`lib/instrument-needles.ts`, `NeedleRaster`), digits the
   readout's glyph strip (`lib/instrument-readout.ts`, `Readout.cpp`). New
   in the dynamic description is only a **source** per primitive: a topic
   value as today, or a clock field. No second rendering engine.
3. **Contract as a feature: `clock`**, announced in the DDF like
   `instrument-styles` and `guard`. A device without it is refused at
   Deploy, naming the clocks (as Guard). `transition: flip` on the text
   primitive is part of the same feature, so there is one feature to
   check, not two.
4. **The device asks once per connection.** After (re)connecting and
   subscribing to `schaltli/clock`, a device publishes an empty
   `schaltli/clock/get`, beside `DeviceRequests::subscribe()`. Android
   does the same in `MqttRepository`.
5. **Redraw only what moves, when it moves.** A board redraws a clock once
   a second with seconds and once a minute without (the dirty rectangle, as
   the needles' motion does); a flip runs its 8 frames on the card only.
   PaperS3 ignores seconds and flips (spec decision 21).
6. **Style Text is a text object path, not a face.** It renders like a
   live text in the project's fonts; only its value comes from the clock.
   So it needs no baked face and no glyph strip.

## Dependency graph

```
C1 time core ──┬─> C2 firmware time ─┐
               ├─> C3 Android time ──┤
               └─> C4 sources ───────┤
                                     v
C5 Modern in designer ─> C6 contract+export ─┬─> C7 firmware draws Modern
                                              └─> C8 Android draws Modern
                                                        │
C9 VFD + date language (designer) ─> C10 devices draw clock text
C11 Text style (designer + devices)
C12 flip (designer+contract) ─> C13 flip on devices
C14/C15 remaining faces (designer + conformance)
C16 PaperS3 minutes only
C17 starter + remove state/time ─> C18 handbook ─> C19 release
```

C2, C3, C4 are independent once C1 stands; C7 and C8 likewise once C6
stands; C14 and C15 likewise once C10 stands.

## Task list

See `tasks/clock-todo.md`: 19 tasks in five phases, a test gate after
each phase (no halt).

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| A redraw every second costs the rgbpanel boards frame time touch and MQTT need (the 4.3B panic under load) | High | C7 measures redraw time on the 4.3B with seconds on; dirty rectangle only; COM3 logged during HIL runs |
| Flip frames tear or stall on SPI boards (knob, T-Encoder) | Medium | C13 tries the knob first; if 8 frames do not fit, fewer frames on that board, the resting picture must still match |
| Two parsers (C++ and Kotlin) disagree on an edge case | Medium | shared vectors from C1, run in both unit suites |
| Removing `schaltli/state/time` empties users' own headers | Medium | same task as the starter switch (C17); release note and forum post say it (C19) |
| A device's clock jumps when bridge and recorder both write | Low | both are right to a second; a correction backwards is applied as is |

## Open questions

None. Decided 2026-12-06: a correction backwards is applied as is, the
seconds hand may tick back once. Checkpoints are test gates, not halts:
the plan is meant to run as one `/build auto`. The default style of a new
Clock (Modern) is marked in the spec as not asked.
