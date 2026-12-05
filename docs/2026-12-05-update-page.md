# Updates: the designer and every device on one page

Status: approved 2026-12-05, built the same day.

## Where it starts

Updating Schaltli has two halves that live in different places today: the
designer is updated by the install script (since 2026-12-05 also from the
Schaltli tab of the Pekaway dashboard), each device through «Install release»
in its Deploy dialog. Nobody sees in one place what is out of date, and after
a designer update the devices quietly run an older firmware until someone
opens each one's Deploy dialog.

The user's idea (2026-12-05): one page, reachable from outside the designer.
The designer first, with an update button when there is something newer;
below it every device, each with its own update button or «up to date».

## What it looks like

```
Schaltli updates                                   http://<pekaway>:3000/updates

Designer   fw-2026.12.03.1   newest: fw-2026.12.10.1   [Update designer]
                             [Other version... v]  (releases and pre-releases)
──────────────────────────────────────────────────────────────────────────
Küche 4"     fw-2026.12.03.1   up to date
Bett Knob    fw-2026.11.18.1   [Update to fw-2026.12.03.1]
Heck 4.3B    fw-2026.11.18.1   offline - last seen with fw-2026.11.18.1   (greyed)
Tablet       Android 0.9.2     updates through its own channel
```

## Decisions

**1. A page of its own: `/updates`.** Not a dialog inside the editor: simpler,
and reachable directly from outside - a bookmark, the dashboard's Schaltli
tab (which gets a button «Open updates»), a link in the handbook. It needs no
open project and loads nothing of the editor. The dashboard's «Install /
update Schaltli» stays as the way back when the designer does not start.

**2. The page checks for updates when it opens.** What the designer runs
comes from `/api/version` (`designer.build`). What exists comes from the
server asking GitHub for the releases of `schaltli/schaltli-designer`
(`GET /api/updates/releases`, kept for 10 minutes): the newest official one,
and the list of all, pre-releases among them. Offline, or GitHub not
answering: «can't check - no internet», and no designer button; the devices
work regardless, since their firmware ships with the designer.

**3. Devices: what they last said, offline ones greyed.** From the retained
`hello` (`firmwareBuild`, for the app `firmwareVersion`) and the retained
`status` (`online` / `offline` from the last will) - so a device that is off
still shows, greyed, in its last known state, with no button. An online
device's row says one of
- «up to date» - it runs this designer's release for it, or newer;
- «Update to <build>» - this designer carries a newer release for it;
- «no release for this device» - the designer's manifest has no image for it;
- «updates through its own channel» - the Android app (OTA decision 1),
  with a link to its releases page.
The target is always the firmware **this designer ships** - devices follow
the designer, never GitHub directly. Retired devices are not listed.

**4. A device update is the existing «Install release», shared.** The
trigger, the progress on `deploy-status` and the wait for the device's
`hello` with the new build come out of `components/deploy-dialog.tsx` into a
piece both use, so the two cannot drift apart. A click asks once, as today.
One device at a time: the van's WiFi and the Pi serving 2 MB images are the
bottleneck, and a failure stays with one device. Other buttons wait while one
runs; the row shows the device's own progress.

**5. `/updates?autoUpdate`: every online device, unasked.** Opened with this
parameter, the page updates each online device that is not up to date, one
after the other, without asking - opening that address is the request. This
amends OTA decision 7 («only a click installs»): the address is the click.
Offline devices are skipped and stay listed as such; a failure is shown on
its row and the page goes on with the next one. A board on a build someone made
themselves (`isOwnBuild`, #83) is not replaced unasked either - only its
own button does that, after saying so. It never touches the
designer. The parameter is read once: when done, the page drops it from the
address (`history.replaceState`), so a reload does not start it again.

**6. The designer itself: the newest official release with one button; any
other version, pre-releases too, only chosen by hand.** «Update designer»
installs the newest official release, after asking once. «Other version...»
lists every release, pre-releases marked as such; installing one of them
needs it chosen in that list and confirmed - never from a parameter, never
from autoUpdate. A downgrade says so in the confirmation.
`POST /api/updates/designer {ref}` does what the dashboard's button does,
with `--ref` when a version was chosen: download `deploy/pekaway-install.sh`
from `main` to `~/.schaltli/` and start it with
`sudo -n systemd-run --collect --unit schaltli-install`. No logic of its
own, so how old the designer is that starts it does not matter. Refused with
the reason on the row where it cannot work: demo mode; no systemd or no
passwordless sudo (a designer installed without Pekaway shows the command
instead); an install already running (`systemctl is-active
schaltli-install`); a ref that is not one of the releases listed.

**7. Through its own update: the page does not have to update itself.**
After the click the page shows «Updating the designer...» and waits until
`/api/version` fails or answers 503, then reloads `/updates`. The progress
page from the install script takes that address (it is extended to serve its
HTML for `/updates` too, not only `/` and `/?…`), reloads itself, and when
the new designer is back the same address is the new update page - with the
devices now compared against the firmware the new designer brought.

**8. No login, as everywhere.** Anyone on the van's WiFi can open the page,
update devices or install another designer, as with the dashboard's button
and every deploy; the network is the trust boundary (2026-12-04, OTA
without signatures).

## Out of scope

- Updating devices automatically after a designer update (only through
  `?autoUpdate`, deliberately opened).
- Pre-releases for devices: they get what the designer ships.
- The Android app updating itself from here.

## Tests

- e2e (`e2e/update-page.spec.ts`): the page against mocked releases and
  MQTT `hello`/`status` - every row state, offline greyed with its last
  build, no button; a device update through the shared piece; `?autoUpdate`
  updating only the online, outdated ones, one after the other, skipping a
  failure, dropping the parameter; GitHub offline; demo mode refused; the
  designer's update request with and without a chosen ref, and a pre-release
  reachable only through the list; the reload to `/updates`.
- e2e: `POST /api/updates/designer` builds the dashboard flow's command
  (shared constant, checked against `deploy/node-red-install-flow.json`).
- e2e (`pekaway-install.spec.ts`): the progress page serves HTML for
  `/updates`.
- HIL (`test:quick`): a real board updated from the page and back, as
  `hil/firmware-ota.js` does from the Deploy dialog.

## Handbook

`betrieb/updates.md` leads with the page; `geraete/firmware-updates.md`
names it next to the Deploy dialog and explains `?autoUpdate`;
`installieren/pekaway.md` names the dashboard's «Open updates».
