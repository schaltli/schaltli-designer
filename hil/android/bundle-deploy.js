// A bundle onto the phone the way the designer deploys one: served over the
// phone's WiFi, announced on schaltli/<id>/deploy, the phone's
// deploy-status read back. Shared by app-guards.js and settings-open.js.

const http = require("http")
const crypto = require("crypto")
const phoneApi = require("./phone")

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The phone on this broker: an online android-* hello.
async function findPhone(client) {
  const hellos = new Map()
  const online = new Set()
  client.on("message", (topic, payload) => {
    const m = /^schaltli\/(android-[^/]+)\/(hello|status)$/.exec(topic)
    if (!m || payload.length === 0) return
    if (m[2] === "hello") hellos.set(m[1], JSON.parse(payload.toString()))
    else if (payload.toString() === "online") online.add(m[1])
    else online.delete(m[1])
  })
  client.subscribe(["schaltli/+/hello", "schaltli/+/status"])
  await sleep(2500)
  const id = [...online].find((i) => hellos.has(i))
  return id ? { instanceId: id, hello: hellos.get(id) } : null
}

// A zip served to the phone over its WiFi, as from a designer (since 2026-10-14).
async function serve(brokerUrl, bytes) {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": bytes.length })
    res.end(bytes)
  })
  await new Promise((r) => server.listen(0, "0.0.0.0", r))
  const port = server.address().port
  const host = await phoneApi.addressTowardPhone(brokerUrl)
  return {
    url: `http://${host}:${port}/bundle.zip`,
    close: async () => server.close(),
  }
}

// Sends a deploy and returns the last state the phone reports for it.
async function deploy(client, brokerUrl, instanceId, bytes) {
  const served = await serve(brokerUrl, bytes)
  const deployId = crypto.randomUUID()
  const statusTopic = `schaltli/${instanceId}/deploy-status`
  try {
    return await new Promise((resolve) => {
      let last = { state: "nothing" }
      const timer = setTimeout(() => done(), 60000)
      function onMessage(topic, payload) {
        if (topic !== statusTopic) return
        const status = JSON.parse(payload.toString())
        if (status.deployId !== deployId) return
        last = status
        if (["applied", "error", "busy", "up_to_date"].includes(status.state)) done()
      }
      function done() {
        clearTimeout(timer)
        client.removeListener("message", onMessage)
        resolve(last)
      }
      client.on("message", onMessage)
      client.subscribe(statusTopic, () => {
        const crc32 = require("zlib").crc32 ? require("zlib").crc32(bytes) : undefined
        client.publish(`schaltli/${instanceId}/deploy`, JSON.stringify({ deployId, url: served.url, crc32 }), { retain: true, qos: 1 })
      })
    })
  } finally {
    client.publish(`schaltli/${instanceId}/deploy`, "", { retain: true, qos: 1 })
    await served.close()
  }
}

module.exports = { findPhone, deploy }
