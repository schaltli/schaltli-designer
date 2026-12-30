"use client"

/**
 * Device topics in Project Settings › Topics (device contract
 * §2.18): the values the project reads from the device itself. Chosen where a value is chosen, so there is nothing to add
 * here; one the project's device does not supply is marked.
 */

import type { Project } from "@/components/project-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { NOT_SUPPLIED, suppliedBy } from "@/lib/device-topics"

export function DeviceTopicsSection({ project, onProjectUpdate }: { project: Project; onProjectUpdate: (project: Project) => void }) {
  const all = project.topics ?? []
  const own = all.filter((t) => t.device)
  if (own.length === 0) return null
  return (
    <section className="mt-6 space-y-3" data-testid="device-topics">
      <div>
        <h3 className="text-lg font-medium">Device topics</h3>
        <p className="text-sm text-muted-foreground">Supplied by the device itself: nothing is published or subscribed.</p>
      </div>
      {own.map((topic) => (
        <div key={topic.topic} className="flex items-center gap-2 rounded-lg border bg-card p-4" data-testid="device-topic">
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-sm">{topic.topic}</p>
            {suppliedBy(project.settings.deviceTopics, topic.topic) ? null : (
              <p className="text-xs text-amber-700 dark:text-amber-400">{NOT_SUPPLIED}</p>
            )}
          </div>
          <Badge variant="outline">{topic.type}</Badge>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => onProjectUpdate({ ...project, topics: all.filter((t) => t !== topic) })}
          >
            Delete
          </Button>
        </div>
      ))}
    </section>
  )
}
