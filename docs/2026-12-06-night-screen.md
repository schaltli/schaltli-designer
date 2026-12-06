# Night screen

Spec drafted 2026-12-06 from a conversation with the user, going through
issue #91 («Wählbarer Nachtscreen statt Display aus»).
**Status: approved by the user, 2026-12-06.**

## Objective

A device left alone today goes dark after «Display off after»: on its way
there it switches to the «Start screen», if one is set, and wakes on it.
Nothing can stay lit. The forum asked for a clock on the dark display
(https://forum.pekaway.de/t/schaltli-fur-4-waveshare-display/2781/63), and
others want the alarm's state, the weather or a wake-up light in the night.

This lets a device, after its idle time, **show a screen of the project
instead of going dark**, at a brightness of its own, and decide separately
**which screen it wakes to**. Everyone builds their night screen in the
designer, for instance a hidden screen with a Clock (#90).

## Decisions

All by the user, 2026-12-06.

### The settings

1. **Idle, then.** «Display off after» becomes «Idle after»: how long the
   device stays untouched (15 s, 30 s, 1 min, 5 min, 15 min, 1 h, «Never»,
   as today). Beside it «Then»: «Display off» (as today) or one of the
   project's screens, shown lit. With «Never» the device never idles, and
   «Then» and «Idle brightness» are not shown.
2. **On wake.** «Start screen» becomes «On wake»: «Last screen» (the screen
   shown before the device went idle) or one of the project's screens.
   Today a device stays on the screen it switched to when going dark; with
   «Last screen» it goes back to where it was.
3. **No start screen on the device any more.** At boot a device shows the
   screen of «On wake» if one is chosen, else the first screen of the main
   row, as the designer arranges it (ScreenGraphProject.h `startIndex`).
   The same on every device: until now the 4", 4.3B and 7" ignored the
   start screen at boot, although the handbook said otherwise.
4. **Idle brightness.** On devices that dim (knob, T-Encoder Pro, 4",
   Android) a row «Idle brightness», 10 %, 25 %, 50 %, 100 %, default
   25 %, shown only when «Then» is a screen. Waking returns to the normal
   brightness. The 4.3B and 7" know only on and off: their night screen is
   at full brightness, which the handbook says; no row there.
5. **Labels** fit the round knob (about 16 characters): «Idle after»,
   «Then», «Idle brightness», «On wake», values «Display off», «Last
   screen» and the screens' names. The same in the Android app and the
   device's web form. The rows after them stay: «Keyboard», «Wake mode»,
   «Test wake-up» (and «Home app» on Android).

### On the night screen

6. **It stays lit until touched.** That is its purpose. An MQTT
   `display-off` still makes it dark.
7. **The first touch only wakes.** It is swallowed, as waking from dark is
   today: the device shows the screen of «On wake» at the normal
   brightness. A half-asleep hand must not switch a light or the heater.
   Whoever wants to operate the night screen chooses it for «On wake» as
   well. On the knob the touch still starts the 5 s hold into the
   settings. Values arriving over MQTT do not wake, as today.
8. **AMOLED protects itself.** The device decides, not the project. On an
   AMOLED (today the T-Encoder Pro), after 24 hours untouched with the
   panel lit, at «Then: a screen» as at «Never», the screen goes black and
   shows, small and dim, «Screen saver» over «touch to wake» (two lines:
   the board's built-in font has no middle dot), moved to another
   place every minute. A touch wakes as anywhere else. The display state
   stays `on`.
9. **«Wake mode» only where the light was off.** Waking from the night
   screen or from the screen saver just changes the screen and the
   brightness: the panel was never dark, so no wake mode applies, not
   even «System restart». After «Then: Display off» or `display-off` it
   applies as today.

### MQTT

10. **State `idle`.** `schaltli/state/device/<name>/display` says `idle`
    while the night screen is shown, whatever its brightness, besides
    `on`, `off`, `dim n`. Who expects `off` for a sleeping display sees no
    false value.
11. **Command `idle`.** `schaltli/cmnd/device/<name>` (and `/all`) `idle`
    does at once what the idle time does: «Then», the night screen or
    dark. An automation can put every display on its night screen at
    22:00. `display-on` wakes as a touch does; `dim n` on the night screen
    holds until the device wakes.

### Edges

12. **PaperS3 too.** It gets «Idle after», «Then» and «On wake», no «Idle
    brightness», no screen saver. «Display off» there means the picture
    stays as it is. It never reports `off`.
13. **A missing screen falls back.** Stored is the screen's id, not its
    index. A «Then» screen the project no longer has means «Display off»;
    an «On wake» screen it no longer has means «Last screen». The settings
    show the fallback; the id stays stored, so a screen that comes back
    with the next deploy counts again. Never a black picture or an error.
14. **No migration.** The start screen already lives in NVS key
    `idleScrId` (Android: DataStore `startScreenId`); it becomes «On
    wake» unchanged, so whoever set it wakes as before. New keys for
    «Then» and «Idle brightness».
15. **Nothing new in the designer.** The choice belongs to the device: a
    project runs on several devices, and only one stands in the bedroom
    (memory «Designer kennt keine Geräte»). A screen meant for the night
    is best hidden («Hide screen», or «Hidden» in «Manage Screens»): it
    is then skipped by swiping, «Next screen» and the navigator, and
    reached only from a «Go to screen» button, if at all.

## Data model

Device settings (NVS namespace `device`, src/DeviceSettings.*):

| Key | Meaning | Values |
|---|---|---|
| `dispOffS` (existing) | «Idle after» | seconds, 0 = Never |
| `idleScrId` (existing) | «On wake» | screen id, absent = «Last screen» |
| `idleShowId` (new) | «Then» | screen id, absent = «Display off» |
| `idleBright` (new) | «Idle brightness» | 10, 25, 50, 100; absent = 25 |

`/api/device-settings` gains `idleShowId` and `idleBrightness` beside
`idleScreenId`. Android keeps the same three in its DataStore
(BrokerConfigStore.kt).

The device's state machine: **awake** → (idle time, or `idle`) →
**night** (a screen lit at the idle brightness) or **dark** (as today).
**night** → (24 h untouched, AMOLED only) → **saver**. Any of night,
saver, dark → (touch or `display-on`) → **awake** on the «On wake»
screen. `display-off` → **dark** from any state.

## Out of scope

- A setting in the designer or the project for the night screen.
- A second timeout from the night screen to dark (an automation sends
  `display-off`).
- Scheduled night screens on the device (an automation sends `idle`).
- A state value for the screen saver.

## Testing

- **Unit, firmware:** test/test_device_ui: the Display page's rows and
  their visibility («Never» hides «Then» and «Idle brightness»; «Idle
  brightness» only with a screen and on a dimming device), the cycle of
  «Then» and «On wake», the fallbacks for a missing screen. The state
  machine as a plain class with its own native test (idle, night, saver,
  dark, wake target, wake mode only from dark).
- **HIL, every board on the table:** extend
  hil/waveshare4v3b/settings-display.js into a script for every board
  (hil/night-screen.js): set «Then» to a screen and
  a short idle time over `/api/device-settings`, wait, snapshot shows that
  screen and the state topic says `idle`; touch, snapshot shows the «On
  wake» screen and `on`; `idle` command; a missing screen falls back;
  boot shows «On wake». The saver with a shortened time behind a debug
  switch (`?set=saver=<s>`), T-Encoder only.
- **Android:** the same through hil/android, with the app's test
  interface.
- **e2e:** handbook-labels for the new labels marked `ui fw` is not
  checked; the handbook picture of a night screen (a hidden screen with a
  Clock) comes from e2e/handbook-screenshots.spec.ts.

## Handbook

- geraete/einrichten.md, «Display»: the four rows, the night screen, the
  screen saver, wake mode only from dark.
- A section «Nachtscreen» (in geraete/einrichten.md or its own page):
  build a hidden screen with a Clock, choose it at «Then», picture.
- geraete/android.md, knob.md, waveshare-4.md, waveshare-4-3b.md,
  waveshare-7.md, lilygo-t-encoder-pro.md (screen saver instead of the
  «Never» warning alone), papers3.md: the renamed rows.
- betrieb/mqtt.md: `idle` as state and command.
- docs/device-contract.md (display commands and state, Android
  `displayOffSeconds`) and docs/2026-11-18-device-settings.md: the new
  rows and behaviour.
