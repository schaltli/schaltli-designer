import type { ProjectListEntry } from "@/components/save-project-dialog"

// GET /api/projects for the project list and the Save / New Project dialogs.
// A failure is never an empty list: during an update the progress page
// answers 503 on the designer's port, and an empty list read as if every
// project were gone (the user, 2026-12-05) - and in a dialog it would hide
// the names already taken, so a save would replace one without asking.
export type ProjectListResult = { projects: ProjectListEntry[] } | { error: string; updating: boolean }

export async function fetchProjectList(): Promise<ProjectListResult> {
  let res: Response
  try {
    res = await fetch("/api/projects")
  } catch {
    return { error: "The projects could not be loaded: the designer does not answer.", updating: false }
  }
  if (res.status === 503) return { error: "Schaltli is being updated. Your projects are back when it is done.", updating: true }
  if (!res.ok) return { error: `The projects could not be loaded (HTTP ${res.status}).`, updating: false }
  try {
    const data = await res.json()
    return { projects: data.projects ?? [] }
  } catch {
    return { error: "The projects could not be loaded: the answer was not a project list.", updating: false }
  }
}
