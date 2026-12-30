"use client"

/**
 * What the display supplies itself, in Project Settings › Topics (device
 * contract §2.18): a switch, off until someone wants it, and the topics the
 * project then has. Off by default and by its full name everywhere, since
 * most projects show another one, from the broker (the user, 2026-12-30;
 * lib/device-battery.ts). There where the device can measure it, or where
 * the project has it from another device.
 */

import { useState } from "react"
import type { Project } from "@/components/project-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { BATTERY_EXPLAINED, batteryNamesTaken, batteryOn, batteryTopicsRead, DISPLAY_BATTERY, suppliesBattery, withBattery, withoutBattery } from "@/lib/device-battery"
import { NOT_SUPPLIED, suppliedBy } from "@/lib/device-topics"

export function DeviceTopicsSection({ project, onProjectUpdate }: { project: Project; onProjectUpdate: (project: Project) => void }) {
  const [asking, setAsking] = useState(false)
  const all = project.topics ?? []
  const own = all.filter((t) => t.device)
  const offered = project.settings.deviceTopics
  const on = batteryOn(all)
  if (own.length === 0 && !suppliesBattery(offered)) return null

  const taken = batteryNamesTaken(all, offered)
  const switchOff = () => {
    setAsking(false)
    onProjectUpdate({ ...project, topics: withoutBattery(all) })
  }
  const toggle = () => {
    if (!on) onProjectUpdate({ ...project, topics: withBattery(all, offered) })
    // Something reads it: asked first, since that then shows nothing.
    else if (batteryTopicsRead(project).length > 0) setAsking(true)
    else switchOff()
  }

  return (
    <section className="mt-6 space-y-3" data-testid="device-topics">
      <div>
        <h3 className="text-lg font-medium">This device</h3>
        <p className="text-sm text-muted-foreground">Supplied by the display itself: nothing is published or subscribed.</p>
      </div>
      <label className="flex items-start gap-3 rounded-lg border bg-card p-4">
        <input type="checkbox" className="mt-1" checked={on} disabled={!on && taken.length > 0} onChange={toggle} aria-label={DISPLAY_BATTERY} />
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{DISPLAY_BATTERY}</span>
          <span className="block text-muted-foreground">
            {BATTERY_EXPLAINED}
          </span>
          {!on && taken.length > 0 ? (
            <span className="block text-amber-700 dark:text-amber-400">
              The project has a topic of its own called {taken.join(" and ")}. Delete it to switch this on.
            </span>
          ) : null}
        </span>
      </label>
      {asking && on ? (
        <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm" role="alert" data-testid="device-topics-off">
          <p>Objects in this project read {batteryTopicsRead(project).join(" and ")}. Switched off, they stay on their screens and show nothing.</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setAsking(false)}>
              Keep it on
            </Button>
            <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={switchOff}>
              Switch off
            </Button>
          </div>
        </div>
      ) : null}
      {own.map((topic) => (
        <div key={topic.topic} className="flex items-center gap-2 rounded-lg border bg-card p-4" data-testid="device-topic">
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-sm">{topic.topic}</p>
            {suppliedBy(offered, topic.topic) ? null : <p className="text-xs text-amber-700 dark:text-amber-400">{NOT_SUPPLIED}</p>}
          </div>
          <Badge variant="outline">{topic.type}</Badge>
        </div>
      ))}
    </section>
  )
}
