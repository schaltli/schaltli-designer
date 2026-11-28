// One representative object per object type, device-independent.
//
// This is the only place that knows what a control needs to be worth
// photographing: a Switch needs two states and a topic that actually changes
// between them, an arc-level needs a value AND a setpoint, a line needs a
// bend to have a fillet at. Everything geometric is derived from the slot the
// run hands in, so the same table serves a 360x360 round panel and an
// 800x480 one.
//
// Each specimen gets a screen to itself and the screen is named after the
// type, so a failing case names the control rather than a screen number.
//
// The shapes here are lifted from the two fixtures that were hand-built
// before this existed (the retired e-paper's hil/epaper/fixtures/build-comprehensive-test.js and
// hil/waveshare/fixtures/build-smoke-test.js), because those are the ones
// proven to render identically on both sides. Where they carry a comment
// about why a property is the way it is, that reasoning is repeated here
// rather than lost.
//
// Values, not appearance, drive coverage: a specimen registers topics with
// several examples, and hil/combinations.js turns those into one comparison
// per combination. A specimen with no topic is photographed once.

// Two stencils, inline rather than fetched. A test that reached
// api.iconify.design would fail on a bench with no internet, and this is
// meant to run next to the hardware.
//
// A ring rather than a disc on purpose: the hole is what shows whether a
// tint painted the shape or its bounding box.
const RING_SVG =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0iY3VycmVudENvbG9yIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGQ9Ik0xMiAxLjVBMTAuNSAxMC41IDAgMSAwIDEyIDIyLjVBMTAuNSAxMC41IDAgMSAwIDEyIDEuNVpNMTIgNkE2IDYgMCAxIDEgMTIgMThBNiA2IDAgMSAxIDEyIDZaIi8+PC9zdmc+";
// Two stacked bars: shares no pixels with the ring, so "the wrong icon
// showed" cannot be mistaken for "the right icon drew slightly wrong".
const BARS_SVG =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0iY3VycmVudENvbG9yIiBkPSJNNCA0aDE2djVINHptMCAxMWgxNnY1SDR6Ii8+PC9zdmc+";

const RING = { id: "asset-ring", name: "ring", type: "icon", data: RING_SVG };
const BARS = { id: "asset-bars", name: "bars", type: "icon", data: BARS_SVG };

// Calibration that maps a percentage straight through, so a fixture value of
// 37 is a bar at 37% and a reader can check the picture by eye.
const LINEAR = [
  { value: 0, barSizePercent: 0 },
  { value: 100, barSizePercent: 100 },
];

// Deliberately not round numbers next to each other: values that land on
// distinctly different bar widths make an off-by-a-few-pixels bar visible as
// a real difference rather than as rounding.
const LEVELS = ["0", "37", "88"];

// Non-ASCII on purpose. A device drawing from a compiled-in font with fewer
// glyphs than the .bdf it serves renders these blank while the designer draws
// them, and a suite whose every string was ASCII could not see it (reported
// from hardware 2026-08-22). Capital umlauts also reach a pixel above the
// nominal ascent, which is where clipping shows.
const TEXT_SAMPLE = "Grüße Öl 10€";

// A theme's look for a level whose fill is its accent (lib/themes.ts,
// 2026-09-28): a gradient to a second colour. A theme only gives it at 24 bit,
// so only a 24-bit panel is asked to draw it. The glow a theme gave at first
// is gone from the themes; the renderers still draw one where it is set, and
// one specimen keeps it (see the gauge) so that path stays compared.
function shaded(c) {
  return c.screen.colorDepth === "24bit" ? { fillEndColor: "#2a5bd0" } : {};
}

// Something for a glow to fall on: a box under part of a control, because
// the glow is mixed into what is already there - an icon, another control -
// and a glow over the bare screen cannot show that it was.
function underlay(c, id, rect) {
  if (c.screen.colorDepth !== "24bit" || !c.supports("box")) return [];
  return [
    {
      id: c.id(id),
      type: "box",
      zIndex: 0,
      ...rect,
      properties: { fillColor: "#f2c14e", strokeColor: "transparent", borderRadius: 0 },
    },
  ];
}

// Keyed by the type names the device declares - kebab-case throughout since
// the control split (docs/2026-09-20-control-split.md). A key that matches no
// declared type covers nothing and says nothing while it does it: the six keys
// retired by the split (label, MqttDataField, MQTTIconField, MqttDataLine,
// SoftwareButton, Switch) sat here until 2026-09-22 looking like coverage, and
// the run's "uncovered declared type(s)" line was the only thing that knew.
// A styled gauge on top of the square and its bar below, on one topic: the
// split instrument-fuel uses, for the styles after it.
function instrumentPair(c, style, direction, words) {
  const topic = c.topic(style, "numeric", LEVELS);
  const side = Math.round(c.square.height * 0.62);
  const gap = Math.round(c.square.height * 0.06);
  const gaugeBox = { x: c.square.x + Math.round((c.square.width - side) / 2), y: c.square.y, width: side, height: side };
  const barBox = { x: c.square.x, y: c.square.y + side + gap, width: c.square.width, height: c.square.height - side - gap };
  const props = { topic, calibrationPoints: LINEAR, style, zones: [{ from: 0, to: 15, kind: "danger" }], motion: "direct", ...words };
  return {
    objects: [
      { id: c.id("gauge"), type: "gauge", zIndex: 1, ...gaugeBox, properties: { ...props } },
      { id: c.id("bar"), type: "bar", zIndex: 1, ...barBox, properties: { ...props, direction } },
    ],
  };
}

const SPECIMENS = {
  // The plain text, and below it texts the device resolves itself
  // (docs/2026-10-05-placeholder-devices.md): a topic at F1 and one at N2 in
  // the project's separators (build-project.js sets "," and "'", so the
  // apostrophe's glyph is drawn and a decimal point would be wrong), a `??`
  // fallback that only the case before any value shows, and the board's own
  // name. Each example is chosen for a rule: 75.195 rounds on its digits,
  // -0.04 loses its sign, 9.95 carries into the whole number, -9999.995
  // groups after a carry.
  text: {
    build: (c) => {
      const level = c.topic("level", "numeric", ["75.195", "-0.04", "9.95"]);
      const energy = c.topic("energy", "numeric", ["1234567.891", "0.5", "-9999.995"]);
      const name = c.topic("name", "text", ["Frischwasser"]);
      const { x, width } = c.wide;
      const rowHeight = Math.round(c.square.height / 4);
      const row = (i) => ({ x, y: c.square.y + i * rowHeight, width, height: rowHeight });
      const text = (id, i, value, size) => ({
        id: c.id(id),
        type: "text",
        zIndex: 1,
        ...row(i),
        properties: {
          text: value,
          fontId: c.font(size),
          fontSize: c.fontSize(size),
          color: c.colors.fg,
          textAlign: "left",
          fontWeight: "normal",
          backgroundColor: c.colors.bg,
          borderColor: c.colors.border,
        },
      });
      return {
        objects: [
          text("label", 0, TEXT_SAMPLE, "large"),
          text("level", 1, `Tank {topic:${level}:F1} %`, "medium"),
          text("energy", 2, `{topic:${energy}:N2} {topic:${name} ?? "leer"}`, "medium"),
          text("model", 3, "{device:model}", "small"),
        ],
      };
    },
  },

  // Not a type: a free area that clips what it holds to its round corners
  // (docs/2026-11-03-card-clip.md), run where the board declares the feature
  // `clip` (build-project.js). A heading with a fill of its own across the
  // card's top, cut at the corners inside the edge; a smaller clipping card
  // inside, a box standing out past its corner, cut by both.
  // Guard (docs/2026-11-15-guard.md): the four types a Guard goes on, each
  // wearing its lock at rest - the picture. What a picture cannot say is in
  // `guards`: a tap on a locked control sends nothing, a swipe from it pages
  // nothing, a push past its travel and then a tap sends, and a screen
  // change locks it again (run.js guardAndExpect).
  guard: {
    build: (c) => {
      const gap = Math.round(c.square.height * 0.05);
      const h = Math.round((c.square.height - 3 * gap) / 4);
      const row = (i) => ({ x: c.square.x, y: c.square.y + i * (h + gap), width: c.square.width, height: h });
      const topic = c.topic("klappe", "string", ["0", "1"]);
      const states = [
        { id: "st-off", label: "AUS", readValue: "0", writeValue: "aus" },
        { id: "st-on", label: "AN", readValue: "1", writeValue: "an", showAsOn: true },
      ];
      const button = row(0);
      const group = row(1);
      const push = Math.round(h * 0.9) + 6;
      const middle = (r) => ({ x: r.x + Math.round(r.width / 2), y: r.y + Math.round(r.height / 2) });
      return {
        guards: [
          {
            what: "the guarded button",
            ...middle(button),
            push,
            swipe: Math.round(c.square.width * 0.6),
            topic: `${c.topicPrefix}/guard-button`,
            value: "pressed",
          },
          {
            what: "the guarded group",
            ...middle(group),
            push,
            swipe: Math.round(c.square.width * 0.6),
            topic: `${topic}/set`,
            value: "an",
            state: { topic, value: "0" },
          },
        ],
        objects: [
          {
            id: c.id("button"),
            type: "button",
            zIndex: 1,
            ...button,
            properties: {
              guard: true,
              text: "Heizung",
              buttonColor: c.colors.accent,
              fontId: c.font("medium"),
              action: { type: "send-mqtt", mqttTopic: `${c.topicPrefix}/guard-button`, mqttMessage: "pressed" },
            },
          },
          {
            id: c.id("group"),
            type: "button-group",
            zIndex: 1,
            ...group,
            properties: { guard: true, topic, writeTopic: `${topic}/set`, states, switchStyle: "filled", switchColor: c.colors.accent, fontId: c.font("medium") },
          },
          {
            id: c.id("switch"),
            type: "switch",
            zIndex: 1,
            ...row(2),
            properties: { guard: true, topic, writeTopic: `${topic}/set`, states, switchColor: c.colors.accent, fontId: c.font("medium") },
          },
          {
            id: c.id("toggle"),
            type: "toggle-button",
            zIndex: 1,
            ...row(3),
            properties: {
              guard: true,
              text: "",
              topic,
              writeTopic: `${topic}/set`,
              states,
              switchStyle: "korry",
              switchColor: c.colors.accent,
              backgroundColor: c.colors.bg,
              borderColor: c.colors.border,
              textColor: c.colors.fg,
              trackColor: c.colors.track,
              fontId: c.font("medium"),
              secondFontId: c.font("small"),
            },
          },
        ],
      };
    },
  },

  "card-clip": {
    build: (c) => {
      const w = c.wide.width
      const h = c.wide.height
      return {
        objects: [
          {
            id: c.id("card"),
            type: "free",
            zIndex: 1,
            ...c.wide,
            properties: { fillColor: c.colors.bg, strokeColor: c.colors.fg, strokeWidth: 2, cornerRadius: 14 },
            children: [
              {
                id: c.id("heading"),
                type: "box",
                zIndex: 2,
                x: 0,
                y: 0,
                width: w,
                height: Math.round(h / 3),
                properties: { fillColor: c.colors.accent, strokeWidth: 0, cornerRadius: 0 },
              },
              {
                id: c.id("inner"),
                type: "free",
                zIndex: 3,
                x: w - Math.round(w / 3) - 4,
                y: h - Math.round(h / 2) - 4,
                width: Math.round(w / 3),
                height: Math.round(h / 2),
                properties: { fillColor: c.colors.track, strokeColor: c.colors.fg, strokeWidth: 1, cornerRadius: 9 },
                children: [
                  {
                    id: c.id("past"),
                    type: "box",
                    zIndex: 1,
                    x: Math.round(w / 6),
                    y: Math.round(h / 4),
                    width: Math.round(w / 3),
                    height: Math.round(h / 2),
                    properties: { fillColor: c.colors.accent, strokeWidth: 0, cornerRadius: 0 },
                  },
                ],
              },
            ],
          },
        ],
      }
    },
  },

  box: {
    build: (c) => ({
      objects: [
        {
          id: c.id("box"),
          type: "box",
          zIndex: 1,
          ...c.wide,
          properties: {
            fillColor: c.colors.accent,
            strokeColor: c.colors.fg,
            strokeWidth: 3,
            cornerRadius: 8,
          },
        },
      ],
    }),
  },

  line: {
    build: (c) => {
      // An acute spike, not a straight segment: the fillet radius and both
      // arrowheads only have something to do at a bend, and the arrowhead
      // primitive is drawn on top of the fillet geometry rather than beside
      // it, so a plain segment would exercise neither.
      const { x, y, width, height } = c.wide;
      // Integers, deliberately, and the midpoint of an odd width is where
      // that stops being automatic.
      //
      // A fractional coordinate used to be read by the firmware as 0 rather
      // than rounded - ArduinoJson returns the fallback when a float is asked
      // for as an int - which put the apex in the screen corner and was worth
      // 2669 differing pixels. That is fixed in parseLinePoints now, and
      // rounding a half pixel is all it can do: the designer rasterises the
      // vertex at 400.5 and the firmware at 401, which still leaves 97
      // pixels along one leg. Real, small, and not something either side is
      // getting wrong - so the specimen stays on whole pixels and the suite
      // keeps its zero tolerance.
      const points = [
        { x, y: y + height },
        { x: Math.round(x + width / 2), y },
        { x: x + width, y: y + height },
      ];
      return {
        objects: [
          {
            id: c.id("line"),
            type: "line",
            zIndex: 1,
            x,
            y,
            width,
            height,
            properties: {
              color: c.colors.fg,
              strokeWidth: 2,
              strokeStyle: "solid",
              filletRadius: Math.max(4, Math.round(height / 4)),
              points,
              arrowStart: true,
              arrowEnd: true,
            },
          },
        ],
      };
    },
  },

  icon: {
    build: (c) => ({
      assets: [RING],
      objects: [
        {
          id: c.id("icon"),
          type: "icon",
          zIndex: 1,
          ...c.square,
          properties: {
            assetId: RING.id,
            // Tinted rather than left at its authored colour: the designer
            // recolours the stencil and the device blits what it was handed,
            // so a disagreement about what the tint did shows up here as a
            // pixel count.
            iconColor: c.colors.fg,
            backgroundColor: "transparent",
          },
        },
      ],
    }),
  },

  // Declared by every board as the type it was; since 2026-10-29 the
  // designer makes it as an icon set to Live, and this is that icon.
  "live-icon": {
    build: (c) => {
      const topic = c.topic("lock", "string", ["00", "01"]);
      return {
        assets: [RING, BARS],
        objects: [
          {
            id: c.id("mqtticon"),
            type: "icon",
            zIndex: 1,
            ...c.square,
            properties: {
              assetId: RING.id,
              backgroundColor: "transparent",
              iconColor: c.colors.fg,
              liveIconId: "lv1",
              liveValues: [
                {
                  id: "lv1",
                  source: { namespace: "topic", path: topic },
                  rules: [
                    { op: "==", operand: "01", result: { kind: "icon", icon: RING.id } },
                    { op: "==", operand: "00", result: { kind: "icon", icon: BARS.id } },
                  ],
                },
              ],
            },
          },
        ],
      };
    },
  },

  // The read-only straight level: the slider below with the one property
  // removed that makes it a slider. That removal is not only a behaviour any
  // more - since 2026-09-28 it is a shape. A bar cannot be moved, so it has no
  // handle at all: its target is a triangle below the track, in the text's
  // colour, and the track is not cut for it (lib/level-shape.ts,
  // levelPointerBand). Until then it was a handle in the track's dimmed colour.
  //
  // So the two bars here are the two read-only shapes, and they differ by the
  // one property that decides which:
  //
  //   with a setpointTopic - the pointer. This is the e-paper thermostat the
  //     split was named for: a bar that shows a target it cannot set
  //     (docs/2026-09-20-control-split.md, decision 6).
  //   with neither - no handle at all, and a slot the track's own thickness
  //     instead of the handle's length (lib/level-shape.ts, levelLayout).
  //     That branch of levelHasHandle() is reached by no other specimen.
  //
  // Everything else is the slider's, deliberately: one property apart, the two
  // screens are the same picture, so a difference here is about being
  // read-only and not about bars.
  bar: {
    build: (c) => {
      const topic = c.topic("level", "numeric", LEVELS);
      // Its own examples, distinct from the level's, so the pointer and the
      // fill's edge never coincide and "the pointer is drawn where the target
      // is" is actually checked.
      const setpointTopic = c.topic("setpoint", "numeric", ["10", "55", "95"]);

      const gap = 6;
      const barHeight = Math.floor((c.wide.height - gap) / 2);
      // The number, in its column at the bar's end, on the bar with the target.
      // It carried a header line with a name and an icon until 2026-09-29, when
      // Bar and Slider lost both.
      const withTarget = {
        id: c.id("level-target"),
        type: "bar",
        zIndex: 1,
        x: c.wide.x,
        y: c.wide.y,
        width: c.wide.width,
        height: barHeight,
        properties: {
          topic,
          setpointTopic,
          // Written for the same reason the slider still writes them, and to
          // be deleted with the same port: the designer derives the track from
          // the fill and the screen's background and reads none of these three
          // (docs/2026-09-19-slider-look.md, decision 12).
          backgroundColor: c.colors.bg,
          borderColor: c.colors.border,
          trackColor: c.colors.track,
          fillColor: c.colors.accent,
          barDirection: "left-to-right",
          displayValue: "percentage",
          calibrationPoints: LINEAR,
          textColor: c.colors.fg,
          fontId: c.font("medium"),
          fontSize: c.fontSize("medium"),
        },
      };

      const noHandle = {
        ...withTarget,
        id: c.id("level-plain"),
        y: c.wide.y + barHeight + gap,
        properties: {
          ...withTarget.properties,
          setpointTopic: undefined,
          // None written: the number shows, as the designer draws it. The
          // firmware took a missing one for "none" until 2026-10-19 (#72).
          displayValue: undefined,
          ...shaded(c),
        },
      };

      return {
        objects: [
          ...underlay(c, "under-plain", {
            x: noHandle.x,
            y: noHandle.y,
            width: Math.round(noHandle.width / 3),
            height: noHandle.height,
          }),
          withTarget,
          noHandle,
        ],
      };
    },
  },

  slider: {
    build: (c) => {
      const topic = c.topic("level", "numeric", LEVELS);
      // Settable: a write topic makes a bar operable, and a drag on it has to
      // publish what the finger set (designer
      // docs/2026-09-17-settable-level.md).
      const writeTopic = `${topic}/set`;
      const step = 5;
      // The marker: what was asked for, beside what is measured. Its own
      // examples differ from the level's, so the two never sit on top of each
      // other and "the handle is drawn where the handle belongs" is actually
      // checked (the arc specimen argues the same for its own).
      const setpointTopic = c.topic("setpoint", "numeric", ["10", "55", "95"]);

      // Two bars. Three stood here until 2026-09-19, differing only by
      // `markerStyle` - a property that no longer exists, because the shape
      // follows from what the object can do rather than from a menu
      // (docs/2026-09-19-slider-look.md, decision 4).
      //
      // The first shows its number: the column it takes off the end of the
      // bar. It carried a name, an icon and a second number on a header line
      // until 2026-09-29, when Bar and Slider lost the name and the icon and
      // the header with them.
      //
      // Stacked inside the wide slot rather than beside it, because that slot
      // is the one rectangle known to be clear of the bezel on a round screen.
      const gap = 6;
      const barHeight = Math.floor((c.wide.height - gap) / 2);
      const withValue = {
        id: c.id("level-value"),
        type: "slider",
        zIndex: 1,
        x: c.wide.x,
        y: c.wide.y,
        width: c.wide.width,
        height: barHeight,
        properties: {
          topic,
          writeTopic,
          step,
          setpointTopic,
          // The designer no longer reads these three: the bar has no box, and
          // its track is mixed from the fill and the screen's background
          // (docs/2026-09-19-slider-look.md, decision 12). They are still
          // written because the firmware on the boards has not followed yet
          // (run.js, PENDING_FIRMWARE) - delete them with that port.
          backgroundColor: c.colors.bg,
          borderColor: c.colors.border,
          trackColor: c.colors.track,
          fillColor: c.colors.accent,
          barDirection: "left-to-right",
          displayValue: "percentage",
          calibrationPoints: LINEAR,
          textColor: c.colors.fg,
          fontId: c.font("medium"),
          fontSize: c.fontSize("medium"),
        },
      };

      // The second is the plain form, and it is the one the drag aims at - on
      // purpose. With no number its track is the object inset by the 4 it has
      // always been inset by, which is arithmetic this file can do without
      // knowing the number column's layout rule. Working that rule
      // out a second time here is exactly the drift the shared geometry exists
      // to prevent (lib/level-shape.ts).
      const plain = {
        ...withValue,
        id: c.id("level-plain"),
        y: c.wide.y + barHeight + gap,
        properties: {
          ...withValue.properties,
          displayValue: "none",
          // The theme's gradient and glow: the handle takes the fill's colour
          // where it stands.
          ...shaded(c),
        },
      };

      const at = (fraction) => plain.x + 4 + Math.round((plain.width - 8) * fraction);
      const midPlain = plain.y + Math.round(barHeight / 2);
      return {
        drags: [
          {
            what: "the bar, to four fifths",
            from: { x: at(0.2), y: midPlain },
            to: { x: at(0.8), y: midPlain },
            topic: writeTopic,
            value: "80",
            // And what the glass then shows: the handle at what was asked for,
            // the fill still at what the installation last reported.
            // Photographed against the designer rendering exactly that, so
            // "the finger moves the handle, not the fill" is a picture and not
            // a promise (decision 6c).
            marker: { topic: setpointTopic, value: "80" },
          },
        ],
        objects: [withValue, plain],
      };
    },
  },

  // The read-only ring, and the same argument as the bar above: the dial
  // below with its writeTopic and step taken away, which is the whole of what
  // makes it a different type. It keeps the setpointTopic, so the ring points
  // at its target with a triangle outside the band (arcPointerBand, since
  // 2026-09-28) where the dial has a handle. A gauge with no setpoint would
  // draw no pointer and would therefore test none of this.
  //
  // Identical to the dial in every other respect on purpose, including the
  // three properties the arc renderer no longer reads - a difference here
  // should be about being read-only and about nothing else. Except its
  // number: the only ring that writes one, its seconds as h:mm:ss (device
  // contract 2.12, 2026-10-28) - the setpoint's "0:00:55" over the level's "(0:00:37)".
  gauge: {
    build: (c) => {
      const topic = c.topic("level", "numeric", LEVELS);
      const setpointTopic = c.topic("setpoint", "numeric", ["10", "55", "95"]);
      const thickness = Math.max(6, Math.round(c.square.width / 12));
      return {
        objects: [
          ...underlay(c, "under-arc", {
            x: c.square.x,
            y: c.square.y,
            width: Math.round(c.square.width / 2),
            height: c.square.height,
          }),
          {
            id: c.id("arc"),
            type: "gauge",
            zIndex: 1,
            ...c.square,
            properties: {
              ...shaded(c),
              ...(c.screen.colorDepth === "24bit" ? { glow: 8 } : {}),
              topic,
              setpointTopic,
              minAngle: 225,
              maxAngle: 135,
              direction: "cw",
              thickness,
              markerWidth: 4,
              backgroundColor: "transparent",
              trackColor: c.colors.track,
              fillColor: c.colors.accent,
              markerColor: c.colors.fg,
              displayValue: "duration",
              calibrationPoints: LINEAR,
              textColor: c.colors.fg,
              fontId: c.font("medium"),
              fontSize: c.fontSize("medium"),
            },
          },
        ],
      };
    },
  },

  // Not a type: the gauge and the bar as a styled instrument
  // (docs/2026-11-23-instrument-styles.md, device contract §2.15), run where
  // the board declares the feature `instrument-styles` (build-project.js).
  // The fuel gauge first, the style that proves the chain: a baked face in
  // the gauge's square, the needle turned to the value with its shadow; and
  // its bar along the wide slot, the pointer moved along the scale. One
  // topic for both, so each value is one comparison of both.
  "instrument-fuel": {
    build: (c) => {
      const topic = c.topic("fuel", "numeric", LEVELS);
      // The square split: the gauge on top, the bar below it - the two
      // centred slots would lie on each other.
      const side = Math.round(c.square.height * 0.62);
      const gap = Math.round(c.square.height * 0.06);
      const gaugeBox = { x: c.square.x + Math.round((c.square.width - side) / 2), y: c.square.y, width: side, height: side };
      const barBox = { x: c.square.x, y: c.square.y + side + gap, width: c.square.width, height: c.square.height - side - gap };
      const fuel = {
        topic,
        calibrationPoints: LINEAR,
        style: "fuel",
        scale: { labels: [{ value: 0, text: "E" }, { value: 50, text: "½" }, { value: 100, text: "F" }] },
        zones: [
          { from: 0, to: 12, kind: "danger" },
          { from: 12, to: 25, kind: "warning" },
        ],
        // At rest is what a snapshot compares; the swing is I9's.
        motion: "direct",
      };
      return {
        objects: [
          { id: c.id("gauge"), type: "gauge", zIndex: 1, ...gaugeBox, properties: { ...fuel } },
          { id: c.id("bar"), type: "bar", zIndex: 1, ...barBox, properties: { ...fuel, direction: "left-to-right" } },
        ],
      };
    },
  },

  // The fill primitive (I11): the rally gauge's needle with its hard shadow
  // and its bar's orange fill under standing stripes; the night cluster's
  // ring of light, red to orange and glowing, and its light strip growing
  // right to left.
  "instrument-rally": { build: (c) => instrumentPair(c, "rally", "left-to-right", { caption: "Batt", unit: "%" }) },
  "instrument-night": { build: (c) => instrumentPair(c, "night", "right-to-left", { caption: "Outside", unit: "°C" }) },
  // Segments and the readout (I12): the VFD's ring and its rising bars, with
  // the value in digits from the baked strip.
  "instrument-vfd": { build: (c) => instrumentPair(c, "vfd", "left-to-right", { caption: "Charge", unit: "A" }) },
  // The faces after the primitives (I13): the pressure gauge's needle with
  // its ring and shadow and the sight glass's water and meniscus; the
  // moving-coil meter's needle clipped to its window and the profile meter.
  "instrument-pressure": { build: (c) => instrumentPair(c, "pressure", "left-to-right", { caption: "Water pressure", unit: "bar" }) },
  "instrument-coil": { build: (c) => instrumentPair(c, "coil", "right-to-left", { caption: "Battery", unit: "V" }) },
  // I14: the blued Breguet needle and the band thermometer; the engraving's
  // half-inked needle and its fill hatched by standing paper lines.
  "instrument-deco": { build: (c) => instrumentPair(c, "deco", "left-to-right", { caption: "Cabin", unit: "°C" }) },
  "instrument-engraving": { build: (c) => instrumentPair(c, "engraving", "left-to-right", { caption: "per centum", unit: "LPG" }) },
  // I15: the roadster's cream needle in chrome and its edgewise needle; the
  // cockpit's luminous needle and its pointer.
  "instrument-roadster": { build: (c) => instrumentPair(c, "roadster", "right-to-left", { caption: "Volts", unit: "12 V system" }) },
  "instrument-cockpit": { build: (c) => instrumentPair(c, "cockpit", "left-to-right", { caption: "Solar", unit: "W × 100" }) },
  // I16: the blue backlit scale and the glowing red needle.
  "instrument-bluered": { build: (c) => instrumentPair(c, "bluered", "left-to-right", { caption: "Boiler", unit: "°C" }) },

  dial: {
    build: (c) => {
      const topic = c.topic("level", "numeric", LEVELS);
      // The marker's own value, and a second binding on the same object.
      // It was once invisible to combination generation, so the device kept
      // whatever the broker last held while the designer drew the first
      // example - a constant difference that reads as a rendering bug.
      const setpointTopic = c.topic("setpoint", "numeric", ["10", "55", "95"]);
      const thickness = Math.max(6, Math.round(c.square.width / 12));
      // Settable, like the bar: a finger on the ring moves the setpoint
      // marker and publishes it (docs/2026-09-17-settable-level.md). The
      // drag below runs across the top of the dial, from about a fifth of
      // the sector to about four fifths, and the value it must produce is
      // read off the same arithmetic both sides do - so it is asserted as a
      // range rather than one number, because a ring's angle to a pixel is
      // not the bar's exact percentage.
      const writeTopic = `${topic}/set`;
      const step = 5;
      const cx = c.square.x + Math.round(c.square.width / 2);
      const cy = c.square.y + Math.round(c.square.height / 2);
      const radius = Math.round(c.square.width / 2) - Math.round(thickness / 2) - 1;
      // 225 deg is the sector's start (7:30), 135 its end (4:30), clockwise
      // through twelve. A point at angle a sits at (sin a, -cos a) from the
      // centre.
      const onRing = (deg) => ({
        x: cx + Math.round(radius * Math.sin((deg * Math.PI) / 180)),
        y: cy - Math.round(radius * Math.cos((deg * Math.PI) / 180)),
      });
      return {
        drags: [
          {
            what: "the ring, a fifth of the way round to four fifths",
            from: onRing(279),
            to: onRing(81),
            topic: writeTopic,
            value: "80",
            marker: { topic: setpointTopic, value: "80" },
          },
        ],
        objects: [
          {
            id: c.id("arc"),
            type: "dial",
            zIndex: 1,
            ...c.square,
            properties: {
              ...shaded(c),
              topic,
              setpointTopic,
              writeTopic,
              step,
              minAngle: 225,
              maxAngle: 135,
              direction: "cw",
              thickness,
              markerWidth: 4,
              backgroundColor: "transparent",
              trackColor: c.colors.track,
              fillColor: c.colors.accent,
              markerColor: c.colors.fg,
              displayValue: "none",
              calibrationPoints: LINEAR,
            },
          },
        ],
      };
    },
  },

  "live-line": {
    build: (c) => {
      // Signed values: the magnitude drives stroke width and the sign drives
      // which end shows an arrow, so both arrow directions and a range of
      // widths get exercised rather than one static appearance.
      const topic = c.topic("current", "numeric", ["-60", "0", "72"]);
      const { x, y, width, height } = c.wide;
      const midY = y + Math.round(height / 2);
      const points = [
        { x, y: midY },
        { x: x + width, y: midY },
      ];
      return {
        objects: [
          {
            id: c.id("dataline"),
            type: "live-line",
            zIndex: 1,
            x,
            y: midY,
            width,
            height: 1,
            properties: {
              topic,
              color: c.colors.fg,
              filletRadius: 0,
              points,
              calibrationPoints: [
                { value: 0, barSizePercent: 1 },
                { value: 80, barSizePercent: 16 },
              ],
              arrowStartOperator: "<",
              arrowStartValue: "0",
              arrowEndOperator: ">",
              arrowEndValue: "0",
            },
          },
        ],
      };
    },
  },

  // The types whose point is being pressed. Everything else in this file is
  // proven by being photographed; a button draws identically whether or not a
  // finger does anything, so a picture says nothing about it, and the two
  // state controls draw the state they were TOLD about rather than the one
  // they were asked for.
  //
  // A tap is checked by what the device sends, not by what it then draws:
  // pressing one publishes a command and the state comes back later on the
  // read topic, so there is nothing to photograph at the moment of the press.
  // What is worth knowing is that the press was understood - that the device
  // found the object under the finger, worked out which segment or slot, and
  // sent that state's value.
  // Three buttons in the square, one per style, since the board draws them
  // itself (designer docs/2026-11-04-native-buttons.md): until then each was
  // a picture the designer baked and the board only blitted. Filled - the
  // one that is tapped - tonal with an icon, outlined, and an icon alone; each photographed
  // against the designer's render at 0 px like everything else.
  button: {
    build: (c) => {
      const gap = Math.round(c.square.height * 0.06);
      const h = Math.round((c.square.height - 2 * gap) / 3);
      const row = (i) => ({ x: c.square.x, y: c.square.y + i * (h + gap), width: c.square.width, height: h });
      const first = row(0);
      const button = (name, i, properties) => ({
        id: c.id(name),
        type: "button",
        zIndex: 1,
        ...row(i),
        properties: {
          buttonColor: c.colors.accent,
          fontId: c.font("medium"),
          action: { type: "send-mqtt", mqttTopic: `${c.topicPrefix}/${name}`, mqttMessage: "pressed" },
          ...properties,
        },
      });
      return {
        assets: [RING],
        taps: [
          {
            what: "the button",
            x: first.x + Math.round(first.width / 2),
            y: first.y + Math.round(first.height / 2),
            topic: `${c.topicPrefix}/button`,
            value: "pressed",
          },
        ],
        objects: [
          button("button", 0, { text: "SENDEN", buttonStyle: "filled" }),
          button("button-tonal", 1, { text: "Pumpe", buttonStyle: "tonal", iconAssetId: RING.id }),
          // Beside it, a button with an icon and no text: the icon alone,
          // centred and large (designer lib/button-shape.ts isIconOnlyButton,
          // 2026-11-27). The designer exports clipW 0, so a device draws no
          // label - not «Button» over the icon. Its action opens the device
          // settings, as the starter's gear does (docs/2026-11-18-device-
          // settings.md decision 6): a project with it installs and draws
          // like any other. Not tapped here - settings-open.js taps one.
          { ...button("button-outlined", 2, { text: "Licht", buttonStyle: "outlined" }), width: c.square.width - h - gap },
          { ...button("button-icon", 2, { text: "", buttonStyle: "tonal", iconAssetId: RING.id, action: { type: "open-device-settings" } }), x: c.square.x + c.square.width - h, width: h },
        ],
      };
    },
  },

  // A text field (designer tasks/ha-text-plan.md): its container and the line
  // under it through the integer rasteriser, the text cut at the inner edge.
  // Two of them in the square, one above the other: the second hidden, so
  // its dots are photographed too. The examples are the text sample with its
  // umlauts and euro (a glyph the fonts must have), and one too long for the
  // field, which shows where it is cut.
  "text-field": {
    build: (c) => {
      const topic = c.topic("text", "text", [TEXT_SAMPLE, "Ein viel zu langer Text für dieses Feld"]);
      const h = Math.round(c.square.height * 0.3);
      const field = (id, y, hidden) => ({
        id: c.id(id),
        type: "text-field",
        zIndex: 1,
        x: c.square.x,
        y,
        width: c.square.width,
        height: h,
        properties: {
          topic,
          writeTopic: `${topic}/set`,
          minLength: 0,
          maxLength: 255,
          ...(hidden ? { hidden: true } : {}),
          // A light grey the black text reads on; one bit has only white.
          fieldColor: c.screen.colorDepth === "1bit" ? "#ffffff" : "#e5e5e5",
          lineColor: c.colors.accent,
          textColor: c.colors.fg,
          fontId: c.font("medium"),
        },
      })
      return {
        objects: [field("text-field", c.square.y, false), field("text-field-hidden", c.square.y + h + Math.round(h / 2), true)],
      }
    },
  },

  // A time field (designer tasks/ha-time-plan.md): the text field's drawing,
  // its text the time. The examples are what Home Assistant writes, an ISO
  // date and time whose time is kept as written, and one that is no time:
  // «--:--».
  "time-field": {
    build: (c) => {
      const topic = c.topic("time", "text", ["06:45:00", "2026-10-27T18:05:00+01:00", "unknown"])
      return {
        objects: [
          {
            id: c.id("time-field"),
            type: "time-field",
            zIndex: 1,
            x: c.square.x,
            y: c.square.y + Math.round(c.square.height * 0.35),
            width: c.square.width,
            height: Math.round(c.square.height * 0.3),
            properties: {
              topic,
              writeTopic: `${topic}/set`,
              minuteStep: 5,
              fieldColor: c.screen.colorDepth === "1bit" ? "#ffffff" : "#e5e5e5",
              lineColor: c.colors.accent,
              textColor: c.colors.fg,
              fontId: c.font("large"),
            },
          },
        ],
      }
    },
  },

  // The connected strip: one container with the states side by side in it and
  // the chosen one as its own pill. This specimen has always built exactly
  // that - its object's own `type` was already `button-group` - while its key
  // still read `Switch`, which is the name of the OTHER half of the split.
  // So this is a rename to what it was, not a new specimen; the knob form
  // below is the one that had never been photographed anywhere.
  "button-group": {
    build: (c) => {
      // Two examples, one per state, so the chosen pill actually moves.
      // A group whose topic is never published looks identical on both sides
      // with nothing chosen, and the entire chosen-state path goes
      // uncovered while the pixel diff stays at zero.
      const topic = c.topic("schalter", "string", ["0", "1"]);
      // A quarter and three quarters across: the middle of each of the two
      // segments, which is also the arithmetic the firmware does in reverse.
      // Each with the state the group shows first (`state`): with none, the
      // segment under the finger; with one, a group of two switches to the
      // other wherever it is tapped (designer #65, 2026-10-10) - so a tap on
      // «AN» while «AN» is shown asks for «AUS».
      const left = c.wide.x + Math.round(c.wide.width / 4);
      const right = c.wide.x + Math.round((c.wide.width * 3) / 4);
      const y = c.wide.y + Math.round(c.wide.height / 2);
      const tap = (what, x, shown, value) => ({ what, x, y, topic: `${topic}/set`, value, state: { topic, value: shown } });
      const taps = [
        tap("segment 0, nothing shown", left, "none", "aus"),
        tap("segment 1, nothing shown", right, "none", "an"),
        tap("segment 1, AN shown", right, "1", "aus"),
        tap("segment 0, AUS shown", left, "0", "an"),
      ];
      return {
        taps,
        objects: [
          {
            id: c.id("group"),
            type: "button-group",
            zIndex: 1,
            ...c.wide,
            properties: {
              topic,
              writeTopic: `${topic}/set`,
              states: [
                {
                  id: "st-off",
                  label: "AUS",
                  readValue: "0",
                  writeValue: "aus",
                },
                { id: "st-on", label: "AN", readValue: "1", writeValue: "an" },
              ],
              // A Material 3 connected button group since 2026-09-20
              // (designer docs/2026-09-20-switch-look.md): one colour, and how
              // loud the chosen state is. Everything else - container, corner,
              // ink - follows from that colour and from what it stands on
              // (lib/switch-shape.ts), so there is nothing else to set.
              switchStyle: "filled",
              switchColor: c.colors.accent,
              fontId: c.font("medium"),
            },
          },
        ],
      };
    },
  },

  // The other half of the split, and the one that had never been photographed
  // on any device: a track with a knob standing at one of n positions, the
  // state's icon on the knob and its label beside it. The strip above and this
  // share nothing but colour and font metrics - switch-shape.ts holds two
  // disjoint families of geometry below switchForm(), which is what made them
  // two types in the first place (docs/2026-09-20-control-split.md).
  switch: {
    build: (c) => {
      // Two examples, one per state, and the state that means "on" says so.
      // That flag is the whole difference between the two pictures beyond
      // where the knob stands: an "on" state draws the track in the colour and
      // the knob at 12/16 of the track, an ordinary one draws an outlined
      // track and a knob at 8/16 (docs/2026-09-22-switch-look.md). A specimen
      // without it would move a knob sideways and prove nothing else.
      const topic = c.topic("schalter", "string", ["0", "1"]);

      // The centre of the first slot, which is the one point that means the
      // same thing under both of the reading rules in switchStateIndexForTap:
      // with exactly two states a tap anywhere toggles, and with more the slot
      // under the finger is chosen. The arithmetic is the track's own
      // (lib/switch-shape.ts): the track starts at the object's left edge and
      // the first knob centre is pad + knob/2 into it, which for a track two
      // thirds of the object's height works out at a third of that height.
      // Landing on the same point either way is what makes the expected value
      // below a fact rather than a guess about which rule the firmware took.
      //
      // The last combination leaves the read topic at "1", so the state being
      // reported when the tap happens is st-on, and a toggle - or a pick of
      // slot 0 - both mean st-off.
      const taps = [
        {
          what: "the knob's first slot",
          x: c.wide.x + Math.round(c.wide.height / 3),
          y: c.wide.y + Math.round(c.wide.height / 2),
          topic: `${topic}/set`,
          value: "aus",
        },
      ];
      return {
        taps,
        assets: [RING],
        objects: [
          {
            id: c.id("knob"),
            type: "switch",
            zIndex: 1,
            ...c.wide,
            properties: {
              topic,
              writeTopic: `${topic}/set`,
              states: [
                {
                  id: "st-off",
                  label: "AUS",
                  readValue: "0",
                  writeValue: "aus",
                },
                {
                  id: "st-on",
                  label: "AN",
                  readValue: "1",
                  writeValue: "an",
                  showAsOn: true,
                  // Drawn on the knob, and only while the state it belongs to
                  // is the one being shown - a quiet knob is too small to
                  // carry a picture anyone could read, so the renderer leaves
                  // it out. One more thing no other specimen asks any device
                  // to do: an icon blitted inside a circle rather than beside
                  // a label.
                  iconAssetId: RING.id,
                },
              ],
              switchStyle: "filled",
              switchColor: c.colors.accent,
              fontId: c.font("medium"),
            },
          },
        ],
      };
    },
  },

  // Not a type: the Button Group's LED form (designer docs/2026-11-11-led-
  // look.md, decision 7) - no container, lines between three segments, a
  // strip under each label, lit under the chosen one. Its colours given, so
  // the export's theme fills nothing the designer's picture lacks. Taps at a
  // segment's middle send its value.
  "button-group-led": {
    build: (c) => {
      const topic = c.topic("betrieb", "string", ["t", "p", "f"]);
      const y = c.wide.y + Math.round(c.wide.height / 2);
      const at = (i) => c.wide.x + Math.round((c.wide.width * (2 * i + 1)) / 6);
      const tap = (what, i, value) => ({ what, x: at(i), y, topic: `${topic}/set`, value, state: { topic, value: "t" } });
      return {
        taps: [tap("segment 1", 1, "power"), tap("segment 2", 2, "fan")],
        objects: [
          {
            id: c.id("led-group"),
            type: "button-group",
            zIndex: 1,
            ...c.wide,
            properties: {
              topic,
              writeTopic: `${topic}/set`,
              states: [
                { id: "st-t", label: "Temp", readValue: "t", writeValue: "target" },
                { id: "st-p", label: "Power", readValue: "p", writeValue: "power" },
                { id: "st-f", label: "Fan", readValue: "f", writeValue: "fan" },
              ],
              switchStyle: "led",
              switchColor: c.colors.accent,
              textColor: c.colors.fg,
              borderColor: c.colors.border,
              trackColor: c.colors.track,
              fontId: c.font("medium"),
            },
          },
        ],
      };
    },
  },

  // The Toggle Button (designer docs/2026-11-06-toggle-button.md, since
  // 2026-11-11 docs/2026-11-11-led-look.md): a calm tile and a light, drawn
  // by the device from the looks the export writes. Two in the square: a
  // plain Korry, its window alone with the state's word, and a named LED
  // Vertical, the strip at its left, the state's icon before the name and
  // its label under it. The examples move both between off (the light in
  // the track) and on (lit in the colour); before any value «?».
  "toggle-button": {
    build: (c) => {
      const topic = c.topic("kachel", "string", ["0", "1"]);
      const gap = Math.round(c.square.height * 0.08);
      const h = Math.round((c.square.height - gap) / 2);
      const tile = (name, i, properties) => ({
        id: c.id(name),
        type: "toggle-button",
        zIndex: 1,
        x: c.square.x,
        y: c.square.y + i * (h + gap),
        width: c.square.width,
        height: h,
        properties: {
          topic,
          writeTopic: `${topic}/set`,
          states: [
            { id: "st-off", label: "AUS", readValue: "0", writeValue: "aus", iconAssetId: RING.id },
            { id: "st-on", label: "EIN", readValue: "1", writeValue: "an", showAsOn: true, iconAssetId: RING.id },
          ],
          switchStyle: "korry",
          switchColor: c.colors.accent,
          // The tile is a card: its colour, its edge and the text's; the
          // light dark in the track. All given, so the export's theme fills
          // nothing the designer's picture lacks.
          backgroundColor: c.colors.bg,
          borderColor: c.colors.border,
          textColor: c.colors.fg,
          trackColor: c.colors.track,
          fontId: c.font("medium"),
          secondFontId: c.font("small"),
          ...properties,
        },
      });
      const plain = tile("toggle", 0, { text: "" });
      // A tap anywhere sends the next state; the last combination leaves «1»
      // (EIN) reported, so the next one is AUS.
      const taps = [
        {
          what: "the plain tile",
          x: plain.x + Math.round(plain.width / 2),
          y: plain.y + Math.round(plain.height / 2),
          topic: `${topic}/set`,
          value: "aus",
        },
      ];
      return {
        assets: [RING],
        taps,
        objects: [plain, tile("toggle-named", 1, { text: "Pumpe", switchStyle: "led-v" })],
      };
    },
  },

  // A panel is only ever meaningful as a tab-control's child: both renderers
  // treat a stray top-level one as a deliberate no-op. So the panel specimen
  // still builds a tab-control - what it exercises is the panel's own
  // condition deciding what shows, with two children that share no pixels so
  // "the wrong panel showed" cannot look like "the right one drew wrong".
  panel: {
    build: (c) => tabbed(c, "panel"),
  },

  "switcher": {
    build: (c) => tabbed(c, "tab"),
  },

  // The strip with an entry per screen (docs/2026-10-08-navigator.md). It
  // lives on a master, so the specimen brings one (build-project.js), and the
  // reference draws it among the screen's objects (run.js). In a chunk of
  // its own the screen is the only entry, and the open one: drawn in the
  // active colours, icon and name, beside a text the strip must not cover.
  // Tapping, scrolling, hidden screens and a live entry are
  // hil/navigator.js's; this asks only whether the board draws the strip as
  // the designer does.
  navigator: {
    build: (c) => {
      // The designer's own thickness (lib/navigator.ts NAVIGATOR_SIZES,
      // iconsAndText), which placing a navigator gives it and the firmware
      // draws the strip at. It was a tenth of the screen's width until
      // 2026-10-30: 80 on the 4.3B by coincidence, 48 on the 4", where the
      // preview drew the stored 48 and the board its 80.
      const strip = 80;
      return {
        assets: [RING],
        screen: { iconAssetId: RING.id },
        master: [
          {
            id: c.id("strip"),
            type: "navigator",
            zIndex: 50,
            x: 0,
            y: 0,
            width: strip,
            height: c.screen.height,
            properties: {
              edge: "left",
              shows: "iconsAndText",
              fontId: c.font("small"),
              backgroundColor: c.colors.border,
              // The line towards the screen (contract 2.7, 2026-10-10), set
              // here: unset, the export fills in the theme's «Outline», which
              // the reference - drawn without a theme - would not.
              borderColor: c.colors.accent,
              textColor: c.colors.bg,
              activeColor: c.colors.accent,
              activeTextColor: c.colors.fg,
            },
          },
        ],
        objects: [
          {
            id: c.id("beside"),
            type: "text",
            zIndex: 1,
            x: strip + 10,
            y: c.square.y,
            width: c.screen.width - strip - 20,
            height: Math.round(c.square.height / 4),
            properties: {
              text: TEXT_SAMPLE,
              fontId: c.font("large"),
              fontSize: c.fontSize("large"),
              color: c.colors.fg,
              textAlign: "left",
              fontWeight: "normal",
              backgroundColor: c.colors.bg,
              borderColor: c.colors.border,
            },
          },
        ],
      };
    },
  },

  // The energy diagram (device contract 2.8), both modes side by side, each
  // on half the screen: a Flow on the left, a Sankey on the right, reading
  // the same topics - a source with an icon, a storage with its charge and
  // an icon, a sink and the rest, each with its watts and a second line.
  // Motion off, so the snapshot is the still picture at phase 0 (decision 1
  // of tasks/energy-devices-plan.md); that it moves, and how a tap fares
  // meanwhile, is hil/waveshare4v3b/energy-diagram.js's. The values swap who
  // gives: the storage gives at night and takes by day, so its icon, colour
  // and line or band change sides. On a screen not wide enough for two (the
  // round knob, 2026-10-12) the Flow alone, in the square safe inside the
  // circle: the Sankey is the same renderer's, compared on the wide ones.
  "energy-diagram": {
    build: (c) => {
      const solar = c.topic("solar", "numeric", ["0", "120"]);
      const battery = c.topic("battery", "numeric", ["-92", "60"]);
      const soc = c.topic("soc", "numeric", ["82"]);
      const fridge = c.topic("fridge", "numeric", ["35"]);
      const wide = c.screen.width >= c.screen.height * 1.4;
      const half = Math.floor(c.screen.width / 2);
      const height = wide ? c.screen.height : c.square.height;
      const lines = (second) => [{ text: "{watts} W" }, ...(second ? [{ text: second }] : [])];
      const nodes = (w) => {
        const at = (fx, fy) => ({ x: Math.round(w * fx), y: Math.round(height * fy) });
        return [
          { id: "bus", role: "bus", name: "12 V", ...at(0.5, 0.45) },
          { id: "solar", role: "source", name: "Solar", colorRole: "#c99400", color: "#c99400", topic: solar, iconAssetId: RING.id, lines: lines("Grüße"), ...at(0.2, 0.18) },
          { id: "battery", role: "storage", name: "Batterie", colorRole: "#2f9a52", color: "#2f9a52", topic: battery, chargeTopic: soc, iconAssetId: BARS.id, lines: lines(`{topic:${soc}:F0} %`), ...at(0.2, 0.7) },
          { id: "fridge", role: "sink", name: "Kühlschrank", colorRole: "#2f7ad8", color: "#2f7ad8", topic: fridge, lines: lines(), ...at(0.8, 0.18) },
          { id: "rest", role: "rest", name: "Verbraucher", colorRole: "#7a5bd1", color: "#7a5bd1", lines: lines(), ...at(0.8, 0.7) },
        ];
      };
      // Each with its own switch (docs/2026-11-11-energy-mode-switch.md): the
      // Flow's bottom left, clear of its circles; the Sankey's top right,
      // its row kept free.
      const diagram = (id, mode, x, width, y = 0, modeSwitch = mode === "sankey" ? "top-right" : "bottom-left") => ({
        id: c.id(id),
        type: "energy-diagram",
        zIndex: 1,
        x,
        y,
        width,
        height,
        properties: {
          mode,
          motion: false,
          fullScale: 300,
          fontId: c.font("small"),
          valueFontId: c.font("medium"),
          textColor: c.colors.fg,
          mutedColor: "#49454f",
          busColor: "#6750a4",
          idleColor: "#cac4d0",
          chargeColor: "#2f9a52",
          dischargeColor: "#d0453f",
          modeSwitch,
          nodes: nodes(width),
        },
      });
      return {
        assets: [RING, BARS],
        objects: wide
          ? [diagram("flow", "flow", 0, half), diagram("sankey", "sankey", half, c.screen.width - half)]
          : [diagram("flow", "flow", c.square.x, c.square.width, c.square.y)],
      };
    },
  },
};

// A tab-control holding two panels, each with one child, for both the
// tab-control and the panel specimens.
//
// The child's type is chosen from what the device declares, which is not a
// detail. An icon is the better test - a nested one is not flattened into
// the exported background the way a top-level one is, which is the case that
// once shipped blank - but the e-paper supports no "icon" type at all, and
// handing it one asked the board to draw a control it never claimed. It
// rendered its unknown-type placeholder, the comparison called it 24000
// differing pixels, and the fault was here rather than on the device
// (2026-09-12).
//
// Whatever the child is, the two panels must share no pixels, so that "the
// wrong panel showed" can never be mistaken for "the right one drew wrong".
function tabbed(c, prefix) {
  const topic = c.topic("doorman", "string", ["LOCKED", "OPEN"]);
  const { x, y, width, height } = c.square;
  const inner = { x: 0, y: 0, width, height };
  const useIcons = c.supports("icon");

  const child = (name, asset, text) =>
    useIcons
      ? {
          id: c.id(name),
          type: "icon",
          zIndex: 0,
          ...inner,
          properties: {
            assetId: asset.id,
            iconColor: c.colors.fg,
            backgroundColor: "transparent",
          },
        }
      : {
          // The fallback, for a device without icons. Two words that share
          // no glyph, so the two panels still cannot be confused.
          id: c.id(name),
          type: "text",
          zIndex: 0,
          ...inner,
          properties: {
            text,
            fontId: c.font("large"),
            fontSize: c.fontSize("large"),
            color: c.colors.fg,
            textAlign: "left",
            fontWeight: "normal",
            backgroundColor: c.colors.bg,
            borderColor: c.colors.border,
          },
        };

  return {
    assets: useIcons ? [RING, BARS] : [],
    objects: [
      {
        id: c.id(prefix),
        type: "switcher",
        zIndex: 1,
        x,
        y,
        width,
        height,
        properties: { topic },
        children: [
          {
            id: c.id(`${prefix}-locked`),
            type: "panel",
            zIndex: 0,
            ...inner,
            properties: { comparisonOperator: "==", comparisonValue: "LOCKED" },
            children: [child(`${prefix}-locked-child`, RING, "ZU")],
          },
          {
            id: c.id(`${prefix}-open`),
            type: "panel",
            zIndex: 1,
            ...inner,
            properties: { comparisonOperator: "==", comparisonValue: "OPEN" },
            children: [child(`${prefix}-open-child`, BARS, "AUF")],
          },
        ],
      },
    ],
  };
}

module.exports = { SPECIMENS };
