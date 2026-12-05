import type { MqttClient } from "mqtt"
import { TOPIC_PREFIX } from "@/lib/topic-prefix"
import { generateUuid } from "@/lib/utils"

// A board's firmware updated to a release over MQTT, from the browser
// (docs/2026-09-15-firmware-ota.md): the trigger, the progress on
// deploy-status, the end, and the board back announcing the new build. Used
// by the Deploy dialog's «Update & Deploy» and by the update page
// (docs/2026-12-05-update-page.md, decision 4), so the two cannot drift apart.

export type DeployStatusState =
  | "queued"
  | "downloading"
  | "download_complete"
  | "verifying"
  | "applying"
  | "rebooting"
  | "applied"
  | "deployed"
  | "error"
  | "busy"
  | "up_to_date"

export interface DeployStatus {
  deployId: string
  state: DeployStatusState
  percent?: number
  error?: string
}

// How long a device has to answer a trigger before it is taken back (#66).
export const RESPONSE_MS = 30_000
// How long a firmware download and install may take, and the board then to
// come back announcing the new build.
export const FIRMWARE_MS = 10 * 60_000
export const RETURN_MS = 3 * 60_000

export function statusOf(payload: string): DeployStatus | null {
  try {
    return JSON.parse(payload)
  } catch {
    return null
  }
}

// A message the device sends, awaited: resolves with it, or with null after
// `ms`. Registered before the trigger it answers is published, so a quick
// answer is not missed.
export function awaitMessage(
  client: MqttClient | null,
  match: (leaf: string, instanceId: string, payload: string) => boolean,
  ms: number,
): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    if (!client) return resolve(null)
    const onMessage = (topic: string, message: { toString(): string }) => {
      const [prefix, instanceId, leaf] = topic.split("/")
      if (prefix !== TOPIC_PREFIX) return
      const payload = message.toString()
      if (match(leaf, instanceId, payload)) done(payload)
    }
    const timer = setTimeout(() => done(null), ms)
    function done(value: string | null) {
      clearTimeout(timer)
      client!.removeListener("message", onMessage)
      resolve(value)
    }
    client.on("message", onMessage)
  })
}

// Published on the device's `leaf` topic, retained as the device contract has
// it - and taken back if the device has not answered within RESPONSE_MS:
// nothing is left lying on the broker for a device to pick up days later
// (#66). The device clears the trigger itself as it takes it.
export async function publishTrigger(
  client: MqttClient | null,
  instanceId: string,
  leaf: "deploy" | "firmware",
  id: string,
  body: object,
): Promise<boolean> {
  const answered = awaitMessage(
    client,
    (l, i, payload) => l === "deploy-status" && i === instanceId && statusOf(payload)?.deployId === id,
    RESPONSE_MS,
  )
  client?.publish(`${TOPIC_PREFIX}/${instanceId}/${leaf}`, JSON.stringify(body), { retain: true, qos: 1 })
  if (await answered) return true
  client?.publish(`${TOPIC_PREFIX}/${instanceId}/${leaf}`, "", { retain: true, qos: 1 })
  return false
}

export interface ReleaseForDevice {
  url: string
  sha256: string
  size: number
  build: string
}

export type FirmwareUpdateResult =
  // Back with the release, or it said it already runs it.
  | { ok: true; updateId: string; state: "rebooting" | "up_to_date" }
  | { ok: false; updateId: string; error: string; answered: boolean }

// The whole update of one board to `release`: resolves once it is back with
// the new build (or says it is up to date), or with why not. `onStatus`
// gets every deploy-status of this update as it comes, for a progress view.
export async function updateFirmware(
  client: MqttClient | null,
  device: { instanceId: string; deviceId: string },
  release: ReleaseForDevice,
  opts: { force?: boolean; onStatus?: (status: DeployStatus) => void; updateId?: string } = {},
): Promise<FirmwareUpdateResult> {
  const updateId = opts.updateId ?? generateUuid()
  const { instanceId } = device
  const onStatus = opts.onStatus ?? (() => {})
  onStatus({ deployId: updateId, state: "downloading", percent: 0 })
  const isBack = (payload: string) => {
    try {
      return JSON.parse(payload).firmwareBuild === release.build
    } catch {
      return false
    }
  }
  const progress = (topic: string, message: { toString(): string }) => {
    const [prefix, i, leaf] = topic.split("/")
    if (prefix !== TOPIC_PREFIX || i !== instanceId || leaf !== "deploy-status") return
    const status = statusOf(message.toString())
    if (status?.deployId === updateId) onStatus(status)
  }
  client?.on("message", progress)
  try {
    // The board back with the release ends it too, should «rebooting» be
    // lost as the radio goes down (as a deploy's was in the van, 2026-11-12).
    let backWithRelease = false
    const finished = awaitMessage(
      client,
      (l, i, payload) => {
        if (i !== instanceId) return false
        if (l === "hello") return (backWithRelease = isBack(payload))
        const status = l === "deploy-status" ? statusOf(payload) : null
        return !!status && status.deployId === updateId && ["rebooting", "error", "busy", "up_to_date"].includes(status.state)
      },
      FIRMWARE_MS,
    )
    const back = awaitMessage(client, (l, i, payload) => l === "hello" && i === instanceId && isBack(payload), FIRMWARE_MS + RETURN_MS)
    const answered = await publishTrigger(client, instanceId, "firmware", updateId, {
      updateId,
      url: release.url,
      sha256: release.sha256,
      size: release.size,
      deviceId: device.deviceId,
      build: release.build,
      force: opts.force ?? false,
    })
    if (!answered) {
      return { ok: false, updateId, answered: false, error: "The device did not respond. Nothing was sent; check that it is on and try again." }
    }
    const endPayload = await finished
    const end = backWithRelease ? { deployId: updateId, state: "rebooting" as const } : statusOf(endPayload ?? "")
    if (!end) return { ok: false, updateId, answered: true, error: "The firmware update did not finish." }
    if (end.state === "error" || end.state === "busy") return { ok: false, updateId, answered: true, error: end.error || "The firmware update failed" }
    if (end.state === "up_to_date") return { ok: true, updateId, state: "up_to_date" }
    if (!(await back)) return { ok: false, updateId, answered: true, error: `The device did not come back with ${release.build}.` }
    return { ok: true, updateId, state: "rebooting" }
  } finally {
    client?.removeListener("message", progress)
  }
}
