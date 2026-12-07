import { test, expect } from "@playwright/test"
import fs from "fs"
import path from "path"
import http from "http"
import { execFile } from "child_process"

// deploy/node-red-install-flow.json: the way to install Schaltli on a Pekaway
// without SSH - imported into Node-RED, one click starts the install script.
// It needs Node-RED, sudo and systemd, so here it is read rather than run.

const root = path.join(__dirname, "..")
const flow: any[] = JSON.parse(fs.readFileSync(path.join(root, "deploy", "node-red-install-flow.json"), "utf8"))
const handbook = fs.readFileSync(path.join(root, "handbuch", "installieren", "pekaway.md"), "utf8")
const exec = flow.find((n) => n.type === "exec")
const started = flow.find((n) => n.type === "function")

test("it imports as one tab of its own, every wire leading to a node in it", () => {
  // Its own tab, so the import leaves Pekaway's tabs alone.
  const tabs = flow.filter((n) => n.type === "tab")
  expect(tabs).toHaveLength(1)
  const ids = flow.map((n) => n.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const n of flow.filter((n) => n.type !== "tab")) {
    expect(n.z, n.id).toBe(tabs[0].id)
    for (const out of n.wires || []) for (const to of out) expect(ids, `${n.id} -> ${to}`).toContain(to)
  }
  const button = flow.find((n) => n.type === "inject" && n.wires[0].includes(exec.id))
  expect(button.name).toBe("Install Schaltli")
  expect(button.once, "it must never install on its own, on import or restart").toBe(false)
  expect(button.repeat).toBe("")
  expect(button.wires[0]).toEqual([exec.id])
})

test("it downloads the script the SSH way runs, and starts it outside Node-RED", () => {
  // The same script as the command the handbook gives for SSH.
  const url = handbook.match(/curl -fsSL (\S+pekaway-install\.sh) \| bash/)![1]
  expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/schaltli\/schaltli-designer\/main\/deploy\/pekaway-install\.sh$/)
  const cmd: string = exec.command
  expect(cmd).toContain(`curl -fsSL ${url} -o /home/pi/.schaltli/pekaway-install.sh`)
  // Downloaded first, in the exec node, so no internet shows in Node-RED -
  // piped into a detached bash, a failed curl would just end without a word.
  expect(cmd).not.toContain("| bash")
  // The script installs the VanPi bridge into Node-RED, and a deploy stops
  // the exec node and its child processes: started by systemd, the install
  // is no child of Node-RED's. --collect, so a failed run does not block the
  // next click; a fixed unit name, so a second click does not start a second.
  expect(cmd).toMatch(/&& sudo -n systemd-run --quiet --collect --unit schaltli-install --uid pi bash \/home\/pi\/\.schaltli\/pekaway-install\.sh$/)
  expect(exec.useSpawn).toBe("false")
  expect(exec.addpay, "the button's payload must not end up in the command").toBe("")
  expect(exec.wires[2]).toEqual([started.id])
})

test("what the click did shows under the node, for each way it ends", () => {
  // The exec node's return-code output: {code: 0}, or {code, message} where
  // message is "Command failed: <command>" and then stderr.
  const status: string[] = []
  const call = (payload: object, socketid?: string) =>
    new Function("msg", "node", started.func)({ payload, socketid }, { status: (s: { text: string }) => status.push(s.text) })
  const run = (payload: object) => call(payload)[0].payload
  const failed = (stderr: string) => ({ code: 1, message: `Command failed: ${exec.command}\n${stderr}` })

  // Its second output sends the browser that confirmed the dialog, and only
  // that one, to the install's progress page: when the install started or
  // already runs, and only when a browser asked (none from the editor).
  expect(started.outputs).toBe(2)
  const buttons = flow.find((n) => n.type === "ui_template")
  expect(started.wires[1]).toEqual([buttons.id])
  expect(call({ code: 0 }, "socket-1")[1]).toEqual({ topic: "follow the install", socketid: "socket-1" })
  expect(call(failed("Failed to start transient service unit: Unit schaltli-install.service already exists."), "socket-1")[1]).toEqual({ topic: "follow the install", socketid: "socket-1" })
  expect(call({ code: 0 })[1]).toBeNull()
  expect(call(failed("sudo: a password is required"), "socket-1")[1]).toBeNull()
  status.length = 0

  expect(run({ code: 0 })).toContain("Open the designer")
  expect(status.pop()).toMatch(/^Started/)
  run(failed("Failed to start transient service unit: Unit schaltli-install.service already exists."))
  expect(status.pop()).toMatch(/^Already running/)
  // The command itself names curl, so only stderr may decide this one.
  run(failed("curl: (6) Could not resolve host: raw.githubusercontent.com"))
  expect(status.pop()).toMatch(/^No download/)
  expect(run(failed("sudo: a password is required"))).toContain("sudo: a password is required")
  expect(status.pop()).toMatch(/^Not started/)
})

test("the handbook shows the flow itself, to copy, and the labels it names are the flow's", () => {
  expect(handbook).toContain("<<< ../../deploy/node-red-install-flow.json")
  expect(fs.existsSync(path.join(root, "handbuch", "installieren", "../../deploy/node-red-install-flow.json"))).toBe(true)
  for (const label of ["Install Schaltli", "Started?"]) expect(flow.map((n) => n.name)).toContain(label)
  for (const label of ["Install Schaltli", "Update Schaltli", "Open the designer", "Open updates"]) {
    expect(handbook).toContain(`«${label}»`)
    expect(flow.find((n) => n.type === "ui_template").format).toContain(`>${label}</md-button>`)
  }
  for (const [quoted, prefix] of [["«Started»", "Started"], ["«No download»", "No download"], ["«Not started»", "Not started"]]) {
    expect(handbook).toContain(quoted)
    expect(started.func).toContain(`text: "${prefix}`)
  }
})

test("the dashboard's Schaltli tab asks before it installs, shows how it went, and opens the designer", () => {
  const byId = (id: string) => flow.find((n) => n.id === id)
  const uiTab = flow.find((n) => n.type === "ui_tab")
  expect(uiTab.name).toBe("Schaltli")
  expect(uiTab.hidden).toBe(false)
  // The Schaltli logo is a switch with its knob on the right; the dashboard
  // takes icon fonts, or an image only from an absolute http(s) address,
  // which a van offline or reached under another address would not load.
  expect(uiTab.icon).toBe("fa-toggle-on")
  const group = flow.find((n) => n.type === "ui_group")
  expect(group.tab).toBe(uiTab.id)
  // The dashboard's config nodes belong to the tab, so a hand import and the
  // install script put them in the same place.
  expect(uiTab.z).toBe(flow.find((n) => n.type === "tab").id)
  expect(group.z).toBe(uiTab.z)

  // The buttons are one template's, so it can show only what fits.
  expect(flow.find((n) => n.type === "ui_button")).toBeUndefined()
  const buttons = flow.find((n) => n.type === "ui_template")
  expect(buttons.group).toBe(group.id)
  // A tap only asks: the install stops the designer and restarts Mosquitto.
  const dialog = byId(buttons.wires[0][0])
  expect(buttons.wires).toEqual([[dialog.id]])
  expect(dialog.type).toBe("ui_toast")
  expect(dialog.position).toBe("dialog")
  // Only the browser that tapped is asked.
  expect(dialog.sendall).toBe(false)
  const gate = byId(dialog.wires[0][0])
  expect(gate.type).toBe("switch")
  expect(gate.rules).toEqual([{ t: "eq", v: dialog.ok, vt: "str" }])
  expect(gate.wires).toEqual([[exec.id]])
  // What it was sent is not passed on into the dialog.
  expect(buttons.fwdInMessages).toBe(false)

  const status = flow.find((n) => n.type === "ui_text" && n.label === "")
  expect(status.group).toBe(group.id)
  expect(started.wires[0]).toContain(status.id)

  // The address the dashboard was opened at, whichever way that was, and the
  // update page beside the designer (docs/2026-12-05-update-page.md).
  expect(buttons.format).toContain('"http://" + window.location.hostname + ":3000/" + path')
  expect(buttons.format).toContain("openDesigner('updates')")
})

test("the dashboard shows only the buttons that fit: install, then open and update", () => {
  const buttons = flow.find((n) => n.type === "ui_template")
  // It hears what "Which version" says, and a reloaded dashboard is told again.
  const which = flow.find((n) => n.type === "exec" && n.name === "Which version")
  expect(which.wires[0]).toContain(buttons.id)
  expect(buttons.resendOnRefresh).toBe(true)

  // The template's script, run against a stand-in for its scope.
  const script = buttons.format.match(/<script>([\s\S]*)<\/script>/)[1]
  const scope: any = { sent: [] as any[] }
  scope.send = (m: any) => scope.sent.push(m)
  new Function("scope", "window", script)(scope, { location: { hostname: "pekaway" } })
  const shown = (payload?: string) => {
    scope.msg = payload === undefined ? undefined : { payload }
    const state = scope.state()
    // Which buttons Angular would show: each carries its ng-if on the state.
    return [...buttons.format.matchAll(/<md-button ng-if="([^"]+)"[^>]*>([^<]+)<\/md-button>/g)]
      .filter(([, cond]) => new Function("state", `return ${cond}`)(() => state))
      .map(([, , label]) => label)
  }
  expect(shown()).toEqual([])
  // As the exec node passes it on: with the line break at its end. Compared
  // as it came, "Installing...\n" was a version and «Update Schaltli» stood
  // there during the install (2026-12-07).
  expect(shown("not installed\n")).toEqual(["Install Schaltli"])
  // During the install: follow it, but nothing to start a second time.
  expect(shown("Installing...\n")).toEqual(["Open the designer", "Open updates"])
  expect(shown("fw-2026.12.03.1\n")).toEqual(["Open the designer", "Open updates", "Update Schaltli"])
  expect(shown("Installing...")).toEqual(["Open the designer", "Open updates"])

  // One button a row, as wide as the group, the same gap between each: all
  // four in the one flex column, and a template tall enough for them (with
  // no size the dashboard gave it one row and a scroll bar).
  expect(buttons.format).toMatch(/\.schaltli-buttons \{[^}]*flex-direction: column;[^}]*gap: 8px/)
  expect(buttons.format).toMatch(/\.schaltli-buttons \.md-button \{[^}]*width: 100%/)
  const block = buttons.format.match(/<div class="schaltli-buttons">([\s\S]*?)<\/div>/)[1]
  expect([...block.matchAll(/<md-button /g)]).toHaveLength(4)
  expect([buttons.width, buttons.height]).toEqual(["6", "4"])

  // "follow the install" is no version: the buttons stay as they were.
  scope.msg = { payload: "Installing...\n" }
  scope.state()
  scope.msg = { topic: "follow the install", socketid: "socket-1" }
  expect(scope.state()).toBe("installing")

  // Each install button asks in the dialog, with its own title.
  for (const [label, title] of [["Install Schaltli", "Install Schaltli?"], ["Update Schaltli", "Update Schaltli?"]]) {
    const call = buttons.format.match(new RegExp(`ng-click="(install\\([^"]+\\))">${label}<`))[1]
    new Function("install", call)(scope.install)
    expect(scope.sent.pop().topic).toBe(title)
  }
})

test("after «Install» in the dialog, the browser goes to the install's progress page once it answers", async () => {
  const buttons = flow.find((n) => n.type === "ui_template")
  const script = buttons.format.match(/<script>([\s\S]*)<\/script>/)[1]
  const watchers: Record<string, (v: any) => void> = {}
  const scope: any = { send() {}, $watch: (what: string, fn: (v: any) => void) => (watchers[what] = fn) }
  const win = { location: { hostname: "pekaway", href: "http://pekaway:1880/ui/" } }
  // Port 3000 closed for the first two asks, then the progress page answers.
  const asked: { url: string; mode: string }[] = []
  const fakeFetch = (url: string, init: { mode: string }) => {
    asked.push({ url, mode: init.mode })
    return asked.length <= 2 ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve({})
  }
  const waits: number[] = []
  const fakeTimeout = (fn: () => void, ms: number) => {
    waits.push(ms)
    queueMicrotask(fn)
  }
  new Function("scope", "window", "fetch", "setTimeout", script)(scope, win, fakeFetch, fakeTimeout)

  // A version is not followed.
  watchers.msg({ payload: "Installing...\n" })
  await new Promise((r) => setTimeout(r, 20))
  expect(asked).toEqual([])

  watchers.msg({ topic: "follow the install", socketid: "socket-1" })
  await new Promise((r) => setTimeout(r, 50))
  expect(asked.map((a) => a.url)).toEqual(["http://pekaway:3000/", "http://pekaway:3000/", "http://pekaway:3000/"])
  // Another port: no-cors, or the browser would refuse to say it answered.
  expect(asked.every((a) => a.mode === "no-cors")).toBe(true)
  expect(waits).toEqual([5000, 1000, 1000])
  // In the same tab: a window opened without a click is blocked.
  expect(win.location.href).toBe("http://pekaway:3000/")
})

test("every install puts the tab into Node-RED, after the VanPi bridge", () => {
  const script = fs.readFileSync(path.join(root, "deploy", "pekaway-install.sh"), "utf8")
  const bridge = script.indexOf("node scripts/install-vanpi-bridge.js")
  const tab = script.indexOf("node scripts/install-schaltli-tab.js ||")
  expect(tab, "the install no longer adds the tab, or a failure there would end it").toBeGreaterThan(bridge)
  expect(bridge).toBeGreaterThan(-1)
})

test.describe("scripts/install-schaltli-tab.js against a Node-RED stand-in", () => {
  // The admin API as far as the script uses it: GET /flows, POST /flow (which
  // gives the tab an id of its own), PUT /flow/:id.
  function nodeRed(start: any[]) {
    const state = { flows: start, calls: [] as string[] }
    const server = http.createServer((req, res) => {
      let body = ""
      req.on("data", (d) => (body += d))
      req.on("end", () => {
        state.calls.push(`${req.method} ${req.url}`)
        const reply = (code: number, data?: unknown) => {
          res.writeHead(code, { "Content-Type": "application/json" })
          res.end(data === undefined ? "" : JSON.stringify(data))
        }
        if (req.method === "GET" && req.url === "/flows") return reply(200, { rev: "1", flows: state.flows })
        const sent = body ? JSON.parse(body) : null
        const put = (id: string) => {
          state.flows = state.flows.filter((n) => n.id !== id && n.z !== id)
          state.flows.push({ id, type: "tab", label: sent.label }, ...[...sent.nodes, ...sent.configs].map((n: any) => ({ ...n, z: id })))
        }
        if (req.method === "POST" && req.url === "/flow") {
          const ids = new Set(state.flows.map((n) => n.id))
          if ([...sent.nodes, ...sent.configs].some((n: any) => ids.has(n.id))) return reply(400, { message: "duplicate id" })
          put("given-by-node-red")
          return reply(200, { id: "given-by-node-red" })
        }
        const m = req.url!.match(/^\/flow\/(.+)$/)
        if (req.method === "PUT" && m) {
          if (!state.flows.some((n) => n.id === m[1] && n.type === "tab")) return reply(404)
          put(m[1])
          return reply(200, { id: m[1] })
        }
        reply(404)
      })
    })
    return new Promise<{ state: typeof state; url: string; close: () => void }>((resolve) =>
      server.listen(0, "127.0.0.1", () => {
        const port = (server.address() as any).port
        resolve({ state, url: `http://127.0.0.1:${port}`, close: () => server.close() })
      }),
    )
  }
  const run = (url: string) =>
    new Promise<string>((resolve, reject) =>
      execFile(process.execPath, [path.join(root, "scripts", "install-schaltli-tab.js"), "--node-red", url], (e, out) => (e ? reject(e) : resolve(out))),
    )
  const pekaway = [{ id: "p1", type: "tab", label: "Pekaway" }, { id: "p2", type: "mqtt in", z: "p1", topic: "pkw/stat/batt" }]

  test("added once, then updated in place - also a tab imported by hand", async () => {
    const red = await nodeRed([...pekaway])
    try {
      expect(await run(red.url)).toContain("added")
      expect(await run(red.url)).toContain("updated")
      expect(red.state.calls.filter((c) => c !== "GET /flows")).toEqual(["POST /flow", "PUT /flow/given-by-node-red"])
      const ours = red.state.flows.filter((n) => n.z === "given-by-node-red")
      expect(ours.map((n) => n.id).sort()).toEqual(flow.filter((n) => n.type !== "tab").map((n) => n.id).sort())
      expect(red.state.flows.filter((n) => n.type === "tab")).toHaveLength(2)
    } finally {
      red.close()
    }
    // Imported by hand: the tab keeps the file's id.
    const tabId = flow.find((n) => n.type === "tab").id
    const imported = await nodeRed([...pekaway, ...flow])
    try {
      expect(await run(imported.url)).toContain("updated")
      expect(imported.state.calls.filter((c) => c !== "GET /flows")).toEqual([`PUT /flow/${tabId}`])
      // Pekaway's own flows untouched.
      expect(imported.state.flows.filter((n) => n.id.startsWith("p"))).toEqual(pekaway)
    } finally {
      imported.close()
    }
  })

  test("a Node-RED without Pekaway, or none at all, is left alone", async () => {
    const red = await nodeRed([{ id: "x", type: "tab", label: "Someone's" }])
    try {
      expect(await run(red.url)).toContain("not a VanPi")
      expect(red.state.calls).toEqual(["GET /flows"])
    } finally {
      red.close()
    }
    expect(await run("http://127.0.0.1:9")).toContain("not a VanPi")
  })
})

test("the tab survives a VanPi OS update: its name says userflow", () => {
  // A VanPi OS update deletes every flow whose name lacks "userflow"
  // (Pekaway forum, 2026-11-19).
  expect(flow.find((n) => n.type === "tab").label).toContain("userflow")
})

test("the dashboard shows the installed version, and that an install runs", () => {
  const shown = flow.find((n) => n.type === "ui_text" && n.label === "Installed")
  expect(shown.group).toBe(flow.find((n) => n.type === "ui_group").id)
  const which = flow.find((n) => n.type === "exec" && n.wires[0].includes(shown.id))
  // The release tag the checkout is on - no start of the designer for it.
  expect(which.command).toContain("git -C /home/pi/schaltli-designer describe --tags")
  // While the unit the button starts is running, that rather than a version.
  expect(which.command).toContain("systemctl is-active --quiet schaltli-install")
  expect(which.addpay).toBe("")
  // Asked when the flow starts, every 30 s, and right after a click.
  const tick = flow.find((n) => n.type === "inject" && n.wires[0].includes(which.id))
  expect(tick.once).toBe(true)
  expect(Number(tick.repeat)).toBeLessThanOrEqual(60)
  expect(started.wires[0]).toContain(which.id)
})

test("the line that an install runs goes once it is over, a failure stays", () => {
  const over = flow.find((n) => n.type === "function" && n.name === "Install over?")
  const status = flow.find((n) => n.type === "ui_text" && n.name === "Status")
  const which = flow.find((n) => n.type === "exec" && n.name === "Which version")
  // Fed by «Which version», feeding the status line.
  expect(which.wires[0]).toContain(over.id)
  expect(over.wires[0]).toEqual([status.id])
  const store: Record<string, unknown> = {}
  const context = { get: (k: string) => store[k], set: (k: string, v: unknown) => (store[k] = v) }
  const run = (payload: string) => new Function("msg", "context", over.func)({ payload }, context)
  // Before any install, a version read says nothing to the line: a failure
  // shown there («The install did not start») stays.
  expect(run("not installed\n")).toBeNull()
  expect(run("fw-2026.12.07.2\n")).toBeNull()
  // While it runs, nothing either; the first version after it empties the line.
  expect(run("Installing...\n")).toBeNull()
  expect(run("Installing...\n")).toBeNull()
  expect(run("fw-2026.12.07.3\n")).toEqual({ payload: "" })
  // And only once.
  expect(run("fw-2026.12.07.3\n")).toBeNull()
})
