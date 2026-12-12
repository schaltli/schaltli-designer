"use client"

/**
 * /updates - the designer and every device on one page
 * (docs/2026-12-05-update-page.md).
 *
 * The designer row: what runs, the newest official release on GitHub, one
 * button for that, and «Other version...» for any other release, pre-releases
 * too - chosen by hand only. The device rows: each device as its last hello
 * left it, offline ones greyed, an online one updated to the firmware this
 * designer ships (lib/firmware-ota-client.ts, as the Deploy dialog does).
 * /updates?autoUpdate updates every online device that is behind, one after
 * the other, without asking; it never touches the designer.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useMqttConnection } from "@/hooks/use-mqtt-connection"
import { TOPIC_PREFIX } from "@/lib/topic-prefix"
import { firmwareStanding, isOwnBuild, parseFirmwareBuild } from "@/lib/firmware-build"
import { updateFirmware, type DeployStatus } from "@/lib/firmware-ota-client"
import { cn } from "@/lib/utils"

interface Release {
  tag: string
  prerelease: boolean
}

interface ShippedImage {
  build: string
  url: string
  sha256: string
  size: number
  available: boolean
}

interface Device {
  instanceId: string
  deviceId: string
  name: string
  firmwareBuild?: string
  firmwareVersion?: string
  platform: "firmware" | "android"
  online: boolean
}

type Row =
  | { kind: "offline" }
  | { kind: "own-channel" }
  | { kind: "no-release" }
  | { kind: "not-downloaded"; build: string }
  | { kind: "up-to-date" }
  | { kind: "ahead" }
  | { kind: "update"; release: ShippedImage; own: boolean }

interface Progress {
  state: "confirm" | "updating" | "done" | "failed"
  status?: DeployStatus
  message?: string
}

const ANDROID_RELEASES = "https://github.com/schaltli/schaltli-android/releases/latest"
// How long the retained hellos and statuses get to arrive before autoUpdate
// decides who is behind.
const SETTLE_MS = 3000

const STATE_WORDS: Record<string, string> = {
  queued: "Waiting",
  downloading: "Downloading",
  download_complete: "Downloaded",
  verifying: "Verifying",
  applying: "Installing",
  rebooting: "Restarting",
}

function rowOf(device: Device, shipped: Record<string, ShippedImage>): Row {
  if (!device.online) return { kind: "offline" }
  if (device.platform === "android") return { kind: "own-channel" }
  const release = shipped[device.deviceId]
  const standing = firmwareStanding(device.firmwareBuild, release?.build)
  if (standing === "no-release" || !release) return { kind: "no-release" }
  if (standing === "up-to-date") return { kind: "up-to-date" }
  if (standing === "device-ahead") return { kind: "ahead" }
  if (!release.available) return { kind: "not-downloaded", build: release.build }
  return { kind: "update", release, own: isOwnBuild(device.firmwareBuild) }
}

function olderThan(a: string, b: string): boolean {
  const x = parseFirmwareBuild(a)?.release
  const y = parseFirmwareBuild(b)?.release
  if (!x || !y) return false
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i]
  return false
}

export function UpdatePage() {
  const [build, setBuild] = useState<string | null>(null)
  const [releases, setReleases] = useState<{ releases: Release[]; newest: string | null; error?: string } | null>(null)
  const [self, setSelf] = useState<{ canInstall: boolean; reason?: string; running: boolean; byHand: string } | null>(null)
  const [shipped, setShipped] = useState<Record<string, ShippedImage>>({})
  const [shippedTag, setShippedTag] = useState<string | null>(null)
  const [devices, setDevices] = useState<Map<string, Device>>(new Map())
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [chosen, setChosen] = useState("")
  const [designer, setDesigner] = useState<{ state: "idle" | "confirm" | "starting" | "waiting" | "error"; ref?: string; message?: string }>({ state: "idle" })
  const [auto, setAuto] = useState<{ state: "waiting" | "running" | "done"; summary?: string } | null>(null)
  const { connect, isConnected, error: brokerError, clientRef } = useMqttConnection("schaltli-updates")
  const devicesRef = useRef(devices)
  devicesRef.current = devices

  // What runs, what exists, what ships.
  useEffect(() => {
    fetch("/api/version")
      .then((r) => r.json())
      .then((v) => setBuild(v.designer?.build ?? null))
      .catch(() => setBuild(null))
    fetch("/api/updates/releases")
      .then((r) => r.json())
      .then(setReleases)
      .catch(() => setReleases({ releases: [], newest: null, error: "can't check - no internet" }))
    fetch("/api/updates/designer")
      .then((r) => r.json())
      .then(setSelf)
      .catch(() => setSelf(null))
    fetch("/api/firmware/release")
      .then((r) => (r.ok ? r.json() : { devices: {} }))
      .then((body) => {
        setShipped(body.devices || {})
        setShippedTag(body.release || null)
      })
      .catch(() => setShipped({}))
  }, [])

  // The devices as their retained hello and status left them.
  useEffect(() => {
    connect()
      .then((client) => {
        client.subscribe(`${TOPIC_PREFIX}/+/hello`)
        client.subscribe(`${TOPIC_PREFIX}/+/status`)
        // What a device says while it updates (lib/firmware-ota-client.ts).
        client.subscribe(`${TOPIC_PREFIX}/+/deploy-status`)
        client.on("message", (topic, message) => {
          const [prefix, instanceId, leaf] = topic.split("/")
          if (prefix !== TOPIC_PREFIX || !instanceId) return
          const payload = message.toString()
          if (leaf === "hello") {
            if (!payload) return
            try {
              const hello = JSON.parse(payload)
              if (!hello.deviceId) return
              setDevices((prev) => {
                const next = new Map(prev)
                const before = next.get(instanceId)
                next.set(instanceId, {
                  instanceId,
                  deviceId: hello.deviceId,
                  name: hello.name || hello.deviceId,
                  firmwareBuild: hello.firmwareBuild,
                  firmwareVersion: hello.firmwareVersion,
                  platform: hello.platform === "android" ? "android" : "firmware",
                  online: before?.online ?? false,
                })
                return next
              })
            } catch {
              // Not a hello - its device says it again on its own.
            }
          } else if (leaf === "status") {
            setDevices((prev) => {
              const next = new Map(prev)
              const before = next.get(instanceId)
              if (before) next.set(instanceId, { ...before, online: payload === "online" })
              else next.set(instanceId, { instanceId, deviceId: "", name: instanceId, platform: "firmware", online: payload === "online" })
              return next
            })
          }
        })
      })
      .catch(() => {
        // Shown as brokerError.
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const runUpdate = useCallback(
    async (device: Device, release: ShippedImage, force: boolean): Promise<boolean> => {
      setBusy(device.instanceId)
      setProgress((p) => ({ ...p, [device.instanceId]: { state: "updating" } }))
      const result = await updateFirmware(clientRef.current, device, release, {
        force,
        onStatus: (status) => setProgress((p) => ({ ...p, [device.instanceId]: { state: "updating", status } })),
      })
      setProgress((p) => ({
        ...p,
        [device.instanceId]: result.ok ? { state: "done", message: `Updated to ${release.build}` } : { state: "failed", message: result.error },
      }))
      if (result.ok) {
        setDevices((prev) => {
          const next = new Map(prev)
          const d = next.get(device.instanceId)
          if (d) next.set(device.instanceId, { ...d, firmwareBuild: release.build })
          return next
        })
      }
      setBusy(null)
      return result.ok
    },
    [clientRef],
  )

  // ?autoUpdate: read once, then dropped from the address so a reload does
  // not start it again.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("autoUpdate")) setAuto({ state: "waiting" })
  }, [])
  useEffect(() => {
    if (auto?.state !== "waiting" || !isConnected || Object.keys(shipped).length === 0) return
    const timer = setTimeout(async () => {
      setAuto({ state: "running" })
      const all = Array.from(devicesRef.current.values()).filter((d) => d.deviceId)
      let updated = 0
      let failed = 0
      let skipped = 0
      for (const device of all) {
        const row = rowOf(device, shipped)
        // Skipped: offline, but one this designer has firmware for.
        if (row.kind === "offline" && shipped[device.deviceId] && device.platform !== "android") skipped++
        // A build someone made themselves is not replaced unasked (#83).
        if (row.kind !== "update" || row.own) continue
        if (await runUpdate(device, row.release, false)) updated++
        else failed++
      }
      const url = new URL(window.location.href)
      url.searchParams.delete("autoUpdate")
      window.history.replaceState(null, "", url.pathname + url.search)
      setAuto({
        state: "done",
        summary: `Auto update: ${updated} updated, ${failed} failed, ${skipped} offline skipped.`,
      })
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [auto, isConnected, shipped, runUpdate])

  // The designer: started, then waited for until it is gone, then /updates
  // again - first the install's progress page, then the new designer.
  const startDesigner = async (ref?: string) => {
    setDesigner({ state: "starting", ref })
    const res = await fetch("/api/updates/designer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ref ? { ref } : {}),
    }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    if (!res || res.status !== 202) {
      setDesigner({ state: "error", message: body.error || "The install did not start." })
      return
    }
    setDesigner({ state: "waiting", ref })
    const poll = setInterval(async () => {
      const gone = await fetch("/api/version", { cache: "no-store" })
        .then((r) => r.status === 503 || !r.ok)
        .catch(() => true)
      if (gone) {
        clearInterval(poll)
        window.location.href = "/updates"
      }
    }, 2000)
  }

  const deviceList = Array.from(devices.values())
    .filter((d) => d.deviceId)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  const designerStanding = build && releases?.newest ? firmwareStanding(build, releases.newest) : null
  const chosenRelease = releases?.releases.find((r) => r.tag === chosen)

  return (
    <main className="mx-auto max-w-3xl p-6 text-sm">
      <h1 className="mb-1 text-xl font-semibold">Schaltli updates</h1>
      <p className="mb-6 text-muted-foreground">
        The designer, and every device as it last announced itself. Devices are updated to the firmware this designer ships
        {shippedTag ? ` (${shippedTag})` : ""}.
      </p>

      <section aria-label="Designer" className="mb-6 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="w-28 font-medium">Designer</span>
          <span data-testid="designer-build" className="tabular-nums">{build ?? "..."}</span>
          <span className="flex-1 text-muted-foreground" data-testid="designer-newest">
            {releases === null ? "checking..." : releases.error ? releases.error : releases.newest ? `newest: ${releases.newest}` : "no release yet"}
          </span>
          {designerStanding === "up-to-date" && <span>up to date</span>}
          {designerStanding === "device-ahead" && <span>newer than the newest release</span>}
          {designerStanding === "update-available" && self?.canInstall && designer.state === "idle" && !self.running && (
            <Button size="sm" onClick={() => setDesigner({ state: "confirm", ref: undefined })}>
              Update designer to {releases!.newest}
            </Button>
          )}
        </div>

        {self?.running && designer.state === "idle" && (
          <p className="mt-3" role="status">
            An install is running. <a className="underline" href="/updates">Reload</a> to follow it.
          </p>
        )}
        {self && !self.canInstall && (
          <div className="mt-3 text-muted-foreground">
            <p>{self.reason}</p>
            <code className="mt-1 block break-all rounded bg-muted p-2 text-xs">{self.byHand}</code>
          </div>
        )}

        {self?.canInstall && releases && releases.releases.length > 0 && designer.state === "idle" && !self.running && (
          <details className="mt-3">
            <summary className="cursor-pointer text-muted-foreground">Other version...</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label="Version"
                value={chosen}
                onChange={(e) => setChosen(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2"
              >
                <option value="">Choose a version</option>
                {releases.releases.map((r) => (
                  <option key={r.tag} value={r.tag}>
                    {r.tag}
                    {r.prerelease ? " (pre-release)" : ""}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="outline" disabled={!chosen} onClick={() => setDesigner({ state: "confirm", ref: chosen })}>
                Install this version
              </Button>
            </div>
          </details>
        )}

        {designer.state === "confirm" && (
          <div role="alertdialog" aria-label="Install the designer?" className="mt-3 rounded-md border border-border p-3">
            <p>
              Install {designer.ref ?? releases?.newest}
              {designer.ref && chosenRelease?.prerelease ? " - a pre-release, made for trying out" : ""}
              {designer.ref && build && olderThan(designer.ref, build) ? ` - older than what runs (${build}): a downgrade` : ""}? The designer is not there for
              some minutes while it builds; this page shows how far it is.
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => void startDesigner(designer.ref)}>
                Install
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDesigner({ state: "idle" })}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {designer.state === "starting" && (
          <p className="mt-3 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Starting the install...
          </p>
        )}
        {designer.state === "waiting" && (
          <p className="mt-3 flex items-center gap-2" role="status">
            <Loader2 className="h-4 w-4 animate-spin" /> Updating the designer... this page follows it.
          </p>
        )}
        {designer.state === "error" && (
          <p className="mt-3 text-destructive" role="alert">
            {designer.message}
          </p>
        )}
      </section>

      <section aria-label="Devices" className="rounded-lg border border-border bg-card p-4">
        {auto && (
          <p className="mb-3" role="status" data-testid="auto-update">
            {auto.state === "done" ? auto.summary : "Auto update: updating every online device that is behind..."}
          </p>
        )}
        {brokerError && <p className="mb-3 text-destructive">The broker does not answer: {brokerError}</p>}
        {deviceList.length === 0 ? (
          <p className="text-muted-foreground">{isConnected ? "No device has announced itself yet." : "Connecting to the broker..."}</p>
        ) : (
          <>
          {busy && (
            <p className="mb-3 text-muted-foreground" data-testid="install-hint">
              The display can go dark for a while. That is normal: leave the device switched on and don&apos;t restart it.
            </p>
          )}
          <ul aria-label="Devices" className="divide-y divide-border">
            {deviceList.map((device) => {
              const row = rowOf(device, shipped)
              const p = progress[device.instanceId]
              const runs = device.platform === "android" ? (device.firmwareVersion ? `Android ${device.firmwareVersion}` : "Android") : device.firmwareBuild || device.firmwareVersion || "unknown"
              return (
                <li
                  key={device.instanceId}
                  data-device={device.name}
                  data-instance={device.instanceId}
                  aria-disabled={!device.online}
                  className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 py-2", !device.online && "opacity-50")}
                >
                  <span className="w-28 truncate font-medium">{device.name}</span>
                  <span className="tabular-nums">{runs}</span>
                  <span className="flex-1 text-right">
                    {p?.state === "updating" ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {STATE_WORDS[p.status?.state ?? "downloading"] ?? p.status?.state}
                        {p.status?.percent !== undefined ? ` ${p.status.percent}%` : ""}
                      </span>
                    ) : p?.state === "done" ? (
                      <span>{p.message}</span>
                    ) : p?.state === "failed" ? (
                      <span className="text-destructive">{p.message}</span>
                    ) : row.kind === "offline" ? (
                      <span>offline - last seen with {runs}</span>
                    ) : row.kind === "own-channel" ? (
                      <a className="underline" href={ANDROID_RELEASES} target="_blank" rel="noreferrer">
                        updates through its own channel
                      </a>
                    ) : row.kind === "no-release" ? (
                      <span className="text-muted-foreground">no release for this device</span>
                    ) : row.kind === "not-downloaded" ? (
                      <span className="text-muted-foreground">{row.build} is not downloaded to this designer yet</span>
                    ) : row.kind === "up-to-date" ? (
                      <span>up to date</span>
                    ) : row.kind === "ahead" ? (
                      <span className="text-muted-foreground">newer than this designer&apos;s release</span>
                    ) : p?.state === "confirm" ? (
                      <span className="inline-flex flex-wrap items-center justify-end gap-2" role="alertdialog" aria-label={`Update ${device.name}?`}>
                        <span>
                          Update {device.name} to {row.release.build}?{row.own ? ` It runs its own build; the release replaces it.` : ""} It restarts.
                        </span>
                        <Button size="sm" onClick={() => void runUpdate(device, row.release, row.own)}>
                          Update
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() =>
                            setProgress((q) => {
                              const next = { ...q }
                              delete next[device.instanceId]
                              return next
                            })
                          }>
                          Cancel
                        </Button>
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => setProgress((q) => ({ ...q, [device.instanceId]: { state: "confirm" } }))}
                      >
                        Update to {row.release.build}
                      </Button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          </>
        )}
      </section>
    </main>
  )
}
