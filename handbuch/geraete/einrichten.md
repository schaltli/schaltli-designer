# WLAN und MQTT einrichten

Ein frisch geflashtes Gerät kennt weder dein WLAN noch deinen Broker. Beides trägst du auf seinem eigenen Display ein, in den Einstellungen des Geräts. Ein Handy oder einen Computer brauchst du dazu nicht. Die [Android-App](/geraete/android#mit-dem-broker-verbinden) hat dieselben Einstellungen, nur gehört das WLAN dort Android.

## Die Hauptseite

Hat ein Gerät kein WLAN oder noch kein Projekt, öffnet es seine Einstellungen von selbst. Oben steht gross <span class="ui fw">Schaltli is running</span>. Fehlt das Projekt, folgt darunter <span class="ui fw">No project yet - build a screen in the designer and deploy it.</span> Klein steht da auch <span class="ui fw">Version: …</span> mit der Firmware, auf den eckigen Displays unten links. Dazu kommen zwei noch kleinere Zeilen. Die erste nennt, woraus das Gerät besteht: Chip und Revision, Flash und PSRAM, beim 4.3B und beim 4" auch den Touch-Controller mit seiner Firmware. Boards derselben Sorte unterscheiden sich darin manchmal. Die zweite, <span class="ui fw">Starts: …</span>, zählt, wie oft das Gerät gestartet ist: nach dem Einschalten (power-on), nach einem Absturz (crash) und nach einem Spannungseinbruch (brownout). Neustarts nach einem Deploy zählt sie nicht. Ist das Gerät schon einmal abgestürzt, steht dahinter, an welcher Stelle. Der Waveshare 4" und das PaperS3 haben noch eine dritte solche Zeile, <span class="ui fw">Display battery: …</span>, mit der Spannung und dem geschätzten Ladestand ihres [Akkus](/designer/topics#akku). Hängt keiner am Display, steht dort <span class="ui fw">none</span>. Meldest du einen Fehler, leg deshalb ein Foto dieser Seite bei.

Es folgen fünf Einträge. <span class="ui fw">WiFi</span> und <span class="ui fw">MQTT</span> zeigen gleich, ob alles läuft, grün oder rot:

- <span class="ui fw">Change name</span>: der [Name des Geräts](#name). Ein Tippen ändert ihn.
- <span class="ui fw">WiFi</span>: das WLAN und die IP-Adresse, grün, wenn das Gerät verbunden ist. Rot steht dort <span class="ui fw">Not set up</span>, solange keines eingetragen ist, oder dass das gespeicherte WLAN nicht antwortet.
- <span class="ui fw">MQTT</span>: Broker und Port, grün mit <span class="ui fw">connected</span>, rot mit <span class="ui fw">Not set up</span> oder <span class="ui fw">not reachable</span>.
- <span class="ui fw">Display</span>: wann das Display ausgeht, welcher Screen dann kommt, und die Tastatur.
- <span class="ui fw">Test pattern</span>: ein [Testbild](#testbild).

Ganz unten startet <span class="ui fw">Restart</span> das Gerät neu. <span class="ui fw">Close</span> geht zurück ins Projekt; ohne Projekt gibt es den Knopf nicht. Auf den eckigen Displays läuft ein schmaler Rahmen aus Farbbalken um alle vier Kanten. Ist das Bild verschoben oder sind Farben vertauscht, siehst du es dort beim ersten Start.

Ein Tippen öffnet einen Eintrag, jede Seite führt mit <span class="ui fw">Back</span> oben links zurück. Auf dem Knob und dem T-Encoder Pro geht es auch mit dem Drehring: Jede Raste schiebt einen Rahmen zum nächsten Eintrag, und ein Tippen neben die Einträge wählt den umrandeten aus. Beim T-Encoder Pro tut das auch ein Druck auf den Ring. Tippst du direkt auf einen Eintrag, wirkt dieser.

## WLAN eintragen

<span class="ui fw">WiFi</span> listet die WLANs, die das Gerät findet, mit ihrer Signalstärke. Das aktuelle ist markiert. Fehlt deines, sucht <span class="ui fw">Scan</span> noch einmal. Tippe auf dein WLAN und gib das Passwort auf der Tastatur ein. Eine Taste wirkt, sobald du sie berührst. Hast du dich weiter vorne vertippt, tippe in das Textfeld und zieh den Cursor mit dem Finger an die Stelle. Neue Zeichen kommen dort hinein, und <span class="ui fw">Del</span> löscht das Zeichen davor. Bei <span class="ui fw">OK</span> verbindet sich das Gerät, ohne Neustart. Klappt das, behält es das neue WLAN und zeigt wieder die Hauptseite. Stimmt das Passwort nicht, steht dort <span class="ui fw">Could not connect to</span> mit dem Namen des Netzes, und das Gerät bleibt im bisherigen WLAN.

## Broker eintragen

<span class="ui fw">MQTT</span> hat die Felder <span class="ui fw">Host</span> und <span class="ui fw">Port</span>. Ein Tippen auf ein Feld öffnet die Tastatur. Unter Host trägst du die IP-Adresse deines Pekaway-Systems ein, Port bleibt bei 1883. <span class="ui fw">More</span> zeigt <span class="ui fw">User</span> und <span class="ui fw">Password</span>. Die brauchst du nur, wenn dein Broker eine Anmeldung verlangt; ein Pekaway-System tut das nicht.

<span class="ui fw">Save</span> verbindet sich zuerst mit dem Broker. Erst wenn das klappt, behält das Gerät die neuen Angaben. Sonst steht dort <span class="ui fw">Could not connect to</span> mit Adresse und Port, und es bleibt beim bisherigen Broker. Der Broker muss also laufen, während du ihn einträgst. Verschlüsselt (TLS) spricht ein Gerät nicht mit dem Broker.

Danach erscheint das Gerät im Designer: beim Anlegen eines Projekts (<span class="ui">New Project...</span>) unter <span class="ui">Announced Devices</span> und im Dialog <span class="ui">Deploy to Device</span>. Mit dem ersten Deploy zeigt es dein Projekt.

## Name {#name}

Jedes Gerät hat einen eigenen Namen. Unter ihm meldet es sich im Router an (als Hostname), der Designer zeigt ihn im Dialog <span class="ui">Deploy to Device</span>, und unter ihm erreichen es [Befehle über MQTT](/betrieb/mqtt#befehle), etwa aus Home Assistant. Ab Werk heisst ein Board `schaltli-` und die Hardware-Adresse seines WLAN-Chips, zum Beispiel `schaltli-d0f74a9fc114`, die Android-App `android-` und eine Kennung des Handys.

Der Name gehört dem Gerät, nicht dem Projekt. Läuft dasselbe Projekt in der Küche und im Bad, heissen die beiden Displays trotzdem verschieden, zum Beispiel `kueche` und `bad`.

Zum Ändern tippst du auf der Hauptseite auf <span class="ui fw">Change name</span>, auf Knob und T-Encoder Pro geht es auch mit dem Ring. Es öffnet sich <span class="ui fw">Device name</span> mit der Tastatur. Erlaubt sind kleine Buchstaben ohne Umlaute, Ziffern und der Bindestrich, höchstens 31 Zeichen, und kein Bindestrich am Anfang oder Ende. Mehr lässt der Hostname eines Boards nicht zu. Was nicht passt, lehnt das Gerät ab und sagt warum, etwa <span class="ui fw">Only a-z, 0-9 and -</span> für «Küche». Eine leere Zeile stellt den Namen ab Werk wieder her. Das Gerät übernimmt den neuen Namen ohne Neustart und verbindet sich dafür kurz neu mit dem WLAN. In der Android-App heisst schon der Eintrag <span class="ui fw">Device name</span>, dort tippst du den Namen mit der Tastatur des Handys.

Einen Namen, den ein anderes Gerät gerade trägt, das online ist, nimmt das Gerät nicht an: <span class="ui fw">Another device is named the same</span>. Taucht ein solches Gerät später auf, etwa weil es eingeschaltet wird, steht der Name rot mit demselben Satz auf der Hauptseite. Umbenennen musst du eines von beiden selbst, von sich aus ändert kein Gerät seinen Namen.

Den Namen eines Geräts, das offline ist, darf ein anderes übernehmen. So ersetzt du ein defektes Display: Gib dem neuen denselben Namen wie dem alten, dann erreichen es alle Befehle und Automationen wie zuvor. Den Namen kannst du auch im Designer ändern, siehe [Umbenennen](/designer/deploy#umbenennen).

Die Fritzbox am Testplatz hat jeden neuen Namen nach dem Neuverbinden übernommen. Zeigt dein Router noch den alten, lösch den Eintrag des Geräts in seiner Geräteliste.

## Display {#geraet}

Diese Einstellungen gehören zum Gerät, nicht zum Projekt, und bleiben bei jedem neuen Projekt erhalten. Ein Tippen auf eine Zeile schaltet zum nächsten Wert.

- <span class="ui fw">Idle after</span>: so lange ohne Berührung, bis das Gerät ruht. Zur Wahl stehen 15 s (voreingestellt), 30 s, 1 min, 5 min, 15 min, 1 h und <span class="ui fw">Never</span>. Werte, die über MQTT ankommen, zählen nicht als Berührung.
- <span class="ui fw">Then</span>: was dann kommt. <span class="ui fw">Display off</span> (voreingestellt) macht das Display dunkel. Wählst du stattdessen einen Screen des Projekts, bleibt das Display an und zeigt ihn, den [Nachtscreen](#nachtscreen). Bei <span class="ui fw">Never</span> fehlt die Zeile.
- <span class="ui fw">Idle brightness</span>: wie hell der Nachtscreen leuchtet, 10, 25 (voreingestellt), 50 oder 100 Prozent. Die Zeile gibt es nur, wenn bei <span class="ui fw">Then</span> ein Screen steht, und nur auf Geräten, die dimmen können: Knob, T-Encoder Pro, 4" und Android. Das 4.3B und das 7" kennen nur an und aus und zeigen den Nachtscreen in voller Helligkeit.
- <span class="ui fw">On wake</span>: welcher Screen nach dem Aufwecken kommt. <span class="ui fw">Last screen</span> (voreingestellt) führt dorthin zurück, wo du zuletzt warst. Wählst du einen Screen, weckt das Gerät immer dort und startet auch dort. Ohne diese Wahl startet es auf dem ersten Screen der Hauptreihe. Nimm etwas Harmloses, zum Beispiel die Übersicht, damit ein versehentlicher Griff ans Display nichts Wichtiges auslöst.
- <span class="ui fw">Keyboard</span>: die Tastatur, die ein [Text field](/objekte/bedienen#text-field) öffnet, und auch die der Einstellungen selbst. <span class="ui fw">de-CH</span> ist QWERTZ mit ü, ö, ä und mit Shift è, é, à, <span class="ui fw">de-DE</span> QWERTZ mit ß, <span class="ui fw">en-US</span> QWERTY. Voreingestellt ist en-US. Stell sie zuerst um, wenn du dein WLAN-Passwort lieber auf QWERTZ tippst.
- <span class="ui fw">Wake mode</span>, nur auf den Waveshare-Boards 4", 4.3B und 7": wie das Display ausgeht und wieder angeht. <span class="ui fw">Normal</span> (voreingestellt) schaltet die Hintergrundbeleuchtung aus und beim Aufwecken wieder ein. <span class="ui fw">Panel restart</span> macht dasselbe und startet nach dem Aufwecken zusätzlich die Bildausgabe zum Panel neu. <span class="ui fw">Keep backlight</span> lässt die Beleuchtung an und zeigt Schwarz, das Display schimmert dann auch ausgeschaltet leicht. <span class="ui fw">System restart</span> startet beim Aufwecken das ganze Gerät neu. Das ist das gründlichste Mittel, dauert aber länger: Bis wieder aktuelle Werte erscheinen, muss sich das Gerät erst mit dem WLAN und dem Broker verbinden. Die drei letzten sind für ein Display gedacht, das nach dem Aufwecken statt des Screens farbige Balken zeigt. Läuft deines mit <span class="ui fw">Normal</span>, bleib dabei. Auf dem 4.3B und dem 7" setzt das Gerät das Panel bei <span class="ui fw">Normal</span> und <span class="ui fw">Panel restart</span> beim Aufwecken über dessen Reset-Leitung zurück, ausserdem einmal beim Start. Das soll die farbigen Balken verhindern, ohne dass du dafür etwas einstellen musst. Der <span class="ui fw">Wake mode</span> gilt nur, wenn das Display wirklich dunkel war. Vom Nachtscreen aus wechselt das Gerät nur den Screen und die Helligkeit.
- <span class="ui fw">Pixel clock</span>, nur auf dem 4.3B: der Takt, mit dem das Gerät das Bild ans Panel schickt. Voreingestellt ist <span class="ui fw">12 MHz (recommended)</span>, zur Wahl stehen auch 14 und 16 MHz. Ein schnellerer Takt stört das WLAN des Boards, bei 16 MHz lief es auf unserem 4.3B deutlich langsamer. Ändere den Wert nur, wenn dein Display beim Einschalten oder Aufwecken farbige Balken zeigt. Versuch zuerst 16 MHz, den Takt aus dem Beispiel von Waveshare. Verschwinden die Balken, aber das WLAN wird langsam, nimm 14 MHz. Der neue Takt gilt sofort, auch nach einem Neustart.

Mit <span class="ui fw">Test wake-up</span> unten auf der Seite probierst du den <span class="ui fw">Wake mode</span> gleich aus. Das Display geht für drei Sekunden aus und kommt dann mit dieser Seite wieder. Bei <span class="ui fw">System restart</span> startet das Gerät stattdessen neu und öffnet danach seine Einstellungen wieder. Berührst du es in der Zeit, geht es sofort wieder an, ausgelöst wird dabei nichts.

Auf dem PaperS3 stehen hier <span class="ui fw">Idle after</span>, <span class="ui fw">Then</span>, <span class="ui fw">On wake</span> und <span class="ui fw">Keyboard</span>. E-Paper behält sein Bild auch ohne Strom: <span class="ui fw">Display off</span> lässt dort einfach stehen, was gerade zu sehen ist.

## Nachtscreen {#nachtscreen}

Statt dunkel zu werden, kann ein Gerät nach <span class="ui fw">Idle after</span> einen Screen zeigen, etwa eine Uhr oder den Zustand der Alarmanlage. Den Screen baust du im Designer wie jeden anderen und wählst ihn auf dem Gerät bei <span class="ui fw">Then</span>.

![Ein Nachtscreen auf dem 4": eine Uhr im Stil VFD mit Datum auf Schwarz](/bilder/nachtscreen.png)

1. Leg im Designer einen neuen Screen an und setz eine [Uhr](/objekte/uhr) darauf, zum Beispiel im Stil <span class="ui">VFD</span> auf schwarzem Hintergrund. Helle Flächen blenden nachts.
2. Versteck den Screen mit <span class="ui">Hide screen</span> (siehe [Screens](/designer/screens)). Wischen, <span class="ui">Next screen</span> und der Navigator überspringen ihn dann, tagsüber kommt also niemand zufällig dorthin.
3. Übertrag das Projekt und wähl auf dem Gerät unter <span class="ui fw">Display</span> bei <span class="ui fw">Then</span> den neuen Screen.

Der Nachtscreen bleibt an, bis jemand das Display berührt. Diese erste Berührung weckt das Gerät nur und schaltet nichts: Wer im Halbschlaf danach greift, macht nicht aus Versehen das Licht an. Danach kommt der Screen von <span class="ui fw">On wake</span> in der normalen Helligkeit. Willst du den Nachtscreen selbst bedienen, wähl ihn bei <span class="ui fw">On wake</span> ebenfalls. Werte, die über MQTT ankommen, wecken das Gerät nicht; der Nachtscreen zeigt sie trotzdem laufend an.

Fehlt der gewählte Screen im Projekt, etwa weil du ihn gelöscht hast, wird das Display wie bei <span class="ui fw">Display off</span> dunkel. Bei <span class="ui fw">On wake</span> gilt dann <span class="ui fw">Last screen</span>. Kommt der Screen mit einem späteren Projekt zurück, gilt er wieder.

Über MQTT schickst du ein Gerät mit `idle` sofort auf seinen Nachtscreen, zum Beispiel alle Displays um 22 Uhr, siehe [Befehle an ein Gerät](/betrieb/mqtt#befehle).

Der T-Encoder Pro hat ein AMOLED, das sich einbrennen kann. Bleibt es 24 Stunden lang unberührt an, ob auf dem Nachtscreen oder bei <span class="ui fw">Never</span>, zeigt es stattdessen schwarz mit einem kleinen <span class="ui fw">Screen saver</span> / <span class="ui fw">touch to wake</span>, das jede Minute an eine andere Stelle wandert. Eine Berührung weckt es.

## Testbild {#testbild}

<span class="ui fw">Test pattern</span> zeigt ein Testbild wie früher im Fernsehen: Kreis und Gitter, Farbbalken, Verläufe in Rot, Grün und Blau, Graustufen und feine Streifen. Daran siehst du, ob das Display alles richtig zeichnet.

Jeder Finger auf dem Glas bekommt einen Kreis mit seiner Nummer und seinen Koordinaten, solange er liegt. So prüfst du, ob der Touch überhaupt reagiert, ob die Richtungen stimmen und ob du bis in die Ecken kommst. Der Knob und der T-Encoder Pro erkennen einen Finger, der PaperS3 zwei, die übrigen Boards bis zu fünf.

Zurück kommst du, wie es auf dem Bild steht, mit <span class="ui fw">Long press to go back</span>: einen Finger zwei Sekunden still halten. Ein kurzes Tippen zeichnet nur einen Kreis.

## Später wieder in die Einstellungen {#spaeter-wieder-in-die-einrichtung}

Über einem Projekt öffnest du die Einstellungen mit einem Button oder einer Taste, die im Designer mit <span class="ui">Open device settings</span> belegt ist. Im «VanPi-Starter (4")» ist das das Zahnrad in der Kopfzeile.

Hat das Projekt keinen solchen Button, öffnet eine Geste die Einstellungen:

- **Knob, T-Encoder Pro, 4.3B, 4", 7" und Android:** einen Finger fünf Sekunden still irgendwo auf das Display halten.
- **PaperS3:** einen Finger zehn Sekunden still auf das obere linke Viertel halten.

Ein Countdown mit <span class="ui fw">Settings in</span> und <span class="ui fw">Let go to cancel</span> zeigt, dass die Geste läuft. Lässt du vorher los, passiert nichts. In einem Projekt mit dem Button gilt die Geste nicht. Einen Regler darfst du dort also lange halten, ohne dass die Einstellungen aufgehen. Hat ein Projekt keinen solchen Button, warnt der Designer beim [Übertragen](/designer/deploy#ubertragen).

Findet das Gerät sein WLAN nicht mehr, öffnet es die Einstellungen von selbst und versucht es im Hintergrund weiter. Ist das WLAN zurück, zeigt es auch das Projekt wieder. Hat sich das WLAN geändert, trägst du unter <span class="ui fw">WiFi</span> das neue ein.

## PIN {#pin}

Hat das Projekt eine [Settings PIN](/designer/projekte#projekteinstellungen), fragt das Gerät mit <span class="ui fw">Enter the PIN</span> danach, bevor es die Einstellungen über dem Projekt öffnet, egal ob über den Button oder die Geste. Nach drei falschen PINs ist die Eingabe eine Minute gesperrt, das Gerät zeigt dann <span class="ui fw">Locked - try again in</span> mit den verbleibenden Sekunden.

Ohne Projekt gibt es keine PIN, die erste Einrichtung ist also immer frei. Hast du die PIN vergessen, schau im Designer in den Einstellungen des Projekts nach oder übertrag das Projekt noch einmal. Über USB lässt sie sich nicht zurücksetzen.

## Test interface on

Steht auf der Hauptseite rot <span class="ui fw">Test interface on</span>, ist die [Test-Schnittstelle](/betrieb/verbindungen#test-schnittstelle) eingeschaltet. Ein Tippen darauf schaltet sie aus. Wieder einschalten lässt sie sich nur über das USB-Kabel.
