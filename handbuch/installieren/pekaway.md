# Designer auf Pekaway installieren

Der Designer läuft auf deinem Pekaway-System, neben allem, was dort schon läuft. Ein Skript erledigt die Installation, und dasselbe Skript holt später auch die Updates.

## Voraussetzungen

Ein übliches Pekaway-Image bringt alles mit. Das Skript prüft trotzdem zuerst, ob Folgendes vorhanden ist, und bricht mit einer Meldung ab, wenn etwas fehlt. Es installiert nichts davon selbst.

- Node.js und npm
- git
- nginx und Mosquitto als Systemdienste
- `sudo` ohne Passwort für den Benutzer, der das Skript startet

## Installieren

Du brauchst dafür nur die Adresse, unter der du dein Pekaway-Dashboard im Browser öffnest. Ob dein Pekaway einen eigenen Hotspot aufspannt oder an einem Router hängt, spielt keine Rolle: Unter dieser Adresse erreichst du auch alles Folgende. Internet braucht dein Pekaway allerdings, denn das Skript lädt den Designer herunter.

Es gibt zwei Wege, und beide starten dasselbe Skript. Der erste kommt ohne SSH aus.

### Über Node-RED

1. Öffne im Browser `http://<Adresse-deines-Pekaway>:1880`. Das ist der Node-RED-Editor deines Pekaway.
2. Kopiere den Flow unten mit dem Knopf oben rechts im grauen Kasten.
3. Öffne in Node-RED oben rechts das Menü (☰) und wähle «Import». Füge den Flow ins Textfeld ein, klicke «Import» und danach «Deploy».
4. Öffne dein Pekaway-Dashboard wie gewohnt. Im Menü steht jetzt der Tab «Schaltli». Neben «Installed» steht «not installed», darunter der Knopf «Install Schaltli».
5. Tippe auf «Install Schaltli» und bestätige mit «Install».
6. Nach ein paar Sekunden wechselt der Browser von selbst auf eine Seite, die zeigt, wie weit die Installation ist. Wenn sie fertig ist, erscheint an derselben Stelle der Designer. Bleibt der Browser im Dashboard, steht dort neben «Installed» «Installing...», und statt des Knopfs gibt es «Open the designer» und «Open updates». «Open the designer» öffnet dieselbe Seite.

<<< ../../deploy/node-red-install-flow.json

Die Installation läuft ab dem Tippen von selbst weiter, auch wenn du das Dashboard schliesst. Im Node-RED-Editor startet sie auch der Knopf links am Node «Install Schaltli» im Tab «Install Schaltli userflow», ohne Rückfrage. Meldet Node-RED zwischendurch, die Flows seien auf dem Server geändert worden, stammt das vom Skript: Es richtet gerade die VanPi-Brücke ein. Übernimm die Änderung mit «Merge».

Steht statt «The install runs» «The install script could not be downloaded», hat dein Pekaway kein Internet. Bei «The install did not start» steht der Grund gleich dahinter. Im Node-RED-Editor siehst du dasselbe unter dem Node «Started?»: grün «Started», rot «No download» oder «Not started».

Der Tab «Schaltli» bleibt im Dashboard. Ist die Installation fertig, zeigt er neben «Installed» die Version und darunter drei Knöpfe: «Open the designer», «Open updates» für die [Update-Seite](/geraete/firmware-updates#update-seite), auf der du auch die Geräte aktualisierst, und «Update Schaltli», das dasselbe Skript noch einmal startet. Auch danach wechselt der Browser auf die Seite mit dem Fortschritt. Ein Update des VanPi OS übersteht der Tab, denn sein Flow trägt «userflow» im Namen. Flows ohne dieses Wort löscht ein solches Update.

### Über SSH

Melde dich per SSH als Benutzer `pi` an. Unter Windows brauchst du dafür kein Zusatzprogramm: Öffne das Terminal und tippe `ssh pi@<Adresse-deines-Pekaway>`. Beim Passwort erscheint während des Tippens nichts, auch keine Sternchen. Das ist normal. Führe dann diesen Befehl aus:

```bash
curl -fsSL https://raw.githubusercontent.com/schaltli/schaltli-designer/main/deploy/pekaway-install.sh | bash
```

Setze kein `sudo` davor. Das Skript ruft `sudo` selbst auf, und zwar nur für die Schritte, die es braucht. Die Installation dauert einige Minuten, der Grossteil davon ist der Build. Wie weit sie ist, siehst du schon währenddessen im Browser unter der Adresse des Designers. Das Protokoll jedes Laufs liegt in `/home/pi/.schaltli/install.log`.

Installiert wird die neueste offizielle Version, Designer und Firmware passend zueinander. Den Tab «Schaltli» im Pekaway-Dashboard legt das Skript auch hier an, für die Updates und als Weg zum Designer.


## Was das Skript verändert

Das Skript fügt nur hinzu. Bestehende nginx-Seiten, Dienste und Mosquitto-Einstellungen fasst es nicht an.

1. Es klont den Designer nach `/home/pi/schaltli-designer`, schreibt `.env.local` mit `NEXT_PUBLIC_DEPLOY_ENABLED=true`, installiert die Abhängigkeiten und baut ihn. `.env.local` schreibt es nur, wenn die Datei noch nicht existiert; eigene Änderungen daran bleiben erhalten.
2. Es lädt die Firmware-Images für die Geräte herunter und prüft ihre Prüfsummen. Klappt das nicht, läuft der Designer trotzdem. Er bietet dann nur keine Firmware-Updates an, bis ein späterer Lauf die Images holt.
3. Es richtet die [VanPi-Brücke](/einfuehrung/#die-vier-teile) in Node-RED ein. Vorher sichert es alle bestehenden Flows nach `~/.node-red/flows.pre_schaltli_bridge_<Zeitstempel>.json`. Danach wartet es, bis die ersten Werte der Anlage auf dem Broker liegen.
4. Es legt in Node-RED den Tab «Install Schaltli userflow» an, oder bringt ihn auf den neuen Stand. Zu ihm gehört der Tab «Schaltli» im Pekaway-Dashboard.
5. Es legt den Systemdienst `schaltli-designer` an. Der startet den Designer auf Port 3000, nach jedem Neustart des Systems und nach einem Absturz.
6. Es legt eine nginx-Seite für den Namen `schaltli.peka.way` an, der noch nicht aufgelöst wird.
7. Es gibt Mosquitto einen zusätzlichen Zugang über WebSocket auf Port 9001. Den braucht der Browser, denn er kann nicht direkt über den normalen MQTT-Port 1883 sprechen. Die Geräte bleiben bei 1883.

::: info Kurze MQTT-Unterbrechung
Damit Mosquitto den neuen Port 9001 übernimmt, startet das Skript ihn beim ersten Mal neu. Für ein paar Sekunden sind alle MQTT-Verbindungen weg, auch die von anderen Diensten wie zigbee2mqtt. Sie verbinden sich von selbst wieder.
:::

## Den Designer öffnen

Am einfachsten tippst du im Tab «Schaltli» des Pekaway-Dashboards auf «Open the designer». Am Ende einer Installation per SSH nennt das Skript ausserdem die Adresse des Designers:

```
http://<IP-deines-Pekaway-Systems>:3000
```

Der Designer läuft nur, wenn ihn jemand braucht. Der erste Aufruf startet ihn, das dauert ein paar Sekunden. Nach 30 Minuten ohne Zugriff beendet er sich und gibt den Arbeitsspeicher wieder frei. Holt ein Gerät ein Projekt ab, startet es ihn genauso.

::: warning Kein Login
Designer und Broker fragen nach keinem Passwort, wie Pekaway selbst auch. Wer in deinem Van-WLAN ist, kann Projekte auf die Displays übertragen und über Schaltli schalten. Schütz das WLAN deshalb mit einem Passwort und gib es nur Leuten, denen du auch die Schalter im Van anvertraust.
:::

Der Designer spricht den Broker unter derselben Adresse an, auf Port 9001. Öffnest du den Designer also über die IP des Pekaway-Systems, findet er auch den Broker.

## Prüfen, was installiert ist

```bash
curl http://<IP-deines-Pekaway-Systems>:3000/api/version
```

Die Antwort nennt drei Dinge: den Stand des Designers, die Systemgeneration, die Designer und Firmware gemeinsam haben müssen, und die Firmware-Version, die dieser Designer mitbringt. Dieselbe Zeile steht unten im Dialog <span class="ui">Deploy to Device</span>.

## Aktualisieren

Öffne im Tab «Schaltli» des Pekaway-Dashboards «Open updates» und aktualisiere dort, siehe [Updates](/betrieb/updates). Oder tippe im selben Tab auf «Update Schaltli», oder führe per SSH denselben Befehl wie bei der Installation noch einmal aus. Das Skript holt den neuen Stand, baut neu, lädt die passende Firmware und bringt die VanPi-Brücke auf den neuen Stand. Einen laufenden Designer beendet es, der nächste Aufruf startet den neuen.

Hast du im Ordner `/home/pi/schaltli-designer` selbst Dateien geändert, bricht das Skript ab, statt deine Änderungen zu überschreiben. Mit `git status` in diesem Ordner siehst du, welche es sind.

::: tip Pekaway-Update
Ein Update des VanPi OS löscht alle Flows, die nicht «userflow» im Namen tragen. Die beiden Tabs von Schaltli, «Schaltli VanPi Bridge userflow» und «Install Schaltli userflow», behält es deshalb. Sind sie trotzdem weg, etwa nach einem frisch aufgespielten Image, bekommen die Geräte keine neuen Werte mehr, und im Dashboard fehlt der Tab «Schaltli». Importiere dann den Flow oben noch einmal und installiere mit dem Knopf, oder führe das Installationsskript per SSH aus. Beides richtet die Brücke und den Tab wieder ein.
:::
