# Waveshare ESP32-S3-Touch-LCD-4

Ein quadratisches Farbdisplay mit 480 × 480 Pixeln und Touch. Es ist kleiner als der [4.3B](/geraete/waveshare-4-3b) und passt auch dorthin, wo für ein breites Display der Platz fehlt. Wie der 4.3B hängt es direkt am 12-V-Bordnetz.

<Screenshot narrow name="geraet-waveshare-touch-lcd-4.webp" alt="Tankanzeige und Lichtschalter auf dem quadratischen 4-Zoll-Display" caption="Der Screen im Designer, im Rahmen des 4-Zoll-Displays." />

## Auf einen Blick

| | |
|---|---|
| Display | 480 × 480 Pixel, Farbe |
| Bedienung | Touch |
| Strom | 7–36 V an den Schraubklemmen auf der Rückseite, oder USB-C |
| Schriften | Roboto, Inter und Roboto Condensed, mit 16 Graustufen, siehe [Schriftgrössen und Typografie](/objekte/anzeigen#stile) |
| Im Designer | «Waveshare ESP32-S3-Touch-LCD-4» |
| Einstellungen | ohne Button dafür: einen Finger fünf Sekunden still auf das Display halten |

## Welches Board

Schaltli läuft auf der Ausführung, auf deren Rückseite «Rev 4.0» steht. Eine ältere V3 sieht von vorn gleich aus, bleibt mit der Schaltli-Firmware aber dunkel. Schau vor dem Kauf auf das Produktfoto der Rückseite oder frag beim Händler nach.

## Strom aus dem Bordnetz

Der grüne Klemmenblock auf der Rückseite nimmt 7 bis 36 Volt. Das 12-V-Netz des Vans kannst du direkt anschliessen, ein 24-V-Netz ebenso. Achte auf die Polung und sichere die Leitung ab wie bei jedem anderen Verbraucher. Zum Flashen und Ausprobieren am Schreibtisch reicht USB-C.

## Mit einem Akku {#akku}

Das Board hat einen Anschluss für eine einzelne Lithium-Zelle und lädt sie selbst, über USB-C wie über die Schraubklemmen. Prüfe vor dem Anstecken, ob Plus und Minus am Stecker der Zelle so liegen wie am Anschluss des Boards. Die Belegung ist nicht bei allen Zellen gleich, und verpolt kann das Board Schaden nehmen.

Wie voll die Zelle ist und ob sie lädt, kann ein Screen anzeigen, siehe [Der Akku des Displays](/designer/topics#akku). Den Ladestand schätzt das Display aus der Spannung, in Schritten von 5 %. Weil die Spannung beim Laden höher ist, springt der Wert, wenn du das Kabel ein- oder aussteckst. Nach dem Start dauert es etwa 20 Sekunden, bis das Display weiss, ob eine Zelle dran ist. So lange bleibt die Anzeige leer.

::: warning Noch nicht mit einer Zelle erprobt
Geprüft ist bisher nur, dass das Display ohne Zelle nichts anzeigt und vorgegebene Werte richtig zeichnet. Betreibst du eines mit Akku und die Anzeige stimmt nicht, hilft ein Foto der Hauptseite seiner [Einstellungen](/geraete/einrichten#die-hauptseite): In der Zeile <span class="ui fw">Display battery: …</span> steht die gemessene Spannung.
:::

## Bedienung

Bedient wird es wie der 4.3B. Wischgesten belegst du im Designer in den Eigenschaften des Screens unter <span class="ui">Swipe navigation</span>, und die Seite folgt beim Wischen dem Finger. Das Display erkennt zwei Finger, du kannst also auch <span class="ui">Pinch in</span> und <span class="ui">Pinch out</span> belegen. Ein [Diagramm](/objekte/anzeigen#chart) mit <span class="ui">Scrolling</span> ziehst du seitwärts durch die Zeit.

Nach einer Weile ohne Berührung geht das Display aus. Die erste Berührung weckt es nur, sie schaltet nichts. Wie lange es an bleibt und welcher Screen danach kommt, stellst du in den [Einstellungen des Geräts](/geraete/einrichten#geraet) ein. Statt dunkel zu werden, kann es auch einen [Nachtscreen](/geraete/einrichten#nachtscreen) zeigen.

## Der Starter {#starter}

Für dieses Display bringt der Designer eine [Vorlage](/designer/projekte#vorlagen) mit. Wählst du beim [neuen Projekt](/designer/projekte#ein-neues-projekt) unter <span class="ui">Start with</span> › <span class="ui">From template</span> den «VanPi-Starter (4")», hat das Projekt sofort die Screens aus dem Video zum Starter:

- Home mit zwei Tasten und den wichtigsten Werten
- Dimmer
- Power mit dem [Energiediagramm](/objekte/anzeigen#energiediagramm), darüber der Verlauf der Sonne, darunter der der Batterie
- Wasser mit den Tanks, darunter Ablassen mit der Kamera
- Klima mit der Heizung, darunter die Temperaturen
- MaxxFan
- Schalter mit allen acht Relais

Unten liegt der [Navigator](/objekte/anordnen#navigator), oben die Kopfzeile mit Uhr und Datum. Daneben stehen vier rote Warnungen, jede mit einem eigenen Symbol und an ihrem eigenen Platz: eine Schneeflocke bei Frost (innen unter 3 °C), eine Batterie unter 20 %, ein durchgestrichener Tropfen, wenn das Frischwasser unter 10 % fällt, und ein Tropfen mit Ausrufezeichen, wenn das Abwasser über 90 % steigt. Eine Warnung erscheint nur, solange ihr Wert die Grenze überschreitet. Kommt kein Wert, etwa weil kein Tank angeschlossen ist, bleibt ihr Platz leer. Rechts davon zeigt eine Flamme, dass die Heizung läuft, und ganz rechts schaltet ein Umschalter mit Sonne und Mond die ganze Anlage zwischen hell und dunkel um, siehe [Hell und dunkel](/designer/themes#hell-und-dunkel). Aufteilung und Aussehen haben CamperUI von Niklas Jester zum Vorbild.

Der Starter liest nur Topics unter `schaltli/`, also nur, was die [VanPi-Brücke](/betrieb/vanpi-bruecke) liefert. Was bei dir nicht angeschlossen ist, bleibt leer. Die Camera auf Ablassen hat noch keine Adresse, die trägst du bei ihr unter <span class="ui">URL</span> ein. Danach passt du das Projekt an deinen Van an wie jedes andere.

## Die Einstellungen öffnen

Die [Einstellungen](/geraete/einrichten) öffnet ein Button oder eine Taste, die im Designer mit <span class="ui">Open device settings</span> belegt ist. Hat das Projekt keinen solchen Button, halte einen Finger fünf Sekunden still irgendwo auf den Bildschirm. Nach drei Sekunden erscheint <span class="ui fw">Settings in</span> mit einem Countdown. Bewegt sich der Finger, beginnt die Zeit von vorn, und lässt du vorher los, passiert nichts.

## WLAN

Das WLAN dieses Boards ist schwächer als das des 4.3B und hängt davon ab, wie das Board liegt. Am Schreibtisch kamen die Daten fast neunmal schneller an, nachdem es nur umgedreht worden war. Für Werte und Schalter reicht der Empfang, ein Projekt hochzuladen dauert aber länger. Bau es nicht hinter Metall ein, und probier bei schwachem Empfang zuerst eine andere Lage aus, bevor du es festschraubst.

Findet das Board sein WLAN nicht, zeigt es seine Einstellungen, mit dem Netz in der Zeile <span class="ui fw">WiFi</span>, und versucht es weiter. Ist das WLAN wieder da, kommt auch das Projekt zurück. Hat sich das WLAN geändert, trägst du dort das neue ein.

Hat es noch kein Projekt, zeigt es seine Einstellungen mit <span class="ui fw">No project yet - build a screen in the designer and deploy it.</span> Ob Display und Touch richtig arbeiten, zeigt dort das [Testbild](/geraete/einrichten#testbild).
