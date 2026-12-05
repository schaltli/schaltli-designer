#!/usr/bin/env node
// Adds or updates the "Install Schaltli" tab in Node-RED: the flow behind the
// Schaltli tab of the Pekaway dashboard, whose button installs and updates
// Schaltli (deploy/node-red-install-flow.json - the same flow the handbook
// gives to import by hand).
//
// Runs on the VanPi, from deploy/pekaway-install.sh, after the VanPi bridge
// and through the same admin API on 127.0.0.1:1880. Every install puts the
// tab on the state of the version it installs, so an install over SSH gets
// the dashboard button too.
//
// Found by a node id of its own, not by the tab's id: Node-RED gives a tab
// added through POST /flow a new id, and a tab imported by hand has the id
// from the file - either way the nodes inside keep theirs. Found, it is
// replaced in place (PUT /flow/:id); adding it again would be refused for
// duplicate node ids.
//
// Anywhere that is not a VanPi it does nothing and says why, and exits 0.
//
// Run: node scripts/install-schaltli-tab.js [--node-red <url>]

const fs = require("fs")
const path = require("path")

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const NODE_RED = arg("--node-red", "http://127.0.0.1:1880")
const FLOW_FILE = path.join(__dirname, "..", "deploy", "node-red-install-flow.json")
// The exec node: in every version of the flow, whatever else changes.
const MARKER_ID = "5c4a17150a000004"

const log = (message) => console.log(`[schaltli-tab] ${message}`)

async function api(method, route, body) {
  const res = await fetch(`${NODE_RED}${route}`, {
    method,
    headers: { "Content-Type": "application/json", "Node-RED-API-Version": "v2" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  })
  const text = await res.text()
  return { status: res.status, body: text ? (() => { try { return JSON.parse(text) } catch { return text } })() : null }
}

async function main() {
  const file = JSON.parse(fs.readFileSync(FLOW_FILE, "utf8"))
  const tab = file.find((n) => n.type === "tab")
  if (!file.some((n) => n.id === MARKER_ID)) throw new Error(`${FLOW_FILE} has no node ${MARKER_ID}`)

  let flows
  try {
    const res = await api("GET", "/flows")
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
    flows = res.body.flows || res.body
  } catch (e) {
    log(`no Node-RED admin API at ${NODE_RED} (${e.message}) - not a VanPi, nothing to do`)
    return 0
  }
  if (!flows.some((n) => n.type === "mqtt in" && n.topic === "pkw/stat/batt")) {
    log("Node-RED has no Pekaway flows - not a VanPi, nothing to do")
    return 0
  }

  const marker = flows.find((n) => n.id === MARKER_ID)
  const flowId = marker ? marker.z : tab.id
  // The dashboard's config nodes (its ui_tab and ui_group) belong to the tab,
  // in the file too, so they come and go with it.
  const isConfig = (n) => n.type === "ui_tab" || n.type === "ui_group"
  const onTab = file.filter((n) => n.type !== "tab").map((n) => ({ ...n, z: flowId }))
  const nodes = onTab.filter((n) => !isConfig(n))
  const configs = onTab.filter(isConfig)
  const body = { id: flowId, label: tab.label, info: tab.info, disabled: false, nodes, configs }

  const res = marker ? await api("PUT", `/flow/${flowId}`, body) : await api("POST", "/flow", body)
  if (res.status !== 200 && res.status !== 204) {
    log(`ERROR: ${marker ? "updating" : "adding"} the tab failed: HTTP ${res.status} ${JSON.stringify(res.body)}`)
    return 1
  }
  log(marker ? "updated the Install Schaltli tab" : "added the Install Schaltli tab - the Pekaway dashboard has a Schaltli tab now")
  return 0
}

main().then((code) => process.exit(code), (e) => {
  log(`ERROR: ${e.message}`)
  process.exit(1)
})
