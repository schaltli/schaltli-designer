"use client"

// «Rename» for the device selected in the deploy dialog
// (docs/2026-12-02-device-name-and-commands.md, #87): only for a device
// that is online and whose description declares `device-name`. The name is
// checked here first - the rules, and that no other device online carries
// it - then sent on name/set; the device checks again and answers on
// name/result.

import { useEffect, useRef, useState } from "react"
import type { MqttClient } from "mqtt"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TOPIC_PREFIX } from "@/lib/topic-prefix"
import { generateUuid } from "@/lib/utils"
import { loadAnnouncedDdf } from "@/lib/announced-ddf"
import { loadDeviceDescriptionByPath } from "@/lib/device-description"
import {
  DEVICE_NAME_REASONS,
  deviceCommandTopic,
  deviceNameProblem,
  effectiveDeviceName,
  type NamedDevice,
} from "@/lib/device-name"

export const DEVICE_NAME_FEATURE = "device-name"
const RESULT_MS = 10000

export interface RenameDevice extends NamedDevice {
  deviceId: string
  ddfHash?: string
  ddfUrl?: string
}

export function DeviceRename({
  device,
  devices,
  client,
}: {
  device: RenameDevice
  devices: NamedDevice[]
  client: MqttClient | null
}) {
  const [canRename, setCanRename] = useState(false)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const [message, setMessage] = useState<{ text: string; alarm: boolean } | null>(null)
  const [sending, setSending] = useState(false)
  const current = effectiveDeviceName(device.name, device.instanceId)
  const instanceRef = useRef(device.instanceId)
  instanceRef.current = device.instanceId

  // Whether this device's own description declares the feature.
  useEffect(() => {
    setCanRename(false)
    setEditing(false)
    setMessage(null)
    if (!client || !(device.ddfHash || device.ddfUrl)) return
    let cancelled = false
    ;(async () => {
      try {
        await loadAnnouncedDdf(client, { instanceId: device.instanceId, deviceId: device.deviceId, name: device.name, ddfHash: device.ddfHash, url: device.ddfUrl })
        const fields = await loadDeviceDescriptionByPath(`/api/ddf/data/${device.deviceId}.ddf.zip`)
        if (!cancelled) setCanRename((fields.supportedFeatures ?? []).includes(DEVICE_NAME_FEATURE))
      } catch {
        // No description, no rename.
      }
    })()
    return () => {
      cancelled = true
    }
    // device.name left out on purpose: a rename changes it, and must not
    // take the answer it just showed away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, device.instanceId, device.deviceId, device.ddfHash, device.ddfUrl])

  if (!canRename || !device.online) return null

  const problem = deviceNameProblem(value.trim(), device.instanceId, devices)

  const send = async () => {
    if (!client || problem !== "none") return
    const requested = value.trim()
    const requestId = generateUuid()
    const resultTopic = `${TOPIC_PREFIX}/${device.instanceId}/name/result`
    setSending(true)
    setMessage(null)
    const answer = await new Promise<{ ok: boolean; name?: string; error?: string } | null>((resolve) => {
      const onMessage = (topic: string, payload: { toString(): string }) => {
        if (topic !== resultTopic) return
        try {
          const body = JSON.parse(payload.toString())
          if (body.requestId === requestId) done(body)
        } catch {
          // Not an answer.
        }
      }
      const timer = setTimeout(() => done(null), RESULT_MS)
      function done(value: { ok: boolean; name?: string; error?: string } | null) {
        clearTimeout(timer)
        client!.removeListener("message", onMessage)
        client!.unsubscribe(resultTopic)
        resolve(value)
      }
      client.on("message", onMessage)
      client.subscribe(resultTopic, () => {
        client.publish(`${TOPIC_PREFIX}/${device.instanceId}/name/set`, JSON.stringify({ requestId, name: requested }), { qos: 1 })
      })
    })
    if (instanceRef.current !== device.instanceId) return
    setSending(false)
    if (!answer) {
      setMessage({ text: "The device did not answer. Check that it is on and try again.", alarm: true })
    } else if (!answer.ok) {
      setMessage({ text: answer.error || "The device refused the name.", alarm: true })
    } else {
      setEditing(false)
      setMessage({ text: `Renamed to "${answer.name}". Its commands now go to ${deviceCommandTopic(answer.name ?? "")}.`, alarm: false })
    }
  }

  if (!editing) {
    return (
      <div className="space-y-1" data-testid="device-rename">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Name:</span>
          <span className="font-mono truncate" data-testid="device-name">{current}</span>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              setValue(current)
              setMessage(null)
              setEditing(true)
            }}
          >
            Rename
          </Button>
        </div>
        {message && (
          <p className={message.alarm ? "text-sm text-destructive" : "text-sm text-muted-foreground"} data-testid="device-rename-message">
            {message.text}
          </p>
        )}
      </div>
    )
  }

  const changed = value.trim() !== current
  return (
    <div className="space-y-2" data-testid="device-rename">
      <div className="flex items-center gap-2">
        <Input
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setMessage(null)
          }}
          aria-label="Device name"
          className="font-mono"
          disabled={sending}
          onKeyDown={(e) => {
            if (e.key === "Enter") void send()
          }}
        />
        <Button size="sm" disabled={sending || problem !== "none" || !changed} onClick={() => void send()}>
          {sending ? "Renaming..." : "Save"}
        </Button>
        <Button size="sm" variant="ghost" disabled={sending} onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
      {problem !== "none" ? (
        <p className="text-sm text-destructive" data-testid="device-rename-message">
          {DEVICE_NAME_REASONS[problem]}
        </p>
      ) : changed ? (
        <p className="text-sm text-muted-foreground" data-testid="device-rename-note">
          {`Its commands move from ${deviceCommandTopic(current)} to ${deviceCommandTopic(value.trim() || effectiveDeviceName(undefined, device.instanceId))}.`}
        </p>
      ) : null}
      {message && (
        <p className={message.alarm ? "text-sm text-destructive" : "text-sm text-muted-foreground"} data-testid="device-rename-message">
          {message.text}
        </p>
      )}
    </div>
  )
}
