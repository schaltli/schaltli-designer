# Device Contract — Designer → Firmware Handoff

What a device implementation must do to correctly interpret a Schaltli
designer project export. Written to be read *outside* this repo, without
needing the designer's source open side by side.

The reference implementation of everything below is `schaltli-eink`
(1-bit e-paper, ~15 months of iteration, HIL-verified pixel-exact). The
color LCD family is represented by the two Waveshare boards
(`C:\GitHub\schaltli-firmware`: the Knob-1.8 and the 4.3B).

> **The M5 Dial was retired on 2026-09-10** — no PSRAM, so it was never
> going to ship. It appears throughout this document because it was the
> second device family here for a month and most of the color-target
> contract was worked out on it. Those passages are a record of how the
> contract got its present shape, not a description of a device you can
> buy, flash or reach on the network. Sections 8 and 9 are dated
> checkpoints of that porting effort specifically. Where a passage states
> a *gap* in the M5 Dial's firmware, the gap retired with the device;
> where it states a rule the designer relies on, the rule stands and the
> Waveshare boards implement it.

## 1. Device Description File (DDF) — how a device announces itself

A DDF is a ZIP (`device.json` + an adornment SVG + font files) the device/
firmware project supplies; the designer imports it instead of a human
re-entering screen specs. Schema lives in `lib/device-description.ts`.

A device becomes known to a running instance one of three ways: curated (a
`.zip` checked into the designer's own `public/ddf/`), live MQTT
announcement (the device's retained `hello` names its `ddfHash`, and the
device hands the zip itself over the broker on `ddf` - see §4's
"Deploy-flow topics"), or manual URL import (`app/api/ddf/fetch/route.ts`,
a human pastes a URL on the Startup Gate).

**No device has a server open for its description** (2026-10-14,
schaltli-designer#70). Until then a device served its zip over HTTP at the
`url` its `hello` named - a board at `http://<ip>/ddf.zip`, the Android app
at `:8080/ddf.zip` - and the designer's server fetched it from there. That
needed the designer to reach every device directly, which a designer in a
VM behind NAT cannot, and it left a door open on every device that no
broker rule covered. Now everything a device says goes over the broker, so
the broker's own rules - user, password, topic rights - apply to it. The
designer still reads a `url` from an older device's `hello` and fetches
from it as before; a device of this contract never sends one.

Every *board* maintained alongside the designer is curated, as of 2026-09-12
when the Waveshare knob joined the other three; the Android app announces
itself instead, for the reason below. Announcement alone is not
enough for a device anyone might reach for: it only works while that board
is powered on and on the same broker, so without a curated copy "does this
instance know the knob?" depends on the weather. Discovery remains the path
for a device the designer has never heard of.

The Android app was curated until 2026-09-21 and is now announced like any
board: it builds its DDF at runtime from the screen the phone actually has,
hands it over the broker like every board (`schaltli-android`'s
`ddf/DdfBuilder.kt`; until 2026-10-14 `DdfServer.kt` served it at
`:8080/ddf.zip`). There is no `public/ddf/android-phone.ddf.zip` any more.

A curated file could not be right here, and the reason generalises: it holds
one screen size, and "Android phone" is a class of devices whose sizes all
differ. The app draws one project unit as one dp and applies no fit step, so
on a phone with more room than the file's 360x800 the project simply did not
reach the edges. **Curate a device, not a class of them** - anything whose
specs are only knowable from the thing in front of you has to say them
itself. See `docs/2026-09-21-android-self-announce.md`.

The zip was hand-assembled before that, and that is precisely the arrangement
the M5 Dial's history warns about: with no source and no build step, the file
and the device's real capabilities have nothing keeping them together. When
the Android app gained `arc-level` and `Switch`, the zip listed neither, so
the designer disabled both tools on a device that could by then render them.
What holds them together now is that the list lives beside the renderer it
describes, with `DdfBuilderTest` on it.

```
device.json
├── systemGeneration?        // "major.minor", absent = "1.0" — see lib/system-generation.ts
├── device { id, name, firmwareRepo?, platform?: "firmware"|"android" }
├── screen { width, height, shape?: "rect"|"round", colorDepth: "1bit"|"4bit"|"24bit", allowedRotations?: number[], widthMm?, heightMm?, popupCloseRadius? }
├── adornment { svgPath }  // screen position AND every hardware button are both read off adornment.svg itself, not declared here (see below)
├── fonts[] { id, displayName, internalName, file, size, ascent, descent, format?: "bdf"|"ttf", family?, weight?: "regular"|"bold" }
├── typography?[] { name, styles { caption, label, title, display } }  // a family per style; one must be "Standard" — see below
├── supportedObjectTypes[]   // must exactly match what renderObject() dispatches — see §3
├── deviceActions?[]         // ids of actions only this device knows how to perform — see §5's registry
├── supportedFeatures?[]     // what the firmware can do beyond its object types: "local-topics" (§2.9), "static-objects" (§2, Static content), "screen-graph" (§2.10), "scaled-values" (§2.11), "duration-display" (§2.12), "guard" (§2.14), "device-name" and "device-commands" and "dimming" (§4, Device name and device commands)
├── deviceTopics?[] { topic, type: "numeric"|"text"|"boolean", unit?, examples?[] }  // values the device supplies itself, `device/battery` — §2.18; absent means none
└── testInterface?           // HIL-only, see §6 — absent means no automated pixel-parity testing is possible
```

**The scale** (docs/2026-09-30-size-scale.md). `screen.widthMm` and
`heightMm` are the active area's physical size; from them the designer
turns the text styles' and size steps' millimetres into this device's
pixels. Each font's `family` and `weight` say which family it belongs to,
and `typography` lists named sets naming one family per text style -
Caption, Label, Title, Display. The device chooses the families, since only
it knows which of its typefaces suits a heading or small print; the
designer only picks the size within the family. A list without a set named
"Standard" counts as none; "Standard" is also what a project falls back to
when its chosen typography is not on the device. A DDF without these
fields has no scale, and projects on it behave as they always did.

**The shape** (docs/2026-10-02-layout.md). `screen.shape` is `"round"` for
a round screen (the Knob) and `"rect"` - the default when absent -
otherwise. Only the designer reads it: a master's content area starts as
the largest square inside the circle there. Firmware and app ignore it.

**The popup's close button** (2026-10-07). `screen.popupCloseRadius`, in
pixels, says the device draws a round close button on an open popup's edge
(§2.5) and how big. The designer then shows it on the canvas and in the
preview, where the device draws it. Absent: the device draws none.

**Choosing a typography's fonts** - a guide for whoever writes a DDF. The
designer asks each style for a line height (ascent + descent) in
millimetres and takes, from the family the typography names for it, the
font whose line comes closest - a tie goes to the smaller (lib/size-scale.ts
`fontFor`). Bold is looked for among the family's bold faces within 2 px of
that size, else the regular stays. So for each style a family serves, give
it a size whose line lands near:

| Style | Line | Knob 1.8 (7.88 px/mm) | 4.3B (8.66) | PaperS3 (9.26) |
|---|---|---|---|---|
| Caption | 2.0 mm | 16 px | 17 px | 19 px |
| Label | 3.0 mm | 24 px | 26 px | 28 px |
| Title | 4.5 mm | 35 px | 39 px | 42 px |
| Display | 7.0 mm | 55 px | 61 px | 65 px |

Another board: millimetres x its pixels per millimetre (its
`screen.width / widthMm`). Carry one size either side of each, so the
millimetres can be tuned without a new font; a bold face at the same size
where bold should be real. The millimetres are Schaltli's design decision,
kept in the designer (`TEXT_STYLE_MM`), and the same for every device - a
Label is as tall on the Knob as on the 4.3B. A family that only suits some
styles is fine: a typography may name different families per style (the
firmware's Technic takes Logisoso for titles and a seven-segment face,
which draws letters only as far as seven segments can, for Display).
schaltli-firmware `tools/build-typography-fonts.py` builds the three the
firmware boards carry.

The size steps (S/M/L of tracks, controls and icons) need nothing from a
DDF but the screen's millimetres.

Fonts are shipped as **real on-device font data** (BDF bitmap glyphs for
firmware targets), not just a name reference — this is what makes
pixel-parity possible at all instead of hoping two independent font
renderers agree.

Whether a firmware *draws* with those glyphs is up to it, and the answer
matters more than it looks. Every firmware target now parses the `.bdf` out
of its own DDF, so there is one font and the question "does the device have
this character?" has one answer. Firmware that instead selects a
compiled-in font by `internalName` has two, and they can differ silently:
`schaltli-eink` shipped a 754-glyph `.bdf` while drawing with u8g2's
191-glyph `helvR18_tf`, so `€`, `—` and `…` rendered in the designer and
came out blank on the device, with both sides naming the same font
(2026-08-22, found on that board and fixed on `schaltli-firmware`
first; ported back on 2026-09-12, which is when the e-paper's own three
`+1` pixel fudges went away with it - they existed only to cancel a
disagreement between u8g2's width measurement and its own glyph loop).
`internalName` is therefore informational unless a firmware chooses to key
on it; see DEVICE_GUIDE.md's "Ship the font, don't name it".

Where a firmware keeps the DDF it reads those glyphs from is its own
business. The Waveshare boards compile it into flash (`ddf_zip.h`,
`DdfFontStore`); the e-paper keeps it on LittleFS as `/ddf.zip` and serves
that same file over HTTP, so the bytes the designer downloads and the bytes
it draws with are one file rather than two copies. Both are fine. What is
not fine is a second copy nothing compares - see §1's build scripts.

**Font depth** (docs/2026-11-01-4bit-fonts.md). A font is 1-bit unless its
entry says `"bpp": 4`. A 4-bit font is a BDF with the property
`BITS_PER_PIXEL 4` and bitmap rows written one hex digit per pixel: the digit
is the glyph's coverage of that pixel, `0` empty to `F` full. Everything else
- `BBX`, `DWIDTH`, `FONT_ASCENT`, `FONT_DESCENT`, `CAP_HEIGHT`, the glyph
set - means what it means in a 1-bit BDF, and the layout rules above
(including the reproduced off-by-one of `drawGlyph()`) apply unchanged. The
fonts are rasterised once, by schaltli-firmware `tools/ttf-to-bdf.py --bpp 4`;
neither a device nor the designer rasterises an outline font, because two
rasterisers never agree to the pixel.

Drawing a 4-bit pixel mixes the text colour into whatever is already on the
canvas there, in RGB565, the same integer arithmetic on every side:

```
alpha  = (coverage * 256 + 7) / 15          // 0..15 -> 0..256, floor
out.c  = (under.c * (256 - alpha) + ink.c * alpha + 128) >> 8
         for c in r (5 bit), g (6 bit), b (5 bit)
```

Coverage 0 leaves the pixel alone and 15 writes the text colour as it is;
the second line is firmware `levelglow::blend565`. Worked values are in
`lib/fixtures/blend565-cases.json`, which the designer's tests and the
firmware's native tests both check against.

`fonts[].replaces` lists the ids of fonts this one stands in for. A project
that names a replaced id is drawn with the replacing font - by the firmware
at once, by the designer when it opens the project and rewrites the id
(docs/2026-11-01-4bit-fonts.md). An id appears in at most one `replaces`
list of a DDF.

The typographies' sizes are matched by line height for 1-bit fonts and by
cap height for 4-bit fonts: a style's target becomes a capital height of
`0.69 × line` in pixels, and the 4-bit face whose `CAP_HEIGHT` is closest
wins (a tie to the smaller). 0.69 is what today's Helvetica BDFs have
(helvR12 12/18, helvR18 19/27), so capitals stay as tall as they were. Outline
families keep more room above and below their letters (Roboto and Inter 0.60,
Source Sans 3 less): picked by line height, every Label would have shrunk.

`allowedRotations` lists which 90°-multiples the device's physical
enclosure supports being mounted in, beyond native 0°. Omitted = native
orientation only.

### Adornment SVG element conventions

One fixed id and two id prefixes in the adornment SVG carry meaning for the
designer; every other element is just artwork.

- `id="screen"` — a `<rect>` marking exactly where the screen sits in the
  SVG's own coordinate space (2026-08-16, replaces the old
  `adornment.drawingArea` manifest field - see below). No fill/stroke
  needed; the designer reads its `x`/`y`/`width`/`height` attributes
  directly (`lib/device-description.ts`'s `extractScreenRect`) rather than a
  DDF author hand-transcribing coordinates into `device.json`. The document
  itself must be sized to the device's whole physical footprint (case +
  every visible button), not just the screen - an SVG loaded as an image is
  clipped strictly to its own `viewBox`, so any artwork outside the document
  edge (a real device's buttons routinely sit outside its screen rect) is
  silently dropped, not just cropped. See `DEVICE_GUIDE.md`'s "Building the
  adornment SVG" for the full authoring workflow.
- `id^="button"` — a hardware button's hit zone. There's no
  `hardwareButtons[]` array in `device.json` declaring these separately
  (removed 2026-08-16) - every matching element *is* a button, identified
  by that same id, which must be exactly what the device's own firmware
  uses to key that button's action in the exported `project.json` (§5) -
  no indirection table anywhere. Its display name comes from the element's
  `inkscape:label` attribute (required, must differ from the id itself -
  see `DEVICE_GUIDE.md`'s "Setting the `id` in Inkscape").
- `id="offscreen-N"` — **off-screen cover** (2026-08-14): a region of the
  framebuffer the device's physical panel never actually shows. A round
  panel is the motivating case: the M5 Dial's buffer is cartesian 240×240,
  but its glass is a circle, so the square's corners reach r≈170 from the
  center while the case ends at 140 — they used to stick out past the whole
  device as bare canvas background.

  These elements carry `fill="none"` in the file. The designer fills them at
  raster time with its own off-screen color (`--canvas-container-bg`, see
  `hooks/use-adornment-image.ts`) so they always match whatever sits behind
  the device, and any consumer that doesn't know the convention — the
  raw-SVG device thumbnail in the startup picker, say — simply draws nothing
  rather than a wrong-colored blob. The recolor happens on a copy; the
  project's stored `adornment` string is never mutated, so a designer-only
  color can't leak into device data or the export.

  A cover should span the whole viewBox, not just the drawing area: the
  designer paints rectangular chrome (a 1px border, a drop shadow) *around*
  that area, which would otherwise outline a rectangle the device doesn't
  have. Cut its inner edge slightly inside the case outline (139 vs 140 on
  the M5 Dial) so the case's own stroke covers the seam, and place it first
  in document order so the case and buttons still draw over it.

  Purely a designer-preview concern. Nothing masks the exported project or
  `app/test-render`'s reference render — those must keep matching the
  device's real framebuffer, corner pixels included, or HIL pixel-parity
  breaks for no gain. Opt-in: rectangular devices declare no covers.

**A DDF carries no version of its own** (`ddfVersion` was deleted
2026-08-21). Its identity is the `sha256` of its zip bytes, truncated to 16
hex characters, computed by whoever holds those bytes and rendered for
humans as a two-word name like `amber-otter` (`lib/ddf-name.ts`). That is
an identity, not a version: it has no ordering, only "same or not", which
is the only question a DDF version was ever asked. Nothing authors it, so
nothing can forget to bump it — the failure that produced the 1.7/1.9
history below. A *running* device optionally publishes that hash as
`ddfHash` in its MQTT `hello` to self-announce for the
designer's "Announced Devices" auto-discovery — see §4's "Deploy-flow
topics" for that mechanism.

**M5 Dial's current DDF** (source: `screenbee-m5dial/ddf-source/` in the
firmware repo, not this repo's `public/ddf/` — see this section's own intro
paragraph; embedded verbatim into `src/ddf_zip.h` by
`tools/generate-ddf-header.js` and served live at `GET /ddf.zip`, or
importable by URL on the Startup Gate. **The `ddfVersion` numbering below is
history**: the field no longer exists (see this section's identity
paragraph above), and it is kept here because it is the evidence that
motivated removing it. It last read 1.9 — 1.6 added the
`offscreen-0` cover described above; 1.7 (2026-08-16) replaced
`device.json`'s `adornment.drawingArea` with the `id="screen"` rect
convention and moved the DDF's canonical source out of the designer repo
entirely; 1.8 dropped the unused `x`/`y`/`width`/`height` fields from
`hardwareButtons[]` entries; 1.9 removed `hardwareButtons[]` from
`device.json` altogether, renumbering nothing (the SVG's `button-0`/
`button-1`/`button-2` already matched 1:1) but requiring `main.cpp`'s
button-action lookups to switch from `"btn-N"` to `"button-N"` literals
(§5) - all no visual change, all in sync with the firmware's own embedded
copy, stale until each pass regenerated it. Note (2026-08-19): 1.7 and 1.9
were changes to the DDF *file format*, not to this device's capabilities,
and by the test in docs/nested-provenance.md's "What counts as a
`schemaVersion` bump" they should have bumped the DDF's `schemaVersion`
rather than only `ddfVersion` - an older designer reads them as a silently
missing adornment, not as an error. Deliberately not renumbered
retroactively; see that section's "The one that already happened" for why,
and apply it to the next such change):
screen 240×240, 24bit, 3 hardware buttons (`button-0`/`button-1`/
`button-2` = "Rotate Left"/"Rotate Right"/"Push"), 4 BDF fonts (helvR08/12/
18/24, reused from the e-paper set), `supportedObjectTypes` = `[MqttDataField,
MQTTIconField, label, level-indicator, icon, line, box, SoftwareButton,
Switch, MqttDataLine, tab-control, panel]` — `MqttDataLine`/`tab-control`/
`panel` added 2026-08-14, ported from the e-paper reference's
`ScreenRenderer` into `ColorScreenRenderer` (see §8/§9 for the rest of the
M5 Dial gap history; `Switch` was already declared/implemented before this
doc caught up to it — a pre-existing drift in this paragraph, not a new
gap). **HIL-verified same day: 5/5 combinations, 0/57600 differing pixels**
against real hardware (`hil/m5dial/`), after clearing a LittleFS-full
condition on the test unit itself (unrelated to this code — a stale,
already-full filesystem on this specific device, fixed with an
`uploadfs`/empty-`data/` wipe plus redoing WiFi/MQTT setup) and fixing one
fixture-authoring mistake (a label's `borderColor: ""` isn't the same as
`"transparent"` to the designer's own reference renderer — see
`hil/m5dial/fixtures/build-comprehensive-test.js`'s comment on
`obj-panel-a-label`).

**Gaps:** no `allowedRotations` declared (fine if the physical enclosure
really is fixed-orientation — confirm, don't assume). Touch hit-testing
(`main.cpp`'s `findSoftwareButtonAt`/`findSwitchSegmentAt`) is still
top-level-only and doesn't recurse into an active `tab-control` panel's
children — a `SoftwareButton`/`Switch` nested inside a panel renders
correctly but isn't tappable yet (`testInterface` itself was a gap as of
2026-08-09 but has since been added — see §6/§9).

## 2. Project export — what the device receives

Built by `lib/project-zip.ts`, structurally mirrored field-for-field by the
firmware's `ProjectConfig`/`Screen`/`ScreenObject`/`ObjectProperties`
(`screenbee-m5dial/src/project/ProjectTypes.h` is the reference C++
mirror — keep both in sync by hand, there's no shared schema file).

Top level (`ProjectConfig`): `name`, `screenWidth`, `screenHeight`,
`exportColorDepth`, `topics[]`, `fonts[]`, `screens[]`, `hardwareButtons[]`,
`decimalSeparator`, `thousandsSeparator` (§2.4), and only in a project with
popups `popups[]` and `popupFence` (§2.5)
(id/name pairs only as of 2026-08-16 — no per-button default action here
anymore, see §5).

Each exported `Screen`: `id`, `name`, `backgroundColor`, `objects[]`,
`buttonActions[]` (keyed by button id). Until 2026-09-25 it also carried
`path`, a flattened background bitmap; see "Static content" later in
this section for why it is gone. None of
these needs firmware to know master screens exist: `backgroundColor` and `buttonActions[]` are all already the fully-resolved (local-override-or-
inherited-or-default) values by export time — `lib/project-zip.ts`
(`projectWithResolvedBackgrounds`) and `lib/master-screen.ts`
(`resolveBackgroundColor`) do that resolution once,
the same way `objects[]` already gets a master's objects merged in and
`buttonActions[]` gets a master's actions resolved (§5). Grid color is the
one screen-level field that deliberately does *not* inherit — it's also
never exported at all, purely a designer-side alignment aid.

**`x/y/width/height` are always whole numbers.** The designer guarantees it
at both boundaries that own it (`lib/integer-geometry.ts`, since
**2026-08-26**): opening a project rounds what it holds, and building a
device export rounds again before anything reads it - the second is not
redundant, since an export can be built from a project this session never
loaded. Guaranteed here rather than asking each firmware to cope, because
coping is
what went wrong: ArduinoJson's `obj.x = objJson["x"] | 0` returns the
default for a value stored as a double, so a `150.5` written by the
designer's "Distribute H" loaded as `0` and put the object against the left
edge - silently, and plausibly enough to read as a designer bug. A reader
may take these as integers without checking; a reader that wants to be safe
anyway should round rather than default, since a fraction means "close to
here", never "at the origin".

Each `ScreenObject`: `type`, `id`, `x/y/width/height`, `zIndex`,
`properties {…}`, plus (firmware-export only, not `properties`) bitmap
paths the designer's export flattens onto the object: `path` (icon),
`iconPath`/`iconPathPressed` and the `look` of a SoftwareButton (below). `tab-control`/`panel` nest via
`children[]`, coordinates relative to the parent's own origin (the
renderer accumulates an offset descending).

Two consequences of that nesting, both spelled out since **2026-08-27**
because the designer's own export got each of them wrong and shipped a
screen of empty tiles:

- **Only a `tab-control` contributes to the offset; a `panel` contributes
  nothing.** A panel's own `x/y` is never applied — it fills its
  tab-control, and its children's coordinates are relative to the
  tab-control, not to it. Both renderers already work this way
  (`lib/render-screen.ts` translates by the tab-control's origin and then
  draws `activePanel.children` directly; `ColorScreenRenderer.cpp` does the
  same), so anything else that walks the tree has to match.
- **Baked bitmap paths appear at any depth, not only on `screen.objects`.**
  An icon inside a panel carries `path` exactly like a top-level one, and
  the bitmap is composited against the *absolute* screen position — a
  reader must not assume a path implies a top-level object.

`topics[]` carries two fields no firmware reads: `examples` (design-time
preview values, and what `hil/combinations.js` enumerates a HIL run from)
and, since **2026-08-25**, `mock` - what a mock MQTT host answers when that
topic receives a command, so an interaction can be tested without the real
installation. Both ship in the device export rather than being stripped,
because the HIL tooling reads the exported project and a second copy of
either would be free to disagree with the first. Ignore both; a reader that
skips unknown fields already does.

**Draw order is `zIndex`, then object id.** The id half is not decoration:
`lib/object-order.ts`'s `sortChildrenByZIndex` uses
`a.zIndex - b.zIndex || a.id.localeCompare(b.id)`, a total order, so two
overlapping objects can never come out in a different sequence twice. A
firmware that sorts on `zIndex` alone with a non-stable sort (`std::sort`)
resolves a tie however it likes, and the two sides are then free to disagree
about which object covers the other. Cost 1533 pixels on the first HIL run
that ever had two equal-`zIndex` objects overlapping (2026-08-25, a label
and a Switch on the Waveshare fixture); both sides were "correct" by their
own rule, only one of them had a rule. Byte comparison is close enough for
the ASCII ids this app generates.

`Switch` changed shape again on **2026-09-20**, into Material 3's connected
button group and a switch with a knob. The geometry is one file -
`lib/switch-shape.ts` in the designer, mirrored as `src/project/SwitchShape.h`
in the firmware - and a new target ports that file rather than re-deriving it.
What it says, in short:

- `properties.mode` - `"segmented"` (absent counts as this) draws a container
  with every state side by side in it, the reported one as its own pill;
  `"single"` draws a track with a knob standing at one of n positions, the
  state's icon on the knob and its label beside it.
- **One colour**: `switchColor`, with `switchStyle` `"filled"` (default) or
  `"tonal"` saying how loud the chosen state is. The container is a quarter of
  the way from the screen's background to it, the tint half; a label on any of
  them is white or black by Material's tone rule. Where the container cannot be
  told from the background - 1 bit - it is drawn as an outline instead.
- **Asked for and reported are two different things**: the reported state keeps
  its pill and the asked one gets a 2 px ring; in the switch form the knob
  stands at the asked position at once while the colour waits for the value.
  A finger holding a segment draws the same ring, and makes a knob bigger.
- `states[].showAsOn` (the old `showMarker`, still read) says which state counts
  as switched on, which is what makes the knob form draw in colour.
- `backgroundColor`, `activeBackgroundColor`, `borderColor`, `textColor`,
  `cornerRadius` and `activeTextColor` are no longer read.

The shape before that, from **2026-08-25**, is what every firmware drew until
the port; it is kept here because the Android app still draws it:

- `properties.mode` — `"segmented"` (absent counts as this) or `"single"`.
  Single draws one surface showing whichever state is active, and a tap
  advances to the next state in the list, wrapping. There is no "exactly
  two states" case to special-case: two states is a toggle, three is a
  cycle.
- The active state is marked by a **bar along the top edge**, never a
  filled segment: 10 px tall, inset 4 px from the top and 6 px from each
  side of its segment, corner radius 3, in `activeBackgroundColor` — which
  kept its name but now means the marker, not a fill. All whole numbers on
  purpose; a computed one is a rounding disagreement waiting to become a
  HIL diff on every Switch at once. Clamp the width to `max(4, segW - 12)`,
  or a narrow legacy object draws no marker at all.
- **Hollow means unconfirmed.** The same bar, outline only, drawn while a
  finger is down or a write is in flight, regardless of `showMarker` — a
  requested state that carries no marker would otherwise give no feedback
  for the up-to-3s the write is unacknowledged. The 3 px/1 px pending and
  pressed **rings are gone**; do not port them. In segmented mode the
  confirmed segment keeps its solid bar while the requested one shows
  hollow, so nothing has to lie about the current state.
- `states[].showMarker` (bool, single mode only — segmented always marks
  the active segment) and **no `activeTextColor` any more**: with nothing
  filled, a label never sits on a different background than its
  neighbours. Old projects still carry the key; ignore it.

Two consequences elsewhere: content lays out below a **fixed 14 px band**
reserved for the bar whether or not one is drawn, in both modes and every
state, so a Switch does not reflow when it is switched on; and
`states[].pathActive` is now only present when the author picked a
genuinely different picture for the active state, since both variants bake
against the same background. The existing "fall back to `path` when
`pathActive` is empty" branch already covers that — it was written for
exports predating the second variant and needs no change.

Static content (background color/image + `box`/`line`/`icon`) is still
flattened by the designer into one background per screen
(`AssetExporter.createFlattenedBackground`, `lib/asset-export.ts`), but only
in memory, as the backdrop icons are baked on. **Since 2026-09-25 the file is
no longer exported and a screen has no `path`.** No current device read it:
knob, 4.3B and PaperS3 all run `ColorScreenRenderer::renderScreen`, which
fills `backgroundColor` and draws every object itself, and Android drew its
own `backgroundImage` PNG - until 2026-10-13, when the Android bundle lost it
too: the app draws box, line and fixed icon itself as the boards do (the
picture never held what a switcher's panel shows, so a box there was
missing on the phone). An app that does says `"static-objects"` in its DDF's
`supportedFeatures`, and Deploy asks an older one to update before it sends
a project with a box, a line or a fixed icon; boards are never asked, their
export never carried the picture. Only the retired `schaltli-eink` firmware
(GDEY042T81) blitted it; on that panel a new export shows the screen colour
and the objects, without what only the flattened picture carried. It cost a
full-screen bitmap per screen (389 KB on the knob, 1.15 MB on the 4.3B), and
the dark variant (theme-export) would have doubled that past the 3,456 KB
LittleFS of `default_16MB.csv`. A consequence worth knowing: a screen's
background *image* reaches no firmware device, since that file was the
only place it was drawn.

Bitmap format is driven by `exportColorDepth`: `1bit` → PBM (P4), `4bit`/
`24bit` → BMP (4-bit palette / 24-bit RGB respectively), bottom-up rows,
BGR channel order for 24-bit — see `AssetExporter.bitmapToFile` and its
three `bitmapTo*` methods for the exact byte layout if a firmware's own
BMP/PBM decoder needs to match it.

### 2.1 Object types and their `properties`

Fifteen designer object types exist (`lib/object-types.ts`, `ObjectType`):
`text`, `icon`, `live-icon`, `bar`, `gauge`, `slider`, `dial`, `switch`,
`button-group`, `button`, `line`, `live-line`, `box`, `switcher`, `panel`.
A sixteenth, `live-text`, went into `text` on 2026-10-07: a text with a
`{topic:…}` placeholder (§2.4) does all it did, and the designer turns every
`live-text` into one when a project is opened (`liveTextToText`), so none
reaches a device from a designer of that date on. Firmware keeps drawing it
for a project already on a device, and the DDFs may keep declaring it. One type is one component: a `bar` is a level to read and a
`slider` the same shape a finger can set, `gauge` and `dial` are their round
counterparts, `switch` is a knob in a track and `button-group` a connected
strip of states. They were split and renamed on 2026-09-20
(`docs/2026-09-20-control-split.md`); the names before that - `label`,
`MqttDataField` and its alias `field`, `MQTTIconField`, `MqttDataLine`,
`level-indicator`, `arc-level`, `SoftwareButton`, `Switch`, `tab-control` -
are migrated by the designer when a project is opened (`migrateProject`)
and never reach a device. Firmware accepts the new names only; an unknown
type is skipped, as any unknown type always was.

A device only needs to implement the subset it declares in
`supportedObjectTypes`. A type it does not declare is not offered in the
designer's toolbar at all; an object of such a type that is already placed
(a project file edited by hand) is flagged with a dashed orange outline on
the canvas. The five a finger operates - `slider`, `dial`, `switch`,
`button-group`, `button` - are what a touchless device leaves out, and
declaring any of them is what tells the designer the device has touch;
there is no separate touch field.

Common `properties` fields: `topic` (MQTT binding, see §4), `displayAs`,
`backgroundColor`/`borderColor`/`textColor`/`color`, `textAlign`,
`fontId`/`fontWeight`.

Per-type properties (non-exhaustive, see `ObjectProperties` in either
repo's type definitions for the full field list):
- **text**: `text`, `fontSize`.
- **live-icon**: `valueIconPairs[]` (`comparisonOperator`, `value`,
  `thenShowIcon` → asset id, rendered per-usage as its own exported bitmap).
- **bar** / **slider**: `barDirection` (4-way), `displayValue`
  (`none`/`percentage`/`value`), `fillColor` (the bar's only colour - the
  unfilled track is derived from it, and the object has no background or
  border of its own), `calibrationPoints[]` (`{value, barSizePercent}` — maps a raw MQTT
  value to fill %), and for the header line `label` plus a top-level `path`
  naming the baked icon bitmap. A `slider` additionally carries `writeTopic`
  and `step`; either may carry `setpointTopic`, a target marker that a
  `bar` shows and a `slider` can move. **Its geometry is not free-form**:
  see § "The shape of a level" below.
- **gauge** / **dial**: the round level - `minAngle`, `maxAngle`,
  `direction`, `thickness`, `markerWidth`, `trackColor`, `fillColor`,
  `markerColor`; otherwise as `bar` / `slider`, `dial` being the one with
  `writeTopic` and `step`. `displayValue` may also be `duration` (§2.12).
- **line**: `strokeWidth`, `strokeStyle` (only `"solid"` actually renders),
  `points[]` (real vertices — empty means fall back to the legacy
  `(x,y)`–`(x+width,y+height)` two-point derivation), `filletRadius`,
  `arrowStart`/`arrowEnd` (booleans).
- **live-line**: like `line` but arrow presence is data-driven —
  `arrowStartOperator`/`arrowStartValue` and `arrowEndOperator`/
  `arrowEndValue` are independently evaluated against the topic's live
  value; `calibrationPoints[]` (reused from `bar`) maps
  `abs(value)` to stroke width.
- **box**: `strokeColor` (empty = no border), `strokeWidth`,
  `cornerRadius`.
- **button**: drawn by the device from `look` (since 2026-11-04,
  `docs/2026-11-04-native-buttons.md`; until then two pictures,
  `pathNormal`/`pathActive`). Every judgement - colours from
  `buttonStyle`/`buttonColor` and the screen, the radius and its pressed
  morph, where icon and label go - is the designer's
  (`lib/button-shape.ts`); a device draws, relative to the button:

  ```jsonc
  "look": {
    "normal":  { "r": 28, "fill": "#0ea5e9", "outline": null, "ink": "#ffffff" },
    "pressed": { "r": 11, "fill": "#2aaeea", "outline": null, "ink": "#ffffff" },
    "textX": 61, "baseline": 37, "clipX": 14, "clipW": 184,
    "icon": { "x": 40, "y": 26, "size": 11 }   // only with an icon
  },
  "lookDark": { … },   // the whole look again, the dark theme's colours
  "iconPath": "assets/…", "iconPathPressed": "assets/…" // + …Dark
  ```

  1. The pill through the Switch's rasteriser (PillRaster: soft at 24 bit,
     whole pixels below), one run over the whole button with both ends'
     radius `r`, in `fill`.
  2. With an `outline`: two runs in priority order instead - the inside
     (1 px in, radius `r - 1`) in `fill`, or a hole where `fill` is null,
     then the whole button in `outline` - the Switch's ring.
  3. With an icon: the `iconPath` picture (`iconPathPressed` while pressed,
     where present) at `icon.x`, `icon.y` - its square as drawn, the face
     under it included.
  4. `text` in `fontId`'s font, colour `ink`, its baseline at `baseline`,
     starting at `textX`, clipped to the columns `clipX … clipX + clipW`.
     Nothing where `clipW` is 0: a button with an icon and no text shows the
     icon alone, centred and large (designer `isIconOnlyButton`,
     2026-11-27), and must not draw the «Button» an empty text falls back
     to. The icon (3.) is drawn before the clip.

  The pressed face while a finger is on it; `lookDark`'s colours and the
  `…Dark` icons in dark. The Android app gets the same fields.
- **switch** / **button-group**: `states[]` (`id`, `label`, `readValue`,
  `writeValue`, `iconAssetId`, and for a `switch` `showAsOn`), `topic`,
  `writeTopic`, `switchStyle`, `switchColor`. The form is the type: there is
  no `mode` any more.
- **camera** (2026-11-09, `docs/2026-11-09-camera.md`): the picture of a
  camera. `properties.url` (`http://` only), `properties.username` and
  `properties.password` (HTTP Basic, may be empty; never logged). 80x60 to
  320x240. A device fetches one image after another while the object is
  visible, the next once the last is decoded, reads to `Content-Length`,
  accepts up to 256 KB, fits it whole and centred without enlarging it, and
  shows «No live image» whenever no picture younger than a second is shown.
  Nothing is baked: the Android app gets the same fields.
- **toggle-button** (2026-11-06, `docs/2026-11-06-toggle-button.md`): a
  switch that is one tile, CamperUI's relay tile. `states[]`, `topic`,
  `writeTopic` as on a switch, `text` its name (may be empty), and what it
  is drawn from - a button's look per state, the designer's every
  judgement (`lib/toggle-button-shape.ts`):

  ```jsonc
  "looks": [                       // one per state, in the states' order
    { "normal": {…}, "pressed": {…},           // a button's faces
      "label": "Ein",                          // what this look writes
      "textX": 54, "baseline": 37, "clipX": 54, "clipW": 154,
      "icon": { "x": 15, "y": 31, "size": 22 },   // only with an icon
      "second": { "textX": 54, "baseline": 58, "fontId": "…" }, // only with a name
      "disc": { "cx": 25, "cy": 42, "r": 17, "normal": "#…", "pressed": "#…",
                "edge": { "normal": "#…", "pressed": null } } } // edge only where needed
  ],
  "noneLook": { … },              // nothing reported: the quiet face, label "?"
  "ring": "#0284c7",
  "looksDark": [ … ], "noneLookDark": { … }, "ringDark": "#…",  // 24 bit
  "properties": { "states": [ { …, "iconPath": "assets/…", "iconPathPressed": "assets/…" } ] }
  ```

  1. Pick the look: the state whose `readValue` the topic reports, else
     `noneLook`. Its pressed face while a finger is on it.
  2. With a `disc`: a circle at `cx`, `cy` of radius `r` in `normal` (or
     `pressed`) through the pill rasteriser; where `edge` names a colour,
     the circle in that colour and its inside, 1 px in, in the fill - the
     button's ring.
  3. The face exactly as a button's (steps 1 and 2 above), the disc taking
     priority over it. While a request is not confirmed, the outline is
     `ring` and 2 px wide instead of the face's own 1 px.
  4. The state's icon picture at `icon.x`, `icon.y` (`iconPathPressed`
     while pressed, where present) - cut out of the tile, disc included.
  5. Without `second`: `label` as a button's label. With it: the object's
     `text` at `textX`/`baseline` in `fontId`, and `label` at
     `second.textX`/`second.baseline` in `second.fontId`, both in `ink`,
     clipped to `clipX … clipX + clipW`.

  A tap publishes the next state's `writeValue`, after the last the first;
  with nothing reported the first state with `showAsOn`, else the first
  (`switchshape::stateIndexForTap`'s cycling, without a position). The look
  stays the reported state's; the ring says what was asked.
- **panel**: matched against its parent `switcher`'s own `topic` value
  via `comparisonOperator`/`comparisonValue` (string compare for `==`/`!=`,
  numeric for the rest) — shown only when its condition matches the
  switcher's current value.

**`clip`, on any object - feature `clip` (designer side 2026-11-03,
docs/2026-11-03-card-clip.md).** A free area in the designer can clip what it
holds to its own round corners; the export dissolves the area, so each object
it held carries the shapes instead: `clip`, an array of
`{ "x", "y", "width", "height", "radius" }`, outermost first, in the same
coordinate space as the object's own `x` and `y` (for a child of a
switcher's panel, the panel's). A shape is already inside the area's edge.

A device that declares `clip` in `supportedFeatures` draws no pixel of the
object outside any of its shapes. A shape's pixels are exactly those
`Adafruit_GFX::fillRoundRect(x, y, width, height, radius)` sets - the radius
clamped to half the shorter side as the library does, no anti-aliasing - the
same set the area's own `box` is drawn with, so a clipped heading meets the
box's corner pixel for pixel. Row by row: the middle `fillRect(x + r, y,
width - 2r, height)` and the two `fillCircleHelper` quarter columns; the
designer's `roundRectSpans` (lib/clip.ts) and the cases in
`lib/fixtures/clip-spans.json` are the reference. Everything the object
draws is clipped - a switcher's panels with it, glyphs, pills and rings
written straight into a frame buffer too; the firmware narrows its canvas
region to the shapes' rectangles and puts back, after the object drew, the
pixels inside them but outside a shape's corners.

A device without the feature never receives `clip`: the designer refuses
the project for it, or offers the firmware that declares it.

### 2.2 Zip compression — DEFLATE support is mandatory

`buildDeviceProjectZip()` (`lib/project-zip.ts`) **always** compresses the
project zip with DEFLATE — there is no STORE fallback and no per-device
allowlist. Every device's firmware **must** be able to extract a
DEFLATE-compressed zip correctly, from the very first version it ships:
this is a baseline requirement of this contract, not an opt-in capability
a device can decline. There is deliberately no DDF field to declare
"doesn't support DEFLATE" — a device that can't handle it isn't
contract-compliant.

This isn't a hypothetical: sending a naive miniz-based extractor a real
DEFLATE-compressed project zip has twice caused a genuine crash/reboot
loop on real hardware (M5 Dial, §8, 2026-08-09; e-paper reference
firmware, §10, 2026-08-11) — a real bug plus heap fragmentation exposing
it, not a transient glitch. Before writing a new device's extraction code,
read §8 and §10 in full; at minimum a new firmware target needs:

- A miniz build with the same fix already vendored in
  `screenbee-m5dial/lib/miniz/` and `schaltli-eink/lib/miniz/` (static
  BSS buffers for the 32KB DEFLATE dictionary window instead of heap
  allocation — see either repo's `useDictReservingAllocator()`), applied to
  **every** extraction call site, not just the main install path (both
  reference firmwares originally missed a second, easy-to-overlook call
  site — `peekProjectDeviceId()` — that runs the same decompression
  internally).
- A real CRC32 check (`mz_crc32()` against `file_stat.m_crc32`) on
  extracted output, since `mz_zip_reader_extract_iter_free()`'s own return
  value isn't a trustworthy success/failure signal even with the fix
  above.
- A permanent on-device regression test exercising this against a real
  DEFLATE-compressed zip (see either repo's `test_deflate_zip.h` pattern),
  plus a HIL run through the actual upload/deploy paths before considering
  a new device contract-compliant here.

### 2.3 The dark variant (`XDark`) - generation 1.1, 2026-09-25

A project's colours come from themes (`docs/2026-09-24-themes-model.md`),
and each theme has a light and a dark variant. The designer resolves both
before export; a device never sees a role or a theme table. Spec:
`docs/2026-09-25-themes-export.md`.

**One rule for every field: beside a field `X` there may be an `XDark`.**
While the theme is dark (switched on `schaltli/state/theme`, which the
`theme-topic` module defines), a device takes `XDark` wherever there is one
and `X` wherever there is not. That is the whole reader side
(`darkVariantOf` in `lib/themes.ts` implements it for the reference
render).

Where `XDark` appears:

| Where | Light field | Dark field |
|---|---|---|
| Screen | `backgroundColor` | `backgroundColorDark` |
| Object `properties` | any colour: `color`, `backgroundColor`, `borderColor`, `fillColor`, `strokeColor`, `textColor`, `buttonColor`, `switchColor`, `iconColor` | the same name + `Dark` (`fillColorDark`, …) |
| Icon, live-icon rule, level header icon (firmware) | `path` | `pathDark` |
| Button (firmware and Android) | `look`, `iconPath`, `iconPathPressed` | `lookDark` (whole; only its colours differ), `iconPathDark`, `iconPathPressedDark` |
| Switch state (firmware) | `path`, `pathActive` | `pathDark`, `pathActiveDark` |
| Toggle Button (firmware and Android) | `looks`, `noneLook`, `ring`; per state `iconPath`, `iconPathPressed` | `looksDark`, `noneLookDark` (whole), `ringDark`; `iconPathDark`, `iconPathPressedDark` |
| Screen (Android) | `backgroundImage` | `backgroundImageDark` |
| Icon, live-icon rule, level icon, switch state (Android) | `path`, `activePath` | `pathDark`, `activePathDark` |

- A colour gets an `XDark` when it came from a role - even where both
  variants share a value (`onAccent` does in several themes), so an `XDark`
  says "this is a theme colour", not "this changes in dark". `"transparent"`
  and a plain hex get none; the reader falls back to `X`, which is right.
  At 24 bit every screen carries `backgroundColorDark`.
- A path's `…Dark` is only ever written beside its light path. A reader that
  still meets a lone `XDark` takes it as the dark value of `X`; an empty
  `XDark` means "use `X`".
- An object id ending in `-dark` could give a light picture the name of
  another object's dark one; the export refuses such a project with an
  error that says which file, rather than ship one picture in place of the
  other.
- A dark bitmap is baked by the designer's own bake code from the dark
  colours and the dark screen background, exactly as the designer draws
  the screen with `Dark` on. When its bytes equal the light file's, no
  second file is written and `XDark` names the light file.
- What a device derives itself (a level's track, an arc's marker, a
  switch's surface and ink, a button's pressed look) needs nothing new: it
  follows from the object's colour and the screen background, and in dark
  both are the dark ones.
- **24 bit only.** A grey (4-bit) or 1-bit export has one variant and no
  `XDark` anywhere. The export's quantiser (`quantizeColorsDeep`,
  `lib/project-zip.ts`) finds colour keys by the suffix `color`, which
  `…ColorDark` does not match; that is correct only because dark keys are
  never written below 24 bit. Whoever extends dark to other depths has to
  widen that match.
- **A device that does not know `XDark`** ignores it, as it ignores every
  unknown key, and shows light - exactly what it showed before. That is why
  this is a minor step, `systemGeneration` 1.0 → 1.1: deploy still accepts
  a 1.1 export for a device on 1.0.
- **Size.** Measured on the knob smoke-test fixture (five screens): 119,871
  bytes light, 213,473 bytes with dark - 6.0% of the 3,456 KB LittleFS of
  `default_16MB.csv` (`e2e/themes-export-size.spec.ts` keeps it under a
  quarter). It only fits because the flattened screen background is no
  longer exported (see "Static content" above in this section): with a dark
  twin of it, the same project took 116%.

### 2.4 Text placeholders - generation 1.2 (designer side 2026-09-25)

A `text` object's `properties.text` may carry placeholders that the
**device** resolves live: `Tank {topic:schaltli/state/tank/1/level:F0} %`.
Nothing else does - a level's own label is gone since 2026-09-29, and switch
states and a button's text stay literal. The full language, with
its reasons, is `docs/2026-09-25-text-placeholders.md`; the devices' side is
`docs/2026-10-05-placeholder-devices.md`; this is what a device needs.

- **Syntax:** `{namespace:path[ ?? fallback][:format]}`. Namespaces a device
  resolves: `topic:` (the last value on that topic; `topic#json.path` as for
  bindings) and `device:` (`model` - the DDF's full `name`, e.g. «Waveshare
  Knob-Touch LCD 1.8», on a phone its marketing name; `id` - the MQTT client
  id). `project:` never reaches a
  device - the export writes it in. `{{` and `}}` are literal braces.
- **Format:** `F0`-`F9` fixed decimals, `N0`-`N9` the same with a thousands
  separator, taken from the **last** `:` inside the braces only when it is
  one of those; otherwise the `:` belongs to the path. Round half away from
  zero **on the decimal digits of the payload**, never through a float. A
  value that is not a plain decimal is shown as it arrived.
- **Separators:** `decimalSeparator` and `thousandsSeparator` at the top
  level of the exported `project.json` (both exports, since 2026-10-05), one
  character each (thousands may be empty). Absent in an older export: `.`
  and `'`.
- **No value yet:** a topic nothing has arrived on since connecting takes
  the `??` fallback (a number or `"quoted text"`), or shows nothing. An empty
  message that did arrive shows empty; `??` does not apply.
- **Anything else** - an unknown namespace or field (`{device:name}` is
  reserved), `(…)`, an operator, an unterminated `{` - is drawn exactly as
  written, braces included.
- **Subscriptions:** the export declares every topic a placeholder names in
  `topics[]` (bare, without `#json.path`; one the project lacked comes as
  `type: "text"` with no examples), so a device that keeps values only for
  declared topics has them. A device that subscribes by walking bindings must
  walk these texts too.
- **Live:** a text redraws when a topic it names changes, as a bound object
  does.
- **Conformance:** `lib/placeholders/vectors.json` is the set of cases every
  implementation must pass, byte for byte. Copy it; do not edit a copy.
- **Announce** generation **1.2** in `hello` once placeholders are resolved.
  The deploy dialog warns before sending a project with `topic:` or
  `device:` placeholders to a device below it.

### 2.5 Popups - generation 1.3 (designer side 2026-10-06)

A popup is a screen opened over the current one by a button and closed again
by a tap beside it (`docs/2026-10-06-popup-screens.md`). This is what a
device needs.

- **`popups[]`**, top level, beside `screens[]` and never in it: a popup is
  not in next/previous order and not a `goto-screen` target. Each entry has a
  screen's shape - `id`, `name`, `backgroundColor`(`Dark`), `objects[]`,
  `buttonActions` - so the screen parser reads it, plus three colours the
  device may frame it in: `borderColor`(`Dark`), the theme's outline, and
  `scrimColor`, black. A popup shows no master: its objects and its
  `buttonActions` are its own, nothing merged in. In the Android bundle it
  has a `backgroundImage`(`Dark`) as a screen does, the size of the display;
  the app shows it inside the fence only.
- **`popupFence`**, top level, once per project:
  `{ "shape": "rect"|"circle", "x", "y", "width", "height" }` in display
  pixels, a circle given by its bounding square. It is the window: centred,
  80 % of the display's area, a circle on a round display.
- **Coordinates are absolute.** A popup was designed at the display's size;
  its objects are where they are on the display. Draw them as a screen's,
  without an offset or a scale. Objects outside the fence are the author's
  choice and are drawn too.
- **Drawing, in this order:** what is on the display now (the screen the
  popup opens over) stays; outside the fence it is set back - dimmed on an
  RGB display, toward `scrimColor`; on e-ink a border and a hard shadow round
  the fence instead, as a full grey wash costs a full refresh. Inside the
  fence the popup's `backgroundColor`, clipped to the fence's shape, then its
  objects. How the frame looks and whether it moves is the device's: an
  animation, if any, stays cheap - the PaperS3 shows the popup at once, the
  boards may grow a rectangle from the button to the fence and draw the
  content at the end, the app may zoom. None of this is contract; the fence,
  the clip and the objects are.
- **One at a time.** Opening a popup while one is open replaces it. Whether
  one is open is the device's own state, never on MQTT; a screen change from
  anywhere (an action, the test interface, a deploy, setup mode) closes it.
- **While one is open** taps, drags and hit tests go to its objects, and
  hardware buttons look up the popup's `buttonActions` - no fallback to the
  screen underneath. A popup without an entry for a button leaves that
  button idle.
- **The close button** (2026-10-07), on a device whose DDF gives
  `screen.popupCloseRadius` - every one: the 4.3B 24, the knob 18 (bigger
  and its round glass cuts it), the PaperS3 26, the Android app 18 dp.
  A disc of that radius in #303030 with a white X, whatever the theme, drawn
  over the popup's objects, always. Its centre is
  the fence's top right corner, on a circle the point where the diagonal to
  the top right meets the rim. A tap within 1.6 times the radius of the
  centre closes the popup, before anything under it is hit (firmware
  `src/project/PopupFence.h` `popupCloseBadgeFor`, designer `lib/popup.ts`
  `popupCloseBadge` - the same numbers).
- **Closing:** a tap on the close button; a tap outside the fence; any
  swipe, except one a settable slider or dial took (exactly as a level takes a swipe on a screen today -
  the level owns the contact from touch-down); or a `close-popup` action.
  A swipe that closes a popup does nothing else - it does not page. Closing
  shows the screen underneath exactly as it was.
- **Announce** generation **1.3** in `hello` once popups open and close. A
  device below it skips `popups[]` (an unknown key), pages exactly as before,
  and leaves an `open-popup` button doing nothing; the deploy dialog warns
  before sending a project with such buttons, naming them.

### 2.6 Live values and combined topics - generation 1.4 (designer side 2026-10-08)

Whatever changes with a value - a value in a text, an icon - is a **live
value**: one value, read through rules (`docs/2026-10-07-live-values.md`).
Several values combine into a **combined topic**, a yes/no the device works
out itself. This is what a device needs. The export writes every key below
**beside** what a 1.3 device reads, so a 1.3 device keeps showing what it
shows today and needs no change.

- **A text:** `properties.text` stays as a 1.3 device reads it (§2.4: each
  live value as the placeholder that says the same, or nothing where none
  can). A 1.4 device reads instead:
  - `properties.liveText` - the text with `{live:<id>}` where a value
    stands; `{{` and `}}` are literal braces; a `{live:<id>}` naming no live
    value of this object is drawn as written.
  - `properties.liveValues` - the object's live values (below).
- **A live icon:** an `icon` object with `properties.liveIconId` naming its
  one live value in `properties.liveValues`. Its `path` / `pathDark` (and
  `properties.assetId`) are its Otherwise icon, what a 1.3 device draws. A
  1.4 device draws the icon of the result that applies: each icon result
  carries its own `path` / `pathDark` (boards: a baked BMP; the Android
  bundle: a tinted SVG). No result, or a result without a path: draw
  nothing. A live icon is never baked into the screen's background.
- **A live value:**
  ```json
  { "id": "lv2", "source": { "namespace": "topic", "path": "heizung/timer" },
    "format": { "kind": "duration", "pattern": "h:mm:ss" },
    "rules": [ { "op": "==", "operand": "0", "result": { "kind": "text", "parts": [] } } ],
    "otherwise": { "kind": "text", "parts": [" timer ", { "value": true }] },
    "noValueYet": { "kind": "text", "parts": ["?"] } }
  ```
  - `source.namespace`: `topic` (with `#json.path` as for bindings),
    `device` (`model`, `id` - as §2.4), `project` (`name`, the top-level
    `name`), `combined` (a combined topic's name, below).
  - `format` (absent: as it arrived): `number` with `decimals` 0-9 and
    `grouped` (the project's separators, rounding as §2.4), or `duration`
    with `pattern` `h:mm:ss` | `h:mm` | `m:ss` - whole seconds, the first
    unit not wrapped (123735 s is `34:22:15`). A value that does not fit the
    format is written as it arrived.
  - **Evaluation:** nothing arrived → `noValueYet` (absent: nothing). Else
    the first rule that matches → its `result`. Else `otherwise` (absent:
    the value in its format). Operators: `==` `!=` compare trimmed text;
    `<` `<=` `>` `>=` compare plain decimal numbers - a value or operand
    that is not one matches none of them; `yes`: `true`, `on`, `yes`, `1`
    (any case, trimmed) or a number ≠ 0; `no`: `false`, `off`, `no`, `0`, an
    empty message or a number = 0.
  - **A text result:** its `parts` joined, `{ "value": true }` being the
    value in the format. An empty result leaves nothing - the space that
    goes with it is inside it. An icon result in a text reads as nothing.
- **`combinedTopics`**, top level, already in evaluation order - each after
  everything it reads:
  ```json
  [ { "id": "c1", "name": "frost", "mode": "all",
      "conditions": [ { "source": { "namespace": "topic", "path": "outside_temp" }, "op": "<", "operand": "1" } ] },
    { "id": "c3", "name": "glaette", "mode": "all",
      "conditions": [ { "source": { "namespace": "combined", "path": "frost" }, "op": "yes" },
                      { "source": { "namespace": "topic", "path": "rain" }, "op": "yes" } ] } ]
  ```
  A condition matches as a rule does. `any`: `"true"` once one matches,
  `"false"` once all have a value and none matches; `all`: `"false"` once
  one has a value and does not match, `"true"` once all match; otherwise -
  and with no conditions - no value. Compute them in the given order, after
  each message on a topic any of them reads; a condition naming a combined
  topic not computed before it reads no value. The export refuses circular
  references and more than 8 levels; a device needs no check of its own. A
  combined topic is the device's own: never published.
- **Redraw:** an object redraws when a value it reads changes - a text or
  icon through its live values, and through a combined topic every topic
  that one reads, directly or through others.
- **Subscriptions:** every topic a live value or a combined topic reads is
  in `topics[]` (bare); subscribe to those as to bindings.
- **Conformance:** `lib/live-value/vectors.json` (sections `evaluate`,
  `text`, `resolve`, `combined`) is the set of cases every implementation
  must pass, byte for byte. Copy it; do not edit a copy.
- **Announce** generation **1.4** in `hello` once live values, live icons
  and combined topics are drawn. The deploy dialog warns before sending a
  project with a live value no placeholder can say to a device below it,
  naming the texts and icons.

### 2.7 The navigator and hidden screens - generation 1.5 (designer side 2026-10-08)

A bar along one edge with an entry per screen; a tap on an entry opens
that screen (designer `docs/2026-10-08-navigator.md`). In the designer it
is an object on a master; in the export it is written once per master,
since a device knows no masters and the navigator must stand still while
the screens slide beneath it.

```json
"navigators": [
  {
    "id": "nav",
    "edge": "left",
    "thickness": 80,
    "entryLength": 96,
    "backgroundColor": "#e5e5e5", "backgroundColorDark": "#2b2930",
    "borderColor": "#cccccc", "borderColorDark": "#49454f",
    "entries": [
      { "screenId": "s-licht",
        "normal": [ { "type": "icon", "x": 24, "y": 22, "width": 32, "height": 32, "path": "assets/…", "properties": { … } },
                    { "type": "text", "x": 4, "y": 58, … } ],
        "active": [ { "type": "box", … }, { "type": "icon", … }, { "type": "text", … } ] }
    ]
  }
]
```

- **Strip:** `edge` is `top`, `bottom`, `left` or `right`; the navigator
  fills that edge of the screen, `thickness` deep. It is opaque:
  `backgroundColor` (`XDark` as in 2.3) covers whatever the screen has
  there. `borderColor` (optional, `XDark` likewise; added 2026-10-10) is a
  line 2 px wide along the strip's inner edge, towards the screen, inside
  the strip and over its entries - so the strip reads as a bar. Without the
  key there is none.
- **Light/dark switch** (optional, generation 1.6, 2026-10-11):
  `"themeSwitch": { "at": "near" | "far", "length": 40, "objects": [ … ] }`.
  Its place is `length` long along the strip, the full `thickness` across,
  cut off at the strip's start (`near`: top of a left or right strip, left of
  a top or bottom one) or its end (`far`). It does not scroll; the entries
  are laid out and scroll in what is left (`entryLength` is already of that
  part). `objects` are ordinary objects relative to the place - a switch
  reading `schaltli/state/theme` (states `light`, `dark`; a sun and a moon
  for the knob) - drawn clipped to it, its colours worked out against the
  strip's ground. A tap on the
  place publishes to `schaltli/cmnd/theme` the other of what
  `schaltli/state/theme` says: `light` while it says `dark`, else `dark`.
  The export lists `schaltli/state/theme` among the topics. A device below
  1.6 ignores the key and lays the entries over the whole strip.
- **Entries:** one per screen listed, in order. Each is `entryLength`
  along the edge and `thickness` across; entry *i* starts at
  *i* × `entryLength` − scroll from the strip's start. The open screen's
  entry draws `active`, every other one `normal`. Both are ordinary objects
  (2.1, 2.3, 2.6 - an icon may be live, a text has a font), positioned
  relative to the entry's top left and drawn clipped to the strip. A device
  draws nothing in the navigator but these objects.
- **A screen** that shows a navigator names it: `"navigatorId": "nav"`.
  One without the key shows none.
- **Scroll:** when the entries are longer than the strip, a swipe that
  starts on the navigator scrolls it and never pages, even across. After
  every screen change it scrolls as far as shows the open screen's entry.
  The last visible entry is cut off; no arrows. A device that acts on
  release (e-ink) scrolls a page of whole entries at a time.
- **Tap:** a tap on an entry acts as `goto-screen` to its `screenId`.
  Under an open popup the navigator is set back with the screen, and a tap
  on it closes the popup only.
- **Swiping:** the navigator stands still; only the screen follows the
  finger, cut off at the navigator's edge. The highlight moves when the
  swipe completes - or, on a device that animates, glides with it (since
  2026-10-18, #59; optional, nothing new in the export). The marker is the
  `box` an entry's `active` objects hold. Where a swipe leads from one
  entry's screen to another's of the same navigator, at the same scroll on
  both (`markerGlides`), a frame shows every entry `normal` and, inside the
  marker - `markerOffset` px along from the open entry's place, cut in at
  its corners row by row (`cornerInset`) - every entry `active` on the
  box's `fillColor`. Once the finger lifts it settles on the entry
  arrived at, or back on its own, over 320 ms a little past it and back
  (`markerSettle`); at rest the strip is drawn as above. Anywhere else -
  to or from a screen off the main row (2.10), to an entry the strip
  scrolls to - the highlight moves at the end. The functions are the
  designer's `lib/navigator.ts`, the cases `lib/navigator/vectors.json`.
- **Hidden screens:** `"hidden": true` on a screen takes it out of
  next/previous paging (and it has no entry). It is still a `goto-screen`
  target. A device starts on the first screen that is not hidden.
- **Conformance:** `lib/navigator/vectors.json` - the strip, entry
  rectangles at a scroll, the scroll that shows an entry, the entry under a
  point, a page of scrolling. Copy it; do not edit a copy.
- **Announce** generation **1.5** in `hello` once both are done. Below it a
  device ignores `navigators`, `navigatorId` and `hidden`: no navigator, and
  a hidden screen is paged to. The deploy dialog warns before sending,
  naming the navigators and hidden screens.

### 2.8 The energy diagram - generation 1.7 (designer side 2026-10-12)

Where the power goes: sources, storage and consumers round a bus, as a
Flow (circles with lines, dots running on them) or a Sankey (bands as wide
as their watts) - designer `docs/2026-10-11-energy-diagram.md`. The export
carries the diagram's data; the device works every place out from what its
topics say, with its port of `lib/energy-diagram.ts`.

```json
{
  "type": "energy-diagram", "id": "obj-3", "x": 40, "y": 60, "width": 676, "height": 396,
  "properties": {
    "mode": "flow",
    "motion": true,
    "fullScale": 1000,
    "fontId": "font-luRS14", "fontSize": 16,
    "valueFontId": "font-luRS18", "valueFontSize": 22,
    "textColor": "#1d1b20", "textColorDark": "#e6e0e9",
    "mutedColor": "#49454f", "mutedColorDark": "#cac4d0",
    "busColor": "#6750a4", "busColorDark": "#d0bcff",
    "idleColor": "#cac4d0", "idleColorDark": "#49454f",
    "chargeColor": "#2f9a52", "chargeColorDark": "#6fd08f",
    "dischargeColor": "#d0453f", "dischargeColorDark": "#ff8a80",
    "nodes": [
      { "id": "bus", "role": "bus", "name": "12 V", "x": 338, "y": 186 },
      { "id": "solar", "role": "source", "name": "Solar", "x": 114, "y": 52,
        "topic": "solar/power", "reverseSign": false,
        "color": "#c99400", "colorDark": "#f2c94c",
        "icon": { "size": 30,
                  "live": "assets/…", "liveDark": "assets/…",
                  "muted": "assets/…", "mutedDark": "assets/…" },
        "lines": [ { "text": "{watts} W" },
                   { "text": "today {topic:solar/yield} Wh" } ],
        "action": { "type": "open-popup", "targetScreenId": "p-solar" } },
      { "id": "battery", "role": "storage", "name": "Batterie", "x": 202, "y": 302,
        "topic": "battery/power", "chargeTopic": "battery/soc",
        "icon": { "size": 30, "charge": "…", "chargeDark": "…",
                  "discharge": "…", "dischargeDark": "…", "muted": "…", "mutedDark": "…" },
        "lines": [ { "text": "{watts} W" } ] },
      { "id": "load", "role": "rest", "name": "Verbraucher", "x": 474, "y": 302,
        "color": "#7a5af5", "colorDark": "#b39dff",
        "lines": [ { "text": "{watts} W" } ] }
    ]
  }
}
```

- **Nodes:** exactly one `bus`; any number of `source`, `sink` and
  `storage`; at most one `rest`. `x`/`y` are relative to the diagram: in
  the Flow where the circles stand; in the Sankey only their order counts,
  the order listed.
- **Watts** (`resolveEnergy`): a node's `topic` says watts as a number,
  turned round first where `reverseSign` is true. A source counts what it
  gives (below 0 counts 0), a sink what it takes, a storage its amount -
  taking while positive, giving while negative. The `rest` has no topic:
  it is what the givers give and the takers do not take, never below 0. A
  storage's `chargeTopic` says its charge in percent (the Flow's ring).
- **Places:** the Flow from `flowLayout`; the Sankey from `sankeyLayout`,
  `fullScale` the watts that fill its height; names, lines and icons from
  `flowBoxes` and `sankeyBoxes` with `fontSize` and `valueFontSize`. Every
  number a device needs is in those functions and their constants.
- **Its own switch** (2026-11-11, docs/2026-11-11-energy-mode-switch.md):
  where the export carries `modeSwitch` - `{ corner, flow: { tap, shapes },
  sankey: { tap, shapes } }`, laid out by `modeSwitchLayout` - the Sankey
  comes from `sankeyLayoutBeside`, its height less `SWITCH_TAP` (44) on the
  corner's side; the device fills each shape (`capsule` x0 y0 x1 y1 width,
  `disc` cx cy r) after the diagram, the shown mode's in `textColor`, the
  other's in `mutedColor`. A tap inside a `tap` box shows that mode on this
  display until the project is loaded again; a tap on a node still runs its
  action.
- **Colours:** a node's colour is its `color`; a storage's is `chargeColor`
  while taking and `dischargeColor` while giving. A node at 0 W is drawn
  in `idleColor` (its circle, line, bar and band). The bus is `busColor`.
  Each beside its `…Dark` as in 2.3.
- **Flow:** per node a line to the bus, `lineWidth(watts)` wide, its colour
  at 50 % opacity while it carries watts (at 0 W `idleColor`, opaque); then
  the bus, a filled circle; then each node's circle, filled with the
  screen's background, a 3 px ring in its colour. A storage's line ends at
  its track's outer edge; with a `chargeTopic` it has a track
  `FLOW_RING_W` (10 px) wide round its circle, opaque, in `trackColour` of
  its colour and the screen's background (the colour at `TRACK_ALPHA`), drawn
  over the line's end, and on it, from the top clockwise, its charge in its
  colour, round at both ends.
- **Sankey:** the bands first, each column of a band one colour
  (`waveColour` of its colour towards the screen's background), then the
  bus (a rectangle) and the bars (rounded outside, square towards the
  band). With nothing flowing every bar and the bus are 3 px, and no band.
- **Labels:** the name in `fontId` and `mutedColor`, drawn as written - no
  placeholders; then up to three lines, the first in `valueFontId` and
  `textColor`, the others in `fontId` and `mutedColor`, each one row
  (`rowStep` of the font above it) lower. A line is a text's live text
  (2.4, 2.6: `text`, and `liveText` with `liveValues` where it has live
  values). Before it is resolved, **`{watts}`** is replaced with the
  node's watts as worked out above, whole: negative for a storage that
  gives, `-` while its topic has said nothing; the rest's is always a
  number. The rows align in their box as its `align` says.
- **Icons:** baked per look on the screen's background (the Flow's circle
  is filled with it), `icon.size` square, drawn at the box the core
  gives. In the Android bundle each look is the icon's SVG tinted in its
  colour, as the app takes any icon. `iconAssetId` beside `icon` names the
  designer's asset they were baked from, for a reference render; a device
  ignores it. A node with watts draws `live` (a storage `charge` or
  `discharge`), at 0 W `muted`. A node without `icon` has none.
- **Motion** (`motion: true`): in the Flow, dots of radius `DOT_R` in the
  node's colour run on each line that carries watts, `dotGap(watts)` apart,
  all at `DOT_PACE` - from the node to the bus while it gives, back while
  it takes (`advanceDots`, `dotsOnLine`). A storage's dots run on into its
  track (`storageDots`): entering the charge bar, along its longer branch,
  fading, drawn its colour mixed `BAR_DOT_LIGHT` towards white; entering
  the empty track, the shorter way to the bar at `TRACK_DOT_ALPHA`, gone in
  the bar; giving, the same path backwards; drawn over the track. In the
  Sankey every band's wave
  moves by `advanceWave`. A device steps as often as it can; the picture
  depends only on the phase. `motion: false`: phase 0, still.
- **Tap:** in the Flow within `FLOW_NODE_R` of a node's centre, in the
  Sankey on its slot on its side (`nodeAtTap`): runs the node's
  `action`, the same actions a button has. The bus has none; without an
  action a tap does nothing.
- **Topics:** every node's `topic` and `chargeTopic`, and what its lines
  read, are in the export's `topics`.
- **Conformance:** `lib/energy-diagram/vectors.json` - resolving, the
  Sankey's bars and bus, the Flow's lines and labels, the boxes, the dot
  gaps and dots, the wave. Copy it; do not edit a copy.
- **Declare** the type `energy-diagram` in the DDF once the diagram is
  drawn; the deploy dialog refuses a project with one for a device whose
  DDF does not list it, as for any type. The 4.3B and the app also
  announce generation **1.7** with it; the knob draws it at 1.4 (it lacks
  the navigator of 1.5 and 1.6), so a deploy asks for the type, not the
  generation (2026-10-12).
- **Motion:** a device that animates nothing says `screen.motion: false`
  in its DDF (the PaperS3); it draws every diagram at phase 0, dots
  included, and the designer draws it so too, its preview still.

### 2.9 Local topics - feature `local-topics` (designer side 2026-10-13)

A topic the display keeps itself - designer
`docs/2026-10-13-local-topics.md`. A switch or a button writes it,
anything that reads a topic reads it, and it never leaves the device: each
display has its own value (which look a page shows, which tab is open).

```json
"topics": [
  { "id": "t-view", "topic": "local/energie/view", "type": "text",
    "examples": ["flow"], "local": true, "initial": "flow" },
  { "id": "t-soc", "topic": "schaltli/state/battery/soc", "type": "numeric", "examples": ["64"] }
],
…
{ "type": "button-group", "properties": { "topic": "local/energie/view", "writeTopic": "local/energie/view", … } },
{ "type": "switcher", "properties": { "topic": "local/energie/view" }, "children": [ … ] }
```

- **Which topic is local:** one in `topics[]` with `local: true`. Only the
  declaration says it, never the name: `local/…` is a convention, and a
  topic nobody declared is never local. A name is compared without its
  `#path`.
- **Never on the broker:** a device does not subscribe a local topic, and
  does not publish a write to it - a switch, a button group, a button's
  send-mqtt action, a level, an energy node's action alike.
- **A write is a value:** writing a local topic sets its value at once, as
  if it had arrived: combined topics (2.6) are worked out again, and what
  reads it is drawn again. A switch's pending state ends at once - no
  answer is awaited.
- **Start:** at boot and after every deploy each local topic has its
  `initial` (a string, as every value); without `initial` it has no value
  yet (§4, «No value until one arrives»). The value is never kept across
  a restart.
- **Declare** `"local-topics"` in the DDF's `supportedFeatures` (§1) once
  the firmware does all of the above. The deploy dialog asks it of a
  device for a project with a local topic, as it asks for an object type:
  a board without it is brought up to the release first where the
  designer's copy of its DDF lists it, else refused; an app is asked to
  update. Not a generation: the generation counts up linearly, and the
  knob (1.4) and the PaperS3 (1.6) would never reach it. A device that
  has every part of this contract announces generation **1.8**.
- **Below it** a device ignores `local` and `initial`: it subscribes the
  topic and publishes its writes, shared by every display.

### 2.10 The screen graph - feature `screen-graph` (designer side 2026-10-18)

Screens lie beside, above and below each other, and a swipe goes to the
neighbour in its direction - designer `docs/2026-10-17-screen-graph.md`.
The main row runs left to right; each screen of it may have one screen
docked above and one below, as a page's history lies below the page. **A
device computes nothing**: the designer writes out who lies where, and
what every swipe does.

```json
"mainRow": ["s-energie", "s-licht", "s-wasser"],
"screens": [
  { "id": "s-energie", "neighbours": { "right": "s-licht", "down": "s-verlauf" },
    "pullTabColor": "#807d84", "pullTabColorDark": "#96919b",
    "buttonActions": {
      "swipe-left": { "type": "next-screen" },
      "swipe-up": { "type": "goto-neighbour", "side": "down" } }, … },
  { "id": "s-verlauf", "hidden": true, "back": "up", "neighbours": { "up": "s-energie" },
    "buttonActions": { "swipe-down": { "type": "goto-neighbour", "side": "up" } }, … }
]
```

- **The main row:** `mainRow` lists the ids of the screens in it, in
  order. `next-screen` and `previous-screen` walk it and nothing else,
  wrapping at its ends; on a screen off it they go from the place of the
  screen it is docked on. A device starts on `mainRow[0]` (the first
  screen that is not hidden, as before: a docked screen is exported with
  `hidden: true`, so a board below this section pages past it).
- **Neighbours:** a screen's `neighbours` maps `up`, `down`, `left` and
  `right` to the id of the screen lying there. Only screens docked on
  each other are neighbours: two histories side by side under two pages
  are not, and neither lists the other. The main row is a ring, as
  `next-screen` walks it: right of its last screen lies its first, left
  of its first its last (2026-10-30; a row of one screen has no
  neighbour beside it). So a swipe from the last page to the first
  follows the finger and has a pull tab like any other; a device needs
  nothing new for it. A screen off the main row has
  `back`, the edge its way back lies at (`up` for a history below its
  page).
- **`goto-neighbour`:** `{ "type": "goto-neighbour", "side": "down" }`
  shows `neighbours[side]`; with none there it does nothing. The designer
  writes it only towards a screen off the main row; between two screens of
  the main row it writes `next-screen` or `previous-screen`, which every
  device knows. A button or software button may carry it too.
- **Swipes:** each screen's `swipe-up`, `swipe-down`, `swipe-left` and
  `swipe-right` in `buttonActions` are already decided - the screen's own
  action, else the neighbour that swipe pulls in (swiping up shows the
  screen below), else the master's. A device runs the one action, as for
  any button; it never looks at `neighbours` to decide a swipe.
- **Following the finger:** a device that slides the screen sideways now
  (knob, 4.3B, the app) slides it up and down too, wherever the swipe
  leads to a neighbour (as for the pull tab, below): the neighbour comes
  in from that edge. Only what lies
  beside the navigator moves; the navigator stands still (2.7). Let go
  short of the threshold, the screen springs back. A device without
  motion (`screen.motion: false`, the PaperS3) jumps.
- **A swipe belongs to what it starts on:** one that starts on a slider,
  a dial or the navigator is theirs, as now; a press on a button or a
  switch is theirs too. No special case for a swipe from the very edge.
- **The pull tab:** on every edge a swipe leads to a neighbour from, the
  device draws a short bar over the screen; nowhere else. A swipe leads
  to `neighbours[side]` when its action is `goto-neighbour` to that side,
  `goto-screen` naming that screen, or - on a screen of the main row, the
  neighbour in it too - `next-screen` towards `right` or
  `previous-screen` towards `left`. So an own swipe action that does
  something else there has no tab. The same rule says when a slide
  follows the finger.
  - **Where:** in the content area, what moves: the screen less the
    navigator's strip (its `edge`, `thickness` deep). A box 32 × 4 px
    (4 × 32 on the left and right edges) with corners round by 2 px - drawn
    as a `box` with `cornerRadius` 2 is (2.1) - centred on that edge of
    the area (rounded down), its outer side 6 px from it.
  - **Colour:** each screen's `pullTabColor` (`pullTabColorDark` on a dark
    screen, 2.3), solid: the designer mixes the theme's muted text into the
    background and brings it to the colour depth.
  - **Nudge:** a device with motion moves all of a screen's tabs towards
    the middle and back once every 5 s: round(6 × sin(π t / 800 ms)) px
    for the first 0.8 s of each period, then still. While the test
    interface is on, the tabs stand still at rest, so a snapshot never
    catches one half way.
  - **Drawn into the screen's picture**, so a tab slides with the screen.
  - The cases: designer `lib/screen-graph/vectors.json` (the edges, the
    content area, the box, the nudge, the colour) - copy it, do not edit a
    copy.
- **The navigator's «←»:** on a screen with `back` the navigator lists no
  screens: it has one entry, at the place of the first, drawing
  `navigators[].back["<edge>"]` - ordinary objects (an icon of an arrow,
  no name) laid out as an entry's `normal` objects are, where `<edge>` is
  the opposite of `back`, the side the screen lies on (a history below its
  page, `back` up: `down`). The arrow drawn points to `back`, where the page
  lies (since 2026-10-18; before, it pointed to `<edge>` - the key is the
  same, a device does not tell). A tap on it shows `neighbours[back]`. The export
  carries `back` on a navigator only for the arrows its screens need.
- **The screen menu goes:** a device that declares `screen-graph` no
  longer offers the device action `showScreenMenu` (§5); swiping, the
  navigator and the knob's map (`docs/2026-10-17-screen-graph.md`,
  decision 15) take its place.
- **Declare** `"screen-graph"` in the DDF's `supportedFeatures` (§1) once
  the firmware does all of the above. The deploy dialog asks it of a
  device for a project with a screen off the main row, as it asks for
  `local-topics` (2.9): a board without it is brought up to the release
  first where the designer's copy of its DDF lists it, else refused; an
  app is asked to update. A project that is one row needs nothing of it.
  A device that has every part of this contract announces generation
  **1.9**.
- **Below it** a device ignores `mainRow`, `neighbours`, `back` and
  `goto-neighbour`: it pages the screens that are not hidden, as before.

### 2.11 Scaled values - feature `scaled-values` (designer side 2026-10-26)

A number the device scales itself, read or written - designer
`tasks/ha-templates-stage2-plan.md` (decisions 1-4), from Home Assistant
templates such as `{{ value_json.speed * 3.6 | round(2) }}` or
`{"brightness":{{ value * 2.55 }}}` (`docs/2026-10-26-ha-templates.md`).
No template reaches a device: only a fraction, an offset and a number of
decimals.

- **The arithmetic** (`lib/scaled-value.ts`, to be ported line by line):
  `value × numerator / denominator + offset`, rounded half away from zero
  to `decimals`, written as a plain decimal (`"45.0"`, `"-3"`, never
  `"-0"`, never the project's separators). Integers only, no float:
  - `numerator`, `denominator`: integers, |each| ≤ 1 000 000,
    `denominator` ≥ 1.
  - `offset` (absent: `"0"`): a plain decimal of at most 6 places, |whole
    part| < 10^12. `decimals`: 0-6, at least the offset's places.
  - The value: a plain decimal (`[+-]digits[.digits]`, spaces around
    allowed; no exponent, no comma) of at most 12 significant digits and 9
    after the point.
  - The product and the result stay below 10^12.
  A value or a scale outside any of this gives **no value** - never a
  wrong one. Every step fits in a signed 64-bit integer.
- **A scaled topic** is a third kind of combined topic (2.6), in
  `combinedTopics` and its evaluation order like the others:
  ```json
  { "id": "c1", "name": "wind_kmh", "mode": "scale", "conditions": [],
    "scale": { "source": { "namespace": "topic", "path": "weather#wind" },
               "numerator": 18, "denominator": 5, "offset": "0", "decimals": 1 } }
  ```
  Its value is its source's scaled; no value while the source has none or
  scales to none. It is read as `combined:wind_kmh` wherever a combined
  topic is - a live value, a condition (which may compare it as a number),
  another scaled topic - and is never published.
- **A write format** on a `slider` or a `dial`
  (`properties.writeFormat`, beside `writeTopic`):
  ```json
  "writeFormat": { "text": "{\"brightness\":{value}}", "numerator": 255, "denominator": 100, "decimals": 0 }
  ```
  What is published to `writeTopic` is `text` with every `{value}` replaced
  by the value set - scaled first where any of `numerator`,
  `denominator`, `offset` is present (absent ones: 1, 1, `"0"`; `decimals`
  absent: 0). Only `{value}` is special; every other brace is written as it
  stands. A value that scales to none publishes nothing. What is drawn and
  the asked value (§4, «A level a finger can set») stay the unscaled
  number. No write format: the number alone, as before.
- **Conformance:** `lib/scaled-value/vectors.json` (sections `scale`,
  `write`, `combined`) is the set of cases every implementation must pass.
  Copy it byte for byte; do not edit a copy.
- **Declare** `"scaled-values"` in the DDF's `supportedFeatures` (§1) once
  the firmware does all of the above. The deploy dialog asks it of a device
  for a project with a scaled topic or a write format, as it asks for
  `local-topics` (2.9): a board without it is brought up to the release
  first where the designer's copy of its DDF lists it, else refused; an
  app is asked to update. Not a generation.
- **Below it** a device does not know `mode: "scale"` - such a combined
  topic has no value there - and publishes the bare number: why the
  deploy dialog asks first.

### 2.12 A ring's number as a duration - feature `duration-display` (designer side 2026-10-28)

Asked for the Autoterm's runtime: a countdown should be seen to run, as
1:23:29 rather than 84 (minutes) beside 90.

- **`displayValue: "duration"`** on a `gauge` or a `dial` (beside "none",
  "percentage", "value"): each number in the ring's middle - the commanded
  one and the measured one in brackets under it, as for "value" (§4) - is
  its value as **whole seconds written h:mm:ss**: the live value's
  `h:mm:ss` duration (§2.6, `formatDuration` in `lib/live-value.ts`):
  hours not wrapped, minutes and seconds two digits, a fraction cut off,
  `0:05:09` for 309. A value that is no number of seconds (negative, not a
  number) is written as it came. The ring itself is drawn from the value
  as ever; only the text changes. Bars and sliders do not take it.
- **Declare** `"duration-display"` in the DDF's `supportedFeatures` (§1)
  once the firmware writes it. The deploy dialog asks it of a device for a
  project with such a ring (`lib/duration-display.ts`), as it asks for
  `scaled-values` (2.11). Not a generation.
- **Below it** a device writes the bare number of seconds.
- **Conformance:** the `gauge` specimen writes its numbers this way.

### 2.13 Charts - feature `charts` (designer side 2026-10-29)

Values over time (`docs/2026-10-16-charts.md`, the model there in full;
`lib/chart.ts`). Designer side only so far: no device draws a chart yet.

- **The object** `"chart"`, at its x, y, width and height like any object.
  `properties` as the spec's «Data model» - `mode` ("time" or "per-day"),
  `days`, `scroll`, `left` and `right` axis (`scale` "auto", "fixed" or
  "at-least", `min`, `max`, `unit`), `zones`, `legend`, `fontId`,
  `dateFontId` (the days' names in the row above the plot, over time; absent
  means `fontId`; 2026-10-30), `series` - and as every object's colours: `textColor` (axis labels, legend),
  `mutedColor` (quiet text), `lineColor` (the grid), each with its `XDark`
  (§2.3).
- **A series** is plain: `source` (`{ kind: "topic", topic }`, the topic
  with any `#path`, or `{ kind: "balance" }` - minus the sum of the other
  series in its `stack`, worked out by the device step by step), `name`,
  `valueKind` ("level", "power", "state"), `onMeans` for a state (a list of
  `{ op, value }`, any true means on, compared as a live value's rule,
  §2.6), `invert`, `factor` (shown = raw × factor), `unit`, `decimals`,
  `draw`, `stack`, `axis`, `color` and `colorDark` (hex), `range`,
  `dailyValue`, `annotations`. A zone carries `color` and `colorDark` too.
  The export never sends what the spec says is never stored (a `sum` on
  anything but power, `bars` outside per-day mode and so on), so a device
  need not check.
- **The screen's time range**: `timeRange` on a screen ("1h", "6h", "24h",
  "7d"), the span its charts open with; absent means 24h. Every chart on a
  screen shows the screen's range.
- **What a chart reads**: the recorder's retained history topics, never the
  series' own topic - `schaltli/history/<topic>/day/<YYYY-MM-DD>`,
  `.../recent`, `.../recent6`, `.../daily` and `schaltli/history/now`, their
  payloads as the spec's «What the recorder lays on the broker».
  `schaltli/history/now` carries the recorder's clock (`time`), its zone's
  name (`tz`) and `days`: the last 31 days and tomorrow, each `{ date, start }`
  with the unix second it began. A device takes every midnight from this
  table (it has no zone database); a date outside it is a whole number of
  24-hour days from the nearest it holds (`lib/chart-window.ts` DayTable). The
  `<topic>` is the series' topic, its `#` written `~` (`historyName`,
  `lib/chart.ts`): `ble/orion/in_volts#value` reads
  `schaltli/history/ble/orion/in_volts~value/…`. Whether a recorder is
  there says the retained `schaltli/history/recorder` (`state` "online" or
  "offline").
- **Declare** `"chart"` in `supportedObjectTypes` and `"charts"` in
  `supportedFeatures` (§1) once the device draws them. The deploy dialog
  asks both of a device for a project with a chart, or a screen with a time
  range (`chartsFeature`, `lib/chart.ts`). Not a generation.
- **On deploy** the designer lays retained
  `schaltli/history/wants/<instance>`: what this display's charts ask the
  recorder to record (`historyWants`). The device does nothing with it.

### 2.14 Guard - feature `guard` (designer side 2026-11-15)

docs/2026-11-15-guard.md. A `switch`, `button-group`, `toggle-button` or
`button` with `properties.guard: true` needs a deliberate gesture before it
changes. Beside it the export writes `guard`, the geometry, in the same
coordinate space as the object's own `x`/`y` (lib/guard.ts `exportedGuard`):

```jsonc
"guard": {
  "cover": { "x", "y", "width", "height", "radius" },  // the outline the cover fills
  "travel": 27,                                     // px the cover must pass to lock in
  "lock":  { "x", "y", "size" },                    // button, toggle-button
  "badge": { "cx", "cy", "r", "lock": { "x", "y", "size" } }  // button-group
}
```

At rest the control is drawn as without a Guard, plus the lock, whole pixels:

- **switch**: on the knob in place of its state icon, whichever state:
  `size = max(8, trunc(4r / 5))`, at `(cx - trunc(size/2), cy - trunc(size/2))`,
  in the knob look's `onKnob`.
- **button, toggle-button**: `lock`, in the shown face's `ink`.
- **button-group**: the badge, a disc `roundRect(cx - r, cy - r, 2r, 2r, r)` in
  the switch look's `chosen`, the lock in its `onChosen`.

The lock (`guardLockRuns`) and the double arrow (`guardArrowRuns`) are runs per
row; the lock is built from the `fillRoundRect` spans of §2.1 `clip`.
`lib/fixtures/guard-spans.json` is the reference.

On touch: a finger down on a guarded control that is not unlocked shows the
cover over `cover` - the two yellows `#f5c542`/`#ebb526` in diagonal stripes
8 px wide (`floor((x + y) / 8)` odd is the second, from the cover's top left),
lock and double arrow side by side in `#3a2d00`, never themed - and owns the
contact: no tap, no pressed look, no swipe, a second finger ignored. The cover
follows the finger straight up, never down. Past `travel` it locks in at once
and slides (0.2 s) to just above the control, 55 % opaque; the control then
works as without a Guard. 5 s after locking in it falls back in 0.2 s and
fades; every change while it waits tops the time left up to 2 s. Lifted before
locking in, the cover goes; after a plain tap (moved under 8 px)
«Slide up to unlock» shows at the bottom for 1.5 s. A screen change, a popup,
the panel going dark, a reload or the control's panel closing lock it at once.
A value over MQTT changes the control as always. A device that moves nothing
(the PaperS3) draws the cover where it lies, waiting, or gone, one refresh each.

- **Declare** `"guard"` in `supportedFeatures` (§1) once the device does all of
  the above. A device without it never receives a guarded project: Deploy
  refuses it, or offers the firmware that declares it - one that ignored
  `guard` would switch on a tap.

### 2.15 Instrument styles - feature `instrument-styles` (designer side 2026-11-23)

docs/2026-11-23-instrument-styles.md. A read-only `gauge` or `bar` with
`properties.style` is drawn as a physical instrument. It keeps every property
its flat look has; beside them the export writes `instrument`
(lib/instrument-export.ts `exportedInstrument`):

```jsonc
"instrument": {
  "style": "fuel",
  "face": "assets/face-1a2b3c4d.s565",      // the static layer, baked
  "needle": {                                // the moving part (lib/needle-raster.ts)
    "pivot": { "x": 800, "y": 1200 },        // eighths of a pixel, in the object's box
    "layers": [
      { "motion": "rotate" | "translate" | "static" | "fill" | "segments",
        "shapes": [ { "poly": [[x, y], …] } | { "circle": [cx, cy, r, rInner?] }
                  | { "rect": [x0, y0, x1, y1] }               // eighths
                  | { "arc": [r, hw, from64, to64] } ],         // eighths, 1/64 degree, about the pivot
                                             // any shape may carry "t": 0..4096 (segments layer)
        "color": 63422,                      // RGB565, packed
        "alpha": 256,                        // out of 256, a body's opacity
        "soft": [180, 120, 60],              // optional: a glow/shadow field, alpha by whole pixels outside
        "dx": 0, "dy": 24,                   // optional, eighths, added after turning
        "grow": "right" | "left" | "down" | "up",   // fill layer: the way its rects grow (default right)
        "gradient": { "to": 64480, "axis": "x" | "y", "start": 12, "length": 180 },  // optional
        "clip": [x0, y0, x1, y1] }           // optional, whole pixels, x1/y1 excluded
    ]
  },
  "sweep":  { "from": -55, "to": 55 },       // gauge: degrees at position 0 and 1, 0 = up, clockwise
  "travel": { "x": 1920, "y": 0 },           // bar: eighths the pointer moves at position 1
  "spring": { "frequency": 0.45, "damping": 1 },  // absent: motion direct
  "readout": {                               // optional: the value in digits (vfd, night)
    "glyphs": "assets/glyphs-5e6f7a8b.a8",   // the characters, baked in the style's typeface
    "chars": "0123456789.-",
    "cells": [[0, 17, 11], …],               // per char: x in the strip, cell width, advance (pixels)
    "pad": 3, "height": 31,                  // a cell starts pad left of the pen; its height
    "x": 266, "y": 186,                      // pixels in the object's box: right edge or middle, and top
    "align": "right" | "center",
    "color": 16378,                          // RGB565
    "decimals": 1
  }
}
```

**The face** (`.s565`): `"S565"`, version byte `1`, width and height as
little-endian u16, then width × height RGB565 pixels (little-endian u16, row
by row), then one mask bit per pixel (row by row, lowest bit first): 1 where
the face is drawn, 0 where what lies beneath shows (a round face's corners).
Named by content: identical faces are one file. Same in light and dark.

**Drawing at a value:** the position `at` (0..1) is the value through
`calibrationPoints`, as for the flat look (no value: 0, the needle rests on
its stop). A gauge's angle is `floor((from + (to - from) × at) × 64 + 0.5)`
in 1/64 degree; a bar's shift is `round(at × travel.x)`, `round(at × travel.y)`.
Draw the face, then each layer back to front:

- A `rotate` layer's corners turn about `pivot` by the sine table
  (`arcDirection`, §3): `S = d.x`, `C = -d.y`,
  `x' = px + ((rx·C − ry·S + 8192) >> 14)`, `y'` alike with `rx·S + ry·C`.
  A `translate` layer moves by the shift; a `static` one stays. `dx`/`dy`
  are added after.
- A `fill` layer grows to the value (2026-11-24, the rally and night
  styles). Its `rect` grows from the start edge `grow` names: right
  `x1 = clamp(x0 + shiftX, x0, x1)`, left `x0 = clamp(x1 + shiftX, x0, x1)`,
  down and up alike with `shiftY`; then it is the polygon of its four
  corners. Empty (no width or height left) it draws nothing. A `rect` in
  any other layer is that polygon as given (moved by the shift in a
  `translate` layer).
- An `arc` is a band of half width `hw` about the circle of radius `r`
  around `pivot` (+ `dx`/`dy`), with round ends, from `from64` to the end:
  in a `fill` layer `clamp(angle64, from64, to64)`, otherwise `to64`. A
  span of 0 or less draws nothing. With `u0`, `u1` the ends' directions
  (`arcDirection`) and `cross(a, b) = a.x·b.y − a.y·b.x`, a point `p`
  (relative to the centre) is in the sector when the span is 360° or more;
  up to 180°, when `cross(u0, p) ≥ 0` and `cross(p, u1) ≥ 0`; otherwise
  unless `cross(u1, p) > 0` and `cross(p, u0) > 0`. The end points are
  `e = ((r·u.x + 8192) >> 14, (r·u.y + 8192) >> 14)`. A sub-sample is in
  the band when it is in the sector and `(r − hw)² ≤ |p|² ≤ (r + hw)²`, or
  else when `|p − e|² ≤ hw²` for either end. For a soft field the
  distance from the band is, in the sector, `|isqrt(|p|²) − r| − hw`,
  outside it `isqrt(min |p − e|²) − hw`, taken at the pixel centre; 0 or
  less is inside.
- A layer with a `gradient` takes its colour per pixel:
  `gradient565(color, to, (x or y) − start, length)` (§2.1, the bar's
  gradient), the same for body and soft field.
- A layer with a `clip` touches no pixel outside `x0 ≤ x < x1`,
  `y0 ≤ y < y1`, body and soft field alike (2026-11-24, the moving-coil
  meter, whose pivot lies below its window).
- A `segments` layer holds still. Each shape with a `t` is drawn only while
  the pose's level, `floor(clamp(at, 0, 1) × 4096 + 0.5)`, is at least `t`;
  a shape without one always (2026-11-24, the VFD).

**The readout** is drawn after the needle, and shows the value itself at
once (not the needle's position on its way). Its text: the raw value as a
plain decimal number, `[+-]?(digits[.digits?] | .digits)([eE][+-]?digits)?`
with surrounding spaces allowed (no hex, binary or type letter); anything
else, none, or not finite writes nothing. Otherwise
`m = floor(|v| × 10^decimals + 0.5)` in double precision without fused
multiply-add, written as `m / 10^d`, a point and the remainder padded to
`decimals` digits, with a minus only when `v < 0` and `m ≠ 0`. The pen
starts at `x − total` (right) or `x − (total >> 1)` (centre), `total` the
sum of the characters' advances; a character not in `chars` is skipped. Each
character's cell is laid at `(pen − pad, y)`: every pixel of it mixes
`color` into what is there with `blend565`, weight `a + (a >> 7)` for the
strip's alpha `a`; then the pen moves by the advance. The strip (`.a8`):
`"SA08"`, version byte `1`, width and height as little-endian u16, then one
alpha byte a pixel, row by row. The unlit «88.8» behind a VFD's digits is in
the face. `lib/instrument-readout/vectors.json` holds formats and pictures.
- A body is filled with 4 × 4 sub-samples at eighths 1, 3, 5, 7: polygons by
  `PolygonRaster`, circles and rings sampled the same way. Its alpha is
  `alpha`, or `(alpha × coverage + 8) >> 4` on an edge.
- A `soft` layer is a field: a pixel whose centre (`8x + 4`, `8y + 4`) lies
  inside a shape takes `soft[0]`, one whose squared distance is below
  `(8k)²` takes `soft[k]`, beyond the table nothing. A polygon's distance is
  to its nearest edge (`floor(cross² / len²)` between the ends, int64); a
  circle's `isqrt(d²) − r`. Polygons of a soft layer are convex.
- Every pixel is mixed into what is there with `blend565` (§2.1, level glow).

`lib/needle-raster/vectors.json` holds the reference pictures.

**Motion:** a new value swings the needle with `spring` - a damped spring of
that frequency (Hz) and damping ratio, stopped past either end at 0.025 (a
needle hitting the pin keeps 30 % of its speed, reversed) - and comes to rest
exactly at the new position. Its transient need not match the designer's
frame for frame; the picture at rest must. Without `spring`, or on a device
that moves nothing (the PaperS3), it jumps.

- **Declare** `"instrument-styles"` in `supportedFeatures` (§1) once the device
  does all of the above. A device without it never receives a project with a
  styled instrument: Deploy refuses it, or offers the firmware that declares it.

### 2.16 Device settings - feature `device-settings` (designer side 2026-11-27)

docs/2026-11-18-device-settings.md. Every device has a settings screen of
its own, drawn by its firmware; a project only opens it and may guard it.

- **`settingsPin`** at the root of `project.json`: 4 to 6 digits as a
  string, absent for none (lib/device-settings.ts `exportedSettingsPin`).
  The device keeps the PIN of the installed project; a project without one
  removes it. With a PIN, the settings ask for it on a number pad before
  they open, however they open; three wrong lock the entry for a minute
  (not undone by closing and opening again).
  A device with no project has no PIN.
- **`open-device-settings`** (§5) opens the settings; `goto-setup-mode` is
  the same action under its old id.

- **Declare** `"device-settings"` in `supportedFeatures` (§1) once the device
  has its settings screen, opens it on `open-device-settings` and
  `goto-setup-mode`, and keeps and asks the PIN. Deploy does not refuse a
  device without it (lib/device-settings.ts `deviceSettingsUnknownNote`): it
  says that the button and the PIN will do nothing there, since such a
  firmware still has its setup access point, unguarded as before.
- Deploy also warns, never refuses, when a project has no button, key or
  swipe with the action: the device then opens its settings only on the
  setup hold (`noSettingsButtonNote`). The note names no gesture: how long
  and where a device is held is the firmware's, not the designer's.

### 2.17 Clock - feature `clock` (designer side 2026-12-06)

docs/2026-12-06-clock.md. A `clock` object shows the time, read only, in one
of ten styles (`properties.style`, with `showDate`, `showSeconds`, and for
Flip clock `animation`, for Text `dateFormat`, `datePosition`). Every style
but Text is drawn as a styled gauge is (§2.15): a baked face, the hands as
needle descriptions, the texts from a glyph strip. The export writes
`clock` beside the properties (lib/clock-export.ts `exportedClock`):

```jsonc
"clock": {
  "style": "modern",
  "face": "assets/face-1a2b3c4d.s565",       // §2.15 «S565», the same format
  "seconds": false,                          // true: redraw every second, the hands move with the seconds
  "hands": [                                 // drawn in this order, after the texts
    { "source": "hour" | "minute" | "second",
      "needle": { "pivot": {…}, "layers": [ … ] } }   // §2.15 needle; the last carries the cap
  ],
  "texts": [                                 // a date window, digits
    { "pattern": "{wd} {d}",                 // tokens below
      "none": "",                            // shown while the device has no time («--:--», or nothing)
      "glyphs": "assets/glyphs-5e6f7a8b.a8", // §2.15 strip; chars, cells, pad, height, x, y, align, color as a readout's
      "chars": "0123456789 SoMDiFrSa", "cells": [[0, 9, 7], …], "pad": 1, "height": 16,
      "x": 80, "y": 99, "align": "center", "color": 42295,
      "card": { "x": 26, "y": 27, "w": 56, "h": 61,          // Flip clock only: the text's flip card, object pixels,
                "top": 8452, "bottom": 6339, "line": 0 },    // the halves' and the hinge line's RGB565
      "transition": "flip" }                 // with a card and Animation on: a change flips (below)
  ]
}
```

Style Text has no face, hands or strips. Its lines are written in the
object's own font, colour and alignment as a Live Text is, each a box a line
high, the second right below the first; its `backgroundColor` comes as
`transparent`:

```jsonc
"clock": {
  "style": "text", "face": "", "seconds": false, "hands": [], "texts": [],
  "lines": [                                 // one, or two with the date below
    { "pattern": "{HH}:{mm}  {medium}", "none": "--:--" }
  ]
}
```

A line is the font's height; without a font of the project's, the object's
height divided among the lines.

and `dateNames` at the root of `project.json`, only where a project has a
clock: the language's names and date patterns (lib/clock-time.ts
`DATE_NAMES`), days Sunday first.

```jsonc
"dateNames": {
  "dayShort": ["So", "Mo", …], "dayShortUpper": ["SO", …], "dayLong": ["Sonntag", …],
  "monthShort": ["Jan.", …], "monthShortUpper": ["JAN", …], "monthLong": ["Januar", …],
  "short": "{dd}.{MM}.", "medium": "{wd} {d}. {mon}", "long": "{WD}, {d}. {MON}"
}
```

**The time** comes from `schaltli/clock` (§4, «The clock»), never from a
clock of the device's own. Without one since the start: no hands at all, each
text shows its `none`.

**Drawing:** the face, then each text (`pattern` written with the fields of
the local time, chars not in `chars` left out), then each hand at its
source's angle in 1/64 degree, `floor(deg × 64 + 0.5)`, where with `h`,
`m`, `s` the local hour, minute, second and `s` taken as 0 when
`seconds` is false:

- hour: `((h mod 12) × 3600 + m × 60 + s) × 360 / 43200`
- minute: `(m × 60 + s) × 360 / 3600`
- second: `s × 6`

lib/clock-time.ts `clockAngles`; the cases are in lib/clock-time/vectors.json
(`angles`). With `seconds` a clock redraws every second, without once a
minute, and at once when `schaltli/clock` sets the time.

**Tokens** (lib/clock-time.ts `formatClock`): `{HH}` `{mm}` `{ss}` two digits,
`{d}` the day, `{dd}` two digits, `{MM}` the month in two digits, `{yyyy}`,
`{wd}` `{WD}` `{wdU}` the day short, long, short in capitals, `{mon}` `{MON}`
`{monU}` the month alike, `{short}` `{medium}` `{long}` the language's
patterns; anything else stays as written. Vectors: `format`, `civil`.

**A flip card** (a text with `card`): at rest the face's card, the text,
and the hinge line, one pixel across the card's middle row (`y + h / 2`,
integer), inset 2 px each side. With `transition: "flip"` a change of its
text is drawn in 8 frames over 300 ms, the card alone redrawn: frames 0-3
the new upper half, the old lower half and over the upper half the old upper
half squashed toward the hinge to 3/4, 1/2, 1/4 and nothing of its height
(the flap filled with `top`); frames 4-6 the new upper half, the old lower
half and over it the new lower half grown from the hinge to 1/4, 1/2, 3/4
(filled with `bottom`); frame 7 at rest. A row of a flap takes the strip row
`hinge - 1 - floor((hinge - 1 - y) × full / flap)` above the hinge,
`hinge + floor((y - hinge) × full / flap)` below it. lib/flip-raster.ts
`drawFlip`; firmware FlipRaster.cpp and Android FlipRaster.kt are its ports.
Nothing outside the region being redrawn is touched.

**E-paper** decides for itself (docs/2026-12-06-clock.md, decision 21): the
PaperS3 draws no seconds hand and no text with `{ss}` (`:{ss}` taken out of
a Text line, `--:--:--` shown as `--:--`), redraws once a minute whatever
`seconds` says, and switches a flip card at once. The export is the same as
for any other device.

- **Declare** `"clock"` in `supportedFeatures` (§1) and in
  `supportedObjectTypes` once the device keeps the time from
  `schaltli/clock` and draws a clock's face, texts and hands. Deploy refuses a
  device without the feature, naming the clocks.

### 2.18 Device topics - DDF key `deviceTopics` (designer side 2026-12-29)

A value the device itself supplies, read like any topic: the charge of its
battery - designer `docs/2026-12-29-device-battery.md`. The DDF lists what a
device supplies (§1), and the designer offers exactly that, once «Display
battery» is switched on in the project's settings:

```json
"deviceTopics": [
  { "topic": "device/battery", "type": "numeric", "unit": "%", "examples": ["80"] },
  { "topic": "device/charging", "type": "boolean", "examples": ["true"] }
]
```

| Topic | Value |
|---|---|
| `device/battery` | a whole number, 0 to 100 |
| `device/charging` | `true` while current flows into the battery, else `false`; full on the cable is `false` |

A project that reads one has it in `topics[]`:

```json
{ "id": "t-bat", "topic": "device/battery", "type": "numeric",
  "examples": ["80"], "device": true, "local": true }
```

- **Which topic it is:** one in `topics[]` with `device: true`. As for a
  local topic only the declaration says it, never the name: a broker's own
  `device/battery`, declared without it, is a topic like any other.
- **Never on the broker, and read-only:** a device does not subscribe it, and
  a write to it does nothing - not published, the value not changed.
- **A new value** goes the way of a write to a local topic (§2.9): combined
  topics are worked out again, and what reads it is drawn again. A value that
  did not change redraws nothing.
- **No value** (§4, «No value until one arrives») until the device has
  measured one, and again once it finds no battery: a value can go away. A
  device without a battery has none for either topic.
- **After a deploy** the value the device has is there at once. It is the
  device's, not the project's, and there is no `initial`.
- **Not a feature Deploy refuses for.** The export writes `local: true` beside
  `device: true`: firmware that has local topics and not this ignores
  `device`, neither subscribes the topic nor has a value for it, and the place
  stays empty. Deploy names the topics the device's DDF does not list and
  deploys. A device that lists a topic supplies it, or has no value for it.
- **A DDF lists what the device can measure**, not whether a battery is
  connected: a board with a battery connector lists both. An app lists them
  where the system reports a battery.

## 3. Rendering parity rules — non-obvious, each cost real debugging time

These came out of a real HIL campaign on the e-paper target (15177/18008
→ 0/0 differing pixels across 6 fixed bugs — see `hil/README.md` and
memory `project-pixel-perfect-mismatch`). Any new renderer should assume
these apply rather than rediscover them:

1. **Draw order is background → border → text, text always last.**
   Drawing the border after text lets it erase glyph ink wherever a
   descender reaches the box's bottom row.
2. **u8g2's `setFont()` silently resets font mode to opaque** on every
   call — a one-time `setFontMode(1)` at startup does not survive past the
   first font change. Reassert transparent mode after every `setFont()`.
3. **Don't trust `getUTF8Width()` for cursor advance** — it doesn't equal
   what a real `print()` actually advances by (~1px off). Do a real
   dry-run `print()` through a zero-area-clipped throwaway instance to get
   the true width, and apply a `+1px` cursor-bias offset on top (u8g2
   draws ink 1px left of nominal cursor) — both together, not separately.
4. **Quantize colors to the declared `colorDepth` before drawing**, don't
   draw literal CSS colors a 1-bit/4-bit target can't represent as-is
   (`lib/color-depth.ts` `parseColor()` on the designer side).
5. **1px strokes need a 0.5px alignment offset** to land pixel-crisp
   instead of anti-aliased across a pixel boundary (`strokeRect` centers
   the stroke on the path by default).
6. **A line/arrowhead's own bounding box is degenerate for perfectly
   horizontal/vertical lines** (0–1px in one dimension) — anything that
   sizes a partial-redraw buffer off `x/y/width/height` alone will clip an
   arrowhead that paints perpendicular to the line, well outside that box.
7. **Shorten the line body toward each arrowhead end by a constant
   fraction of the arrowhead's own length** (not a fixed pixel amount) —
   otherwise a thick line's straight edges poke out past the arrowhead
   triangle's tapering sides at high `strokeWidth`.
8. **The very first MQTT-triggered partial redraw after boot may need to
   escalate to a full render** (e-paper ghosting-clear convention) — if a
   firmware does this, know that it blocks `mqttClient.loop()` for the
   duration, so other topics published in the same batch can arrive after
   the render already started. Don't rely on a fixed sleep to work around
   this; expose a way to poll "has this specific value actually been
   applied yet" instead (§6).

Whether all 8 apply to a non-e-paper renderer varies (a color LCD has no
ghosting, so #8 may not apply at all) — but #1–#5 and #7 are drawing-model
issues independent of display technology and should be assumed to apply
anywhere u8g2 + a designer-parity goal are both in play.

## 4. MQTT contract

`topics[]` (project-wide): `{id, topic, type: "numeric"|"string"|"boolean"|"json", examples[], subtopics[]}`.
For `type: "json"`, `subtopics[]` pulls named fields out of one payload via
a JSONPath *subset* (member/index access only — no wildcards, recursive
descent, filters, slices, unions): `"temp"`, `"$.temp"`, `"nested.temp"`,
`"readings[0].value"`. An object binds to a specific field via the
composite string `"<topic>#<path>"` stored in its own `properties.topic`.

A topic with `local: true` is never on the broker: never subscribed, its
writes never published (§2.9). So is one with `device: true`, which the
device supplies itself (§2.18).

A device must implement the same JSONPath subset identically on-device —
see `ProjectLoader::extractJsonField`/`tokenizeJsonPath()` in the e-paper
firmware, mirrored by `lib/json-path.ts` on the designer side, as the
reference parser to port rather than reinvent.

### No value until one arrives

Every topic starts empty on the device - `examples[]` are for designing, not
initial values - and stays empty until a message arrives. An empty value
(empty or whitespace only) draws nothing of the value, per type, identically
in the designer's live preview (`hasNoValue()` in `lib/render-screen.ts`):

| Type | Without a value |
|---|---|
| `text` with a placeholder | the text around it, the placeholder empty - or its `??` fallback |
| `live-icon` | no icon |
| `bar`, `slider` | the empty track and its frame, plus the header's name and icon; no fill, no handle, no number |
| `gauge`, `dial` | the track only - no fill, no setpoint marker, no number |
| `switch`, `button-group` | no state marked (index -1), even one whose `readValue` is empty |
| `switcher` | the first panel in drawing order (zIndex, then id), whatever the conditions |
| `live-line` | not drawn |

Conformance checks it on every install before publishing anything: the
device must report `""` for each topic through `/api/topic-values` and match
the designer's render of `""` pixel for pixel (decided 2026-09-15,
`docs/2026-09-15-live-data.md` decision 6).

### Shared state and command topics

Values a whole installation shares, independent of any one device, live
under two reserved names (decided 2026-09-15, `docs/2026-09-15-live-data.md`
decisions 2-4):

- `schaltli/state/<group>/<n>/<value>` — **retained, no expiry**. The last
  known value, so a panel or a live preview that connects shows it at once,
  also after the broker restarts. Published by whatever integrates the
  installation's controller - the designer ships one under `integrations/`,
  which publishes a value only when it changed.
- `schaltli/cmnd/<group>/<n>` — **not retained**. A command passes once;
  nothing lies on the broker to fire again later, so no expiry is needed
  (and a 3.1.1 client could not set one).

English, lower case, and no manufacturer or product name in either, so a
design built against them can be shared. A project binds to them like to any
other topic; a device needs to know nothing about them.

**Reserved:** no device may use `state` or `cmnd` as its `clientId`, and no
state or command topic has exactly three levels ending in a device leaf
(`hello`, `status`, `deploy`, `deploy-status`, `firmware`) - the designer
subscribes to `schaltli/+/<leaf>` for the topics below and would take such
a topic for a device.

### Light or dark: `schaltli/state/theme` (theme-topic, 2026-09-25)

One answer per installation to "light or dark?" - spec
`docs/2026-09-25-theme-topic.md`, export side in §2.3.

- `schaltli/state/theme` — **retained, no expiry**, `light` or `dark`.
  Absent means `light`: an installation that never switched shows light.
- `schaltli/cmnd/theme` — **not retained**, `light`, `dark` or `toggle`.

Only the installation's integration publishes the state, as with every
state value: the VanPi bridge (`integrations/vanpi/`) answers the command
with the retained state (`toggle` from the last state it published; none
yet counts as light, so the first toggle gives `dark`). Without it,
whatever integrates the installation publishes `schaltli/state/theme`
retained itself; a device never does, and a Theme switch on a screen only
sends the command.

A colour device (24 bit: the knob, the 4.3B, Android) subscribes to
`schaltli/state/theme` and, while it says `dark`, draws every `XDark` in
place of its `X` (§2.3); on `light`, on anything else and without the topic
it draws light. A grey or 1-bit device (PaperS3, e-paper) ignores the topic:
it has one variant. Built in `device-switch` (2026-09-26): the knob and the
4.3B from firmware 2781bc4 (`src/project/ThemeVariant.h`, a debug setter
`/api/debug?set=theme=dark|light`), the app from c48acd6
(`data/ThemeVariant.kt`); older ones show light whatever the topic says.

### A level a finger can set

A `slider` is a `bar` a finger can set and a `dial` a `gauge` a finger can
set: the same shapes, one straight and one bent, with a `writeTopic` and a
`step`. Since 2026-09-20 the type says which is which
(`docs/2026-09-20-control-split.md`); before that one type carried both and
the write topic alone decided (2026-09-17,
`docs/2026-09-17-settable-level.md`). What a device must do with one:

| Property | Meaning |
|---|---|
| `writeTopic` | Where a set value is published, not retained. Absent: the object is read-only, and must not catch a touch at all - a finger on it belongs to whatever gesture the screen makes of it. |
| `writeFormat` | What is published: a text around the value, the value scaled first (§2.11, feature `scaled-values`). Absent: the number alone. |
| `step` | What a set value snaps to (default 1). A fan that takes tens gets 10, a heater's target 0.5. Only what a *finger* sets snaps; a reported value is drawn as it arrives. |
| `setpointTopic` | The marker's own value: the installation's target, where it has one. |
| `markerColor`, `markerWidth`, `markerStyle` | **Arc only, and gone from the bar.** A bar's handle has no look to choose: it is the fill's own colour and always the same shape (see "The shape of a level"). A bar carrying these properties from an older project simply ignores them. |

The rules, in the order they matter:

1. **A press sets the value under the finger, a drag follows it, the release
   publishes what it settled on.** A board that cannot follow a finger - the
   PaperS3, where every frame is a full e-ink refresh - takes the position
   the finger lifted at and publishes once.
2. **The position becomes a value by inverting `calibrationPoints`**: the
   same interpolation the fill uses, read the other way, clamped to the outer
   points. Those outer points are therefore the settable range: a heater
   calibrated 12..35 cannot be set outside it. A calibration that rises and
   falls has no inverse; the designer warns about one on a settable object.
3. **The finger moves the marker, not the fill.** The fill keeps showing what
   the installation reports. What was asked for is drawn as the marker, wins
   over an older `setpointTopic` value while it stands, and is dropped the
   moment a message arrives on the topic the request was about - that
   setpoint topic, or the read topic where there is none. No timeout: an
   installation that is asked again every couple of seconds corrects a lost
   command by itself.
4. **A request is about a value, not about an object.** Two bars bound to one
   dimmer both show it - which matters on a device that redraws regions: it
   has to repaint every object showing that value, not only the one under the
   finger.
5. **A drag that began on a settable level belongs to it**: no page turn, no
   tap dispatch on release.

While a drag is being followed, publishes are coalesced to at most one every
250 ms, and the release always publishes the final value.

Conformance covers all of it: a drag per type, the value that must arrive on
the write topic, and a photograph of the glass afterwards compared against
the designer rendering the same pair - marker at what was asked, fill at what
was reported.

### The shape of a level

A `bar` - and a `slider`, which is the same shape - is not a rectangle a
device may fill as it likes. Its
geometry is fixed to the pixel, because conformance compares the photograph
against the designer's own render and any renderer that invents its own
arithmetic fails that comparison. Decided 2026-09-19; the reasoning is in the
designer's `docs/2026-09-19-slider-look.md`.

The one source of truth is `lib/level-shape.ts` in the designer, mirrored
line for line as `src/project/LevelShape.h` in the firmware. A new target ports
that file; it does not re-derive it. Everything in it follows from the object
alone - no font is loaded and no text measured - for two reasons: a finger has
to know where the bar ends in order to become a value, and four renderers have
to reach the same integers.

What it lays out:

- **The track** is a pill `barThickness` px thick across the bar (16 when
  unset), never more than the room there is. It does not follow the object's
  size. A bar that can have a handle (a `writeTopic` or a `setpointTopic`)
  takes a band of 11/4 of the thickness across - Material's 44 on its 16 - with
  the track centred in it; the handle spans that band, is 1/11 of it wide, and
  has a gap of 3/22 of it either side. A read-only bar's band is just the
  thickness. The band is centred across a vertical bar; a horizontal one sits
  directly under its header (one empty row below the text) or, without a
  header, centred. What the object has beyond the band stays empty. Along the
  bar the inset stays the 4 px it has always been - that is what a finger's
  position is measured against, and changing it would silently change what
  every existing calibration means.
- **The fill** is the measured value; the **handle** is the commanded one.
  There is one handle or none, it always overhangs the track, and the gap is
  always cut around it - wherever it stands, in whichever run. A read-only bar
  has no handle at all. There is no second form for a setpoint that cannot be
  dragged: a stroke that means "settable" has to look the same everywhere.
- **Only outer ends are round.** Where a run meets the gap, or where fill meets
  track, the end is square - Material's 2 dp inner corner taken to its limit.
  Rounding both ends makes two runs curve away from each other and leaves a
  notch that reads as a handle nobody can grab.
- **A header line** exists when the object carries a `label` or an icon. It is
  exactly one line of the object's *font* - its ascent plus its descent, never
  the object's `fontSize`, which the designer does not keep in step with the
  font - and takes the top of the rectangle; one empty row follows, then the
  bar gets the rest. The object never grows by itself. All text on the line
  stands on one baseline, `header.y + ascent`. The icon sits at the left edge,
  square and as tall as a capital (the font's CAP_HEIGHT, which is the capital
  H's glyph height), with its *ink* - not its box - filling that square and
  standing on the baseline; it arrives baked that way. The commanded value is
  right-aligned at the object's right edge at its measured width; the measured
  one, in brackets and in the next smaller font of the family (two thirds of the
  line), sits immediately to its left and only when the two differ; the name
  gets what is left and is the one that is clipped when the line is too short.
- **The number's column** beside a bar with no header is five digit widths, a
  digit being 0.62 of the font's line height, capped at 40 % of the object. It
  is a guess on purpose, because it decides where the bar ends and so what a
  finger means; the text in it is clipped to the column.
- **The colours** are one: `fillColor`. The object has no background (it sits on
  the screen's) and no border, and the unfilled track is not set but worked out,
  per channel, as `background + trunc((fill - background) / 2)` - `trunc`
  because C++'s integer division truncates toward zero, which is toward the
  background - and then quantised by the panel's own depth. Both inputs are
  quantised first. Black on white is 128, which lands on white in 1-bit and on
  `#888888` in 16 greys; white on black is 127, which lands on black.
- **The outline** exists only where that track comes out the same as the
  background - all of 1-bit - because a track you cannot see is not a track. It
  is the run's own outer pixel in the bar's colour with the inside painted the
  track's colour over it, so the fill and the outline share an outer edge. It is
  *open* at an end that was cut (by the handle's gap, or where the fill hands
  over): it stops straight, with no rounded cap and no closing stroke. It is
  never drawn as a ring behind the run - that is what made every run end in a
  cap at the handle.

The icon is **not** part of the flattened background. It is baked as its own
bitmap and named in the object's top-level `path`, and the object's own
renderer blits it - because no firmware reads the flattened background, because
`renderLevelIndicator` fills its own rectangle before anything else, and because
a partial redraw refills the region with the screen colour. Only pixels an
object paints itself survive a drag.

### Deploy-flow topics

Implemented on both e-paper and M5 Dial as of 2026-08-10 (M5 Dial:
`DeployManager.h`/`.cpp`, wired up in `main.cpp`'s `setupWiFi()`/`onMqttMessage()`).
This is the reference to port when adding self-deploy to a new device — the
topic/payload shapes below plus, more importantly, the "Implementation
gotchas" checklist after it. Every one of those gotchas came from a real bug
found on real hardware during the M5 Dial port; skipping any of them
reproduced the same failure mode there.

Under `schaltli/<clientId>/...` (`clientId` = firmware's own client id,
e.g. `"EPaper-" + MAC`, `"M5Dial-" + MAC`):
- `status` — retained, `online`/`offline` (offline = MQTT Last Will).
- `hello` — retained,
  `{deviceId, firmwareVersion, firmwareBuild?, systemGeneration?, ddfHash?, url?, platform?}`,
  republished every (re)connect.
  - `platform` is optional and says what kind of target this is - the same
    word the DDF's `device.platform` uses. A board omits it, and an absent
    one reads as `firmware`, exactly as the DDF reads it. It is repeated here
    because the designer has to act on it before any DDF is fetched: a phone
    has no firmware this designer could offer it, so the deploy dialog says
    where the app comes from instead of showing a release, an upload and an
    update badge that nobody could use (2026-09-21).
  - `ddfHash` says the device self-announces its DDF and is the identity of
    exactly those bytes (§1): `sha256` of the zip, first 16 hex characters,
    lowercase. Compute it in the build step that emits `ddf_zip.h` — it
    hashes the bytes it just wrote, so it cannot drift from them. A device
    without it is skipped by the designer's "Announced Devices"
    auto-discovery (`components/device-scan-section.tsx`). **The designer
    verifies it**: bytes that hash to something else are refused rather
    than cached, so an announcement that lies is visible instead of
    silently poisoning the designer's copy.
  - `url` is **gone** (2026-10-14, #70): it named where the device served
    its zip over HTTP. The designer still fetches from it when an older
    device sends one; a device of this contract never does.
- `ddf/get` — not retained, any payload, published by the browser when it
  needs this device's description: no retained `ddf` on the broker, or one
  whose hash is not the `hello`'s `ddfHash`. The device answers by
  publishing `ddf`. Nothing asks twice for the same hash in one session.
- `ddf` — **retained**, the DDF zip's raw bytes (about 300 KB), published
  by the device only when asked on `ddf/get`, so the next designer to
  connect finds it without asking and a reconnect sends nothing. A board
  streams it from flash (PubSubClient `beginPublish`/`write`/`endPublish`,
  so its 1 KB buffer is enough). The browser posts the bytes to the
  designer's `/api/ddf/upload`, which checks them as `/api/ddf/fetch` does.
  A broker with a message size limit below that refuses it - the designer
  then says no description arrived.
- `recovery/get` / `recovery` — the same pair for the project a device
  keeps for recovery (the «recover» dialog): not retained, answered once;
  an empty `recovery` means the device has none. Until 2026-10-14 this was
  `GET /recovery-project` on the test interface.
- `test-interface` — retained, `{url}`, where this device's test interface
  answers (§6), for HIL only: published while it is switched on, emptied
  while it is off. HIL finds a board by it now that `hello` names no
  address (`hil/device-mqtt.js`).
- A payload larger than PubSubClient 2.8 can announce (it builds the
  remaining length from a `uint16_t`, so 64 KB) is written with a header of
  the device's own: a 293775-byte description went out announced as 31631
  bytes, and the broker dropped the connection on the rest
  (schaltli-firmware `MqttClient::beginLargePublish`, 2026-10-14).
  - `systemGeneration` is optional, `"major.minor"`, and declares what this
    firmware can read (`lib/system-generation.ts`). The deploy dialog checks
    it *before* uploading a project zip, so a device on an older major says
    so in the dialog instead of refusing the download afterwards where only
    its own logs would show it.
- `deploy` — retained, `{deployId, url, crc32}`, published by the browser.
  `url` points at a project zip the device downloads over plain HTTP;
  `crc32` is the zlib/miniz CRC32 of that zip's raw bytes.
- `deploy-status` — not retained, `{deployId, state, percent?, error?}`,
  published by the device through
  `downloading → download_complete → verifying → applying → rebooting`,
  or `error`/`busy`/`up_to_date`. `percent` (0-100, integer) is read
  directly by the designer's progress view (`install-progress.tsx`;
  without it the bar only pulses). Report it during `downloading` and
  `applying`, from 0 to 100 and counted in bytes, whenever it has changed
  but at most twice a second: a burst of publishes silenced the topic
  altogether once. Keep it coming: the dialog counts the seconds since the
  last message and says so after 30 (#95, 2026-12-12).
  A display that cannot hold its picture while the flash is written (the RGB
  panels) says what is coming for three seconds and then shows black until
  the restart; every other one says «Installing project» or «Firmware
  update» throughout.

### Device name and device commands (`device-name`, `device-commands`, `dimming`, 2026-12-02)

Spec `docs/2026-12-02-device-name-and-commands.md` (#87, #88).

**The name.** Every device has a name of its own, set in its device
settings or from the designer: 1 to 31 characters of `a-z`, `0-9` and `-`,
no `-` at either end, not `all` (`lib/device-name.ts`, firmware
`src/settings/DeviceName.h`, app `settings/DeviceName.kt`, one table of
cases); 31 because ESP-IDF cuts a DHCP hostname there. Unset, it is
`schaltli-` and the MAC hex that ends the client id (`schaltli-e4b0c2a8f1d0`),
the app's own client id on Android. It is the DHCP hostname
of a board and the address of the commands below; the **client id does not
change** and every topic above stays under it.

- `hello` gains `name` (always, the default included) and `project`:
  `{name, exportedAt}` from the installed `project.json`, left out without
  a project. The Android app sent the phone's model in `name` until
  2026-12-02; it now sends it in `model`, and `name` is the device name on
  every device.
- `name/set` - not retained, `{requestId, name}` from the designer; an
  empty name means the default. The device refuses a name that breaks the
  rules or that another device carries while it is online (it subscribes
  to `schaltli/+/hello` and `schaltli/+/status` for that), stores and
  applies a good one without a restart (hostname, WiFi and MQTT reconnect)
  and answers on
- `name/result` - not retained, `{requestId, ok: true, name}` or
  `{requestId, ok: false, error}`, then a fresh `hello`.
- A device never renames itself. A name another online device carries is
  shown in the alarm tone on its settings' main page.
- **Declare** `"device-name"` once the device does all of this; the designer
  offers «Rename» only then.

**The commands**, addressed by the name so a replacement device with the
same name takes them over:

- `schaltli/cmnd/device/<name>` - not retained, plain text: `restart`,
  `display-on`, `display-off`, `dim <0-100>`, `idle`. Anything else is
  logged and ignored.
- `schaltli/cmnd/device/all` - the same for every device, except `restart`,
  which is ignored there.
- `schaltli/state/device/<name>/display` - **retained, published by the
  device itself**: `on`, `off`, `dim <n>` (lit at n percent, n < 100) or
  `idle` (its night screen shown, whatever its brightness), on every change
  whatever caused it and on every connect. **The one exception**
  to «only the integration publishes under `state`» (Shared state and
  command topics above).
- `display-off` makes the display dark, from its night screen too; a touch
  wakes and is swallowed. `display-on` wakes as a touch does. `dim n` holds
  until a restart, a wake comes back at n; `dim 0` is `display-off` and
  keeps the last level. On the night screen `dim n` holds only until the
  wake.
- **The night screen** (docs/2026-12-06-night-screen.md, `idle`
  2026-12-06): after «Idle after» untouched a device does «Then» - dark, or
  a screen of the project lit at «Idle brightness» (full on a device
  without `dimming`). `idle` does it at once. The first touch there only
  wakes, to «On wake» or the screen shown before («Last screen»); MQTT
  values do not wake it. «Wake mode» applies only where the light was off.
  A device boots on «On wake» if set, else the first screen of the main
  row (§2.10). An AMOLED device shows a moving «Screen saver» after 24 h
  untouched with the panel lit, and still says `on`.
- **Retained commands never run.** PubSubClient cannot tell a callback that a
  message was retained, so a board publishes an empty retained message to
  `schaltli/cmnd/device/<name>`, `schaltli/cmnd/device/all` and its
  `name/set` on every connect *before* subscribing (as it clears `deploy`);
  an empty payload does nothing. The app reads the retain flag instead.
- On a rename the device leaves the old command topic, empties its old
  state topic and publishes under the new name.
- The settings PIN guards none of this: whoever may write to the broker can
  deploy anyway.
- **Declare** `"device-commands"` once the device takes these, and
  `"dimming"` if it lights at levels between off and full. One without
  `dimming` lights at full for any `dim n > 0`. A device with no light (the
  PaperS3) takes `restart`, `idle` and `display-on` (a wake from its night
  screen), and says `on` or `idle`, never `off`.

### The clock: `schaltli/clock` (`clock`, 2026-12-06)

docs/2026-12-06-clock.md, decisions 1-8. A device has no clock a Clock (§2.17)
may show; it follows this topic, on every device, the app included.

- **`schaltli/clock`**: the local time as RFC 3339 with its offset,
  `2026-12-06T10:25:00+01:00`. Fractions of a second are allowed and ignored;
  the offset is required, `Z` means UTC; anything else is dropped. Not
  retained. A source (the VanPi bridge, the recorder) writes it every full
  minute and when it starts.
- **`schaltli/clock/get`**: empty, published by a device after every connect;
  a source answers on `schaltli/clock` at once.
- The device runs on from the last message on a monotonic clock (on a board
  the 64-bit esp_timer, not `millis()`) until it restarts. Every message
  corrects it, a step back included: the seconds hand may then tick back.
- Parsing, running on and the fields: lib/clock-time.ts `parseClock`,
  `clockNow`, `clockFields`, with the cases in lib/clock-time/vectors.json
  (`parse`, `runOn`, `civil`), which firmware and app test against.
- **Test interface** (§6): a board answers `/api/debug?set=clock` with its
  clock (`has`, `local`, `pinned`, `received`, `dropped`, `asked`);
  `clock=pin:<payload>` sets it and ignores the broker until `clock=unpin`,
  `clock=none` pins «no time», `clock=ask` asks again. The app the same on
  `GET /api/clock?set=…` (hil/clock-sync.js).

### Implementation gotchas (found porting this to M5 Dial, 2026-08-10)

Every item below fixed a real, reproduced bug. Treat this as a checklist
when wiring deploy onto a new device, not just historical trivia:

1. **Clear the retained `deploy` trigger first, before any other
   processing.** `deploy` is retained so a browser-initiated deploy still
   reaches a device that's mid-reconnect. But that means the trigger stays
   on the broker forever until something clears it — and a successful
   deploy ends in `ESP.restart()`, so on the very next boot the device
   resubscribes, immediately receives the *same* retained trigger again,
   and redeploys — an infinite deploy→reboot→redeploy loop. Fix: publish
   an empty payload with `retain=true` to the `deploy` topic as the very
   first thing the handler does after parsing the JSON, before checking
   busy state, before downloading, before anything else.
2. **Never call `publish()` from directly inside the MQTT message
   callback.** The callback runs nested inside the MQTT library's own
   `loop()`/receive-processing call stack, which on constrained libraries
   (e.g. PubSubClient) may share a single RX/TX buffer between incoming
   and outgoing packets — publishing from inside the callback risks
   corrupting whichever packet is still being parsed. Defer the actual
   handling: set a flag + stash the payload in the callback, then act on
   it from the next iteration of the main `loop()`, after the MQTT
   library's own `loop()` call has fully returned.
3. **Audit any "clear all subscriptions" helper for device-level vs.
   project-level topics before adding a device-level (deploy) subscription
   to it.** This was the actual root cause on M5 Dial: project-loading
   code called a `clearSubscriptions()` convenience method to drop the
   *previous* project's MQTT topics before subscribing to the new
   project's, but that method had no concept of "device-level" topics and
   silently unsubscribed `deploy` too — moments after `deploy` had just
   been subscribed during the same boot. The device was only ever
   listening on `deploy` for the brief window before that wipe: long
   enough to usually catch an already-retained trigger (delivered
   essentially with the SUBACK) but never a genuinely live one published
   later during normal operation. Symptom looked exactly like "works if I
   reset the device, never works otherwise" — that pattern is a strong
   signal to check for exactly this bug. Fix: re-subscribe to `deploy`
   immediately after any project (re)load path that clears subscriptions,
   or better, give the MQTT wrapper a real distinction between
   device-level and project-level subscriptions so project reloads can
   never touch the former.
4. **Set a generous MQTT keepalive, especially on a shared/busy broker.**
   Short keepalives (e.g. PubSubClient's 15s default) make a device
   disproportionately sensitive to any transient broker/network hiccup —
   observed as frequent reconnect churn on a broker also serving a dozen+
   other clients (e.g. Home Assistant's `mqttthing` integrations) at 60s
   keepalive. A device that spends a meaningful fraction of its time
   mid-reconnect will intermittently miss live-published (non-retained)
   messages during exactly those gaps. Match whatever the busiest/most
   reliable other clients on the same broker already use (60s worked
   here) rather than trusting a library default.
5. **Verify the download with the same CRC32 the browser computed**,
   over the raw downloaded bytes, before installing anything — this catches
   truncated/corrupted downloads distinctly from install-time content
   errors, which matters when reporting `error` state back to the deploy
   dialog.
6. **Check the deploy payload's target device ID against this device's own
   ID before installing**, if the project zip carries one (peek the zip's
   own manifest without fully installing first) — protects against an
   in-flight deploy meant for a different device on the same broker.

When debugging "device confirms `publish()` returned true but the
subscriber never sees it" symptoms: don't trust confirmation the message
*left* the device as confirmation it *arrived* — verify directly on the
broker itself (e.g. `mosquitto_sub -h localhost -t 'schaltli/#' -v` run
over SSH on the broker host, not over the network path the device/browser
use) to rule out delivery-layer issues independent of anything device-side.

### Firmware-update topics

Added 2026-09-15 (`docs/2026-09-15-firmware-ota.md`); implemented in
`schaltli-firmware`'s `FirmwareUpdater` for the knob, the 4.3B and the
PaperS3. Optional for a device - one that does not subscribe simply never
answers, and the designer's dialog stays on "Downloading" or "Offline".
Shaped like the deploy flow on purpose, and every gotcha above applies to it
the same way, the first two especially.

- `hello` gains `firmwareBuild` (optional): the identity of the running
  build. The designer compares it with the release it ships to decide
  whether to point out an update. Schaltli firmware generates it from git:
  `fw-YYYY.MM.DD.N` on a release tag, `fw-YYYY.MM.DD.N-<commits>-g<hash>`
  after one, `-dirty` for uncommitted changes (`lib/firmware-build.ts`
  parses exactly these). Any other string counts as older than every
  release. `firmwareVersion` stays free text for humans.
- `firmware` - retained, published by the browser:
  `{updateId, url, sha256, size, deviceId, build?, force?}`. `url` points at
  the image on the designer itself (never a public address - a device may
  have no internet), `sha256` is lowercase hex of the whole image, `size`
  its length in bytes.
- Progress goes out on the same `deploy-status` topic, with `deployId`
  carrying the `updateId`, through the same states:
  `downloading` (with `percent`) → `download_complete` → `verifying` →
  `applying` → `rebooting`, or `error` / `busy` / `up_to_date`.

What a device must do, in this order:

1. **Clear the retained trigger** (empty payload, `retain=true`) before
   anything else - an update ends in a restart, and a trigger left on the
   broker updates the device again after every one.
2. **Run it from `loop()`, not from the message callback** (gotcha 2).
3. **Refuse cheaply first:** a `deviceId` that is not this device's is an
   `error` before downloading; unless `force` is true, a `build` equal to the
   running one is `up_to_date`.
4. **Stream the image into the OTA slot that is not running**, hashing it
   as it arrives. Do not buffer it in RAM or on the filesystem.
5. **Check everything before committing:** the byte count against `size`,
   the SHA-256 against `sha256`, and that the image was built for this
   device (see below). Only then make the new slot the boot slot. Until that
   step the running slot stays bootable, so every failure must leave the
   device on its current firmware: report `error`, put the screen back, do
   not restart.
6. **`rebooting`, a short delay so it leaves, then restart.** After the
   restart, publish `hello` with the new `firmwareBuild`.

**Every image names the device it is for.** Schaltli firmware compiles the
string `<<schaltli-image device=<DEVICE_ID>>>` into each image
(`FirmwareImage.h`) and refuses - over MQTT and over `POST /api/firmware`
alike - an image whose bytes do not contain its own. A firmware for another
board has a perfectly valid chip header, and a board running the wrong
firmware may need a cable to recover. The designer reads the same marker to
refuse a mismatched file before sending it (`imageDeviceId()`), so a
third-party firmware that wants the dialog's file upload to accept its
images must carry the marker too. It guards against mistakes, not intent:
the network is the trust boundary, as it is for deploys.

## 5. Hardware input contract

Every exported screen carries its own `buttonActions` object (button id ->
`ButtonAction`) - that is **the only place firmware ever needs to look**.
There is no project-wide default level anymore: what used to be
`HardwareButton.defaultAction` (a single fallback shared by every screen)
was deleted 2026-08-16 in favor of master-screen inheritance (§1's
`ProjectScreen.isMaster`/`masterScreenId` - already used to merge a master's
*objects* into every screen that references it). A master screen can define
its own `buttonActions`; any normal screen assigned to it inherits them
unless it sets its own entry for the same button id - and the designer
resolves that inheritance **at export time** (`lib/project-zip.ts`,
mirroring how it already flattens a master's objects into each screen), so
the exported `buttonActions` per screen is always the final, already-
resolved answer. Firmware's `getButtonAction(screenIndex, buttonId)`-style
lookup does not need to know the master mechanism exists, exactly as it
already doesn't need to know about master *objects*.

Each `ButtonAction`: `type: "next-screen"|"previous-screen"|"goto-screen"|
"send-mqtt"|"open-device-settings"|"device-action"|"adjust-level"|"open-popup"|
"close-popup"|"goto-neighbour"` (an absent entry for a button
= no configured action; every button still sends a generic button-press MQTT
notification regardless). `goto-screen` needs `targetScreenId`; `send-mqtt`
needs `mqttTopic`+`mqttMessage`; `open-device-settings` opens the device's
own settings screen (docs/2026-11-18-device-settings.md) and was
`goto-setup-mode` until 2026-11-27 - the designer writes only the new id
(it maps the old one when a project is opened), a device understands both,
so a project already on it keeps working; `device-action` needs `deviceActionId` (see
the registry below); `adjust-level` needs `targetObjectId` and `direction`
(see below); `open-popup` needs `targetScreenId`, the id of an entry in
`popups[]`, `close-popup` nothing (see below), and `goto-neighbour` a `side`
(`up`, `down`, `left`, `right`; the screen graph, 2.10). A software button's
`properties.action` takes the same shapes.

### Opening and closing a popup (`"open-popup"`, `"close-popup"`, 2026-10-06)

`{ "type": "open-popup", "targetScreenId": "<popup id>" }` opens that popup
over the screen shown now, replacing one already open;
`{ "type": "close-popup" }` closes the one open and returns to the screen
underneath. The designer exports `open-popup` only while its target is a
popup; a device that meets one whose id is not in `popups[]` does nothing.
Drawing, closing by tap and swipe, and which actions apply while a popup is
open: §2.5. **Compatibility:** an additive minor, generation 1.3 - firmware
that does not know the types ignores them, as it ignores any unknown type.

### Adjusting a slider or dial (`type: "adjust-level"`, 2026-10-04)

`{ "type": "adjust-level", "targetObjectId": "<id>", "direction": "up"|"down" }`:
one press - on the Knob, one detent of the ring - moves a level one step and
writes the absolute value, so the receiver never has to understand
«increment» (`docs/2026-10-04-ring-adjust.md`).

- **Target:** a `slider` or `dial` on this screen, or a `switcher` - then the
  first `slider` or `dial`, in object order, of the panel it shows now. No
  such object showing: the press does nothing. The designer exports the
  action only while its target exists.
- **One step:** the object's `step` (default 1), from the value it shows - the
  asked value while one is held for its marker topic, else the reported one.
  With no value yet (after a restart, before the installation said anything)
  a press does nothing. The range is the smallest and largest calibration
  point value (default 0-100). At either end nothing is written; no wrapping.
- **The write:** exactly what a finger's release does - the asked value is
  drawn at once, the value is published to `writeTopic` (not retained), and
  reports are held back until one matches or 2500 ms pass. While a finger
  holds a level, a press is ignored.
- **Several detents at once** - what a fast turn piles up while the screen is
  being drawn - are one jump: one picture, one write of the value they reach.
  A slow turn is one write per detent (decided 2026-10-04 at the Knob, where
  one detent costs 70-100 ms of drawing and a detent at a time lagged behind
  the ring).
- `direction` is explicit because a device knows its buttons by id, not by
  side; the designer presets it from the button's name.
- **Compatibility:** an additive minor. Firmware that does not know the type
  ignores it (Knob, 4.3B, e-paper and Android checked 2026-10-04). A fifth type, `"none"`, exists in the designer's
own `HardwareButtonAction` union (a screen can explicitly say "this button
does nothing here", distinct from inheriting nothing) but is a pure
designer-side sentinel - the export step strips it before it ever reaches
`buttonActions`, the same as any other button with no effective action.
Firmware never needs to parse `"none"`.

### Device action registry (`deviceActions` + `type: "device-action"`)

Everything else in the action model is something the *designer* understands
and the device merely performs. A device action is the inverse: the device
declares an id in its DDF (`deviceActions: ["showScreenMenu"]`), the designer
offers exactly those ids wherever a button action is configured and writes the
chosen one back as `{ "type": "device-action", "deviceActionId": "..." }`, and
what it actually does is entirely the firmware's business. That's what makes
an on-device capability bindable without teaching the designer a new action
type per device.

**Ids are a cross-device naming contract, which is the whole reason this
registry exists.** The same capability must carry the same id everywhere, or
a project stops being portable between two devices that both offer it. Add an
id here *and* to `lib/device-actions.ts` (the designer's label map) in the
same change - and only when a second device really offers it, rather than
speculatively.

| id | Meaning | Offered by |
|---|---|---|
| `showScreenMenu` | Open the device's own screen-switching navigator overlay. **Retired with `screen-graph` (2.10):** a device declaring that feature no longer offers it, and the designer takes it out of projects then | `waveshare-knob-1v8`, the Android app |

**Both sides tolerate ids the other doesn't know, and neither may block on
the other's version:**

- Firmware: an unknown `deviceActionId` is **skipped and logged**, never an
  error - a project may legitimately have been built against a newer device.
- Designer: an id that isn't in the registry is still **offered raw** (its
  own id as the label, `describeDeviceAction`), so a device shipping a new
  action never has to wait for a designer release to be usable.

Adding `deviceActions` to a DDF is an **additive minor** under the version
model (a new optional field - see `docs/version-model-simplification-plan.md`),
and was its first real exercise.

The designer has no way to simulate one: preview mode shows a "would run X"
toast, the same stance it already takes for `open-device-settings`, because faking
behavior it deliberately doesn't know would be a lie about what the device
will do.

Only a button's `id` (e.g. `"button-0"`) matters to firmware. `id` is
exactly the adornment SVG's own element id - not an arbitrary DDF-declared
identifier - so firmware must key its own button lookups with that same
string (§1's "Adornment SVG element conventions"). This used to be two
different strings bridged by a `device.json` `hardwareButtons[]` entry
(`id: "btn-0"` / `svgElementId: "button-0"`, plus a `name` and a `shape`,
`x`/`y`/`width`/`height`) - all of that is gone as of 2026-08-16: `name` is
now read from the SVG element's own `inkscape:label` (designer-only, never
exported - firmware has no use for a human-friendly name), and the
position/shape fields existed only to place a small status-dot overlay in
the since-deleted Project Settings > Hardware Buttons page. The designer's
live belegt/vererbt/lokal (unassigned/inherited/local) status coloring that
replaced it lives entirely in the designer (`canvas.tsx`'s `draw()`,
`lib/hardware-button-actions.ts`) - also nothing firmware needs to know
about.

**Migrated 2026-08-16, both reference devices**: `schaltli-eink`
(`Application.cpp`'s `dispatchButtonAction`) switched its
`"btn-" + String(buttonId)` formatting to `"button-" + String(buttonId)` -
a pure string-prefix change, `buttonId` itself (already the *logical*
button number, `BUTTON_PIN_MAP` in `main.cpp` handles the physical-pin
translation earlier) is untouched. Its adornment SVG's 12 button elements
were renumbered to match (old sequential `button-0`..`button-11` reading
order → the device's real physical/firmware numbering, e.g. the old
`button-0` element is now `button-10`, per the exact permutation that used
to live in its `hardwareButtons[]` `id`↔`svgElementId` pairing - see
`public/ddf/mqtt-epaper-display.ddf.zip`'s `adornment.svg`), each gaining
an `inkscape:label` (e.g. `"Button 10"`) carried over from its old `name`.
M5 Dial needed no SVG renumbering (its 3 buttons' SVG ids already matched
1:1) - just the same `"btn-" + N` → `"button-" + N` fix in `main.cpp`'s 4
call sites (§1's own M5 Dial paragraph has the ddfVersion history).

**M5 Dial specifics not yet covered by this contract as written:** the
device has a rotary encoder (2 of its 3 declared buttons are "Rotate
Left"/"Rotate Right", i.e. encoder direction, not discrete pushes) and a
touchscreen — neither has an established mapping onto the
next-screen/previous-screen/goto-screen/send-mqtt action model yet. Decide
this before wiring real button handling in firmware, not after — it
affects whether "Rotate Left" is even the right abstraction for an
encoder, versus something like a delta/scroll event type the current
`ButtonAction` union doesn't have a slot for.

### Getting back into setup mode

**Every device must offer one way into setup mode that no project can take
away, using only the device itself.** Agreed 2026-08-23 after the question
"how do I move a device to a different WiFi when I can't reach the network
it is on?" turned out to have no good answer.

The device falls back to its AP on its own when a saved network is *gone*,
so that case self-heals. The hole is the opposite one: the device connects
happily to a network you cannot reach - an IoT VLAN, a guest network, a
router you have no access to. Then the config page is on the far side of
exactly the thing you are trying to change.

`goto-setup-mode` (now `open-device-settings`) exists as a bindable action, but binding it is a decision
made while *designing a project*, and a way back into device configuration
must not depend on that. The device this was found on had four screens and
bound the action nowhere; the only remaining route was
`POST /api/forget-wifi`, which reaches setup by **destroying** the
credentials first. Having to break one setting to change another is not a
recovery path.

**The gesture: hold the primary input for five seconds.** On a touch device
that is one finger held anywhere; on a device whose primary input is a
button or an encoder, that button held. Same behaviour everywhere, whatever
the hardware - this is one of the cross-device building blocks, like
setup-time text entry.

- After **one second** a countdown appears. Releasing before zero cancels,
  and nothing else happens either: from the moment the countdown shows, the
  gesture belongs to setup mode and no project action fires on release. A
  user who lets go wanted neither setup nor the button they were resting on.
- At **five seconds** the AP starts. On a device that has no AP to start -
  the Android app brings its own network and only its broker is settable -
  the same hold opens that device's own setup instead. The gesture is the
  part that has to be the same everywhere; what setup consists of is the
  device's business (Android, 2026-09-22).
- If the display is off (see `displayOffAfterSeconds`), the touch that wakes
  it also starts the hold. Holding is unambiguous; requiring a second
  deliberate touch would just be a worse first touch.

**One finger, not several, and that is a hardware fact rather than a
preference.** Measured on the Waveshare's CST816 (2026-08-23, 15 trials):
a single finger reports continuously for as long as it is held - 223-342
samples over 1.5-2.4s - while a two- or three-finger contact is reported
for about **100ms** and then stops, however long it is actually held. The
reported count also saturates at 2, so three fingers cannot be told from
two. A multi-finger *hold* is not implementable on that panel, and a device
whose only guaranteed way into configuration depends on an unreliable
gesture has no guaranteed way in.

**While the AP is up** the device shows the SSID, the password, the config
URL, and a QR code carrying a `WIFI:` URI (`WIFI:S:<ssid>;T:WPA;P:<pass>;;`)
- phone cameras recognise that natively and offer to join, and the captive
portal then opens by itself. A URL QR code would be useless, since nothing
can reach it before joining. There is a cancel control, and a two-minute
timeout that **pauses as soon as a client connects**, so it cannot expire
while someone is typing. On timeout the device restarts.

## 6. Test interface contract (`testInterface` in the DDF) — required for HIL

```
uploadUrl, uploadMethod: "POST"|"PUT", uploadContentType: "multipart-zip"|"raw-zip"
screenSwitchUrl, screenSwitchMethod, screenSwitchBody: "form-urlencoded"|"json"
snapshotUrl, snapshotFormat: "bmp"|"png"
postRenderSettleMs
```

Only used by `hil/*/orchestrator.js`, never by the designer app itself.

**Off from the factory, on with a password** (2026-10-14, #70). The test
interface is an HTTP server, and in normal operation no device has one
open. It is switched on at the device - a board over USB, the app in its
settings - together with a password, and stays
on across restarts until switched off. While it is off nothing listens on
its port, and its retained `test-interface` topic is empty. While it is on,
every request carries `Authorization: Bearer <password>` - or `?pw=` for
what a person types into a browser, the signal mode say - and is refused
with `401` otherwise; an upload's bytes are dropped before they reach the
filesystem.

A board is switched over USB only (since 2026-11-27,
docs/2026-11-18-device-settings.md decision 15), one line at 115200 baud:
`hil-on <password>`, `hil-off`, `hil?` (schaltli-firmware
`TestInterfaceSwitch.h`). That needs the device in someone's hands; the
setup portal's switch sat behind an access point whose password is in every
firmware, and is gone. While it is on, the device settings' main page shows
a red «Test interface on», and a tap there switches it off. The password is 4 to 64 characters. HIL takes it from
`HIL_PASSWORD` in `.env.local` (`hil/device-auth.js` adds it to every
request; `hil/test-interface.js on` switches the bench's boards on with
it). The device settings a board offered at `/settings` stay in its setup
portal.

The Android app has the same switch, in its settings or over the cable
(`BrokerConfigReceiver`: `--ez testInterface true --es testPassword <pw>`,
`hil/android/test-interface.js on`), and the same rules on port 8080 - an
app may not open 80 (schaltli-android `test/AppTestInterface.kt`):
`GET /snapshot.png` (the app's own window as drawn, PixelCopy - no status
bar, no notification banner), `POST /api/tap` (`x`, `y`), `POST /api/swipe`
(`x1`, `y1`, `x2`, `y2`, `ms`), `GET /api/debug` (id, version, size,
density, awake, broker, window brightness), `POST /api/restart`, `POST
/api/device-settings` (`displayOffSeconds`; since 2026-12-06 also
`idleScreenId` «On wake», `nightScreenId` «Then», `idleBrightness`) and `POST /api/mqtt`. Since
2026-10-14 the Android HIL drives the phone through it; adb only installs.
`"{ip}"` in any URL is a placeholder the orchestrator substitutes with the
real device address. The e-paper reference exposes all of this at
`/api/project` (setup-mode only), `/api/screen` (`index=N` form field),
`/snapshot.bmp`, plus `/api/topic-values?topics=a,b,c` — a readback API
that lets the orchestrator poll "has the device's cache actually applied
these MQTT values yet" instead of guessing with a fixed sleep (built to
fix the combo-0-after-fresh-upload flakiness described in §3 point 8).

**A made-up battery** (§2.18). A device that lists `device/battery` takes
`POST /api/battery` in place of what it measures: a board `volts` and
`charging`, which then go through its curve and its smoothing as measured
ones do, afresh with every call, the app `percent` and `charging`. An empty `volts` or `percent` is no
battery. `measured=1` goes back to the real one, as a restart does.

**M5 Dial has none of this today** — no project-upload HTTP endpoint, no
forced screen-switch endpoint, no snapshot endpoint, no topic-value
readback. This is the single biggest reason no HIL/pixel-parity campaign
can start on this target yet, independent of whatever else is or isn't
wired up in the render path itself.

## 7. Existing test projects / fixtures

`hil/epaper/fixtures/build-comprehensive-test.js` generates
`comprehensive-test.zip`, a standing project exercising every object type
the e-paper firmware dispatches (box, label, MqttDataField,
level-indicator, a segmented/filleted line) except tab-control/panel and
MQTTIconField — checked into the repo (~220KB, mostly embedded BDF fonts)
so a HIL run doesn't need to regenerate it first.

MQTT test-value combinations are generated by `hil/combinations.js`, not
hand-authored per fixture: for each screen, run `max(examples.length)`
across every topic that screen's objects (including nested
`tab-control`→`panel` children) bind to; combination *i* uses
`examples[i % examples.length]` per topic; a screen with no MQTT-bound
objects gets exactly 1 combination. The orchestrator publishes each
combination, forces a render, fetches a snapshot, and does a **strict**
pixel comparison (any differing pixel fails) against the designer's own
headless render harness (`app/test-render`, driven via Playwright) as
ground truth.

**No M5 Dial equivalent fixture exists yet.** Building one (mirroring
`build-comprehensive-test.js`'s structure, covering the 8 types M5 Dial's
DDF already declares as supported) is a prerequisite for any pixel-parity
work on this target — but it's blocked on §6 first (nothing to snapshot
against without a `testInterface`).

## 8. M5 Dial — current state vs. this contract (2026-08-09)

**In place:** DDF matches firmware's actual `renderObject` dispatch
exactly (no drift) for all 8 declared types (checkpoint 2 commits, per
`screenbee-m5dial` git log). WiFi provisioning + MQTT hello/status wired
and verified on hardware (checkpoint 3). `ProjectTypes.h` mirrors the
designer's schema field-for-field, including M5-Dial-specific additions
(`path`/`pathNormal`/`pathActive` on `ScreenObject` for icon/SoftwareButton
bitmap paths — properties the e-paper firmware never needed since it never
implemented those two types).

**Done (2026-08-09, checkpoint 4):** `main.cpp` now wires `MqttClient`'s
callback to `ProjectLoader::setTopicValue()` and triggers a full
`renderScreen()` + blit whenever the current screen actually displays the
changed topic (`onMqttMessage`/`subscribeToAllTopics`/`collectTopics`/
`screenUsesTopic`, ported from `Application::onMqttMessage` et al. in the
e-paper firmware — see §3's rendering-parity list for what carried over
and what didn't, e.g. no partial-update path since a color LCD has no
e-paper ghosting cost to optimize around). **Manually verified on real
hardware**: pointed the device's MQTT config at a local broker
(`npm run hil:broker` in the designer repo) via its AP setup mode's
`/api/mqtt` form (no restart-on-save for this form specifically — a
manual reboot was needed to pick it up, unlike the WiFi-credentials form),
confirmed `hello`/`status` arrive, then published to `test/level` and
watched the on-device `Level:`/bar-fill redraw from 67% to 23% live.

**Still not wired:**
- No project-upload endpoint, no forced-render endpoint, no snapshot
  endpoint → no `testInterface`, no HIL possible yet (§6). This is also
  why the checkpoint-4 verification above was eyes-on-a-real-screen, not
  an automated test — there's nothing yet to assert against
  programmatically. Building the test-interface endpoints (suggested
  order's step 2, below) turns this into a real regression test instead
  of something that has to be re-verified by hand every time.
- Rotary encoder and touchscreen input aren't mapped onto the
  `ButtonAction` model at all (§5) — only the physical push button's
  long-press → setup-mode path exists in `loop()` today.
- ~~`MqttDataLine`, `tab-control`, `panel` are unimplemented and correctly
  left out of the DDF's `supportedObjectTypes`~~ **done 2026-08-14** — see
  §1's DDF paragraph. Touch hit-testing was deliberately NOT extended into
  nested panel children as part of this (rendering-only port) — still a
  real, open gap, see §1's "Gaps" note.

**Suggested order of work in the firmware repo**, each step individually
verifiable rather than one large jump: (1) ~~wire `MqttClient`'s callback
to `ProjectLoader`'s topic-value store + trigger `renderScreen()` on
change, verified by hand against a real broker~~ **done 2026-08-09**;
(2) ~~add the HTTP test-interface endpoints (§6) and a `testInterface`
block to the DDF~~ **done 2026-08-09, works with both STORED and
DEFLATE-compressed project zips** — see §8's Checkpoint 6 writeup for the
two miniz bugs found and fixed; (3) build the comprehensive test fixture
(§7, either compression works now) and run a first HIL pass — expect to
find real pixel-parity bugs, same as the e-paper campaign did, not zero;
(4) only then take on encoder/touch → `ButtonAction` mapping, since
that's a model extension this contract doesn't currently have an answer
for and deserves its own design pass rather than being bolted on
mid-render-work.

**Hardware note (2026-08-09):** this specific M5 Dial unit is prone to a
boot-loop (repeated `rst:0x3 RTC_SW_SYS_RST`, sometimes with `invalid
header: 0xffffffff` from the ROM bootloader in between) on marginal USB
power. Two workarounds, both confirmed to actually fix it on this unit:
hold the back button while plugging in the USB cable to force clean
download-mode entry before flashing, and/or attach a second, dedicated
power source alongside the data USB connection if the loop persists after
flashing. Try the button-hold first (cheaper); reach for extra power if
the loop continues after a clean flash. By the end of this same session
the unit had become fully unresponsive (no serial output, no network
presence, LED on, USB enumerated) after many erase/reflash/reset cycles -
**resolved and explained**: M5Burner-flashed official `M5Dial-UserDemo`
firmware came up immediately, and that official firmware *also* shows a
black screen without the extra power source attached, independently
confirming this is a genuine power characteristic of this physical unit -
not a bug introduced by this repo's own firmware, and not a brick. Always
have the extra power source attached before booting, not just before
flashing.

**Checkpoint 6 (2026-08-09): HIL test-interface endpoints, all 4 working,
including DEFLATE-compressed project uploads.** `TestInterfaceServer`
(`screenbee-m5dial/src/TestInterfaceServer.*`) implements §6's contract -
unlike the e-paper firmware, every endpoint (including project-upload) is
always-on once WiFi connects, not gated to a setup mode, since this
device has no "field deployment hardening" story yet to protect.
`POST /api/screen`, `GET /snapshot.bmp` (24-bit BMP straight from the
live RGB565 canvas buffer), and `GET /api/topic-values` are
hardware-verified working. `POST /api/project` (multipart zip upload,
`ProjectInstaller` ported from the e-paper firmware's miniz-based
extractor) **works end-to-end for both STORED and DEFLATE-compressed
zips, verified on real hardware** (uploaded, installed to
`/PROJECT/project.json`, survived a reboot).

**The DEFLATE-extraction crash - root-caused and fixed.** What looked
like one deep bug across most of this session's debugging was actually
two separate, real bugs, both in the vendored `miniz` library (now
vendored directly in `lib/miniz/` instead of fetched from git, so the fix
could be applied as a source patch - see `lib/miniz/miniz_zip.c`'s patch
comment on `mz_zip_reader_extract_iter_new()` for the exact change):

1. **A genuine upstream miniz bug.** `mz_zip_reader_extract_iter_new()`'s
   out-of-memory cleanup path calls `m_pFree()` on `pState->pRead_buf`
   unconditionally. For an in-memory archive (`m_pState->m_pMem` set -
   which every use in this codebase is, since `mz_zip_reader_init_mem()`
   is always used), `pRead_buf` is a raw pointer *into* the caller's own
   zip-bytes buffer, never something `m_pAlloc` returned - freeing it
   passes an arbitrary interior pointer to `free()`, corrupting the heap.
   `mz_zip_reader_extract_iter_free()` guards the equivalent free with an
   `m_pMem` check a few hundred lines later in the same file; this OOM
   path just never had it. Only reachable when the dictionary-window
   allocation below fails, which is why it went unnoticed upstream and
   why every earlier hypothesis in this session's history (stack size,
   task isolation, miniz version, output-buffer padding, unaligned
   access, JTAG-caught "`pZip->m_pState` already invalid at entry") never
   found it - all of those were investigating the *symptom* (heap
   corruption manifesting somewhere nearby) without knowing an OOM path
   existed at all.
2. **A heap-fragmentation problem exposing bug (1).** `pWrite_buf`, the
   32KB DEFLATE dictionary window, needs one *contiguous* heap block. By
   the time a project upload reaches this code, WiFi + WebServer +
   LittleFS have fragmented the heap enough that no 32KB block survives -
   confirmed via `heap_caps_get_largest_free_block()`: 100KB+ total free,
   ~45KB largest contiguous block. This allocation failure was *always*
   happening on DEFLATE entries; bug (1) is what turned "cleanly return
   NULL" into "corrupt the heap and crash." A dedicated FreeRTOS task
   with its own large stack was tried as a fix for this and made it
   *worse* (the task's own stack is itself a large contiguous
   allocation, competing for the same scarce blocks) before being
   removed entirely.

**The fix (`ProjectInstaller.cpp`'s `useDictReservingAllocator()`):**
patch bug (1) directly in the vendored miniz source, and reserve both
fixed-size buffers DEFLATE extraction needs - the 32KB dictionary window
and the ~9.5KB iterator-state struct, both always the same compile-time
size - as padded **static** buffers (BSS, not heap) handed out by a
custom `mz_pAlloc`. Static memory is reserved once at link time and never
competes with runtime heap fragmentation, which is what actually made
the 40KB-task/padded-heap-allocator approaches tried first unreliable.
The padding around each buffer (4KB on each side, pure BSS so effectively
free) exists because `tinfl_decompress()` was independently confirmed
(via a padded-canary probe, no JTAG needed - malloc a buffer with a
known 0xCC-filled guard region on each side, extract, then check whether
the guards are still intact) to write 100-270+ bytes past the end of
whichever of these two buffers it's currently touching, during normal,
successful DEFLATE decompression. That overrun's exact source line was
never pinned down - JTAG hardware watchpoints on this board's dual-core
USB-JTAG repeatedly armed without ever firing, a dead end independent of
the two bugs above - but with generous static padding on both buffers it
lands in dead space instead of corrupting anything, which is sufficient
without needing the exact instruction.

One more thing the fix required: `mz_zip_reader_extract_iter_free()`'s
own return value is not trustworthy as a success/failure signal even
after both fixes above - `ProjectInstaller.cpp` computes its own CRC32
over the extracted output (via `mz_crc32()`) and compares against
`fileStat.m_crc32` instead of trusting miniz's internal bookkeeping.

Net result: `TestInterfaceServer::runValidateAndExtractOnDedicatedTask()`
was removed entirely (no longer needed - the static buffers fixed the
fragmentation problem the dedicated task existed to work around, and
extraction now runs inline on whatever task handles the HTTP request,
same as normal project loading always has).

**Follow-up above, resolved 2026-08-10 (was more severe than first
diagnosed):** what looked like a narrow edge case for unusually small
project files turned out to be a **deterministic failure on every single
boot, for every project regardless of size** - `ESP.getMaxAllocHeap()` at
this point in boot (right after WiFi connects, before this call) measured
the exact same 31732 bytes across every boot captured on this unit, never
fluctuating, always 1036 bytes short of the hardcoded 32768 floor. Found
while building the M5 Dial HIL fixture (§8 below): even a 598-byte
single-object test project failed to load after a successful install.
Fixed by lowering the floor from 32768 to 4096 in both
`ProjectLoader::parseJSONFromFile()` and `parseJSON()` - the `fileSize *
1.5` sizing this floor was layered on top of already scales with actual
content, so a fixed 32KB minimum was never protecting against anything
real for small projects, just guaranteeing failure on this unit's actual
available headroom.

## 9. M5 Dial HIL fixture + two more real bugs (2026-08-10)

Continuing from checkpoint 6 above: `hil/m5dial/` (designer repo) now
exists, mirroring `hil/epaper/`'s own structure -
`hil/m5dial/fixtures/build-comprehensive-test.js` (hand-built project
covering box/label/MqttDataField/level-indicator/line/icon/MQTTIconField -
7 of the 8 types the DDF declares; SoftwareButton excluded, its bitmap is
baked by the designer's export pipeline with shadow/border/label text
composited in, not reproducible by hand the way the others are — **updated
2026-08-14**: `line` now exercises fillet/thick-stroke/arrowheads, and
MqttDataLine + tab-control/panel were added once `ColorScreenRenderer`
gained them, bringing coverage to 10 of the DDF's now-12 declared types;
SoftwareButton and the newer `Switch` type remain uncovered for the same
bake-not-reproducible-by-hand reason — **5/5 HIL pass, 0/57600 differing
pixels, verified against real hardware same day**) and
`hil/m5dial/orchestrator.js` (adapted from the e-paper orchestrator for
this device's simpler always-on single-port HTTP API - see both files'
own header comments for the full detail). Wired into `hil/test-all.js`
and documented in `hil/README.md`.

**A latent bug in the shared test harness itself, found before any
device-specific bug:** `app/test-render/page.tsx`'s `__renderScreenForTest`
took a synchronous `canvas.toDataURL()` snapshot immediately after calling
`renderScreenObjects`, but every icon-drawing renderer (`render-icon.ts`,
`render-mqtt-field.ts`, `render-software-button.ts`) only draws an icon
already sitting in `iconImageCache` with `img.complete` set - on every
cache miss (and the cache is rebuilt fresh on every single
`__renderScreenForTest` call) it kicks off `new Image(); img.src = ...`
and returns without drawing, relying on `img.onload` to redraw on a
*later* paint that never comes here. Every icon or MQTTIconField object
was silently rendering as blank in the reference image - latent in the
e-paper fixture's own MQTTIconField coverage too (added 2026-08-02),
never noticed since nothing had visually diffed it before now; that
fixture's last committed `results.json` predates ever exercising this
correctly and is worth a fresh e-paper hardware run to confirm. Fixed by
walking the screen for every referenced icon asset and pre-loading +
`await`ing `img.decode()` into `iconImageCache` before the synchronous
render pass.

**Real M5 Dial firmware bugs found via the new fixture, all fixed and
hardware-verified:**

1. **`ColorScreenRenderer::renderBox()` read `properties.backgroundColor`
   for the box's own fill color, not `properties.fillColor`.** Matches
   neither the designer's `render-box.ts` (`obj.properties.fillColor`)
   nor `ObjectProperties.fillColor`'s own "Color of filled portion"
   field - every box with a border rendered a plain white interior
   (`backgroundColor`'s own default) regardless of what `fillColor` said,
   never anything else. One-line fix.
2. **Icon/SoftwareButton/MQTTIconField asset paths were never resolved
   against where `ProjectInstaller` actually installs files.** The
   designer's export pipeline (`lib/project-zip.ts`) writes `path`/
   `pathNormal`/`pathActive`/`valueIconPairs[].path` relative to the zip
   root (e.g. `"assets/icon-lock.bmp"`) - the same convention the e-paper
   firmware's own fixtures already use. `ProjectInstaller` always installs
   every zip entry under `/PROJECT/` (e.g.
   `/PROJECT/assets/icon-lock.bmp`), but `ProjectLoader.cpp` never
   accounted for that prefix when parsing these four fields, so
   `ColorAssetLoader::drawBMPToCanvas()` (a literal `LittleFS.open()` on
   whatever string it's handed) always missed - every icon/
   MQTTIconField/SoftwareButton fell into its own "asset missing" black
   ‑square placeholder instead of its real bitmap. Fixed with a small
   `resolveAssetPath()` helper in `ProjectLoader.cpp`, applied at all four
   parse sites (plus a screen's flattened-background `path`, unused today
   but the same class of field).

**The bigger one - `installProjectZipFromFile()`/`peekProjectDeviceId()`
could not reliably install a realistically-sized project at all.** Both
loaded the *entire* uploaded zip into one contiguous `malloc(zipSize)`
block before handing it to `mz_zip_reader_init_mem()`. This device has
**no PSRAM** (confirmed via the PlatformIO board definition -
`maximum_ram_size: 327680`, exactly the ESP32-S3's internal SRAM alone,
consistent with the `m5stack_stamp_s3` chip variant this board uses
having no embedded PSRAM), so there's a hard ceiling on what a single
contiguous allocation can ever get. The HIL fixture's first real zip
(118KB, mostly an embedded BDF font file the firmware never actually
reads - see below) failed outright; even after shrinking the fixture to
21KB it failed specifically once the device was in its normal running
state (project loaded, MQTT connected, canvas drawn) though the *same*
21KB zip installed fine immediately after a fresh boot - the largest
contiguous free block shrinks measurably once other subsystems are live,
same class of problem as checkpoint 6's original DEFLATE-dictionary-window
fragmentation, just against the whole-file read this time instead of one
32KB buffer.

Two changes together brought this from "fails during normal operation"
to "verified 0/57600 differing pixels on real hardware":

1. **Fixture size fix (designer repo):** the fixture's own
   `fonts/helvR08.bdf` embedding was pure dead weight - `M5 Dial`'s
   `ColorScreenRenderer::getU8g2FontById()` only ever matches fonts by
   `internalName` against compiled-in u8g2 font tables (a BDF-file-driven
   renderer was dismissed as a fictional possibility here; the Waveshare
   firmware became exactly that on 2026-08-22, after the two-fonts problem
   this note assumes away turned out to be real), and the real
   `buildDeviceProjectZip()` export pipeline never embeds a font file for
   this device at all - confirmed by reading it directly. Removing the
   embedded BDF (still resolved from the DDF zip for the *designer's own*
   headless reference render, which does need real glyph data) shrank the
   fixture from 118KB to 21KB with no loss of firmware-relevant coverage.
2. **Streaming zip reader (firmware repo):** replaced the single
   `malloc(zipSize)` + `mz_zip_reader_init_mem()` pattern in both
   functions with `mz_zip_reader_init()` (miniz's callback-based variant)
   plus a small `m_pRead` callback that seeks/reads directly against the
   still-open LittleFS `File` - central directory parsing and each
   entry's extraction now happen in small on-demand chunks instead of
   requiring the whole archive in RAM at once. No upper bound on
   installable zip size beyond LittleFS itself. The source zip `File` has
   to stay open for the whole call now (miniz seeks around
   non-sequentially while parsing the central directory), unlike the old
   malloc-then-close-immediately pattern.

**Root cause of the MQTT gap, found and fixed:** the device's saved MQTT
broker host was simply empty (confirmed via a one-line diagnostic added to
`setupWiFi()`: `MQTT config: host="" port=1883 user=""`) - nothing was
misbehaving, the broker had genuinely never been (re-)configured on this
unit's current saved credentials. The normal fix path (`M5Dial-Setup` AP,
`http://192.168.4.1`) turned out to be its own dead end for this session:
the AP accepted a client connection (`station connected` / `IP assigned`
in the serial log) but every page-load attempt aborted
(`ERR_CONNECTION_ABORTED`), with `station connected → disconnected →
connected` flapping in between and no crash/reset in the serial log -
consistent with `WiFiSetupServer::start()`/`startAP()`'s
`WiFi.mode(WIFI_AP_STA)` (AP + STA sharing one radio, a known ESP32
coexistence sharp edge), though a full power cycle before re-entering
setup mode didn't resolve it either.

Rather than keep chasing AP+STA radio coexistence, added a new always-on
`POST /api/mqtt` to `TestInterfaceServer` (`docs/device-contract.md` §6's
class of endpoint) - same field names and save-to-`WiFiCredentials` logic
as `WiFiSetupServer::handleMqttConfigure()`, reachable over the device's
already-working normal WiFi connection, no AP mode needed at all. Mirrors
the e-paper firmware's own existing precedent (`hil/README.md`: "`/api/mqtt`
is reachable without setup mode on the `xiao_esp32s3_hiltest` build") -
this device already has no field-hardening story gating anything else on
this server, so there was no consistency reason to gate this one endpoint
differently. No restart-on-save (matches the AP page's own behavior) - a
manual reboot (or, in practice, just the next project upload's own
reboot) is needed to pick up the new broker host, same one-time-per-device
step `hil/README.md` already documents for the e-paper target's `/api/mqtt`.

**Status: full 5/5 HIL pass against real hardware, 0/57600 differing
pixels on every combination** (`hil/m5dial/report/index.html`) - this
device's HIL suite is now genuinely green end to end, not just the
zip-install fix in isolation.

**The AP+STA setup-mode connectivity problem, root-caused and fixed
(2026-08-10) - a port conflict, not a WiFi radio coexistence issue as
first suspected.** `testInterfaceServer` (a `WebServer` on port 80) is
started once at boot and never stopped; re-entering setup mode via the
3-second button hold (`main.cpp`'s `loop()`) called
`wifiSetupServer.startAP()` directly, which binds its *own*
`WebServer(80)` without ever releasing the first one - two listening
sockets on the same port simultaneously. Once `setupModeActive` is true,
`loop()` only calls `wifiSetupServer.handleClient()` (not
`testInterfaceServer`'s) - any TCP connection that happened to land on
the still-bound-but-now-unserviced first socket just sat there until the
client gave up, exactly matching the observed symptom
(`ERR_CONNECTION_ABORTED`, reproduced identically across two different
phones, ruling out a client-side cause). `WiFiSetupServer` genuinely
does use `WiFi.mode(WIFI_AP_STA)`, and that theory was a reasonable first
guess given the AP-connect/disconnect flapping seen in the serial log,
but it was a red herring - the flapping was itself downstream of phones
retrying a request that could never succeed. Fixed with a new
`TestInterfaceServer::stop()` (releases the port-80 `WebServer`
entirely), called right before `wifiSetupServer.startAP()` in the
long-press handler. **Verified on real hardware with two different
phones** - the `/api/mqtt` endpoint added earlier this session to work
around this is no longer strictly necessary for reaching the setup page,
but stays (mirrors the e-paper firmware's own precedent, and remains the
faster path for HIL/automation use since it needs no AP mode at all).

**Permanent regression coverage:** `main.cpp`'s `runJtagDebugTest()`
(gated by the `JTAG_DEBUG_TEST` build flag, `env:m5dial_debug` only) and
`src/test_deflate_zip.h`'s embedded DEFLATE test zip reproduce this exact
bug on every boot, with zero WiFi/HTTP involved - originally built to make
JTAG debugging tractable, now doubles as a standing regression test for
this fix. No HIL/e2e fixture exists yet for this device (unlike the
e-paper firmware's `hil/epaper/`) to also cover the full HTTP-upload path
end-to-end; worth adding once this device gets its own `hil/` directory.

## 10. RESOLVED 2026-08-14 (opened 2026-08-11): ported the DEFLATE-extraction fix to the e-paper firmware

**Status when this section was opened: mitigated but not fixed.** The designer
(`lib/project-zip.ts`) had started compressing deploy zips with DEFLATE by
default (previously always STORE, JSZip's silent default - shrinks a
typical project zip by ~85%, see that file's own comment). Turning that on
and deploying to a real `schaltli-eink` unit (`mqtt-epaper-display-2`,
instance `EPaper-9403004aec24`) sent it into a genuine crash/reboot loop
live, 2026-08-11 - confirmed by reading `schaltli-eink/src/project/
ProjectInstaller.cpp` directly: it had **none** of §8's DEFLATE-extraction
fix. Read §8 in full for the original M5 Dial bug this ports - this
section only summarizes.

**Immediate mitigation applied at the time:** the retained MQTT deploy
trigger on `schaltli/EPaper-9403004aec24/deploy` was cleared (empty
retained publish) so the device stopped re-fetching the same deploy on
every boot, and `lib/project-zip.ts` was changed to only use DEFLATE for
device IDs on an explicit allowlist (`DEFLATE_SAFE_DEVICE_IDS`). The
physical unit needed a manual power cycle at the time - it had stopped
producing any serial output at all (not just a clean reboot loop), which
looked like a hard hang rather than a clean watchdog reset.

**Port completed and hardware-verified 2026-08-14**, `schaltli-eink`
commit `725f125` ("Fix DEFLATE project-zip extraction crash: vendor
patched miniz, guard both extraction call sites") - implements exactly the
three items below. `"mqtt-epaper-display-2"` has been added back to
`DEFLATE_SAFE_DEVICE_IDS` in `lib/project-zip.ts`.

**Verification (real hardware, unit `EPaper-9403004aec24`, 2026-08-14):**
ran `hil/epaper/orchestrator.js` against a DEFLATE-compressed build of
`hil/epaper/fixtures/comprehensive-test.zip` two ways - (1) the setup-mode
HTTP upload path (`/api/project`), which is `installProjectZipFromFile()`'s
other caller: uploaded clean, device rebooted without a hang, 5/5
combinations pixel-exact (0/120000 differing pixels each); (2) `--deploy-
flow` mode, exercising the actual "Deploy to Device" MQTT self-deploy path
that crashed in production - full `downloading → verifying → applying →
rebooting` sequence, pixel-exact render after (0/120000), plus the
existing mismatched-deviceId rollback case still passed. No crash, no
hang, in either path. `e2e/deploy-dialog.spec.ts`'s designer-side
regression test (added alongside the original mitigation) was flipped
from asserting STORE to asserting DEFLATE is now used for this device,
matching the existing M5 Dial precedent in `e2e/page-icon-export.spec.ts`.

**What was ported, `screenbee-m5dial` → `schaltli-eink`:**

1. **Vendored a locally-patched miniz.** `schaltli-eink` had been
   fetching miniz via PlatformIO's library manager (unpatched upstream,
   landing in `.pio/libdeps/*/miniz/`, not a real `lib/miniz/` in the
   repo). `screenbee-m5dial/lib/miniz/` (the patched source, see
   `miniz_zip.c`'s patch comment on `mz_zip_reader_extract_iter_new()` for
   bug (1) - the OOM path freeing a non-heap pointer for in-memory
   archives) was copied into `schaltli-eink/lib/miniz/`, and
   `schaltli-eink/platformio.ini` no longer pulls the git/registry
   dependency (mirrors `screenbee-m5dial/platformio.ini`'s own comment on
   why it's vendored, not git-fetched).
2. **Static BSS buffers for the 32KB DEFLATE dictionary window (bug (2) -
   heap fragmentation exposing bug (1)).** `ProjectInstaller.cpp`'s
   `useDictReservingAllocator()` (custom `mz_pAlloc` handing out padded
   static buffers instead of heap) is wired into every
   `mz_zip_reader_extract_iter_new()` call site. `peekProjectDeviceId()`
   was also rewritten off `mz_zip_reader_extract_file_to_heap()` (a
   different miniz entry point that still runs `tinfl_decompress()`
   internally and turned out to hit the same bug) onto the same guarded
   iterator API.
3. **Stopped trusting `mz_zip_reader_extract_iter_free()`'s return value**
   (§8: "not trustworthy as a success/failure signal even after both
   fixes above") - `installProjectZipFromFile()` now computes a real
   CRC32 over the extracted output (`mz_crc32()`) and compares against
   `file_stat.m_crc32`, same as
   `screenbee-m5dial/src/project/ProjectInstaller.cpp`.

`schaltli-eink` also gained its own permanent on-device regression
test as part of this port (`DEFLATE_SELFTEST` build flag, `src/
test_deflate_zip.h`, `runDeflateSelfTest()` at the end of `setup()`),
mirroring §9's approach for the M5 Dial - both against an embedded test
zip (fast, no WiFi/HIL needed) and the two real-hardware HIL runs above
(exercising the actual upload/deploy paths end-to-end).

**Follow-up done 2026-08-14:** with both reference devices now verified,
DEFLATE-extraction support was promoted from a per-device allowlist to a
hard requirement of this contract (§2.2) - `DEFLATE_SAFE_DEVICE_IDS` in
`lib/project-zip.ts` is gone, `buildDeviceProjectZip()` always
DEFLATE-compresses unconditionally. Any new device firmware must handle
this from day one; see §2.2 for what that requires.
