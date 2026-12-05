import { NextResponse } from "next/server"
import { refuseInDemo } from "@/lib/demo-mode"
import { designerReleases, newestOfficial } from "@/lib/designer-releases"

// GET /api/updates/releases - the designer's releases on GitHub and the
// newest official one, for the update page (lib/designer-releases.ts).
// Offline: an error to show, and no releases.

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const refused = refuseInDemo(request)
  if (refused) return refused
  try {
    const releases = await designerReleases()
    return NextResponse.json({ releases, newest: newestOfficial(releases) })
  } catch (error) {
    return NextResponse.json({
      error: `can't check - no internet (${error instanceof Error ? error.message : "no answer"})`,
      releases: [],
      newest: null,
    })
  }
}
