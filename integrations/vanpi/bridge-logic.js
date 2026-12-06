// The logic of the Schaltli VanPi bridge (docs/2026-09-15-live-data.md,
// decisions 1-4): turning Pekaway's JSON answers into single retained values
// under schaltli/state, and Schaltli commands under schaltli/cmnd into
// Pekaway's commands.
//
// One function, createBridgeLogic(), with nothing outside it: build-flow.js
// puts its source text into the Node-RED tab's "On Start" code, and the e2e
// spec calls it directly - so what the tests check is, character for
// character, what runs on the van. That is also why it uses no require() and
// no syntax a Node-RED function node would not accept.
//
// It also announces what it publishes in Home Assistant's discovery format
// (docs/2026-09-30-block-discovery.md, "The VanPi bridge"): one config per
// thing, retained, under one device «VanPi», which is what the designer's
// Block menu lists - and what a Home Assistant on the same broker sees.
//
// Formats are Pekaway's MQTT API as answered by VanPi_Ctrl v2.0.10 on
// 2026-09-15 (pkw/tele/batt, level, temp, relay, dimmer, heater, mppt, bms,
// maxxfan). Only that documented API is read, never Pekaway's internal
// variables, so a rename inside their flows does not break the bridge. An
// Autoterm is commanded through Pekaway's HTTP API instead (autotermRequest).

function createBridgeLogic() {
  var PREFIX = "schaltli/state/"

  // Pekaway reports "not known yet" as "wait" or NaN. Nothing is published for
  // those: a value that does not exist is not shown (decision 6), and "wait"
  // on a display would read as a value.
  function present(value) {
    if (value === undefined || value === null) return false
    if (typeof value === "number") return !isNaN(value)
    var s = String(value).trim()
    return s !== "" && s !== "wait" && s !== "NaN" && s !== "nan"
  }

  function onOff(value) {
    return value === true || value === "true" || value === "on" || value === 1 ? "on" : "off"
  }

  // How long the battery lasts, from Pekaway's global "ttgo" (2026-10-11).
  // Not part of Pekaway's MQTT API - the one internal variable this bridge
  // reads, because Pekaway works it out from three sources and publishes it
  // nowhere: a Victron shunt's own time ("2 weeks, 1 day, 3 hours, 5
  // minutes"), Pekaway's from current and capacity ("1 day, 4 hours, 15
  // minutes"), a CAN BMS's ("<label>: <text>"). Whatever the wording, out
  // goes battery/time_to_go in whole minutes, or "none" while there is no
  // time to go: charging, idle, not known, or a CAN BMS telling the time to
  // full.
  function timeToGo(ttgo) {
    if (ttgo === undefined) return []
    var s = String(ttgo === null ? "" : ttgo).trim().toLowerCase()
    var minutes = null
    if (s.indexOf("full") < 0 && s.indexOf("charg") < 0) {
      var units = { w: 10080, week: 10080, weeks: 10080, d: 1440, day: 1440, days: 1440, h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, m: 1, min: 1, mins: 1, minute: 1, minutes: 1 }
      var re = /(\d+(?:[.,]\d+)?)\s*(weeks?|w|days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m)\b/g
      var found = false
      var total = 0
      var part
      while ((part = re.exec(s)) !== null) {
        found = true
        total += parseFloat(part[1].replace(",", ".")) * units[part[2]]
      }
      var clock = /^(?:[^:]*:\s*)?(\d+):(\d\d)$/.exec(s)
      if (found) minutes = Math.round(total)
      else if (clock) minutes = parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10)
    }
    return [{ topic: PREFIX + "battery/time_to_go", value: minutes !== null && minutes > 0 ? String(minutes) : "none" }]
  }

  // Shore power, the booster and solar, from Node-RED globals (2026-11-10,
  // tasks/starter-project-plan.md, decision 3). Not Pekaway's: the bridge's
  // second deliberate exception after "ttgo". The shore and booster globals
  // are the ones CamperUI reads (its docs/flows/vanpi_energy_producers_flow.json)
  // and its users fill from a Shelly, the D+ signal or a Victron, so whoever
  // wired them for CamperUI gets them here too. "solar_power" is Schaltli's
  // own: set, it is the van's solar; unset, Pekaway's MPPT is - never the sum,
  // whoever has both adds them in their own flow. Nothing set, nothing out.
  var PRODUCER_GLOBALS = [
    "shore_connected", "shore_power", "shore_voltage", "shore_current",
    "booster_active", "booster_power", "booster_voltage", "booster_current",
    "solar_power",
  ]

  // A producer's watts, whole, or null for one not given.
  function watts(value) {
    if (!present(value)) return null
    var n = Math.round(Number(value))
    return isNaN(n) ? null : n
  }

  // `vars` holds the globals by name; `last` what was published so far, for
  // Pekaway's MPPT watts.
  function producers(vars, last) {
    vars = vars || {}
    var out = []
    function put(path, value) {
      if (present(value)) out.push({ topic: PREFIX + path, value: String(value) })
    }
    // Connected or active as CamperUI has it: what the flow says, or else on
    // as soon as more than 5 W flow.
    function source(prefix, onKey, topicName) {
      var power = watts(vars[prefix + "_power"])
      var on = vars[prefix + "_" + onKey]
      if (present(on)) put(topicName + "/" + onKey, onOff(on))
      else if (power !== null) put(topicName + "/" + onKey, power > 5 ? "on" : "off")
      if (power !== null) put(topicName + "/power", power)
      put(topicName + "/voltage", vars[prefix + "_voltage"])
      put(topicName + "/current", vars[prefix + "_current"])
    }
    source("shore", "connected", "shore")
    source("booster", "active", "booster")
    var solar = watts(vars.solar_power)
    if (solar === null && last) solar = watts(last[PREFIX + "mppt/pv_watts"])
    if (solar !== null) put("solar/power", solar)
    return out
  }

  // The answers this bridge asks for, in the order it asks.
  var REQUESTS = ["batt", "level", "temp", "relay", "dimmer", "heater", "mppt", "bms", "maxxfan"]

  // How many of each Pekaway knows: 8 relays on the VanPi, 16 with an
  // Out-X-In Pro; 8 dimmers, 15 with a Dimmy Pro; 8 WiFi relays. Pekaway's
  // MQTT API routes pkw/cmnd/relay/1-16 and pkw/cmnd/dimmer/1-15 (its MQTT API
  // tab, checked in the van 2026-11-14; #78). Only what an answer names is
  // published or announced, so a VanPi without them sees nothing new.
  var RELAYS = 16
  var WIFI_RELAYS = 8
  var DIMMERS = 15

  // One Pekaway answer -> [{ topic, value }] under schaltli/state. Unknown or
  // malformed answers give nothing rather than throwing: a bridge that stops
  // on one odd message stops every value. `last` is what was published so
  // far, which the MaxxFan needs (once its BLE flow was heard, Pekaway's own
  // shape is ignored).
  function flatten(kind, payload, last) {
    var data = payload
    if (typeof payload === "string") {
      try {
        data = JSON.parse(payload)
      } catch (e) {
        return []
      }
    }
    if (!data || typeof data !== "object") return []
    var out = []
    function put(path, value) {
      if (present(value)) out.push({ topic: PREFIX + path, value: String(value) })
    }

    if (kind === "batt") {
      put("battery/voltage", data.Voltage)
      put("battery/current", data.AMPS)
      put("battery/soc", data.SoC)
      // Watts, which Pekaway does not report: its volts times its amps,
      // whole, the sign the current's - in while charging, out while
      // discharging (2026-10-11, for the demo's «Energie»: a screen cannot
      // multiply).
      if (present(data.Voltage) && present(data.AMPS)) {
        var watts = Math.round(Number(data.Voltage) * Number(data.AMPS))
        if (!isNaN(watts)) put("battery/power", watts)
      }
    } else if (kind === "level") {
      for (var t = 1; t <= 4; t++) {
        var tank = data["level" + t]
        if (!tank) continue
        put("tank/" + t + "/level", tank.state)
        put("tank/" + t + "/name", tank.name)
      }
    } else if (kind === "temp") {
      for (var s = 1; s <= 4; s++) {
        var sensor = data["temp" + s]
        if (!sensor) continue
        put("temp/" + s + "/value", sensor.state)
        put("temp/" + s + "/name", sensor.name)
      }
    } else if (kind === "relay") {
      for (var r = 1; r <= RELAYS; r++) {
        if ("Relay" + r in data) {
          put("relay/" + r + "/power", onOff(data["Relay" + r]))
          put("relay/" + r + "/name", data["Relay" + r + " Name"])
        }
        if (r <= WIFI_RELAYS && "WifiRelay" + r in data) {
          put("wifirelay/" + r + "/power", onOff(data["WifiRelay" + r]))
          put("wifirelay/" + r + "/name", data["WifiRelay" + r + " Name"])
        }
      }
    } else if (kind === "dimmer") {
      for (var d = 1; d <= DIMMERS; d++) {
        var dimmer = data["dimmer" + d]
        if (!dimmer) continue
        put("dimmer/" + d + "/level", dimmer.state)
        put("dimmer/" + d + "/name", dimmer.name)
        // On or off, which Pekaway does not say: a level above 0 is on. And
        // the level it was at, which "on" goes back to (dimmerLevel).
        if (present(dimmer.state)) {
          var lit = Number(dimmer.state) > 0
          put("dimmer/" + d + "/power", lit ? "on" : "off")
          if (lit) put("dimmer/" + d + "/on_level", dimmer.state)
        }
      }
    } else if (kind === "heater") {
      // An Autoterm reports itself in an object of its own, with its own
      // state, target and timer, and a mode: Pekaway drives it in temperature
      // mode, at a fixed power level, or as a fan alone (VanPi Core OS,
      // "get heater stats" and the Heater Autoterm tab).
      var autoterm = data.autoterm1 && typeof data.autoterm1 === "object" ? data.autoterm1 : null
      var heater = autoterm || data
      if (autoterm) {
        var running = autotermMode(autoterm.mode)
        // Pekaway reports the mode it last asked for, the heater what it
        // does: started to heat while it fanned, it fans on and Pekaway says
        // power mode (seen in the van, 2026-10-28). What it does wins.
        var doing = autotermFamily(autotermState(autoterm.heatstatus, autoterm.heaterror, autoterm.mode).text)
        if (doing === "fan" && running.mode !== "fan_only") running = { mode: "fan_only", preset: null }
        else if (doing === "heat" && running.mode !== "heat") running = { mode: "heat", preset: null }
        put("heater/power", running.mode === "off" ? "off" : "on")
        put("heater/mode", running.mode)
        // The preset stays what it was while the heater is off; before any
        // was seen, temperature.
        if (running.preset) put("heater/preset", running.preset)
        else if (!(last && present(last[PREFIX + "heater/preset"]))) put("heater/preset", "temperature")
        var preset = running.preset || (last && last[PREFIX + "heater/preset"]) || "temperature"
        put("heater/view", heaterView(running.mode, preset))
        // The mode it last ran in, for «on» (heater/view on): what the heater
        // did, not what was asked of it.
        if (running.mode !== "off") put("heater/last_view", heaterView(running.mode, preset))
        // Levels while they are set; 0 is Pekaway's off, not a level.
        if (Number(autoterm.powerlevel) > 0) put("heater/power_level", autoterm.powerlevel)
        if (Number(autoterm.fanspeed) > 0) put("heater/fan_level", autoterm.fanspeed)
        // What it does in plain words, and a fault always - empty when there
        // is none, so a screen clears it (docs/2026-10-05-autoterm-block.md).
        var said = autotermState(autoterm.heatstatus, autoterm.heaterror, autoterm.mode)
        if (said.text) put("heater/state_text", said.text)
        out.push({ topic: PREFIX + "heater/fault", value: said.fault })
        // One line for the block: the fault while there is one, else the state.
        put("heater/status_line", said.fault || said.text)
        // Its own measurements: Pekaway's heatvolt, heatfan and heatglow,
        // the last being the fuel pump's frequency.
        put("heater/voltage", autoterm.heatvolt)
        put("heater/fan_rpm", autoterm.heatfan)
        put("heater/pump_hz", autoterm.heatglow)
        // The three in one line, for a block that has a row to spare for them.
        var diag = []
        if (present(autoterm.heattemp)) diag.push(autoterm.heattemp + " °C")
        if (present(autoterm.heatfan)) diag.push(autoterm.heatfan + " rpm")
        if (present(autoterm.heatglow)) diag.push(autoterm.heatglow + " Hz")
        if (diag.length > 0) put("heater/diag_text", diag.join(" · "))
        // The runtime as set and as left, in minutes; the timer is on while
        // Pekaway counts down.
        if (present(autoterm.runtime_m)) put("heater/runtime", String(Number(autoterm.runtime_m) || 0))
        if (present(autoterm.runtime_remaining_s)) {
          var leftS = Number(autoterm.runtime_remaining_s) || 0
          put("heater/runtime_left", String(Math.ceil(leftS / 60)))
          put("heater/runtime_left_s", String(Math.max(0, Math.round(leftS))))
          put("heater/timer_on", leftS > 0 ? "on" : "off")
        }
      } else if ("heatertoggle" in data) {
        put("heater/power", onOff(data.heatertoggle))
        // The same as Home Assistant's climate names it: heat or off.
        put("heater/mode", onOff(data.heatertoggle) === "on" ? "heat" : "off")
        put("heater/view", heaterView(onOff(data.heatertoggle) === "on" ? "heat" : "off", "temperature"))
      }
      put("heater/target", heater.targettemp_vanpi)
      put("heater/status", heater.heatstatus)
      put("heater/temp", heater.heattemp)
      put("heater/error", heater.heaterror)
      put("heater/name", data.heater_name)
      // The minutes left of a timer, rounded up, where the van's flow says
      // (Pekaway 2.1.0); 2.0.10 does not, and the bridge counts itself
      // (heaterTimer).
      if (present(heater.runtime_remaining_s)) put("heater/timer", String(Math.ceil(Number(heater.runtime_remaining_s) / 60)))
    } else if (kind === "mppt") {
      put("mppt/pv_volts", data.mppt_pv_volts)
      put("mppt/pv_amps", data.mppt_pv_amps)
      put("mppt/pv_watts", data.mppt_pv_watts)
      put("mppt/pv_total", data.mppt_pv_total)
    } else if (kind === "bms") {
      put("bms/voltage", data.BMSvolt)
      put("bms/current", data.BMSamps)
      put("bms/soc", data.BMSsoc)
      put("bms/capacity", data.BMScap)
      for (var c = 1; c <= 16; c++) put("bms/cell/" + c, data["BMScell" + c])
    } else if (kind === "maxxfan") {
      // Two shapes on one topic (docs/2026-09-29-block-options.md, MaxxFan),
      // made into one set of values. A, Pekaway's own, is what Pekaway
      // believes - it sends the fan IR or RJ45 commands and hears nothing
      // back. B, the user's BLE flow in vanpi-custom, is the fan's real
      // state. Once B was heard A is ignored: on the reference van A carries
      // only Pekaway's defaults, every two seconds, and reading both would
      // flip the values between real and made up.
      var fan = data.maxxfan
      if (fan && typeof fan === "object") {
        if (last && last[PREFIX + "maxxfan/source"] === "ble") return []
        if ("fan_power" in fan) {
          var mode = onOff(fan.fan_power) === "off" ? "off" : onOff(fan.fan_auto) === "on" ? "auto" : "manual"
          putMaxxfanMode(put, mode)
        }
        if (present(fan.fan_speed) && !isNaN(Number(fan.fan_speed))) put("maxxfan/speed", String(Number(fan.fan_speed) * 10))
        put("maxxfan/temperature", fan.fan_temp)
        if (present(fan.fan_vent)) put("maxxfan/cover", String(fan.fan_vent).toLowerCase() === "open" ? "open" : "closed")
        if (present(fan.fan_direction)) put("maxxfan/airflow", String(fan.fan_direction).toLowerCase() === "in" ? "in" : "out")
        put("maxxfan/source", "pekaway")
      } else if ("mode" in data || "cover" in data || "airflow" in data) {
        if (present(data.mode)) {
          var m = String(data.mode).toLowerCase()
          if (m === "off" || m === "manual" || m === "auto") putMaxxfanMode(put, m)
        }
        put("maxxfan/speed", data.speed)
        put("maxxfan/temperature", data.temperature)
        if (present(data.cover)) put("maxxfan/cover", String(data.cover).toLowerCase().indexOf("open") === 0 ? "open" : "closed")
        if (present(data.airflow)) put("maxxfan/airflow", String(data.airflow).toLowerCase() === "in" ? "in" : "out")
        put("maxxfan/source", "ble")
      }
    }
    return out
  }

  // --- Discovery -------------------------------------------------------------

  var DISCOVERY = "homeassistant/"
  var NODE = "schaltli-vanpi"
  var DEVICE = { identifiers: [NODE], name: "VanPi", manufacturer: "Pekaway", model: "VanPi" }
  var ORIGIN = { name: "schaltli" }
  var COMMAND = "schaltli/cmnd/"
  // Block descriptions (designer docs/2026-10-04-bridge-blocks.md): what the
  // bridge knows about a device and Home Assistant's schemas cannot say -
  // which parts there are, their words, and which part shows in which mode.
  // Beside the Home Assistant configs, retained, announced and cleared with
  // them. The designer lays the block out; this says only what it is.
  var BLOCKS = "schaltli/blocks/"

  function parse(payload) {
    if (typeof payload !== "string") return payload
    try {
      return JSON.parse(payload)
    } catch (e) {
      return null
    }
  }

  // The van's own name for a thing, else a plain one.
  function nameOr(name, fallback) {
    return present(name) ? String(name) : fallback
  }

  // The things one Pekaway answer reports, as { discovery topic: config }, or
  // null for an answer that cannot be read - which must not clear anything.
  // A thing is there when the answer has its entry at all, whatever its value:
  // a tank whose level is "wait" for a moment has not gone.
  function things(kind, payload) {
    // The theme is the bridge's own: no answer to read.
    var data = kind === "theme" ? {} : parse(payload)
    if (!data || typeof data !== "object") return null
    var out = {}
    function thing(component, object, config) {
      config.unique_id = NODE + "-" + object
      config.device = DEVICE
      config.origin = ORIGIN
      out[DISCOVERY + component + "/" + NODE + "/" + object + "/config"] = config
    }
    // A block description; `covers` names this bridge's things by object.
    function block(id, name, icon, covers, parts) {
      out[BLOCKS + id + "/config"] = {
        version: 1,
        name: name,
        icon: icon,
        device: { identifiers: [NODE], name: DEVICE.name },
        covers: covers.map(function (object) {
          return NODE + "-" + object
        }),
        parts: parts,
      }
    }
    function relay(group, key, r, fallback) {
      thing("switch", group + "_" + r, {
        name: nameOr(data[key + r + " Name"], fallback + " " + r),
        state_topic: PREFIX + group + "/" + r + "/power",
        command_topic: COMMAND + group + "/" + r,
        payload_on: "on",
        payload_off: "off",
      })
    }

    if (kind === "level") {
      for (var t = 1; t <= 4; t++) {
        var tank = data["level" + t]
        if (!tank || typeof tank !== "object") continue
        // A grey or waste water tank by its name gets murky water for its
        // icon, so a screen can tell it from fresh water (the designer's
        // value cards colour by icon, docs/2026-11-11-value-cards.md).
        var tankName = nameOr(tank.name, "Tank " + t)
        thing("sensor", "tank_" + t, {
          name: tankName,
          state_topic: PREFIX + "tank/" + t + "/level",
          unit_of_measurement: "%",
          icon: /abwasser|grau|grey|gray|waste|schwarz|black/i.test(tankName) ? "mdi:water-opacity" : "mdi:water",
        })
      }
    } else if (kind === "temp") {
      // All four, as Pekaway reports them: one without a sensor reads 0
      // under Pekaway's own name for it, like a tank with nothing in it.
      for (var s = 1; s <= 4; s++) {
        var sensor = data["temp" + s]
        if (!sensor || typeof sensor !== "object") continue
        thing("sensor", "temp_" + s, {
          name: nameOr(sensor.name, "Temperatur " + s),
          state_topic: PREFIX + "temp/" + s + "/value",
          unit_of_measurement: "°C",
          device_class: "temperature",
          state_class: "measurement",
        })
      }
    } else if (kind === "batt") {
      if (!("SoC" in data)) return out
      thing("sensor", "battery", {
        name: "Batterie",
        state_topic: PREFIX + "battery/soc",
        unit_of_measurement: "%",
        device_class: "battery",
      })
    } else if (kind === "relay") {
      for (var r = 1; r <= RELAYS; r++) {
        if ("Relay" + r in data) relay("relay", "Relay", r, "Relais")
        if (r <= WIFI_RELAYS && "WifiRelay" + r in data) relay("wifirelay", "WifiRelay", r, "WiFi-Relais")
      }
    } else if (kind === "dimmer") {
      for (var d = 1; d <= DIMMERS; d++) {
        var dimmer = data["dimmer" + d]
        if (!dimmer || typeof dimmer !== "object") continue
        // A number from 0 to 100 %, as the Dimmy itself knows it: 0 is off
        // (docs/2026-11-11-bridge-for-starter.md, decision 1). It was a light
        // with Power and Brightness until 2026-11-11; the user chose the
        // simple model - one slider, as in CamperUI - over Home Assistant's
        // light card, «all lights off» and the way back to the last level.
        // The bridge still keeps on_level for "on" sent by hand.
        thing("number", "dimmer_" + d, {
          name: nameOr(dimmer.name, "Dimmer " + d),
          state_topic: PREFIX + "dimmer/" + d + "/level",
          command_topic: COMMAND + "dimmer/" + d,
          min: 0,
          max: 100,
          step: 1,
          unit_of_measurement: "%",
          mode: "slider",
          icon: "mdi:lightbulb-on-outline",
        })
      }
    } else if (kind === "heater") {
      if (!("heatertoggle" in data)) return out
      var heater = nameOr(data.heater_name, "Heizung")
      // The room it heats is measured by the sensor Pekaway names for it.
      var sensor = intIn(data.tempsensor, 1, 4)
      var hasAutoterm = data.autoterm1 && typeof data.autoterm1 === "object"
      var climate = {
        name: heater,
        modes: hasAutoterm ? ["off", "heat", "fan_only"] : ["off", "heat"],
        mode_state_topic: PREFIX + "heater/mode",
        mode_command_topic: COMMAND + "heater",
        temperature_state_topic: PREFIX + "heater/target",
        temperature_command_topic: COMMAND + "heater/target",
        min_temp: 12,
        max_temp: hasAutoterm ? AUTOTERM_MAX_TARGET : 35,
        temp_step: 1,
        temperature_unit: "C",
      }
      if (sensor) climate.current_temperature_topic = PREFIX + "temp/" + sensor + "/value"
      if (hasAutoterm) {
        // How it heats: to the target temperature, or at a fixed power level.
        climate.preset_modes = ["temperature", "power"]
        climate.preset_mode_state_topic = PREFIX + "heater/preset"
        climate.preset_mode_command_topic = COMMAND + "heater/preset"
      }
      thing("climate", "heater", climate)
      thing("number", "heater_timer", {
        name: heater + " Timer",
        state_topic: PREFIX + "heater/timer",
        command_topic: COMMAND + "heater/timer",
        min: 0,
        max: 600,
        step: 1,
        unit_of_measurement: "min",
        icon: "mdi:timer-outline",
      })
      if (hasAutoterm) {
        thing("number", "heater_power_level", {
          name: heater + " Leistung",
          state_topic: PREFIX + "heater/power_level",
          command_topic: COMMAND + "heater/power_level",
          min: 1,
          max: 10,
          step: 1,
        })
        thing("number", "heater_fan_level", {
          name: heater + " Lüftung",
          state_topic: PREFIX + "heater/fan_level",
          command_topic: COMMAND + "heater/fan_level",
          min: 1,
          max: 10,
          step: 1,
          icon: "mdi:fan",
        })
      }
      // The heater as one block: its mode, and then what matters in it -
      // heating to a target or at a power, or the fan alone (heater/view).
      var view = PREFIX + "heater/view"
      var room = sensor ? PREFIX + "temp/" + sensor + "/value" : null
      var parts = hasAutoterm ? autotermParts(view, room) : [
        {
          name: "Betrieb",
          kind: "choice",
          state_topic: PREFIX + "heater/mode",
          command_topic: COMMAND + "heater",
          options: [{ value: "off", label: "Aus" }, { value: "heat", label: "Heizen" }],
        },
        {
          name: "Zieltemperatur",
          kind: "level",
          state_topic: PREFIX + "heater/target",
          command_topic: COMMAND + "heater/target",
          min: 12,
          max: 35,
          step: 1,
          unit_of_measurement: "°C",
          shown_when: { topic: view, values: ["target"] },
          look: "dial",
          size: "l",
        },
      ]
      if (!hasAutoterm && room) parts.push({ name: "Raumtemperatur", kind: "value", state_topic: room, unit_of_measurement: "°C" })
      // The timer stays an entity of its own.
      block("heater", heater, "mdi:radiator", hasAutoterm ? ["heater", "heater_power_level", "heater_fan_level"] : ["heater"], parts)
    } else if (kind === "maxxfan") {
      var shapeA = data.maxxfan && typeof data.maxxfan === "object"
      if (!shapeA && !("mode" in data || "cover" in data || "airflow" in data)) return null
      // A climate, not a fan (decided 2026-10-01): off, by hand, or to a
      // temperature, with its speed in its ten steps - what Home Assistant's
      // climate has as modes, target temperature and fan modes. Its fan
      // knows no target temperature, and a percentage the MaxxFan cannot take.
      thing("climate", "maxxfan", {
        name: "MaxxFan",
        modes: ["off", "fan_only", "auto"],
        mode_state_topic: PREFIX + "maxxfan/hvac_mode",
        mode_command_topic: COMMAND + "maxxfan/mode",
        temperature_state_topic: PREFIX + "maxxfan/temperature",
        temperature_command_topic: COMMAND + "maxxfan/temperature",
        min_temp: 0,
        max_temp: 37,
        temp_step: 1,
        temperature_unit: "C",
        fan_modes: MAXXFAN_SPEEDS,
        fan_mode_state_topic: PREFIX + "maxxfan/speed",
        fan_mode_command_topic: COMMAND + "maxxfan/speed",
        icon: "mdi:fan",
      })
      // A climate has no cover, and its swing is not in and out: each a
      // switch of its own, with the fan's words.
      thing("switch", "maxxfan_cover", {
        name: "MaxxFan Deckel",
        state_topic: PREFIX + "maxxfan/cover",
        command_topic: COMMAND + "maxxfan/cover",
        payload_on: "open",
        payload_off: "closed",
      })
      thing("switch", "maxxfan_airflow", {
        name: "MaxxFan Luftrichtung",
        state_topic: PREFIX + "maxxfan/airflow",
        command_topic: COMMAND + "maxxfan/airflow",
        payload_on: "out",
        payload_off: "in",
      })
      // The whole fan as one block: its mode and its cover, then in auto the
      // temperature it holds, by hand its speed in its ten steps, and in
      // either the airflow - off, none of these (asked 2026-10-04).
      var hvacMode = PREFIX + "maxxfan/hvac_mode"
      // As the user drew it in the van on 2026-11-16: «Lüfter» and beside it
      // the cover, «Zu» and «Offen», guarded - a lid opened by a touch by
      // mistake lets the rain in; while the fan is on, by hand or auto, in a
      // card of its own; and one card for the mode it is in - its speed or
      // its temperature, the airflow small below. No names where the words
      // on the buttons say it. Until then two switches, and a card for each
      // part (docs/2026-11-11-bridge-for-starter.md, decision 4).
      block("maxxfan", "MaxxFan", "mdi:fan", ["maxxfan", "maxxfan_cover", "maxxfan_airflow"], [
        {
          name: "Lüfter",
          kind: "switch",
          state_topic: PREFIX + "maxxfan/power",
          command_topic: COMMAND + "maxxfan/power",
          payload_on: { value: "on", label: "An", icon: "mdi:fan" },
          payload_off: { value: "off", label: "Aus" },
          column: 1,
          row: "switches",
        },
        {
          name: "Deckel",
          kind: "choice",
          state_topic: PREFIX + "maxxfan/cover",
          command_topic: COMMAND + "maxxfan/cover",
          options: [
            { value: "closed", label: "Zu" },
            { value: "open", label: "Offen" },
          ],
          title: false,
          guard: true,
          size: "xs",
          column: 2,
          row: "switches",
        },
        {
          name: "Betrieb",
          kind: "choice",
          state_topic: hvacMode,
          command_topic: COMMAND + "maxxfan/mode",
          options: [
            { value: "fan_only", label: "Hand" },
            { value: "auto", label: "Auto" },
          ],
          title: false,
          size: "s",
          shown_when: { topic: PREFIX + "maxxfan/power", values: ["on"] },
        },
        {
          name: "Temperatur",
          kind: "level",
          state_topic: PREFIX + "maxxfan/temperature",
          command_topic: COMMAND + "maxxfan/temperature",
          min: 0,
          max: 37,
          step: 1,
          unit_of_measurement: "°C",
          shown_when: { topic: hvacMode, values: ["auto"] },
        },
        {
          name: "Drehzahl",
          kind: "level",
          state_topic: PREFIX + "maxxfan/speed",
          command_topic: COMMAND + "maxxfan/speed",
          min: 10,
          max: 100,
          step: 10,
          unit_of_measurement: "%",
          shown_when: { topic: hvacMode, values: ["fan_only"] },
        },
        {
          name: "Luft",
          kind: "choice",
          state_topic: PREFIX + "maxxfan/airflow",
          command_topic: COMMAND + "maxxfan/airflow",
          options: [
            { value: "in", label: "Rein" },
            { value: "out", label: "Raus" },
          ],
          title: false,
          small: true,
          shown_when: { topic: hvacMode, values: ["fan_only", "auto"] },
        },
      ])
    } else if (kind === "producers") {
      // The globals of `producers`, plus Pekaway's MPPT watts last published:
      // a thing for each source that is there.
      var power = function (object, name, topic, icon) {
        thing("sensor", object, {
          name: name,
          state_topic: PREFIX + topic,
          unit_of_measurement: "W",
          device_class: "power",
          state_class: "measurement",
          icon: icon,
        })
      }
      if (present(data.shore_power)) power("shore_power", "Batterie-Ladegerät", "shore/power", "mdi:power-plug")
      if (present(data.booster_power)) power("booster_power", "Lichtmaschine", "booster/power", "mdi:engine")
      if (present(data.solar_power) || present(data.mppt_pv_watts)) power("solar_power", "Solar", "solar/power", "mdi:solar-power")
      // The energy block (the user, 2026-11-17): what Pekaway gives and the
      // bridge knows, in one prebuilt - the battery's charge and its watts,
      // solar, and shore power and the booster once a flow sets their
      // globals. Each part with the icon the starter's energy diagram gives
      // it. Beside the things, not in place of them: it covers none.
      var energy = []
      function source(name, topic, icon, unit, column, row) {
        energy.push({ name: name, kind: "value", state_topic: PREFIX + topic, unit_of_measurement: unit, icon: icon, column: column, row: row })
      }
      if (present(data.battery_soc)) source("Batterie", "battery/soc", "bxs:car-battery", "%", 1, "battery")
      if (present(data.battery_power)) source("Leistung", "battery/power", "bxs:car-battery", "W", 2, "battery")
      var sources = []
      if (present(data.solar_power) || present(data.mppt_pv_watts)) sources.push(["Solar", "solar/power", "mdi:white-balance-sunny"])
      if (present(data.shore_power)) sources.push(["Batterie-Ladegerät", "shore/power", "mdi:transmission-tower"])
      if (present(data.booster_power)) sources.push(["Ladebooster", "booster/power", "mdi:engine"])
      // Two to a row, side by side as the battery's two.
      for (var p = 0; p < sources.length; p++) source(sources[p][0], sources[p][1], sources[p][2], "W", (p % 2) + 1, "sources" + Math.floor(p / 2))
      if (energy.length > 0) block("energy", "Energie", "bxs:car-battery", [], energy)
    } else if (kind === "theme") {
      // Not Pekaway's, so always there.
      thing("switch", "theme", {
        name: "Theme",
        state_topic: THEME_STATE,
        command_topic: COMMAND + "theme",
        payload_on: "dark",
        payload_off: "light",
        icon: "mdi:weather-night",
      })
      // The same switch as a block: in words and with the sun and the moon
      // on its buttons, which a Home Assistant switch cannot say.
      block("theme", "Theme", "mdi:theme-light-dark", ["theme"], [
        {
          name: "Theme",
          kind: "switch",
          state_topic: THEME_STATE,
          command_topic: COMMAND + "theme",
          payload_on: { value: "dark", label: "Dunkel", icon: "mdi:weather-night" },
          payload_off: { value: "light", label: "Hell", icon: "mdi:weather-sunny" },
        },
      ])
    } else return null
    return out
  }

  // The configs to publish for one answer, and the updated record of what is
  // announced: a thing new or renamed is published, one the answer no longer
  // has is cleared with an empty payload. `announced` is per kind, so a relay
  // answer never clears a tank.
  function announce(kind, payload, announced) {
    var now = things(kind, payload)
    if (!now) return { publish: [], announced: announced }
    var before = (announced && announced[kind]) || {}
    var publish = []
    var mine = {}
    var topic
    for (topic in now) {
      var config = JSON.stringify(now[topic])
      mine[topic] = config
      if (before[topic] !== config) publish.push({ topic: topic, payload: config })
    }
    for (topic in before) if (!(topic in now)) publish.push({ topic: topic, payload: "" })
    var next = {}
    for (var k in announced) next[k] = announced[k]
    next[kind] = mine
    return { publish: publish, announced: next }
  }

  // An Autoterm as one block (docs/2026-10-05-autoterm-block.md, decisions
  // 9 and 10): small at the top its state, or its fault while there is one;
  // the mode across the width; then side by side the dial for what the mode
  // sets and the timer; at the bottom the fuel used beside «Nullen». Small
  // enough for the 4.3B's 800 x 480 (asked 2026-10-05).
  function autotermParts(view, room) {
    function level(name, topic, max, shown, extra) {
      // Always a dial, a size bigger (asked 2026-10-28).
      var part = { name: name, kind: "level", state_topic: PREFIX + topic, command_topic: COMMAND + topic, min: 1, max: max, step: 1, shown_when: { topic: view, values: shown }, column: 1, row: "controls", look: "dial", size: "l" }
      for (var k in extra || {}) part[k] = extra[k]
      return part
    }
    // On and off a switch, how it runs a choice of three shown only while it
    // runs (docs/2026-11-11-bridge-for-starter.md, decision 2; LED look 11):
    // «on» starts the mode it last ran in.
    var running = { topic: PREFIX + "heater/power", values: ["on"] }
    return [
      {
        name: "Heizung",
        kind: "switch",
        state_topic: PREFIX + "heater/power",
        command_topic: COMMAND + "heater/view",
        payload_on: { value: "on", label: "An", icon: "mdi:fire" },
        payload_off: { value: "off", label: "Aus" },
        column: 1,
        row: "head",
      },
      { kind: "text", state_topic: PREFIX + "heater/status_line", small: true, column: 2, row: "head" },
      {
        name: "Betrieb",
        kind: "choice",
        state_topic: view,
        command_topic: COMMAND + "heater/view",
        options: [
          { value: "target", label: "Temperatur" },
          { value: "power", label: "Leistung" },
          { value: "fan", label: "Lüften" },
        ],
        shown_when: running,
      },
      // The target's dial also while off: what «on» heats to, before any
      // other mode ran.
      level("Zieltemperatur", "heater/target", AUTOTERM_MAX_TARGET, ["target", "off"], room ? { min: 12, unit_of_measurement: "°C", current_topic: room } : { min: 12, unit_of_measurement: "°C" }),
      level("Leistung", "heater/power_level", 10, ["power"]),
      level("Lüftung", "heater/fan_level", 10, ["fan"]),
      {
        name: "Timer",
        kind: "switch",
        state_topic: PREFIX + "heater/timer_on",
        command_topic: COMMAND + "heater/timer_on",
        // An hourglass on the knob rather than words beside it, which took
        // too much room (asked 2026-10-28).
        payload_on: { value: "on", label: "", icon: "mdi:timer-sand" },
        payload_off: { value: "off", label: "", icon: "mdi:timer-off-outline" },
        look: "switch",
        section: "Laufzeit",
        column: 2,
        row: "controls",
      },
      // An egg timer: the handle is what is left and runs down to 0, the
      // number in its middle h:mm:ss (asked 2026-10-28); dragged, it sets a
      // new runtime. In seconds, in Pekaway's steps of 15 minutes.
      {
        name: "Laufzeit",
        kind: "level",
        state_topic: PREFIX + "heater/runtime_left_s",
        command_topic: COMMAND + "heater/runtime_s",
        min: 0,
        max: 600 * 60,
        step: RUNTIME_STEP * 60,
        unit_of_measurement: "s",
        display_value: "duration",
        shown_when: { topic: PREFIX + "heater/timer_on", values: ["on"] },
        section: "Laufzeit",
        column: 2,
        row: "controls",
        look: "dial",
        size: "l",
      },
      // The line says what it is: «2.100 l seit 05.12.2024 18:00h». Small,
      // as the status line: in XL it took 274 px on the 4" and the table gave
      // both columns that, 558 px in all (the starter, 2026-11-12).
      { kind: "text", state_topic: PREFIX + "heater/fuel_text", section: "Verbrauch", small: true, column: 1, row: "fuel" },
      // A quiet text button (LED look 10).
      { name: "Nullen", kind: "button", command_topic: COMMAND + "heater/fuel", payload_press: "reset", size: "xs", look: "text", section: "Verbrauch", column: 2, row: "fuel" },
    ]
  }

  // Which of the heater's controls matters now, one word for mode and preset
  // together (designer docs/2026-10-04-bridge-blocks.md): a block shows a
  // part by one topic, and what the heater shows depends on two.
  function heaterView(mode, preset) {
    if (mode === "fan_only") return "fan"
    if (mode === "heat") return preset === "power" ? "power" : "target"
    return "off"
  }

  // The MaxxFan's mode three ways: in its own words (off, manual, auto -
  // what a Switcher on the screen shows by), on or off, and in Home
  // Assistant's climate words, where manual is fan_only.
  function putMaxxfanMode(put, mode) {
    put("maxxfan/mode", mode)
    put("maxxfan/power", mode === "off" ? "off" : "on")
    put("maxxfan/hvac_mode", mode === "manual" ? "fan_only" : mode)
    // The mode it last ran in, for «on» (the block's switch «Lüfter»).
    if (mode !== "off") put("maxxfan/last_mode", mode)
  }

  // The MaxxFan's speeds: ten steps, as its own panel has them.
  var MAXXFAN_SPEEDS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"]

  // An Autoterm's state in plain words, and its fault: Pekaway's status texts
  // (its 2D and 4D tables, Heater Autoterm tab) and, once Pekaway passes it
  // on, the heater's own fault code (Planar repair manual 11.2017, table 2;
  // codes 11 and 31-36 are the 8DM's). Pekaway 2.0.10 never sets heaterror
  // for an Autoterm - asked for in its forum on 2026-10-05.
  var AUTOTERM_STATES = [
    [/^(standby|heater off)$/i, "Bereit"],
    [/glow plug|ignition [12]|cooling flame sensor|^starting$|warming up/i, "Startet"],
    [/^(heating|running)$/i, "Heizt"],
    [/^(ventilation|only fan)$/i, "Lüftet"],
    [/cooling down|shutting down/i, "Kühlt ab"],
  ]
  var AUTOTERM_FAULTS = {
    "no ignition error": "Keine Zündung",
    "no fuel? retry": "Kein Brennstoff? Neuer Versuch",
    "flame-out": "Flammabriss",
  }
  var FAULT_CODES = {
    1: "Überhitzung Wärmetauscher",
    2: "Überhitzung Steuergerät",
    4: "Fühler im Steuergerät defekt",
    5: "Temperatur- oder Flammfühler defekt",
    6: "Fühler im Steuergerät defekt",
    7: "Überhitzungsfühler unterbrochen",
    8: "Flammabriss im Betrieb",
    9: "Glühkerze defekt",
    10: "Gebläse erreicht Drehzahl nicht",
    12: "Überspannung",
    13: "Startet nicht, zwei Versuche fehlgeschlagen",
    15: "Unterspannung",
    16: "Fühler beim Vorlüften nicht abgekühlt",
    17: "Brennstoffpumpe defekt",
    20: "Keine Verbindung Bedienteil – Steuergerät",
    27: "Gebläsemotor dreht nicht",
    28: "Gebläsedrehzahl nicht regelbar",
    29: "Flammabriss im Betrieb",
    30: "Keine Verbindung Bedienteil – Steuergerät",
    78: "Flammabriss im Betrieb",
  }
  //
  // Pekaway says «unknown status» for any code its table lacks. In
  // temperature mode that is the heater waiting: at its target it cannot heat
  // any weaker, stops, and starts again once the room has cooled - seen in
  // the van on 2026-10-28, fan and pump at 0, then glowing again by itself.
  // Otherwise not known; not a fault either way, since Pekaway names its
  // faults (AUTOTERM_FAULTS) and a start not followed is the bridge's own.
  function autotermState(status, error, mode) {
    var s = present(status) ? String(status).trim() : ""
    var code = present(error) && /^\d+$/.test(String(error).trim()) ? parseInt(error, 10) : 0
    var fault = ""
    if (code > 0) fault = "Störung " + code + ": " + (FAULT_CODES[code] || "unbekannter Code")
    else if (AUTOTERM_FAULTS[s.toLowerCase()]) fault = "Störung: " + AUTOTERM_FAULTS[s.toLowerCase()]
    if (fault) return { text: "Störung", fault: fault }
    for (var i = 0; i < AUTOTERM_STATES.length; i++) if (AUTOTERM_STATES[i][0].test(s)) return { text: AUTOTERM_STATES[i][1], fault: "" }
    if (/^unknown status$/i.test(s)) return { text: /temp/i.test(String(mode || "")) ? "Wartet" : "Zustand unbekannt", fault: "" }
    return { text: s, fault: "" }
  }

  // What an Autoterm does, by its state in plain words: heat (starting,
  // heating, or waiting at its target), fan, stopping (cooling down), or
  // nothing of these (null).
  function autotermFamily(stateText) {
    if (stateText === "Lüftet") return "fan"
    if (stateText === "Startet" || stateText === "Heizt" || stateText === "Wartet") return "heat"
    if (stateText === "Kühlt ab") return "stopping"
    return null
  }

  // Pekaway's word for what an Autoterm does -> Home Assistant's mode, and
  // the preset where it heats.
  function autotermMode(mode) {
    var m = String(mode || "").toLowerCase()
    if (m.indexOf("fan") >= 0) return { mode: "fan_only", preset: null }
    if (m.indexOf("power") >= 0) return { mode: "heat", preset: "power" }
    if (m.indexOf("temp") >= 0) return { mode: "heat", preset: "temperature" }
    return { mode: "off", preset: null }
  }

  // The values that differ from what was last published, and the updated
  // record of what has been. Publishing only changes is what makes a retained
  // value cheap to keep current every two seconds.
  function changed(last, updates) {
    var next = {}
    var k
    for (k in last) next[k] = last[k]
    var out = []
    for (var i = 0; i < updates.length; i++) {
      var u = updates[i]
      if (next[u.topic] !== u.value) {
        next[u.topic] = u.value
        out.push(u)
      }
    }
    return { changed: out, last: next }
  }

  function intIn(text, min, max) {
    if (!/^\d+$/.test(String(text))) return null
    var n = parseInt(text, 10)
    return n >= min && n <= max ? n : null
  }

  // Light or dark for the whole installation (docs/2026-09-25-theme-topic.md).
  // Not Pekaway's: the bridge keeps it itself, retained, because a device
  // never publishes retained and something has to remember the answer.
  var THEME_STATE = PREFIX + "theme"

  // How long an answer from Pekaway that contradicts a dimmer level just
  // commanded is taken for an old one. Pekaway sets the lamp at once and shows
  // the new level in its own dashboard at once, but files it where
  // pkw/stat/dimmer reads it only 200 ms after the LAST command ("save after
  // 200ms" in its Dimmer Controller tab) - so while a slider is dragged, every
  // answer is a step behind (2026-09-27, measured in the van). Commanded
  // levels are published straight away, as Pekaway's dashboard shows them, and
  // for this long an answer saying otherwise is set aside. After it, what
  // Pekaway says wins again: a level it did not take comes back with the next
  // poll, two seconds later at most.
  var HOLD_MS = 600

  // A Schaltli command -> { publish: [{ topic, payload }], refresh: kind }
  // for Pekaway's MQTT API, { request: [{ method, url }] } for its HTTP API
  // (an Autoterm), or { state: [{ topic, value }] } for a value the bridge
  // keeps itself (the theme; with `keep` an Autoterm's target or runtime
  // until it is started with them), or null
  // when it is not one this bridge knows or the payload is not valid. `state`
  // is the last published schaltli/state values, which "toggle" and a heater
  // target need. With `pending`, an Autoterm start kept until the heater is
  // «Bereit» again (crossOver).
  function command(topic, payload, state) {
    return crossOver(commandFor(topic, payload, state), state || {})
  }

  // An Autoterm takes a start only from standby: started to heat while it
  // fans, it fans on; started to fan while it heats, it heats on (tried in
  // the van, 2026-10-28). Across that line the bridge stops it first and
  // keeps the start (`pending`) until it reports «Bereit», after the cooling
  // down that follows heating; it is sent then (pendingStart). Stopped even
  // while it cools down: in temperature mode that is a pause at the target,
  // after which it lights again by itself (seen the same day).
  function crossOver(cmd, state) {
    if (!cmd || !cmd.request) return cmd
    var start = cmd.request[cmd.request.length - 1]
    var want = /\/autoterm\/vent\//.test(start.url) ? "fan" : /\/autoterm\/(temp|power)\//.test(start.url) ? "heat" : null
    var now = autotermFamily(state[PREFIX + "heater/state_text"])
    if (!want || !now || now === want) return cmd
    var out = {}
    for (var k in cmd) out[k] = cmd[k]
    out.pending = start
    out.state = (cmd.state || []).concat([
      { topic: PREFIX + "heater/view", value: requestView(start) },
      { topic: PREFIX + "heater/status_line", value: waitingLine(now === "stopping" ? "Kühlt ab" : "", start) },
    ])
    out.request = [autotermRequest("stop", 0)]
    return out
  }

  // The block's view a start leads to (heaterView).
  function requestView(request) {
    var m = /\/autoterm\/(temp|power|vent)\//.exec(request.url)
    return !m ? "off" : m[1] === "vent" ? "fan" : m[1] === "power" ? "power" : "target"
  }

  // The status line while a start waits: what the heater does, then what
  // comes, so the choice is seen to have arrived - «Kühlt ab, dann Lüften».
  // Anything but cooling down is it being stopped.
  var VIEW_WORDS = { target: "Temperatur", power: "Leistung", fan: "Lüften" }
  function waitingLine(stateText, request) {
    return (stateText === "Kühlt ab" ? "Kühlt ab" : "Stoppt") + ", dann " + VIEW_WORDS[requestView(request)]
  }

  function faultIn(updates) {
    for (var i = 0; i < updates.length; i++) if (updates[i].topic === PREFIX + "heater/fault" && updates[i].value) return true
    return false
  }

  // How long a start waits for the heater to be «Bereit»: an Autoterm cools
  // down for some minutes after heating.
  var PENDING_MS = 10 * 60 * 1000

  // A heater answer with the kept start's view in place of Pekaway's, the
  // start to send now that the heater is «Bereit» (or null), and the record
  // as it is now: { request, at } or null.
  function pendingStart(updates, pending, now) {
    if (!pending) return { updates: updates, request: null, pending: null }
    if (now - pending.at > PENDING_MS) return { updates: updates, request: null, pending: null }
    var stateText = null
    for (var i = 0; i < updates.length; i++) if (updates[i].topic === PREFIX + "heater/state_text") stateText = updates[i].value
    if (stateText === "Bereit") return { updates: updates, request: pending.request, pending: null }
    var view = requestView(pending.request)
    var line = waitingLine(stateText, pending.request)
    var out = updates.map(function (u) {
      if (u.topic === PREFIX + "heater/view") return { topic: u.topic, value: view }
      // A fault the heater reports stays what the line says.
      if (u.topic === PREFIX + "heater/status_line" && !faultIn(updates)) return { topic: u.topic, value: line }
      return u
    })
    return { updates: out, request: null, pending: pending }
  }

  function commandFor(topic, payload, state) {
    var parts = String(topic).split("/")
    if (parts[0] !== "schaltli" || parts[1] !== "cmnd") return null
    var group = parts[2]
    var p = String(payload === undefined || payload === null ? "" : payload).trim().toLowerCase()
    state = state || {}

    function power(current) {
      if (p === "on" || p === "true" || p === "1" || p === "heat") return "on"
      if (p === "off" || p === "false" || p === "0") return "off"
      if (p === "toggle") return current === "on" ? "off" : "on"
      return null
    }

    if ((group === "relay" || group === "wifirelay") && parts.length === 4) {
      var n = intIn(parts[3], 1, group === "relay" ? RELAYS : WIFI_RELAYS)
      var wanted = n && power(state[PREFIX + group + "/" + n + "/power"])
      if (!wanted) return null
      var pkw = group === "relay" ? "relay" : "wrelay"
      // Shown the moment it is asked for, as a dimmer is, and held against
      // an answer still saying otherwise (HOLD_MS). Until 2026-10-09 a relay
      // waited for Pekaway's word: its answer to the immediate ask was often
      // still the old state, so the switch followed only with the next poll
      // - "mit 1-5 Relais 1-2 Sekunden" (tester Arno). A relay Pekaway does
      // not switch comes back with the next poll, two seconds later at most.
      return {
        publish: [{ topic: "pkw/cmnd/" + pkw + "/" + n + "/POWER", payload: wanted }],
        refresh: "relay",
        state: [{ topic: PREFIX + group + "/" + n + "/power", value: wanted }],
        hold: true,
      }
    }
    if (group === "dimmer" && parts.length === 4) {
      var dn = intIn(parts[3], 1, DIMMERS)
      if (!dn) return null
      var level = dimmerLevel(p, PREFIX + "dimmer/" + dn + "/", state)
      if (level === null) return null
      // On while it is on changes nothing. Home Assistant sends it before
      // every new level (on_command_type "first"), and passing it on would
      // set the old level again just before the new one.
      if ((p === "on" || p === "true") && parseInt(state[PREFIX + "dimmer/" + dn + "/level"] || "0", 10) > 0) return { state: [] }
      // Always as a level: Pekaway's own "on" is 100, where a light goes back
      // to the level it had. Shown the moment it is asked for, as Pekaway's
      // dashboard shows it.
      var shown = [
        { topic: PREFIX + "dimmer/" + dn + "/level", value: String(level) },
        { topic: PREFIX + "dimmer/" + dn + "/power", value: level > 0 ? "on" : "off" },
      ]
      if (level > 0) shown.push({ topic: PREFIX + "dimmer/" + dn + "/on_level", value: String(level) })
      return {
        publish: [{ topic: "pkw/cmnd/dimmer/" + dn + "/POWER", payload: String(level) }],
        refresh: "dimmer",
        state: shown,
        hold: true,
      }
    }
    // An Autoterm: the bridge has seen its preset (flatten always gives one).
    // Driven through Pekaway's HTTP API (autotermRequest), never its generic
    // heater command, which does not reach an Autoterm.
    var autoterm = present(state[PREFIX + "heater/preset"])
    if (group === "heater" && parts.length === 3 && autoterm) {
      var now = state[PREFIX + "heater/mode"] || "off"
      var want =
        p === "off" || p === "false" || p === "0"
          ? "off"
          : p === "on" || p === "true" || p === "1" || p === "heat"
            ? "heat"
            : p === "fan_only"
              ? "fan_only"
              : p === "toggle"
                ? now === "off"
                  ? "heat"
                  : "off"
                : null
      if (!want) return null
      var started = want === "off" ? autotermRequest("stop", 0) : autotermStart(want, state[PREFIX + "heater/preset"], state, timerOnStart(state))
      if (!started) return null
      return { request: [started], refresh: "heater" }
    }
    // An Autoterm's mode and how it heats in one word, as heater/view says
    // it: what the block's four buttons write (docs/2026-10-05-autoterm-block.md).
    if (group === "heater" && parts.length === 4 && parts[3] === "view" && autoterm) {
      // «on»: the mode it last ran in, as the block's switch «Heizung» asks
      // (docs/2026-11-11-bridge-for-starter.md, decision 2); before any was
      // seen, its preset's - temperature, or power.
      if (p === "on") p = state[PREFIX + "heater/last_view"] || (state[PREFIX + "heater/preset"] === "power" ? "power" : "target")
      var viewed = { off: true, target: true, power: true, fan: true }[p] ? p : null
      if (!viewed) return null
      var asked =
        viewed === "off"
          ? autotermRequest("stop", 0)
          : autotermStart(viewed === "fan" ? "fan_only" : "heat", viewed === "power" ? "power" : "temperature", state, timerOnStart(state))
      if (!asked) return null
      return { request: [asked], refresh: "heater" }
    }
    // The runtime: while it runs, its mode started again with it (0 runs on
    // without end); while it is off, kept for the next start - Pekaway would
    // start its countdown at once, heater off or not.
    if (group === "heater" && parts.length === 4 && (parts[3] === "runtime" || parts[3] === "runtime_s" || parts[3] === "timer_on") && autoterm) {
      var minutesSet
      if (parts[3] === "runtime") minutesSet = autotermRuntime(intIn(p, 0, 600))
      // The egg timer's dial, in seconds.
      else if (parts[3] === "runtime_s") minutesSet = autotermRuntime(isNaN(Number(p)) ? null : intIn(String(Math.round(Number(p) / 60)), 0, 600))
      else if (p === "on") minutesSet = state[PREFIX + "heater/timer_on"] === "on" ? null : AUTOTERM_TIMER
      else if (p === "off") minutesSet = 0
      if (minutesSet === null || minutesSet === undefined) return null
      var shownRuntime = [
        { topic: PREFIX + "heater/runtime", value: String(minutesSet) },
        { topic: PREFIX + "heater/timer_on", value: minutesSet > 0 ? "on" : "off" },
        { topic: PREFIX + "heater/runtime_left_s", value: String(minutesSet * 60) },
      ]
      var view = state[PREFIX + "heater/view"] || "off"
      if (view === "off") return { state: shownRuntime, keep: shownRuntime }
      var again = autotermStart(view === "fan" ? "fan_only" : "heat", view === "power" ? "power" : "temperature", state, minutesSet)
      if (!again) return null
      // A dial dragged sends a value every 100 ms, and each would start the
      // heater's mode again: only the last, once the finger rests (settle),
      // and the value shown held until Pekaway has counted from it
      // (reported 2026-10-05: nine restarts in four seconds).
      return { request: [again], refresh: "heater", state: shownRuntime, hold: true, holdMs: RUNTIME_HOLD_MS, settle: true }
    }
    if (group === "heater" && parts.length === 3) {
      var hp = power(state[PREFIX + "heater/power"])
      if (!hp) return null
      return { publish: [{ topic: "pkw/cmnd/heater/POWER", payload: hp }], refresh: "heater" }
    }
    if (group === "heater" && parts.length === 4 && parts[3] === "preset") {
      if (!autoterm || (p !== "temperature" && p !== "power")) return null
      // Shown at once, since off it is only the bridge's to remember; while
      // it heats, the Autoterm is switched over.
      var presetCommand = {
        state: [
          { topic: PREFIX + "heater/preset", value: p },
          { topic: PREFIX + "heater/view", value: heaterView(state[PREFIX + "heater/mode"], p) },
        ],
      }
      if (state[PREFIX + "heater/mode"] === "heat") {
        var switched = autotermStart("heat", p, state)
        if (switched) {
          presetCommand.request = [switched]
          presetCommand.refresh = "heater"
        }
      }
      return presetCommand
    }
    if (group === "heater" && parts.length === 4 && parts[3] === "target" && autoterm) {
      var wanted = intIn(p, 12, AUTOTERM_MAX_TARGET)
      if (wanted === null) return null
      // Heating to its target: started again at the new one, as Pekaway's
      // own «Start Tempmode» does. Otherwise Pekaway has no way to set it
      // without starting the heater - its generic command would, and would
      // start the Autoterm's runtime countdown with the same number (reported
      // to Pekaway 2026-10-05) - so the bridge keeps it until it starts it
      // (keptValues).
      var shownTarget = [{ topic: PREFIX + "heater/target", value: String(wanted) }]
      if (state[PREFIX + "heater/view"] === "target") {
        return { request: [autotermRequest("temp", wanted)], refresh: "heater", state: shownTarget, keep: shownTarget }
      }
      return { state: shownTarget, keep: shownTarget }
    }
    if (group === "heater" && parts.length === 4 && parts[3] === "target") {
      var target = intIn(p, 12, 35)
      if (target === null) return null
      // Pekaway sets a target together with on or off; the heater's current
      // state is sent along so that setting a temperature never switches it.
      var keep = state[PREFIX + "heater/power"] === "on" ? "on" : "off"
      return { publish: [{ topic: "pkw/cmnd/heater/POWER/" + target, payload: keep }], refresh: "heater" }
    }
    if (group === "heater" && parts.length === 4 && parts[3] === "timer") {
      var minutes = intIn(p, 0, 600)
      if (minutes === null) return null
      // An Autoterm runs that long in the way it heats, and counts down
      // itself (its runtime_remaining_s); 0 stops it.
      if (autoterm) {
        var timed = minutes === 0 ? autotermRequest("stop", 0) : autotermStart("heat", state[PREFIX + "heater/preset"], state, minutes)
        if (!timed) return null
        // Shown at once and held: Pekaway starts its countdown 400 ms after
        // the command, so the answer right after it still says 0.
        return { request: [timed], refresh: "heater", state: [{ topic: PREFIX + "heater/timer", value: String(minutes) }], hold: true }
      }
      // 0 is off; any other number runs the heater that long, at its target.
      if (minutes === 0) {
        return {
          publish: [{ topic: "pkw/cmnd/heater/POWER", payload: "off" }],
          refresh: "heater",
          state: [{ topic: PREFIX + "heater/timer", value: "0" }],
          timer: { minutes: 0 },
        }
      }
      var at = state[PREFIX + "heater/target"]
      if (!present(at)) return null
      return {
        publish: [{ topic: "pkw/cmnd/heater/POWER/" + at + "/" + minutes, payload: "on" }],
        refresh: "heater",
        state: [{ topic: PREFIX + "heater/timer", value: String(minutes) }],
        timer: { minutes: minutes },
      }
    }
    if (group === "heater" && parts.length === 4 && (parts[3] === "power_level" || parts[3] === "fan_level")) {
      // An Autoterm's level: as Pekaway does it, setting one switches the
      // heater to that mode - a power level heats at it, a fan level fans.
      if (!autoterm) return null
      var lvl = intIn(p, 1, 10)
      if (lvl === null) return null
      return { request: [autotermRequest(parts[3] === "power_level" ? "power" : "vent", lvl)], refresh: "heater" }
    }
    // The fuel used set to zero; counted by the bridge, so nothing for Pekaway.
    if (group === "heater" && parts.length === 4 && parts[3] === "fuel" && p === "reset") return { fuelReset: true }
    if (group === "maxxfan" && parts.length === 4) {
      return maxxfanCommand(parts[3], p, state)
    }
    if (group === "theme" && parts.length === 3) {
      // No state yet is light: an installation that never switched shows
      // light, so the first toggle gives dark.
      var theme = p === "light" || p === "dark" ? p : p === "toggle" ? (state[THEME_STATE] === "dark" ? "light" : "dark") : null
      if (!theme) return null
      return { state: [{ topic: THEME_STATE, value: theme }] }
    }
    if (group === "switchall" && parts.length === 3 && (p === "off" || p === "false")) {
      return { publish: [{ topic: "pkw/cmnd/switchall/POWER", payload: "off" }], refresh: "relay" }
    }
    return null
  }

  // A dimmer switched on with no level it was at: bright, not glaring
  // (Pekaway's own "on" is 100).
  var DIMMER_ON_LEVEL = 70

  // The level a dimmer command asks for: a number as it is; on the level it
  // was last at (else DIMMER_ON_LEVEL), off 0, toggle the one it is not.
  function dimmerLevel(p, base, state) {
    var asked = intIn(p, 0, 100)
    if (asked !== null) return asked
    var onLevel = intIn(state[base + "on_level"], 1, 100) || DIMMER_ON_LEVEL
    var lit = parseInt(state[base + "level"] || "0", 10) > 0
    if (p === "on" || p === "true") return onLevel
    if (p === "off" || p === "false") return 0
    if (p === "toggle") return lit ? 0 : onLevel
    return null
  }

  // Pekaway's HTTP API for an Autoterm, in the Node-RED it runs in: PUT
  // /autoterm/<temp|power|vent|stop>/<value>[?runtime=<minutes>] (its HTTP API
  // tab, "set autoterm mode w/ value and runtime"). Its MQTT API cannot start
  // an Autoterm to a temperature nor stop one: pkw/cmnd/heater/POWER reaches
  // only the generic heater (tried in the van, 2026-10-05).
  var PEKAWAY_HTTP = "http://127.0.0.1:1880"
  function autotermRequest(mode, value, minutes) {
    var runtime = minutes === undefined || minutes === null ? "" : "?runtime=" + minutes
    return { method: "PUT", url: PEKAWAY_HTTP + "/autoterm/" + mode + "/" + value + runtime }
  }

  // What the timer switch sets when it goes on: an hour (asked 2026-10-05).
  var AUTOTERM_TIMER = 60

  // Pekaway takes a runtime only in steps of 15 minutes: its «Runtime (min)»
  // field rounds to them, and 5 became 0 - which cancels its countdown
  // (seen in the van, 2026-10-05). Rounded here first, so what is shown is
  // what Pekaway counts, and anything above 0 is at least 15. Null stays null.
  var RUNTIME_STEP = 15
  function autotermRuntime(minutes) {
    if (minutes === null || minutes === undefined) return minutes
    if (minutes <= 0) return 0
    return Math.min(600, Math.max(RUNTIME_STEP, Math.round(minutes / RUNTIME_STEP) * RUNTIME_STEP))
  }

  // How long a runtime just set stands against Pekaway's answers: the
  // command goes out once the dial rests, and Pekaway starts counting 400 ms
  // after it.
  var RUNTIME_HOLD_MS = 3000

  // The runtime a start takes along: the one kept while the heater was off
  // with its timer on; none otherwise, so a running countdown is left alone.
  function timerOnStart(state) {
    if ((state[PREFIX + "heater/view"] || "off") !== "off") return undefined
    if (state[PREFIX + "heater/timer_on"] !== "on") return undefined
    var m = intIn(state[PREFIX + "heater/runtime"], 1, 600)
    return m === null ? undefined : m
  }

  // The highest target Pekaway takes for an Autoterm (2 to 30 °C there).
  var AUTOTERM_MAX_TARGET = 30

  // What starts an Autoterm in a mode: to its target temperature, at its
  // power level, or as a fan at its fan level - the last ones it had, else 5.
  // Null without a target to heat to.
  var AUTOTERM_LEVEL = 5
  function autotermStart(mode, preset, state, minutes) {
    function levelOf(topic) {
      var n = intIn(state[PREFIX + topic], 1, 10)
      return n === null ? AUTOTERM_LEVEL : n
    }
    if (mode === "fan_only") return autotermRequest("vent", levelOf("heater/fan_level"), minutes)
    if (preset === "power") return autotermRequest("power", levelOf("heater/power_level"), minutes)
    var target = intIn(state[PREFIX + "heater/target"], 2, 99)
    if (target === null) return null
    return autotermRequest("temp", Math.min(target, AUTOTERM_MAX_TARGET), minutes)
  }

  // Values set while the Autoterm cannot take them yet - a target while it
  // does not heat to one, a runtime while it is off - are the bridge's to
  // keep until it starts it with them: { topic: { value, from } }, from being
  // what Pekaway reported when the value was first set.
  function keepValues(kept, values, state) {
    var next = {}
    var k
    for (k in kept || {}) next[k] = kept[k]
    for (var i = 0; i < values.length; i++) {
      var t = values[i].topic
      next[t] = { value: String(values[i].value), from: next[t] ? next[t].from : state[t] }
    }
    return next
  }

  // A heater answer with the kept values in place of Pekaway's, and what is
  // kept now: a value is done once Pekaway reports it - the Autoterm was
  // started with it - or reports one of its own, set in its dashboard after
  // this one. Nothing kept is null.
  function keptValues(updates, kept) {
    if (!kept) return { updates: updates, kept: null }
    var still = {}
    var k
    for (k in kept) still[k] = kept[k]
    var out = []
    for (var i = 0; i < updates.length; i++) {
      var u = updates[i]
      var h = still[u.topic]
      if (h) {
        if (u.value === h.value || u.value !== h.from) delete still[u.topic]
        else u = { topic: u.topic, value: h.value }
      }
      out.push(u)
    }
    for (k in still) return { updates: out, kept: still }
    return { updates: out, kept: null }
  }

  // A MaxxFan command with an absolute value, for Pekaway's shape A: the
  // toggles that get there from the state Pekaway reported, and speed and
  // temperature as they are - Pekaway steps the fan there itself (its
  // "create responses & process" function, VanPi Core OS, 210 ms a step).
  // With the BLE flow heard, the command is the BLE flow's: it listens on
  // schaltli/cmnd/maxxfan/# itself (block plan Task 12), and Pekaway must not
  // drive the same fan as well.
  function maxxfanCommand(part, p, state) {
    if (state[PREFIX + "maxxfan/source"] === "ble") return { elsewhere: "the MaxxFan's BLE flow" }
    function toPekaway(cmd, payload) {
      return { topic: "pkw/cmnd/maxxfan/" + cmd, payload: payload }
    }
    var toggle = function (cmd) {
      return toPekaway(cmd, "toggle")
    }
    var current = state[PREFIX + "maxxfan/mode"] || "off"
    var target = null
    if (part === "mode" && (p === "off" || p === "manual" || p === "auto")) target = p
    // Home Assistant's climate word for by hand.
    if (part === "mode" && p === "fan_only") target = "manual"
    // «on» goes back to the mode it last ran in - by hand before any was seen
    // (docs/2026-11-11-bridge-for-starter.md, decision 4).
    if (part === "power" && (p === "on" || p === "off")) target = p === "off" ? "off" : current === "off" ? state[PREFIX + "maxxfan/last_mode"] || "manual" : current
    if (target !== null) {
      // Pekaway knows power and auto, each toggled. Out of auto the auto flag
      // goes first, so the fan does not come back in auto next time.
      var steps = []
      if (current === "off" && target !== "off") steps.push(toggle("power"))
      if ((current === "auto") !== (target === "auto") && !(current === "off" && target !== "auto")) steps.push(toggle("auto"))
      if (current !== "off" && target === "off") steps.push(toggle("power"))
      return { publish: steps, refresh: "maxxfan" }
    }
    if (part === "speed") {
      var percent = intIn(p, 1, 100)
      if (percent === null) return null
      return { publish: [toPekaway("speed", String(Math.min(10, Math.max(1, Math.round(percent / 10)))))], refresh: "maxxfan" }
    }
    if (part === "temperature") {
      var degrees = intIn(p, 0, 37)
      if (degrees === null) return null
      return { publish: [toPekaway("temp", String(degrees))], refresh: "maxxfan" }
    }
    if (part === "cover" && (p === "open" || p === "closed" || p === "close")) {
      var cover = p === "open" ? "open" : "closed"
      return { publish: (state[PREFIX + "maxxfan/cover"] || "closed") === cover ? [] : [toggle("vent")], refresh: "maxxfan" }
    }
    if (part === "airflow" && (p === "in" || p === "out")) {
      return { publish: (state[PREFIX + "maxxfan/airflow"] || "out") === p ? [] : [toggle("direction")], refresh: "maxxfan" }
    }
    return null
  }

  // A retained theme state the broker hands the bridge when it subscribes -
  // after a restart its own memory is empty, and a toggle would otherwise
  // start again from light while the broker still says dark. Taken into the
  // record of what was published, so it is not published again either.
  function seen(last, topic, payload) {
    var value = String(payload === undefined || payload === null ? "" : payload).trim().toLowerCase()
    if (topic !== THEME_STATE || (value !== "light" && value !== "dark")) return last
    var next = {}
    for (var k in last) next[k] = last[k]
    next[topic] = value
    return next
  }

  // How long after a timer command an answer saying the heater is off is
  // taken for one from before it: Pekaway is asked again 300 ms after a
  // command, but its answer may not show the heater on yet.
  var TIMER_GRACE_MS = 10000

  // A timer the bridge counts down itself, for a van whose answer has no
  // runtime_remaining_s (2.0.10): { until, since } in ms, or null. From a
  // timer command: `command(...).timer`.
  function startTimer(timer, now) {
    if (!timer || !timer.minutes) return null
    return { until: now + timer.minutes * 60000, since: now }
  }

  // A heater answer's values with the minutes left added where the van does
  // not say them, and the timer as it is now: running, or done (null) once it
  // has run out or the heater is off. No timer running is 0.
  function heaterTimer(updates, timer, now) {
    var power = null
    for (var i = 0; i < updates.length; i++) {
      if (updates[i].topic === PREFIX + "heater/timer") return { updates: updates, timer: null }
      if (updates[i].topic === PREFIX + "heater/power") power = updates[i].value
    }
    if (power === null) return { updates: updates, timer: timer }
    var left = 0
    if (timer && (power === "on" || now - timer.since < TIMER_GRACE_MS)) {
      left = Math.max(0, Math.ceil((timer.until - now) / 60000))
    }
    var out = updates.slice()
    out.push({ topic: PREFIX + "heater/timer", value: String(left) })
    return { updates: out, timer: left > 0 ? timer : null }
  }

  // --- Faults the bridge sees itself -------------------------------------------
  //
  // No silent failure (docs/2026-10-05-autoterm-block.md, decision 4): beside
  // what the heater reports, a command Pekaway refused or did not answer, and
  // a start the heater did not follow. The record is { command, startAt }.

  // How long a heater may stay «Bereit» after a start before it is a fault.
  var START_FOLLOW_MS = 90000

  // What Pekaway's HTTP API answered a command: a fault text, or "" for one it
  // took. It answers a value it does not take with 200 and a sentence
  // ("… must be within …", "… can only be …").
  function commandAnswer(statusCode, payload) {
    var text = String(payload === undefined || payload === null ? "" : payload)
    var code = Number(statusCode)
    if (code >= 200 && code < 300 && !/must be|can only be|^error/i.test(text)) return ""
    var why = code >= 200 && code < 300 ? text.replace(/^autotermRes:\s*/, "") : isNaN(code) ? "keine Antwort von Pekaway" : "Pekaway antwortet " + code
    return "Störung: Befehl nicht angenommen (" + why.slice(0, 80) + ")"
  }

  // A command just sent: a start is watched, a stop ends the watch.
  function commandSent(faults, request, now) {
    var next = { command: faults ? faults.command : "", startAt: faults ? faults.startAt : null }
    next.startAt = /\/autoterm\/stop\//.test(request.url) ? null : now
    return next
  }

  // A heater answer with the bridge's own faults where the heater reports
  // none, and the record as it is now. A start is followed once the heater
  // is anything but «Bereit».
  function bridgeFaults(updates, faults, now) {
    if (!faults) return { updates: updates, faults: faults }
    var next = { command: faults.command, startAt: faults.startAt }
    var stateText = null
    for (var i = 0; i < updates.length; i++) if (updates[i].topic === PREFIX + "heater/state_text") stateText = updates[i].value
    if (stateText !== null && stateText !== "Bereit") next.startAt = null
    var notFollowed = next.startAt !== null && now - next.startAt > START_FOLLOW_MS ? "Störung: Heizung folgt dem Start nicht" : ""
    var mine = next.command || notFollowed
    var heaterFault = ""
    for (var j = 0; j < updates.length; j++) if (updates[j].topic === PREFIX + "heater/fault") heaterFault = updates[j].value
    var shown = !heaterFault && mine
    var out = updates.map(function (u) {
      if (shown && (u.topic === PREFIX + "heater/fault" || u.topic === PREFIX + "heater/status_line")) return { topic: u.topic, value: mine }
      return u
    })
    return { updates: out, faults: next }
  }

  // --- Fuel used ------------------------------------------------------------
  //
  // Counted by the bridge from the fuel pump's frequency (docs/2026-10-05-
  // autoterm-block.md, decision 6): each answer adds the frequency reported
  // before it times the time since, at FUEL_ML_PER_STROKE. Pekaway polls the
  // heater every 6 s, so it is an estimate. The record is { ml, since, at, hz }
  // - since the reset, the last answer, its frequency - and kept retained under
  // heater/fuel and heater/fuel_since, which the bridge reads back after a
  // restart (seenFuel), as it does the theme.
  var FUEL_ML_PER_STROKE = 0.044 // pump TH11: 4.4 ml per 100 strokes
  // A longer gap between two answers - Node-RED stopped, the van asleep - is
  // not counted as pumping all along.
  var FUEL_MAX_GAP_MS = 30000

  function two(n) {
    return (n < 10 ? "0" : "") + n
  }
  // «2.100 l seit 05.12.2024 18:00h», in the Pi's own time.
  function fuelText(ml, since) {
    var d = new Date(since)
    var when = two(d.getDate()) + "." + two(d.getMonth() + 1) + "." + d.getFullYear() + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + "h"
    return (ml / 1000).toFixed(3) + " l seit " + when
  }
  function fuelValues(fuel) {
    return [
      { topic: PREFIX + "heater/fuel", value: (fuel.ml / 1000).toFixed(3) },
      { topic: PREFIX + "heater/fuel_since", value: new Date(fuel.since).toISOString() },
      { topic: PREFIX + "heater/fuel_text", value: fuelText(fuel.ml, fuel.since) },
    ]
  }

  // A heater answer's values with the fuel used added, and the record as it
  // is now. Nothing for an answer without the pump's frequency (no Autoterm).
  function fuelCount(updates, fuel, now) {
    var hz = null
    for (var i = 0; i < updates.length; i++) if (updates[i].topic === PREFIX + "heater/pump_hz") hz = Number(updates[i].value)
    if (hz === null || isNaN(hz)) return { updates: updates, fuel: fuel }
    var next = fuel ? { ml: fuel.ml, since: fuel.since, at: fuel.at, hz: fuel.hz } : { ml: 0, since: now, at: null, hz: 0 }
    if (next.at !== null && now > next.at && now - next.at <= FUEL_MAX_GAP_MS) next.ml += (next.hz * (now - next.at) / 1000) * FUEL_ML_PER_STROKE
    next.at = now
    next.hz = hz
    return { updates: updates.concat(fuelValues(next)), fuel: next }
  }

  // Zero again, from now.
  function fuelReset(fuel, now) {
    var next = { ml: 0, since: now, at: now, hz: fuel ? fuel.hz : 0 }
    return { updates: fuelValues(next), fuel: next }
  }

  // The count the broker still holds after a restart: litres and since, as
  // they arrive, retained. Only before counting has begun - once it has, the
  // bridge's own publications coming back change nothing.
  function seenFuel(fuel, topic, payload) {
    if (fuel && fuel.at !== null) return fuel
    var value = String(payload === undefined || payload === null ? "" : payload).trim()
    var next = fuel ? { ml: fuel.ml, since: fuel.since, at: null, hz: 0 } : { ml: 0, since: Date.now(), at: null, hz: 0 }
    if (topic === PREFIX + "heater/fuel" && value !== "" && !isNaN(Number(value))) next.ml = Number(value) * 1000
    else if (topic === PREFIX + "heater/fuel_since" && !isNaN(Date.parse(value))) next.since = Date.parse(value)
    else return fuel
    return next
  }

  // The record of values just commanded, with the moment until which an
  // answer saying otherwise is set aside (HOLD_MS).
  function hold(holds, updates, now, ms) {
    var next = {}
    var k
    for (k in holds) if (holds[k].until > now) next[k] = holds[k]
    for (var i = 0; i < updates.length; i++) next[updates[i].topic] = { value: updates[i].value, until: now + (ms || HOLD_MS) }
    return next
  }

  // Pekaway's answer without what contradicts a value still held.
  function held(updates, holds, now) {
    var out = []
    for (var i = 0; i < updates.length; i++) {
      var h = holds[updates[i].topic]
      if (h && now < h.until && h.value !== updates[i].value) continue
      out.push(updates[i])
    }
    return out
  }

  // The time and the day for a screen's header, as the Pi's clock has them
  // (docs/2026-11-11-bridge-for-starter.md, decision 3): «18:31» and
  // «Mi 11.11.». Displays have no clock of their own a screen can show;
  // the bridge writes these retained, a live text shows them.
  var DAY_NAMES = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
  function clock(date) {
    var two = function (n) {
      return (n < 10 ? "0" : "") + n
    }
    return [
      { topic: PREFIX + "time", value: two(date.getHours()) + ":" + two(date.getMinutes()) },
      { topic: PREFIX + "date", value: DAY_NAMES[date.getDay()] + " " + two(date.getDate()) + "." + two(date.getMonth() + 1) + "." },
    ]
  }

  // schaltli/clock (docs/2026-12-06-clock.md, decision 3): the Pi's local
  // time as RFC 3339 with its offset, «2026-12-06T10:09:30+01:00». Not
  // toISOString(), which is UTC: a display shows local time and has no zone
  // database of its own.
  function clockPayload(date) {
    var two = function (n) {
      return (n < 10 ? "0" : "") + n
    }
    var off = -date.getTimezoneOffset()
    var abs = Math.abs(off)
    return (
      date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate()) +
      "T" + two(date.getHours()) + ":" + two(date.getMinutes()) + ":" + two(date.getSeconds()) +
      (off < 0 ? "-" : "+") + two(Math.floor(abs / 60)) + ":" + two(abs % 60)
    )
  }

  return {
    clock: clock,
    clockPayload: clockPayload,
    timeToGo: timeToGo,
    PRODUCER_GLOBALS: PRODUCER_GLOBALS,
    producers: producers,
    PREFIX: PREFIX,
    REQUESTS: REQUESTS,
    HOLD_MS: HOLD_MS,
    flatten: flatten,
    changed: changed,
    things: things,
    announce: announce,
    startTimer: startTimer,
    heaterTimer: heaterTimer,
    commandAnswer: commandAnswer,
    commandSent: commandSent,
    pendingStart: pendingStart,
    bridgeFaults: bridgeFaults,
    fuelCount: fuelCount,
    fuelReset: fuelReset,
    seenFuel: seenFuel,
    keepValues: keepValues,
    keptValues: keptValues,
    command: command,
    seen: seen,
    hold: hold,
    held: held,
  }
}

if (typeof module !== "undefined") module.exports = { createBridgeLogic: createBridgeLogic }
