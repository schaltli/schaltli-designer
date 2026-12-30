# Display battery

schaltli/schaltli-designer#97, «Idee: Akkustand des Geräts im Projekt
anzeigen». A user in the forum runs a Waveshare 4" from an 18650 cell in a
table stand and wants its battery and its charging in the header. Worked out
with the user on 2026-12-29, question by question.

Status: approved by the user on 2026-12-29. Changed with the user on
2026-12-30: always called «Display battery», off until switched on (decision
18), and the prebuilt has no number (decision 16). Built: designer, contract,
4", PaperS3, Android, handbook. Released with fw-2026.12.30.2 and the
Android app 0.23.0.

## Objective

A project can show how full the battery of the device it runs on is, and
whether it is charging. Each display shows its own battery, also with no
broker in reach. A display without a battery shows nothing in that place, so
one project does for the display on the wall and the one on the table.

Users: whoever runs a Schaltli display from a battery. In the designer they
switch «Display battery» on in the project's settings, click the entry of that
name under Prebuilt, and place it. Most projects never want it, so nobody who
did not switch it on is offered it.

## Decisions

### The values

1. **A device topic: a topic the device itself supplies.** It is read like
   any topic, by a text, an icon, a bar, a switcher, a combined topic. It is
   read-only and never on the broker: not subscribed, not published. Putting
   it on the broker, for other displays or Home Assistant, is a later idea.
2. **Two of them.**

   | Topic | Value |
   |---|---|
   | `device/battery` | whole number 0-100 |
   | `device/charging` | `true` while current flows into the battery, else `false`. Full on the cable is `false` |

   The device turns voltage into percent. There is no topic for the voltage.
3. **The declaration says it, not the name** (as for local topics,
   `docs/2026-10-13-local-topics.md` decision 1). In the project the topic
   carries `device: true`. A broker's own topic that happens to be called
   `device/battery` stays a broker topic.
4. **No battery, no value.** A device that finds no battery has no value for
   either topic, and what reads them draws as before a first message (device
   contract §4, «No value until one arrives»). A board that cannot tell «no
   battery» from «full» gets a line in its device settings, «Display battery:
   none / connected», «none» from the factory. Only such a board; see decision 9.

### How the designer knows

5. **The DDF lists them**, in a new optional key. The designer knows no
   device by name:

   ```json
   "deviceTopics": [
     { "topic": "device/battery", "type": "numeric", "unit": "%", "examples": ["80"] },
     { "topic": "device/charging", "type": "boolean", "examples": ["true"] }
   ]
   ```

   A project's topics know no type `boolean` today. The designer takes it as
   `text`; the key says what a device sends.
6. **The topic picker offers them** in a group of their own, «This device»,
   once they are switched on (decision 18). A picker for a topic to write to
   does not. In the preview, Simulation and Live
   alike, it has its example value, and the Topic Values panel can change or
   empty it. Emptied, the preview shows the display without a battery.
7. **A device that does not supply it.** Moving a project to such a device
   keeps the topic; the designer marks it in the topic list and in the
   objects that read it («not supplied by this device»). Deploy does not
   refuse it:
   - A board whose release supplies it is updated first, as for any feature.
   - Otherwise Deploy names the topics, warns, and deploys. The place stays
     empty. For an app the note says that a newer app supplies it.

   This is the difference to every `supportedFeatures` check, which refuses.

### On the devices

8. **First version: 4", PaperS3, Android.** The knob comes next, once its
   measuring pin is known. 7", 4.3B and LiliGo follow when a way to measure
   is proven. Until then their DDFs have no `deviceTopics`, and the designer
   does not offer them there. No change to the designer is needed later.
9. **Is there a battery?**
   - *Android* says so itself (`EXTRA_PRESENT`): a car radio has none.
   - *PaperS3* has one built in.
   - *4"*: by how still the voltage is. With no cell the charger holds the
     empty connector near 4.2 V, which would read as full, but it never comes
     to rest: measured on 2026-12-29 it swings between 3.9 and 4.4 V all the
     time (see «Measured»). A cell holds it still. So the board looks at the
     last 10 s, one sample every 50 ms: a swing of 0.2 V or more in two such
     spans in a row means no battery, less in two in a row means a battery.
     One span alone does not count, as plugging in the cable is a jump too.
     Until the first verdict, 20 s after the start, there is no value.

   So no board of the first version needs the setting of decision 4. It
   stays the way out should a cell turn out to be less still than expected.
10. **Percent from the voltage, one curve for all boards.** A straight line
    between these points:

    | V | 3.30 | 3.60 | 3.70 | 3.75 | 3.79 | 3.83 | 3.87 | 3.92 | 3.97 | 4.05 | 4.15 |
    |---|---|---|---|---|---|---|---|---|---|---|---|
    | % | 0 | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 |

    These are starting values for an ordinary lithium cell, not measured on
    ours. The PaperS3 is where they get checked.
11. **Calm, in steps of 5.** A reading is the mean of 8 samples or more,
    taken every 10 s, on the 4" of the 200 of decision 9; the value is the mean of the last 6 readings. The first reading
    counts at once. The shown step changes only when the estimate is at
    least 3.5 points away from it, so it does not flip between two steps. When
    charging starts or stops the readings start afresh. The value then jumps,
    since the voltage is higher while charging; the handbook says so.
12. **Android as the system says it**, not rounded: the number has to agree
    with the phone's status bar.
13. **One small line on the settings' main page** of a board that measures,
    beside the hardware line and for the same reason, a photo when something
    is wrong: `Display battery: 3.87 V, 60 %`, the same with `, charging`, or
    `Display battery: none, 4.24 V`. Only the voltage until the first verdict. Not on Android.
14. **The 4" ships without a test on a cell.** The user has none
    (2026-12-29). The handbook's page for the 4" says so, and the line of
    decision 13 is how the first report from the forum helps.

### The prebuilt

15. **«Display battery» under Prebuilt, in a group «This device»**, first in
    the list. The group is there with no broker too, but only once it is
    switched on (decision 18).
16. **Ordinary objects, no card**, small enough for a header, in a row:
    1. a live icon on `device/battery`, from empty to full in six icons;
    2. a live icon on `device/charging`, a bolt while `true`, else nothing.
       Left out where the project has no `device/charging`.

    Two icons, because a live value reads one topic. The bolt stands last,
    so that no gap shows while it is away. Without a value both draw nothing.

    No number and no picture of a display in front (the user, 2026-12-30):
    beside a percentage a battery icon reads as the van's house battery, and
    the icon alone has the shape of an AA cell. Whoever wants the number puts
    a text on `device/battery`.
17. **No red at a low level yet.** That is «colour by value»
    (`docs/2026-11-13-colour-by-value.md`), approved and parked. The empty
    icon has to do until then.

### Not to be taken for the house battery (2026-12-30)

18. **A switch, «Display battery», in Project Settings › Topics**, off by
    default. It is there where the DDF lists `device/battery`, or where the
    project has it from another device. In a van «battery» means the house
    battery, and somebody who never thought of the display's own would take
    the entry for that one. Few want it at all.
    - On: the project gets the device's topics with `device: true`. That is
      the switch's state; there is no setting beside it.
    - Off: no picker and no Prebuilt offers anything. If objects still read
      the topics, the designer asks before it switches off.
    - It cannot be switched on where the project has a topic of its own of that
      name.
19. **The name is «Display battery» everywhere**, in the designer, on the
    boards and in the handbook («Akku des Displays»). «Battery» alone, and
    «Batterie» in the handbook, stay the van's.

## What a device receives

```json
{ "id": "t-bat", "topic": "device/battery", "type": "numeric",
  "examples": ["80"], "local": true, "device": true }
```

`local: true` goes out beside `device: true`, though the project file has
only `device`. Firmware of today knows local topics and ignores `device`: it
neither subscribes the topic nor has a value for it, which is exactly «the
place stays empty». So «deploy anyway» (decision 7) is safe on every device
that has local topics. A device topic does not count as a local topic in
Deploy's check, or it would refuse older devices after all.

## What the boards' hardware says

Read from Waveshare's V4.0 schematic and example code, the ETA6098 data sheet
(V1.1) and the M5Unified source the PaperS3 is built with. Checked on a device
is only what stands under «Measured».

**4" Rev 4.0**
- Voltage: B+ over 20 k / 10 k to the CH32V003's ADC, register 0x06, two
  bytes, low byte first: `V = raw * 3.3 / 1023 * 3`.
- Charging: the ETA6098's STAT is on EXIO0, so the forum's wish for a
  charging display can be met. STAT is low while charging and open when done.
- Direction register 0x02: a set bit is an output. Our driver writes 0xFF, as
  Waveshare's does, and so holds EXIO0 low itself. It has to write 0xFE;
  the input register 0x04 then shows STAT.
- The charger is fed from USB and from the 5-36 V terminals alike.
- The charger ends at 4.2 V (4.16-4.24) and starts again 160 mV below.
- Older 4" boards (V1-V3) are out: the firmware does not run on them.

**Measured on the 4", no cell, on USB (2026-12-29, a temporary firmware)**
- Raw 406 to 454, 3.93 to 4.39 V, mean 438 (4.24 V), over about three minutes
  in all, mostly with the screen dark, 15 s of it lit.
- 200 samples in a second swung by at least 0.33 V in every second looked at.
  Few samples do not show it: 8 in a row were at times within 0.01 V. At one
  sample every 50 ms, 100 in a row swung by at least 0.4 V.
- With EXIO0 as an input, STAT goes high for about 5 ms every 3.2 s and is low
  otherwise: the charger ends and starts again. Too short to rely on.
- One read in 400 returned 0xFF00. The ADC ends at 1023: anything above is a
  failed read and is dropped.
- The series: `docs/2026-12-29-device-battery-no-cell.csv` (ms, raw, STAT; one
  sample every 50 ms, 20 s, the failed read included). It feeds the native
  test.
- Not measured: a cell. That one holds the voltage still is expected, not
  seen. Were it wrong, the 4" would show nothing rather than something false,
  and its settings line would show the voltage.

**PaperS3**
- Voltage on GPIO 3, half of the battery's; charging on GPIO 4, low while
  charging. `M5.Power` reads both. We use its voltage, not its percent, which
  is a straight line from 3.3 V.

**Android**
- `ACTION_BATTERY_CHANGED`: level, scale, status, present.
  `BATTERY_STATUS_CHARGING` alone is `true`.

## Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `battery-probe` | Done 2026-12-29: the 4" without a cell, see «Measured» | - |
| `battery-designer` | `deviceTopics` from the DDF into the project's settings, picker, preview, topic list, marks, Deploy's note, device upgrade | - |
| `battery-contract` | `docs/device-contract.md`: `deviceTopics` in §1, a section on device topics after §2.17, §4 and §6; export | `battery-designer` |
| `battery-prebuilt` | the group «This device» and the prebuilt | `battery-designer` |
| `battery-firmware` | curve, smoothing and detection as pure code in one header for all boards; reading on the 4" and the PaperS3; the settings line; DDFs | `battery-probe`, `battery-contract` |
| `battery-android` | the same topics in the app; its DDF lists them only on a phone with a battery | `battery-contract` |
| `battery-handbook` | the pages below | all |

Order: `battery-designer` → `battery-contract` → firmware, Android and the
prebuilt side by side → handbook.

## Where it goes in

- Designer: `lib/device-description.ts` (DDF key), `DEVICE_SETTINGS` in
  `lib/templates.ts`, `deviceGain` in `lib/device-upgrade.ts` (a DDF that adds
  device topics is a gain), `lib/project-device.ts`. `isLocalTopic`
  (`lib/local-topics.ts`) already answers «never publish, never subscribe» for
  every caller; it says yes for a device topic, `localTopicsFeature` leaves it
  out. `exportedTopics` (`lib/render-screen.ts`) writes both flags.
  `components/property-panel/topic-selector.tsx`,
  `components/palette/prebuilt-rows.tsx`, `components/deploy-dialog.tsx`.
- Firmware: a new value goes the way of a write to a local topic, through
  `localWrites` to the board's apply-a-value function, so combined topics and
  redraws come with it, and only when the value changed.
  `ProjectLoader::setTopicValue` can set a value but not take one away, which
  «battery gone» needs.
  `src/boards/waveshare4/Ch32v003.h` gets its first register read; the I2C bus
  is shared with touch. `src/settings/DeviceUi.cpp` has two layouts for the
  line, round and not.
- Android: `MqttRepository`'s local values.

## Tests

- **Native (firmware):** the curve at and between its points, the steps
  around a boundary with noise, the fresh start when charging changes, the
  detection against the measured series and against a still voltage with one
  jump in it. The timers across the
  `millis()` wrap.
- **Test interface:** a board takes a made-up voltage and charging state in
  place of the measured ones, so HIL needs no battery.
- **HIL**, 4", PaperS3 and Android: values fed in show on the glass as in
  the designer; «no battery» clears them; a listener on `#` hears nothing of
  `device/…`. One check on the PaperS3 with the real battery: the voltage is
  between 3.0 and 4.3 V.
- **e2e:** the switch, there only where the device measures; the picker offers
  the topics once it is on and not before; not for
  a write topic; the preview with and without a value; the prebuilt with no
  broker; Deploy updates, warns and deploys, never refuses; a broker topic of
  the same name stays one.

## Success criteria

1. On a PaperS3, «Display battery» placed from Prebuilt shows the icon of its
   level, and the bolt within 15 s of plugging in the cable.
2. On an Android phone it shows the number of the status bar.
3. The 4" without a cell, on USB for an hour, never shows a value. With
   values fed in, it shows them.
4. The same project on a 4.3B: Deploy names the two topics and deploys. The
   header has no battery in it.
5. The voltage of a board stands on its settings' main page.
6. `npm run test:quick` is as green as before.

## Handbook

`designer/projekte` or wherever Project Settings stands (the switch),
`designer/topics` (device topics), `designer/baugruppen` (the group «This
device»), `designer/deploy` (the note), `geraete/einrichten` (the line),
`geraete/waveshare-4`, `geraete/papers3`, `geraete/android`. The 4" page says
that it has not been tried with a cell, that the percentage is an estimate
which jumps on the cable, and to check the polarity before connecting a cell.

## Not doing

- The battery on the broker, or in Home Assistant.
- Time left, cell health, a warning or switching off at a low level.
- Other device topics, such as WiFi strength. `deviceTopics` leaves room.
- An object type «Battery».

## Open questions

1. **Built 2026-12-30 as proposed below, still to be seen on battery.** Does
   the 4" switch itself off when it restarts on battery? Found in the
   schematic while writing this. On battery the board holds its own power
   through SYS_EN (EXIO5). `Ch32v003::begin()` sets all outputs low for
   200 ms, SYS_EN with them. That would cut the power at every restart on
   battery, after a firmware update for example, until someone presses the
   button. Waveshare's own code does the same. It cannot be tried without a
   cell. Proposal: leave SYS_EN high in those 200 ms, a one-line change, and
   check that the panel still starts reliably without that power cycle.
