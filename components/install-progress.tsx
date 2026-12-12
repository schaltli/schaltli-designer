"use client"

/**
 * What an install on a device is doing, as it does it (#95): the step it is
 * at, how far, and every step so far with the time it took.
 *
 * It has to keep moving. A dialog that stood at one word while a board
 * unpacked its project for a minute was taken for a crash, and the board was
 * restarted in the middle of it - so the clock runs even when the device says
 * nothing, and a long silence is named rather than left to be guessed at.
 * The display itself shows nothing for most of it: a board's panel goes black
 * while its flash is written.
 */

import { useEffect, useRef, useState } from "react"
import { AlertCircle, Check, CheckCircle2, Loader2, WifiOff } from "lucide-react"
import type { DeployStatus, DeployStatusState } from "@/lib/firmware-ota-client"
import { type InstallKind, type InstallStep, isInstallEnd, stepText } from "@/lib/install-steps"

const STATE_LABELS: Record<DeployStatusState, string> = {
  queued: "Offline - will apply automatically when the device reconnects",
  downloading: "Downloading",
  download_complete: "Download complete",
  verifying: "Verifying",
  applying: "Applying",
  rebooting: "Rebooting",
  applied: "Done",
  deployed: "Deploy successful",
  error: "Failed",
  busy: "Device is busy with another deploy",
  up_to_date: "Already up to date",
}

// Silence for this long is worth a word. A board busy with one large file or
// on its way back from a restart can be quiet for a while.
const QUIET_MS = 30_000

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

export function InstallProgress({
  status,
  deviceName,
  kind,
  steps,
  onDevice = true,
}: {
  status: DeployStatus
  deviceName: string
  kind: InstallKind
  steps: InstallStep[]
  /** A board, whose display goes dark and which restarts; not a phone. */
  onDevice?: boolean
}) {
  const ended = isInstallEnd(status.state)
  const isError = status.state === "error" || status.state === "busy"
  const now = useNow(!ended)
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [steps.length])

  const started = steps[0]?.startedAt ?? now
  const last = steps[steps.length - 1]
  const quietMs = last ? now - last.heardAt : 0
  const label = kind === "firmware" && status.state === "deployed" ? "Installed" : STATE_LABELS[status.state]

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        {isError ? (
          <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
        ) : status.state === "queued" ? (
          <WifiOff className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : ended ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
        ) : (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        )}
        <span className="min-w-0 break-words">
          {deviceName}: {kind === "firmware" ? `Firmware update - ${label}` : label}
        </span>
        <span className="ml-auto font-normal tabular-nums text-muted-foreground" data-testid="install-elapsed">
          {clock((ended && last ? last.heardAt : now) - started)}
        </span>
      </div>

      {!ended && (
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          {status.percent !== undefined ? (
            <div className="h-full bg-primary transition-all" style={{ width: `${status.percent}%` }} />
          ) : (
            <div className="h-full w-full bg-primary/40 animate-pulse" />
          )}
        </div>
      )}

      <ol ref={list} className="max-h-48 overflow-y-auto space-y-1 text-xs" data-testid="install-steps">
        {steps.map((step, i) => {
          const current = i === steps.length - 1 && !ended
          return (
            <li key={i} className={current ? "flex gap-2" : "flex gap-2 text-muted-foreground"}>
              {current ? (
                <Loader2 className="h-3 w-3 mt-0.5 shrink-0 animate-spin" />
              ) : i === steps.length - 1 && isError ? (
                <AlertCircle className="h-3 w-3 mt-0.5 shrink-0 text-destructive" />
              ) : (
                <Check className="h-3 w-3 mt-0.5 shrink-0" />
              )}
              <span className="min-w-0">
                {stepText(step)}
                {step.percent !== undefined && current ? ` ${step.percent}%` : ""}
              </span>
              {!isInstallEnd(step.state) && (
                <span className="ml-auto tabular-nums">{clock((steps[i + 1]?.startedAt ?? now) - step.startedAt)}</span>
              )}
            </li>
          )
        })}
      </ol>

      {!ended && onDevice && (
        <p className="text-xs text-muted-foreground" data-testid="install-hint">
          The display can go dark for a while. That is normal: leave the device switched on and don&apos;t restart it.
        </p>
      )}
      {!ended && quietMs >= QUIET_MS && (
        <p className="text-xs text-amber-600" data-testid="install-quiet">
          Nothing heard from the device for {Math.floor(quietMs / 1000)} s. It may still be working, so give it a few minutes.
        </p>
      )}

      {status.error && <p className="text-sm text-destructive">{status.error}</p>}
    </div>
  )
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now
}
