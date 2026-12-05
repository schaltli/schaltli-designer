import { parseFirmwareBuild } from "@/lib/firmware-build"
import { RELEASE_REF } from "@/lib/install-command"

// The designer's releases on GitHub, server side, for the update page
// (docs/2026-12-05-update-page.md, decision 2): every official release and
// pre-release, newest first. Kept for 10 minutes - GitHub allows 60
// unauthenticated requests an hour. Offline it throws, and the page offers no
// designer update; the devices work regardless.

const RELEASES_URL = "https://api.github.com/repos/schaltli/schaltli-designer/releases?per_page=50"
const KEEP_MS = 10 * 60_000

export interface DesignerRelease {
  tag: string
  prerelease: boolean
  publishedAt: string | null
}

let kept: { at: number; releases: DesignerRelease[] } | null = null

function newestFirst(a: DesignerRelease, b: DesignerRelease): number {
  const x = parseFirmwareBuild(a.tag)!.release
  const y = parseFirmwareBuild(b.tag)!.release
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return y[i] - x[i]
  return 0
}

export async function designerReleases(): Promise<DesignerRelease[]> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.releases
  const res = await fetch(RELEASES_URL, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "schaltli-designer" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = (await res.json()) as { tag_name: string; prerelease: boolean; draft: boolean; published_at: string | null }[]
  const releases = body
    .filter((r) => !r.draft && RELEASE_REF.test(r.tag_name))
    .map((r) => ({ tag: r.tag_name, prerelease: r.prerelease || r.tag_name.includes("-pre."), publishedAt: r.published_at }))
    .sort(newestFirst)
  kept = { at: Date.now(), releases }
  return releases
}

export function newestOfficial(releases: DesignerRelease[]): string | null {
  return releases.find((r) => !r.prerelease)?.tag ?? null
}
