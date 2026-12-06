# MQTT-Broker und Topics

Schaltli bringt keinen eigenen Broker mit. Es benutzt den Mosquitto, der auf jedem Pekaway-System schon läuft.

## Zwei Zugänge zum selben Broker

- **Port 1883**, normales MQTT: Hier sprechen die Geräte, die VanPi-Brücke und alles andere auf dem Pekaway-System.
- **Port 9001**, MQTT über WebSocket: Hier spricht der Browser, also der Designer. Ein Browser kann nicht direkt über 1883 sprechen. Das [Installationsskript](/installieren/pekaway) richtet diesen Zugang mit der Datei `/etc/mosquitto/conf.d/schaltli-websockets.conf` ein.

Beide Zugänge verlangen keine Anmeldung, genau wie der Broker auf Pekaway ohnehin. Wer im WLAN des Vans ist, kann also Werte lesen und Befehle schicken. Das WLAN mit einem Passwort zu schützen, ist deshalb Pflicht. Ein Broker mit Benutzer und Passwort geht auch, siehe [Anmeldung am Broker](/betrieb/verbindungen#anmeldung).

## Topics

Alle Topics von Schaltli beginnen mit `schaltli/`.

**Werte und Befehle der Anlage**

| Topic | Bedeutung |
|---|---|
| `schaltli/state/…` | Zustand der Anlage, bleibt auf dem Broker liegen («retained») |
| `schaltli/cmnd/…` | Befehle, bleiben nicht liegen |

Ob die Screens hell oder dunkel sind, sagt `schaltli/state/theme` mit `light` oder `dark`. Umschalten kannst du mit einem Befehl an `schaltli/cmnd/theme`: `light`, `dark` oder `toggle`. Fehlt der Wert, gilt hell. Mehr dazu unter [Themes](/designer/themes#hell-und-dunkel).

Welche es gibt, steht unter [VanPi-Brücke](/betrieb/vanpi-bruecke). Warum Zustände liegen bleiben und Befehle nicht, zeigt [MQTT an drei Beispielen](/designer/mqtt-beispiele).

**Pro Gerät,** unter `schaltli/<Kennung>/`, wobei die Kennung etwa `waveshare-touch-lcd-4v3b-0a1b2c3d4e5f` lautet:

| Topic | Bedeutung |
|---|---|
| `…/hello` | wer das Gerät ist: Gerätetyp, Firmware, sein [Name](/geraete/einrichten#name), das Projekt darauf und wann es exportiert wurde. Bleibt liegen. |
| `…/status` | `online` oder `offline`. Geht ein Gerät unerwartet vom Netz, setzt der Broker `offline`. |
| `…/deploy` | ein neues Projekt für das Gerät, vom Designer. Bleibt liegen, bis das Gerät es abholt. |
| `…/deploy-status` | Fortschritt einer Übertragung |
| `…/firmware` | eine neue Firmware für das Gerät, vom Designer |
| `…/name/set`, `…/name/result` | ein neuer Name vom Designer und die Antwort des Geräts |

Die Kennung hängt an der Hardware und ändert sich nie. Für Automationen nimmst du deshalb die Befehle unten, die am Namen hängen.

## Die Uhrzeit {#uhrzeit}

Die Displays haben keine Uhr, die einen Stromausfall übersteht. Die Zeit für die [Uhr](/objekte/uhr) bekommen sie deshalb über den Broker, auf `schaltli/clock`:

- Die Nachricht ist die Ortszeit mit ihrer Abweichung von UTC, etwa `2026-12-06T10:25:00+01:00`, im Sommer `+02:00`. Die Abweichung ist Pflicht, denn an ihr hängen Zeitzone und Sommerzeit. Bruchteile einer Sekunde dürfen dabei sein. `Z` heisst, die Uhr zeigt UTC. Eine Zeit ohne Abweichung verwirft das Display.
- Sie bleibt nicht liegen (nicht retained). Eine liegengebliebene Zeit würde ein Display, das Stunden später startet, auf eine alte Zeit stellen.
- Wer die Zeit schreibt, tut das zu jeder vollen Minute und einmal beim Start. Ein Display, das sich mit dem Broker verbindet, fragt mit einer leeren Nachricht auf `schaltli/clock/get`; wer zuhört, antwortet sofort auf `schaltli/clock`.
- Ohne neue Nachricht zählt das Display weiter, bis es neu startet. Es weicht dabei um weniger als zwei Sekunden am Tag ab.

Auf dem Pekaway-System schreiben die [VanPi-Brücke](/betrieb/vanpi-bruecke) und der [Recorder](/betrieb/daten#verlauf) die Zeit, beide antworten auch auf die Frage. Zwei Quellen stören sich nicht. Ohne Pekaway nimmst du Home Assistant oder Node-RED, siehe [Die Uhrzeit aus Home Assistant oder Node-RED](/designer/mqtt-beispiele#uhrzeit).

## Display und Neustart per Befehl {#befehle}

Jedes Gerät hört auf Befehle an seinen [Namen](/geraete/einrichten#name). So schaltest du Displays aus Home Assistant oder Node-RED aus und ein, dimmst sie oder startest eines neu.

| Topic | Bedeutung |
|---|---|
| `schaltli/cmnd/device/<Name>` | ein Befehl an dieses Gerät, bleibt nicht liegen |
| `schaltli/cmnd/device/all` | derselbe Befehl an alle Geräte, ausser `restart` |
| `schaltli/state/device/<Name>/display` | was das Display gerade tut: `on`, `off`, `dim 30` oder `idle` (es zeigt seinen [Nachtscreen](/geraete/einrichten#nachtscreen)). Bleibt liegen, das Gerät meldet es selbst. |

Die Befehle sind einfacher Text:

- `display-off`: Das Display wird dunkel, auch vom Nachtscreen aus. Eine Berührung weckt es wieder.
- `display-on`: Das Display geht an wie bei einer Berührung. Danach gilt wieder <span class="ui fw">Idle after</span>.
- `idle`: Das Gerät tut sofort, was sonst nach <span class="ui fw">Idle after</span> kommt: Es zeigt seinen Nachtscreen oder wird dunkel, je nach <span class="ui fw">Then</span>.
- `dim 30`: Helligkeit 30 Prozent, erlaubt sind 0 bis 100. Sie bleibt, bis das Gerät neu startet, auch wenn das Display zwischendurch ausgeht. `dim 0` schaltet aus und behält die letzte Helligkeit, `dim 100` ist volle Helligkeit. Auf dem Nachtscreen gilt `dim` nur bis zum Aufwecken.
- `restart`: Das Gerät startet neu, die Android-App startet sich neu.

Nachts alle Displays aus, morgens wieder an:

```bash
mosquitto_pub -h localhost -t schaltli/cmnd/device/all -m display-off
mosquitto_pub -h localhost -t schaltli/cmnd/device/all -m display-on
```

Oder um 22 Uhr alle auf ihren Nachtscreen; wer keinen hat, wird dunkel:

```bash
mosquitto_pub -h localhost -t schaltli/cmnd/device/all -m idle
```

Dimmen können das 4", der Knob, der T-Encoder Pro und die Android-App. Das 4.3B und das 7" kennen nur an und aus, ihr Hintergrundlicht hängt an einer Schaltleitung: Bei `dim` mit mehr als 0 leuchten sie voll und melden `on`. Der PaperS3 hat kein Licht und behält sein Bild ohne Strom. Er nimmt `restart`, `idle` und `display-on` an und meldet `on` oder `idle`, nie `off`.

Benennst du ein Gerät um, hört es nur noch auf das neue Topic, und sein Zustand steht unter dem neuen Namen. Befehle, die auf dem Broker liegen geblieben sind («retained»), führt kein Gerät aus. Sonst würde ein liegengebliebenes `restart` es nach jedem Start wieder neu starten. Die Einstellungs-PIN schützt die Befehle nicht: Wer auf den Broker schreiben darf, kann ohnehin ein Projekt übertragen.

## Mithören {#mithoeren}

Auf dem Pekaway-System zeigt dieser Befehl alles, was bei Schaltli passiert:

```bash
mosquitto_sub -h localhost -t 'schaltli/#' -v
```

So siehst du, ob die VanPi-Brücke Werte liefert, ob sich ein Gerät meldet und was ein Schalter schickt.

## Ein anderer Broker

Du kannst Schaltli auch mit einem anderen Broker betreiben, siehe [Ohne Pekaway](/installieren/ohne-pekaway). Er braucht dann ebenfalls einen WebSocket-Zugang auf Port 9001, auf demselben Rechner wie der Designer. Die Geräte trägst du in ihren [Einstellungen](/geraete/einrichten#broker-eintragen) auf diesen Broker um.
