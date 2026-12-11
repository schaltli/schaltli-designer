# Device settings on the device, and no access point

Spec drafted 2026-11-18 from a conversation with the user, going through
issue #81 («Einrichtung ohne WLAN-AP»). Extended 2026-11-27 with issue #80
(«Statusscreen ohne Projekt»): the status screen is the settings' main
page. **Status: approved by the user, 2026-11-27.**

## Objective

Today a device is set up through an access point of its own: scan a QR
code, send the phone into the device's WiFi, enter WiFi and broker on a
page. That is tiresome. The phone has to change networks, Android likes to
drop a WiFi without internet, and in a van a knob opens that AP whenever it
starts before the Pi. Users in the forum had to work out among themselves
what a device shows after setup: the 4" and 4.3B show a built-in project of
coloured boxes without a word on it, and nothing says that Schaltli runs
and only the project is missing.

After this, **no device opens an access point any more.** Its settings are
part of its own user interface: a screen of the firmware's own, reached
from a button in the project, protected by a PIN where the owner wants
one. A device that has no WiFi or no project shows those settings by
itself, so first setup needs neither a phone nor a PC.

It is for whoever puts a device into a van for the first time, for whoever
moves it to another WiFi, and for an owner who rents the van out and does
not want guests in the settings.

## Decisions

All by the user: 1 to 10 on 2026-11-18, 2 and 9 revised and 11 to 13
added on 2026-11-27, 14 and 15 the same day.

1. **No AP by itself, then none at all.** No device opens an AP after
   flashing, nor when its stored WiFi does not answer - the knob included,
   which today opens it after 30 s. At the end of this work the AP goes
   altogether: the access point, the captive portal, its QR code and its
   countdown.
2. **The settings are part of the user interface.** A device has a
   settings screen of its own. Its main page is the status screen of #80
   (2026-11-27):
   - At the top, readable from a metre away: «Schaltli is running». With
     no project, below it that no project is there yet and how one gets
     there: build a screen in the designer and deploy it.
   - The device name and its IP; «Version: <firmware>» small in a corner.
   - Four entries, drawn as buttons (a rounded face, «›» at the end; every
     tappable row on every page so, the user 2026-11-27), the first two
     showing their state at once, green or red, renewed while the page is
     open:
     - **WiFi:** the network and signal, or red that none is set up or
       the stored one does not answer. Opens the WiFi page: the networks
       the device finds, with their signal; tap one, enter its password.
       The current one is marked.
     - **MQTT:** host and port and whether it is connected, or red that
       none is set up or it is not reachable. Opens the MQTT page: host
       and port; under «More» user and password. No TLS (2026-11-27): a
       board has no TLS client, and offering mqtts:// that then talks in
       the clear is what #70 took out of the old setup page.
     - **Display:** «Idle after», «Then» («Display off» or a screen of
       the project, the night screen), «Idle brightness» (on a device
       that dims, with «Then» a screen), «On wake» («Last screen» or a
       screen; it replaced the start screen and keeps its key), keyboard
       layout - docs/2026-12-06-night-screen.md. On the RGB boards (4", 4.3B, 7") also
       «Wake mode» - Normal, Panel restart (the RGB output restarted after
       waking), Keep backlight (black on a lit panel, the panel never
       switched off), System restart (waking restarts the board, live
       values again once WiFi and broker are back; added 2026-12-06; a
       firmware update lighting the display never restarts it) - and
       «Test wake-up», three seconds dark in that mode (#86, 2026-12-05: a
       4.3B in the field woke to the panel's colour bars, the bench's never
       did). `wakeMode` 0-3 in /api/device-settings.
       «Pixel clock», on the 4.3B only (#94, 2026-12-11) - 12 MHz
       (recommended, the board's own), 14, 16: the RGB panel's clock, from
       boot on and switched live. The panel reset did not cure the field
       board's colour cycle; 16 is Waveshare's value but slows the 4.3B's
       WiFi, so the owner tries it, not a build of ours. Not on the 7",
       which crashed at 12. `pixelClockMHz` 0 (the board's own), 12, 14 or
       16 in /api/device-settings.
     - **Test pattern:** decision 11.
   - Below them «Restart» and «Close» («Close» only when there is a
     project to go back to).
   - A narrow frame of colour bars touching all four edges, so a shifted
     picture or swapped colours show at first start.

   Nothing else, except the red line of decision 15 while the test
   interface is on. The labels are «WiFi» and «MQTT», not «Configure WLAN»
   or «Broker»: «WLAN» is not English, MQTT is the word Home Assistant
   and the designer use, and the entries show a state, so no verb.
3. **WiFi and broker change on «Save», without a restart.** The device
   connects again with the new details. If that fails it keeps the old
   ones and says so.
4. **Drawn by the firmware.** The settings are fixed screens in the
   firmware, built from the pieces the on-screen keyboard already uses
   (`src/project/Keyboard.h`). They follow the device's light or dark
   theme, are laid out for the knob's round screen, and have no motion
   on the PaperS3. The designer cannot shape them; it shapes only the
   button that opens them. Why: they must work with no project at all,
   and no project can break them.
5. **No WiFi or no project: the settings open by themselves.** A freshly
   flashed device, or one whose WiFi is erased, shows the settings at
   once, on WiFi. One whose stored WiFi does not answer shows it too,
   while it keeps trying in the background (`src/WiFiSupervisor.h`, as
   the 4", 4.3B and PaperS3 do today); when the WiFi comes back, the
   project returns. One on WiFi and the broker but with no project yet
   shows the main page, which says that the next step is a deploy from
   the designer. The built-in project of boxes on the 4", 4.3B and 7"
   (`src/boards/*/TestProjectJson.h`) goes, its boxes with it.
6. **Opened from a button in the project.** The action «Enter setup mode»
   (`goto-setup-mode`) becomes **«Open device settings»** and opens the
   settings instead of the AP. A project that has the old action gets
   the new one when it is opened; the firmware understands both ids, so
   a project already on a device works on the new firmware. The starter
   and the templates get a gear button with this action.
7. **The hold only where there is no button.** The setup hold stays as
   it is (one finger five seconds anywhere; on the PaperS3 ten seconds
   still on the top-left quarter), but only in a project that has no
   «Open device settings». A project with the button never shows the
   hold's countdown, so holding a slider or a dial long is just that.
   On deploy the designer warns when a project has no such button
   («No settings button - the device opens its settings only through
   its setup hold»; it names no gesture, which is the firmware's, the user
   2026-11-27). The knob's touch reports one finger only (CST816), which is
   why it stays a one-finger hold.
8. **The PIN belongs to the project.** A field «Settings PIN» in the
   project's properties, 4 to 6 digits, empty for none.
   - The device takes it with every deploy. With a PIN set, the settings
     ask for it first, on a number pad, however they open (the hold, the
     button, by themselves). No web page asks for it (2026-11-28): with the
     access point gone a board has none in normal use, and the test
     interface has its own password and goes on over USB only (decision 15).
   - Three wrong PINs lock the entry for a minute.
   - A device without a project has no PIN: first setup is always free.
   - Whoever forgot the PIN looks it up in the designer, or deploys the
     project again. There is no reset over USB.
   - An export as a template leaves the PIN out and says so.
   - A Guard on the button (docs/2026-11-15-guard.md) stays possible
     beside it: the Guard is against a brush, the PIN against a guest.
   - Why in the project, against the rule of 2026-08-23 that device
     settings stay out of it: the PIN belongs to how the van is used, as
     a Guard does, not to where the device hangs. And it gives the owner
     a way back.
9. **No Improv, no setup over USB.** Considered first (issue #81 part 1)
   and dropped: the settings on the device work without a PC, whichever
   way the firmware got there. Setup through the flasher can come later
   as an extra if typing a password on the knob proves too tiresome.
   Raised again and confirmed 2026-11-27: the Android app cannot be set
   up over USB either, so the settings on the device are the one way for
   every device.
10. **One branch, one release.** Designer first, then the 4.3B, then the
    4", the knob and the PaperS3, then the AP goes. All on a branch
    `device-settings` in each repo, released as one firmware release, so
    there is never a device without an AP and without settings.
11. **Test pattern** (#80). A test picture as on television: circle and
    grid for the geometry, colour bars, R/G/B ramps for the data lines,
    grey steps, sharpness stripes, the big circle over all of it (the
    user, 2026-11-27; the old built-in project's boxes were dropped then).
    Draft:
    https://claude.ai/artifact/LRhvs6YszPuedykSWwajzN
    - Every finger the touch chip reports gets a circle where it lies,
      with its number and coordinates, as long as it lies there: all
      points the chip reports (the GT911 up to five), not the two the
      firmware reads today. So one sees whether touch answers at all,
      whether the axes are right and whether the corners are reached.
    - Back with a long press anywhere; a tap cannot do it, it draws a
      circle. The pattern says so itself: «Long press to go back».
      Built (2026-11-27): one finger held still 2 s (40 px drift). A press
      that had several fingers at any moment never goes back - the
      pattern is for laying fingers on it and watching them, and three held
      a while closed it at 1 s in the first build.
12. **English on every device.** Today the knob writes English and the
    PaperS3 German; all device texts become English, as the designer's
    UI is.
13. **The same on every device**, knob and PaperS3 included, laid out
    tighter where the screen is small. Typing a long password with the
    knob's ring or on an e-paper keyboard is tiresome; every device
    behaving the same weighs more (the user, 2026-11-27).
14. **The Android app has the same main page**, with one difference: WiFi
    on a phone belongs to Android, so its «WiFi» entry only shows the
    network and signal and says «Change the WiFi connection in Android
    settings». MQTT, Display and Test pattern work as on the boards.
15. **The test interface is switched on over USB only** (raised by a
    tester as a risk, decided by the user 2026-11-27).
    - On only over USB (`hil-on <password>`; on Android over adb). The
      switch on the device's web page and in the app's settings goes.
      Whoever is only on the WiFi can never switch it on; whoever holds
      the device and a cable could flash it anyway.
    - While it is on, the main page shows a red line «Test interface on»;
      a tap on it switches it off. Switching off is harmless, so it asks
      for no PIN.
    - Over the network it stays as it is (HTTP with its password), so HIL
      keeps working on the bench and in the van.
    - No expiry: considered and dropped, it would make every HIL run arm
      the boards over USB first and rule out tests in the van.

## Discarded on the way

- **Improv Wi-Fi over USB in the flasher** (#81 part 1): WiFi over Improv,
  the broker over a line of our own. Gone with decision 9.
- **Keeping the AP behind the hold** as a reserve: not needed once every
  device has its settings on screen.
- **A screen the device adds to every project, or a fixed gear in a
  corner:** both would reach into every layout. The designer decides what
  is on the screen.
- **Two fingers for the hold:** the knob reports one.
- **A PIN set on the device:** a forgotten one would need a reset over
  USB; set in the designer it is never lost.
- **«Settings lock» as a device setting:** replaced by the PIN in the
  project.
- **Buttons on the test picture** («Configure WLAN», «Configure MQTT»
  over the TV pattern, 2026-11-27): in the forum the wordless picture was
  the problem, and on the pattern every finger draws a circle, so buttons
  there would fight the touch display. The status screen comes first, the
  pattern one tap away.
- **Improv over BLE for the knob and the PaperS3 only**, to spare them
  the keyboard: a special way for two devices (decision 13).

## Designer

- **Project properties:** «Settings PIN», digits only, 4 to 6, shown as
  dots with an eye to show it. Empty is no PIN.
- **Actions:** «Open device settings» in place of «Enter setup mode», in
  the software button's and the hardware button's action lists
  (`components/property-panel/software-button-properties.tsx`,
  `components/hardware-button-action-fields.tsx`,
  `components/project-editor.tsx`). The id `goto-setup-mode` becomes
  `open-device-settings`; opening a project maps the old one.
- **Deploy:** the warning of decision 7 when no object or hardware
  button carries the action. A warning, never a refusal.
- **Templates and starter:** a gear button with the action on each, the
  place proposed per template and shown to the user.
- **Export as a template:** without the PIN, with a line that says so.

## Devices

- **Export:** the PIN goes to the device with the project (where exactly,
  in the project or beside it, is decided in the plan; the device
  contract gets a version step and the DDFs a `device-settings` feature).
- **Settings screens:** on all four boards, from one shared piece of code
  for the list, the fields and the number pad, drawn by each board's
  renderer as the keyboard is. The WiFi list comes from
  `WiFi.scanNetworks()`, as the setup page's does today.
- **First start and missing WiFi:** decision 5 in place of
  `startAP()` (`src/boards/rgbpanel/main.cpp`, `src/boards/papers3/main.cpp`,
  `src/main.cpp` `setupWiFi()`); the knob gets the `WiFiSupervisor`.
- **The hold:** decision 7; it opens the settings, through the PIN.
- **The web page** (`http://<device>/`): asks for the PIN when one is
  set; WiFi and broker as today, beside the other settings.
- **The AP goes last:** `WiFiSetupServer`'s AP, DNS and captive portal,
  the AP setup screen and its countdown, the QR code.
- **Status screen and test pattern:** part of the shared settings code,
  drawn by each board. Touch for the pattern reads every point the chip
  reports (rgbpanel `Gt911.h` has five; the knob's CST816 and the
  T-Encoder Pro's CHSC5816 report one; the PaperS3 two through M5Unified).
  Device name: the MQTT client id the designer shows
  (`DEVICE_ID-<mac>`); firmware version `FIRMWARE_BUILD`.
- **No project on the knob and the PaperS3:** today `renderScreen()`
  draws nothing there, so a cancelled hold countdown or «WLAN nicht
  erreichbar» stays on screen. The main page replaces that path.
- **Android:** the app has no AP and its own settings screen
  (`ui/SettingsScreen.kt`); with no project it shows `ui/ImportScreen.kt`.
  Decision 14.

## Edge cases

- **A wrong WiFi password on «Save»:** the device stays on the old WiFi
  and says «Could not connect to <name>». No restart.
- **WiFi changed to one the broker is not in:** WiFi saved, the broker
  shown as not reachable; the settings stay open.
- **The project deployed with a different PIN:** the new one holds from
  that deploy.
- **A project without a PIN deployed over one with a PIN:** no PIN any
  more. Whoever can deploy can do this (open question).
- **The settings open when a project arrives:** they stay open; the
  project is drawn behind them and shown on «Close».
- **The display goes dark while the settings are open:** they close
  without saving; what was saved stays.
- **An old project with «Enter setup mode» on a new device:** opens the
  settings.
- **A new project on an old firmware:** the old firmware does not know
  `open-device-settings` and skips it, as it skips any unknown action.
  The DDF feature lets the designer say so on deploy.

## Open questions

- **Deploy and OTA ask for no PIN, and the designer in a van is open on
  the van's WiFi.** Whoever reaches it can read the PIN or deploy a
  project without one. Protecting the designer and deploy is its own
  piece of work.
- **Finding the broker by itself** (#81 part 3) would fill the broker
  entry in advance; not part of this.

## Tests

- **Designer, e2e:** the PIN field (digits, length, empty); the action's
  new name and the mapping of the old id; the deploy warning with and
  without a button; the export as a template without the PIN; the gear
  button in the starter and the templates.
- **Firmware, native:** the PIN check and the lock after three wrong ones;
  the settings' list and fields; «Save» keeping the old details on
  failure; both action ids.
- **HIL, every board:** taps over USB (`hil-tap x y`), with no password
  and no test interface needed: whoever is on USB can flash the device or
  switch the test interface on with a password of their own (`hil-on`)
  anyway (the user, 2026-11-27). Taps go through the PIN pad like a
  finger:
  - from an erased chip to WiFi and broker through the settings alone,
    with no `Schaltli-…` network in the air;
  - the button opening the settings, the PIN asked and refused three
    times;
  - the hold only in a project without the button;
  - WiFi switched off at the router: the settings shown, the project back
    when it returns;
  - with no project: the main page with «Schaltli is running», WiFi and
    MQTT green, red when the broker is stopped and green again when it
    runs;
  - the test pattern: injected touches drawn as circles where they lie
    (the 4.3B with several fingers at once), a long press back to the
    main page, the colour frame on all four edges.
  - `hil/internal-heap.js` adapted: it relies today on the built-in
    project when the large one does not load and after an erase.
    `hil/factory-flash/run.js` checks for the `<device-id>-setup` AP and
    checks for the main page instead.
- **Conformance:** the settings drawn the same way on the boards that
  share a renderer.

## Handbook

- `handbuch/geraete/einrichten.md` rewritten: first setup on the device,
  the status screen, the settings and their entries, the test pattern,
  the PIN, the hold where there is no button. No AP.
- The device pages that describe the built-in test screen or «kein
  Projekt installiert» (`waveshare-4-3b.md`, `waveshare-4.md`,
  `waveshare-7.md`, `papers3.md`) point to the status screen instead.
- The device pages (knob, PaperS3, 4", 4.3B): the hold, the settings on
  the round screen and on e-paper.
- The designer's pages: «Settings PIN» in the project properties, the
  action «Open device settings», the deploy warning.
- Device labels as `<span class="ui fw">`, designer labels as
  `<span class="ui">`.
