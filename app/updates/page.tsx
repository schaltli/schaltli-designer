import type { Metadata } from "next"
import { UpdatePage } from "@/components/update-page"

// /updates - the designer and every device on one page, reachable from
// outside the editor (docs/2026-12-05-update-page.md). /updates?autoUpdate
// updates every online device that is behind.

export const metadata: Metadata = { title: "Schaltli updates" }

export default function Page() {
  return <UpdatePage />
}
