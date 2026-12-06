# Waveshare ESP32-S3-Touch-LCD-4.3B

Ein Farbdisplay mit 800 × 480 Pixeln und Touch, gross genug für eine ganze Übersicht: Tanks, Batterie, Licht und Dimmer auf einem Screen. Der 4.3B lässt sich direkt an das 12-V-Bordnetz des Vans anschliessen, ohne Netzteil und ohne USB-Adapter.

<Screenshot narrow name="geraet-waveshare-touch-lcd-4v3b.webp" alt="Tankanzeige und Lichtschalter auf dem 4.3B" caption="Der Screen im Designer, im Rahmen des 4.3B." />

## Auf einen Blick

| | |
|---|---|
| Display | 800 × 480 Pixel, Farbe |
| Bedienung | Touch |
| Strom | 7–36 V an den Schraubklemmen auf der Rückseite, oder USB-C |
| Schriften | Roboto, Inter und Roboto Condensed, mit 16 Graustufen, siehe [Schriftgrössen und Typografie](/objekte/anzeigen#stile) |
| Im Designer | «Waveshare ESP32-S3-Touch-LCD-4.3B» |
| Einstellungen | ohne Button dafür: einen Finger fünf Sekunden still auf das Display halten |

## Strom aus dem Bordnetz

Die Schraubklemmen auf der Rückseite nehmen 7 bis 36 Volt. Das 12-V-Netz des Vans kannst du also direkt anschliessen, ein 24-V-Netz ebenso. Achte auf die richtige Polung und sichere die Leitung ab, wie jeden anderen Verbraucher im Bordnetz. Zum Flashen und Ausprobieren am Schreibtisch reicht USB-C.

## Bedienung

Wischgesten belegst du im Designer in den Eigenschaften des Screens unter <span class="ui">Swipe navigation</span>. Beim Wischen folgt die Seite dem Finger. Buttons zeigen beim Antippen ihren gedrückten Zustand.

Der 4.3B erkennt zwei Finger, also kannst du auch <span class="ui">Pinch in</span> und <span class="ui">Pinch out</span> belegen. Ein [Diagramm](/objekte/anzeigen#chart) mit <span class="ui">Scrolling</span> ziehst du seitwärts durch die Zeit. Es folgt dem Finger und rastet beim Loslassen ab 24 Stunden auf ganze Tage ein. Ein Wisch, der auf einem solchen Diagramm beginnt, wechselt den Screen nicht.

Nach einer Weile ohne Berührung geht das Display aus. Die erste Berührung weckt es nur, sie schaltet nichts. Wer nachts nach dem dunklen Display greift, löst also nicht versehentlich etwas aus. Wie lange das Display an bleibt und welcher Screen danach kommt, stellst du in den [Einstellungen des Geräts](/geraete/einrichten#geraet) ein. Statt dunkel zu werden, kann es auch einen [Nachtscreen](/geraete/einrichten#nachtscreen) zeigen.

## Die Einstellungen öffnen

Die [Einstellungen](/geraete/einrichten) öffnet ein Button oder eine Taste, die im Designer mit <span class="ui">Open device settings</span> belegt ist. Hat das Projekt keinen solchen Button, halte einen Finger fünf Sekunden still irgendwo auf den Bildschirm. Nach drei Sekunden erscheint <span class="ui fw">Settings in</span> mit einem Countdown. Bewegt sich der Finger, beginnt die Zeit von vorn, und lässt du vorher los, passiert nichts.

## Wenn das WLAN fehlt

Findet der 4.3B sein WLAN nicht, zeigt er seine Einstellungen, mit dem Netz in der Zeile <span class="ui fw">WiFi</span>, und versucht es weiter. Ist das WLAN wieder da, kommt auch das Projekt zurück. Hat sich das WLAN geändert, trägst du dort das neue ein.

## Ohne Projekt

Hat der 4.3B noch kein Projekt, zeigt er seine Einstellungen mit <span class="ui fw">No project yet - build a screen in the designer and deploy it.</span> Ob Display und Touch richtig arbeiten, zeigt dort das [Testbild](/geraete/einrichten#testbild).
