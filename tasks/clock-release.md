# Release-Note: Uhr (#90), Entwurf

Nicht veröffentlicht. Für die nächste Firmware-Auslieferung und den Forums-Post.

## Neu: die Uhr

Ein neues Objekt, die <span class="ui">Clock</span>, zeigt die Uhrzeit, auf Wunsch mit Datum und Sekunden. Es gibt zehn Stile: sechs Zifferblätter im Stil der Instrumente (Messing, Roadster, Cockpit, Rallye, Gravur, Blau/Rot), dazu Modern, VFD, Klappziffern und eine Uhr als Text in einer Schrift des Projekts. Die Klappziffern klappen bei jedem Wechsel um; das lässt sich abschalten.

Die Displays haben keine eigene Uhr. Die Zeit kommt über MQTT auf `schaltli/clock`, jede Minute und wenn ein Display nach dem Start danach fragt. Auf dem Pekaway-System schreiben die VanPi-Brücke und der Recorder sie. Ohne Pekaway reicht eine Automation in Home Assistant oder ein Function-Knoten in Node-RED; beide stehen im Handbuch. Solange ein Display keine Zeit hat, zeigt die Uhr `--:--` und keine Zeiger.

Die Namen der Tage und Monate gibt es auf Deutsch, Englisch, Französisch und Italienisch, einstellbar unter <span class="ui">Date language</span>. Das PaperS3 zeigt nur Minuten.

## Entfernt: `schaltli/state/time` und `schaltli/state/date`

Die VanPi-Brücke schreibt diese beiden Topics nicht mehr und löscht sie einmal vom Broker. Wer sie in einem eigenen Text in der Kopfzeile zeigt, ersetzt den Text durch eine Uhr im Stil <span class="ui">Text</span>. Die Vorlage «VanPi-Starter» macht das bereits.

## Was dafür nötig ist

Designer, Firmware und Android-App in der neuen Version, dazu die VanPi-Brücke, vom Designer aus neu installiert.
