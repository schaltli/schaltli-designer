import type { DeployStatus, DeployStatusState } from "@/lib/firmware-ota-client"

// The running account of an install (#95): every state a device reports on
// deploy-status, in order, with when it began. «Update & Deploy» is two
// installs after each other, and the list keeps both.

export type InstallKind = "deploy" | "firmware"

export interface InstallStep {
  kind: InstallKind
  state: DeployStatusState
  percent?: number
  startedAt: number
  /** When the device last said something about it. */
  heardAt: number
}

// Said by nobody: a download's end is the next step's beginning.
const SILENT: DeployStatusState[] = ["download_complete"]

const ENDS: DeployStatusState[] = ["applied", "deployed", "error", "busy", "up_to_date"]

/** Nothing more comes after this state. «Rebooting» is not one: the board is not back yet (#52). */
export function isInstallEnd(state: DeployStatusState): boolean {
  return ENDS.includes(state)
}

export function addStep(steps: InstallStep[], kind: InstallKind, status: DeployStatus, now: number): InstallStep[] {
  if (SILENT.includes(status.state)) return steps
  const last = steps[steps.length - 1]
  if (last && last.kind === kind && last.state === status.state) {
    return [...steps.slice(0, -1), { ...last, percent: status.percent ?? last.percent, heardAt: now }]
  }
  return [...steps, { kind, state: status.state, percent: status.percent, startedAt: now, heardAt: now }]
}

const TEXT: Record<InstallKind, Partial<Record<DeployStatusState, string>>> = {
  firmware: {
    downloading: "Loading the firmware onto the device",
    verifying: "Checking the firmware",
    applying: "Installing the firmware",
    rebooting: "Restarting with the new firmware",
    deployed: "The device is back with the new firmware",
    up_to_date: "The device already runs this firmware",
    error: "The firmware update failed",
  },
  deploy: {
    downloading: "Loading the project onto the device",
    verifying: "Checking the project",
    applying: "Unpacking the project",
    rebooting: "Restarting with the project",
    applied: "The project is on the device",
    deployed: "The device is back with the project",
    up_to_date: "The device already has this project",
    error: "The deploy failed",
  },
}

export function stepText(step: Pick<InstallStep, "kind" | "state">): string {
  return TEXT[step.kind][step.state] ?? (step.state === "busy" ? "The device is busy with another install" : step.state)
}
