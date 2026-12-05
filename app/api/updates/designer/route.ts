import { NextResponse } from "next/server"
import { execFile } from "child_process"
import fs from "fs"
import { refuseInDemo } from "@/lib/demo-mode"
import { designerReleases } from "@/lib/designer-releases"
import { INSTALL_UNIT, installCommand } from "@/lib/install-command"

// The designer installing itself, for the update page
// (docs/2026-12-05-update-page.md, decision 6).
//
// GET  - whether it can here, and whether an install is running.
// POST - starts one: {ref} names a release or pre-release chosen by hand,
//        none means the newest official release. It starts exactly what the
//        dashboard's button starts (lib/install-command.ts) and answers at
//        once; the install then stops this designer and puts its progress
//        page on the same port.
//
// Only where the Pekaway install script set this designer up: its systemd
// unit, systemd-run and sudo without a password. Anywhere else it says why,
// and the page shows the command to run by hand.

export const dynamic = "force-dynamic"

const SERVICE_UNIT = "/etc/systemd/system/schaltli-designer.service"
const BY_HAND = "curl -fsSL https://raw.githubusercontent.com/schaltli/schaltli-designer/main/deploy/pekaway-install.sh | bash"

function run(file: string, args: string[], timeout = 10_000): Promise<boolean> {
  return new Promise((resolve) => execFile(file, args, { timeout }, (error) => resolve(!error)))
}

async function standing(): Promise<{ canInstall: boolean; reason?: string; running: boolean }> {
  if (process.platform !== "linux" || !fs.existsSync(SERVICE_UNIT)) {
    return { canInstall: false, running: false, reason: "This designer was not set up by the Pekaway install script, so it cannot update itself. Update it by hand." }
  }
  const running = await run("systemctl", ["is-active", "--quiet", INSTALL_UNIT])
  if (!(await run("sudo", ["-n", "true"]))) {
    return { canInstall: false, running, reason: "The designer's user has no sudo without a password, which the install needs." }
  }
  return { canInstall: true, running }
}

export async function GET(request: Request) {
  const refused = refuseInDemo(request)
  if (refused) return refused
  return NextResponse.json({ ...(await standing()), byHand: BY_HAND })
}

export async function POST(request: Request) {
  const refused = refuseInDemo(request)
  if (refused) return refused
  const body = (await request.json().catch(() => ({}))) as { ref?: unknown }
  const ref = typeof body.ref === "string" && body.ref !== "" ? body.ref : undefined
  if (body.ref !== undefined && body.ref !== null && ref === undefined) {
    return NextResponse.json({ error: "ref must name a release" }, { status: 400 })
  }
  // Only a release that exists: a chosen version is one of the list the page
  // showed, nothing typed into an address.
  if (ref !== undefined) {
    let releases
    try {
      releases = await designerReleases()
    } catch {
      return NextResponse.json({ error: "can't check the releases - no internet" }, { status: 409 })
    }
    if (!releases.some((r) => r.tag === ref)) return NextResponse.json({ error: `${ref} is not a release of the designer` }, { status: 400 })
  }
  const state = await standing()
  if (!state.canInstall) return NextResponse.json({ error: state.reason, byHand: BY_HAND }, { status: 409 })
  if (state.running) return NextResponse.json({ error: "An install is already running." }, { status: 409 })
  const command = installCommand(ref)
  const started = await run("/bin/sh", ["-c", command], 90_000)
  if (!started) {
    return NextResponse.json({ error: "The install did not start: the script could not be downloaded, or systemd refused it. Is the Pekaway online?" }, { status: 502 })
  }
  return NextResponse.json({ started: true, ref: ref ?? null }, { status: 202 })
}
