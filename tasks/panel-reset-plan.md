# Panel reset on the 4.3B and the 7" (#94)

Spec: GitHub issue #94 («4.3B: reset the panel via LCD_RST on boot and on
wake»), follow-up to #86. Code in schaltli-firmware.

## What the datasheet says (ST7262E43 V0.1, 2019/05)

- GRB (global reset, the panel's LCD_RST): low pulse tRSTW min 10 µs,
  typ 50 µs (9.3.1, p. 78). GRB low resets every register to its default.
- Power on (11.1, p. 79): power → GRB high (T0 ≥ 0 ms) → DISP high
  (T1 ≥ 10 ms after GRB high) → display signal → backlight (T2 ≥ 250 ms).
- Power off (11.2): backlight off → DISP low (≥ 5 ms) → 100 ms discharge.
- The chip has a BIST (pin BIST_EN). Its colour cycle is what #86 shows.

On the 4.3B EXIO2 is DISP and backlight at once (main.cpp panelGoDark), so
T2 cannot be kept; T1 can, and today it is not: `Ch422g::begin()` raises
LCD_RST and DISP in the same write, and nothing ever pulses LCD_RST.

## Sequence

`resetPanel()`: DISP/backlight low, LCD_RST low, 1 ms, LCD_RST high, 20 ms
(T1 with margin). Then the caller restarts the RGB output
(`esp_lcd_rgb_panel_restart`) and lights the panel (DISP high).

- **Boot:** right after the expander comes up (it raises everything), once.
- **Wake:** in every «Wake mode» that switched DISP off (Normal, Panel
  restart), before the backlight comes back. «Keep backlight» never drops
  DISP and is left alone; «System restart» gets it through the boot.

## Tasks

### T1 Firmware: LCD_RST pulse on boot and wake
- `PanelExpander::resetPanel()` (default: false, no line), `Ch422g` does
  the sequence above; the 4" (CH32V003) is unchanged.
- `main.cpp`: boot and `panelLitAgain` call it, then `panel.restartOutput()`;
  counted, and `/api/debug` says «panel reset N, last ok|FAILED» (or «no
  panel reset line»).
- `waveshare4v3b/BoardProfile.h`: the wrong «no panel reset line» comment
  replaced by the datasheet's sequence; `waveshare7/BoardProfile.h` notes
  that the 7" inherits it (same CH422G map per Waveshare's configurations).
- Test (RED first): `hil/waveshare4v3b/wake-cycles.js` - in Normal and
  Panel restart, 25 display-off/display-on cycles over MQTT each: the
  reset count rises by one per wake, last ok, uptime unbroken (no restart,
  no panic), the board answers throughout; the wake mode put back. Wired
  into the 4v3b lane of `hil/test-all.js` (quick).
- Acceptance: builds for 4v3b, 7" and 4"; the new HIL passes on our 4.3B;
  `npm run test:quick` green (or its failures shown unrelated).

- Handbook: `handbuch/geraete/einrichten.md`, «Wake mode»: on the 4.3B and
  the 7" the panel is reset at every wake from dark.

### T2 Test firmware for the reporter
Build the 4.3B (and 7") image from the branch into
`C:\Users\mathe\schaltli-backups\issue-94\`. No release, no upload, nothing
sent: handing it to the reporter in #86 is the user's.

## Out of scope
- Setting «Wake mode» from outside. `/api/device-settings` already takes
  `wakeMode`, but only behind the test interface (off from the factory, on
  only over USB), so it is no rescue for a user. MQTT would be a new device
  command: a contract change (designer, DDF, Android, handbook). Left for
  the user to decide, not built here.
- A release (step 4 of the issue happens after the reporter's answer).
