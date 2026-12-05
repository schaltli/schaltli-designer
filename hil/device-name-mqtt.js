// The broker's half of the device name and the device commands
// (docs/2026-12-02-device-name-and-commands.md, contract §4 «Device name and
// device commands»), shared by hil/device-name.js, hil/device-commands.js
// and hil/android/device-name.js: name/set and its answer, a device's hello,
// a fake other device, the retained display state.
const mqtt = require("mqtt")

const TOPIC_PREFIX = "schaltli"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const brokerUrl = () => process.env.HIL_MQTT_URL || "mqtt://localhost:1883"

// The default name, as lib/device-name.ts has it (and the firmware, the app).
function defaultName(clientId) {
  const lower = clientId.toLowerCase()
  if (/^android-[a-z0-9-]*[a-z0-9]$/.test(lower) && lower.length <= 31) return lower
  const tail = lower.includes("-") ? lower.slice(lower.lastIndexOf("-") + 1) : lower
  const usable = [...tail].filter((c) => /[a-z0-9]/.test(c)).join("").slice(-12)
  return usable ? `schaltli-${usable}` : "schaltli"
}

async function connect() {
  const client = await mqtt.connectAsync(brokerUrl(), {
    clientId: `hil-device-name-${process.pid}-${Math.random().toString(16).slice(2, 8)}`,
    username: process.env.HIL_MQTT_USERNAME || undefined,
    password: process.env.HIL_MQTT_PASSWORD || undefined,
    connectTimeout: 5000,
  })
  // The last payload per topic, retained or live, for the waits below.
  const last = new Map()
  client.on("message", (topic, payload) => last.set(topic, payload.toString()))
  await client.subscribeAsync([`${TOPIC_PREFIX}/+/hello`, `${TOPIC_PREFIX}/+/status`, `${TOPIC_PREFIX}/+/name/result`, `${TOPIC_PREFIX}/state/device/+/display`])
  await sleep(1500)

  // Polls until test(value) holds for the topic's last payload, or ms pass.
  async function until(topic, test, ms) {
    const deadline = Date.now() + ms
    for (;;) {
      const v = last.get(topic)
      if (v !== undefined && test(v)) return v
      if (Date.now() > deadline) return v
      await sleep(200)
    }
  }

  function hello(clientId) {
    try {
      return JSON.parse(last.get(`${TOPIC_PREFIX}/${clientId}/hello`) || "null")
    } catch {
      return null
    }
  }

  // name/set and the device's answer on name/result, or null. Asked up to
  // three times, 10 s each: a rename takes the board's link down for its new
  // hostname, and a name/set sent while it reconnects never reaches it.
  async function nameSet(clientId, name) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const answer = await nameSetOnce(clientId, name)
      if (answer) return answer
      console.log(`  (no answer to name/set "${name}" - asked again)`)
    }
    return null
  }

  async function nameSetOnce(clientId, name) {
    const requestId = `hil-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
    const topic = `${TOPIC_PREFIX}/${clientId}/name/result`
    client.publish(`${TOPIC_PREFIX}/${clientId}/name/set`, JSON.stringify({ requestId, name }), { qos: 1 })
    const answer = await until(topic, (v) => {
      try {
        return JSON.parse(v).requestId === requestId
      } catch {
        return false
      }
    }, 10000)
    try {
      const body = JSON.parse(answer)
      return body.requestId === requestId ? body : null
    } catch {
      return null
    }
  }

  // A fake other device: its hello (with `name`) and status, retained.
  function peer(clientId) {
    return {
      announce(name, online) {
        client.publish(`${TOPIC_PREFIX}/${clientId}/hello`, JSON.stringify({ deviceId: "hil-peer", name }), { retain: true })
        client.publish(`${TOPIC_PREFIX}/${clientId}/status`, online ? "online" : "offline", { retain: true })
      },
      async clear() {
        await client.publishAsync(`${TOPIC_PREFIX}/${clientId}/hello`, "", { retain: true })
        await client.publishAsync(`${TOPIC_PREFIX}/${clientId}/status`, "", { retain: true })
      },
    }
  }

  const stateTopic = (name) => `${TOPIC_PREFIX}/state/device/${name}/display`
  const commandTopic = (name) => `${TOPIC_PREFIX}/cmnd/device/${name}`

  // A command; resolves after the publish left.
  const command = (name, payload, retain = false) => client.publishAsync(commandTopic(name), payload, { retain, qos: 1 })

  // Whether the broker holds a retained message on `topic` that is not empty.
  async function retainedOn(topic) {
    const probe = await mqtt.connectAsync(brokerUrl(), {
      clientId: `hil-retained-${process.pid}-${Math.random().toString(16).slice(2, 6)}`,
      username: process.env.HIL_MQTT_USERNAME || undefined,
      password: process.env.HIL_MQTT_PASSWORD || undefined,
    })
    let found = null
    probe.on("message", (t, payload, packet) => {
      if (t === topic && packet.retain && payload.length > 0) found = payload.toString()
    })
    await probe.subscribeAsync(topic)
    await sleep(1500)
    await probe.endAsync()
    return found
  }

  return { client, last, until, hello, nameSet, peer, stateTopic, commandTopic, command, retainedOn, end: () => client.endAsync() }
}

// A new name is a new hostname, and the board reconnects its WiFi for it
// (WiFiSupervisor::setHostname). A test that renames ends by waiting until
// the board answers again, or the next one meets a reset connection
// (ECONNRESET in the 4"'s panel bandwidth right after these, 2026-12-05).
async function backOnTheNetwork(host, timeoutMs = 30000) {
  await sleep(3000)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      await fetch(`http://${host}/api/debug`, { signal: AbortSignal.timeout(3000) })
      return true
    } catch {
      await sleep(1000)
    }
  }
  return false
}

module.exports = { TOPIC_PREFIX, defaultName, connect, sleep, backOnTheNetwork }
