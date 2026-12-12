# Erste Schritte

Diese Seite führt dich einmal durch alles: vom installierten Designer bis zu einem Screen mit Tankanzeige, Batterie, Lichtschalter und Dimmer, der auf einem Display im Van läuft. MQTT-Kenntnisse brauchst du dafür nicht, die Baugruppen erledigen das.

Als Beispiel dient der Waveshare 4.3B. Mit einem anderen Board oder einem [Android-Handy](/geraete/android) geht es genauso, nur das Einrichten des Geräts sieht etwas anders aus.

## 1. Designer installieren

Installiere den Designer auf deinem Pekaway-System, wie unter [Auf Pekaway](/installieren/pekaway) beschrieben, und öffne ihn im Browser unter `http://<IP-deines-Pekaway-Systems>:3000`.

Das Installationsskript richtet auch die VanPi-Brücke ein. Sie legt die Werte deines Vans auf den Broker.

## 2. Das Board vorbereiten

Ein neues Board bespielst du einmal über USB mit dem <a href="/flasher/" target="_self">Flasher</a>. Du brauchst dafür Chrome oder Edge auf einem Computer, die Einzelheiten stehen unter [Firmware flashen](/geraete/flashen).

Danach zeigt das Board seine Einstellungen, oben <span class="ui fw">Schaltli is running</span>. WLAN und Broker trägst du direkt auf dem Display ein:

1. Tippe auf <span class="ui fw">WiFi</span>, wähle das WLAN im Van, gib das Passwort auf der Tastatur ein und tippe auf <span class="ui fw">OK</span>. Das Board verbindet sich und zeigt wieder die erste Seite, die Zeile unter WiFi ist jetzt grün.
2. Tippe auf <span class="ui fw">MQTT</span>, trag unter <span class="ui fw">Host</span> die IP-Adresse deines Pekaway-Systems ein, <span class="ui fw">Port</span> bleibt bei 1883. Tippe auf <span class="ui fw">Save</span>. Steht unter MQTT grün <span class="ui fw">connected</span>, ist das Board beim Broker angemeldet.

Mehr zu den Einstellungen, etwa wann das Display ausgeht, steht unter [WLAN und MQTT einrichten](/geraete/einrichten). Ein Projekt zeigt das Board noch nicht, das kommt im nächsten Schritt.

## 3. Ein Projekt anlegen

Klick auf der Startseite des Designers auf <span class="ui">New Project...</span>. Der Dialog zeigt alle Geräte, für die du ein Projekt anlegen kannst. Unter <span class="ui">Server DDFs</span> stehen die Geräte, die der Designer mitbringt, unter <span class="ui">Announced Devices</span> die, die sich gerade beim Broker melden. Dein Board findest du an beiden Stellen.

<Screenshot name="start" alt="Der Dialog New Project mit den Gerätekarten" caption="Die Geräteauswahl: jedes Gerät eine Karte." />

Klicke doppelt auf die Karte des Waveshare 4.3B, gib dem Projekt einen Namen, etwa «Van», und klick auf <span class="ui">Create Project</span>. Der Editor öffnet sich mit einem leeren Screen in der Grösse des Displays, 800 × 480 Pixel. Das Projekt ist damit schon gespeichert. Spätere Änderungen speicherst du mit <kbd>Strg</kbd>+<kbd>S</kbd>.

<Screenshot name="editor" alt="Der leere Editor mit Screen-Liste, Palette, Canvas und Eigenschaften" caption="Links die Screens und daneben die Palette mit den Werkzeugen, in der Mitte der Screen im Rahmen des Geräts, rechts Objekte und Eigenschaften." />

## 4. Baugruppen auf den Screen setzen

Baugruppen sind fertig zusammengesetzte Elemente, die schon wissen, woher ihre Werte kommen. Der Reiter <span class="ui">Prebuilt</span> der [Palette](/designer/#palette) zeigt sie: alles, was auf dem Broker angekündigt ist, als Zeile mit seinem Namen, in einer Gruppe pro Gerät.

<Screenshot narrow name="baustein-menue" alt="Die Palette auf dem Reiter Prebuilt, im Suchfeld «licht», darunter das Gerät VanPi mit Leselicht und Licht" />

Klick auf «Frischwasser» und dann oben auf den Screen. Gefragt wird nichts: Die Anzeige kommt als Balken, mit dem Wert, den dein Tank gerade meldet. Die Baugruppe wird eine Karte über die ganze Breite des Screens: oben der Name und rechts der Wert in der Farbe von Wasser, darunter ein dünner Balken. Mehr dazu unter [Baugruppen](/designer/baugruppen).

Die Batterie setzt du gleich darunter, mit einem Klick auf ihre Zeile in der Palette und einem unter die Karte des Frischwassers. Auch sie geht über die ganze Breite. Das Licht setzt du darunter auf die linke Hälfte. Es kommt als Toggle Button mit seinem Namen in der Kachel. Den Leselicht-Dimmer trägst du daneben: Nach dem Klick auf seine Zeile hängt die Baugruppe am Mauszeiger. Halt <kbd>Alt</kbd> gedrückt und trag sie so neben das Licht, dass ihr linker Rand knapp rechts von dessen rechtem liegt. Lässt du los, rasten die beiden zu einer Tabelle zusammen und stehen nebeneinander. Der Dimmer ist ein Regler, sein Wert steht rechts neben dem Namen, bei 0 «Aus». Dann sieht dein Screen etwa so aus:

<Screenshot name="screen-fertig" alt="Der Screen mit Tankanzeige, Batterie, Lichtschalter und Dimmer" />

Die Zahlen im Editor sind Beispielwerte, damit du siehst, wie die Anzeige wirkt. Die echten Werte kommen erst in der Vorschau oder auf dem Gerät.

## 5. In der Vorschau prüfen

Klicke im roten Schalter unter dem Gerät auf <span class="ui">Preview</span>. Die Vorschau verbindet sich mit dem Broker und zeigt die echten Werte deines Vans. Rechts stehen unter <span class="ui">MQTT Topic Values</span> alle Werte, die der Screen gerade liest.

<Screenshot name="vorschau-live" alt="Die Live-Vorschau mit den echten Werten des Vans" caption="Live: der tatsächliche Füllstand und Ladezustand." />

::: warning In der Live-Vorschau wird wirklich geschaltet
Tippst du in der Vorschau auf den Schalter, geht das Licht im Van tatsächlich an oder aus. Zum gefahrlosen Ausprobieren wechsle oben in der Liste auf <span class="ui">Simulation</span>.
:::

<span class="ui">Designer</span> im selben Schalter bringt dich zurück in den Editor.

## 6. Aufs Board übertragen

Öffne <span class="ui">File</span> › <span class="ui">Deploy to Device</span>. Der Dialog zeigt alle Geräte, die sich beim Broker gemeldet haben, die für dieses Projekt passenden zuoberst. Ein Gerät heisst ab Werk `schaltli-` und eine Kennung, etwa `schaltli-0a1b2c3d4e5f`, bis du ihm [einen eigenen Namen](/geraete/einrichten#name) gibst. Wähle deines aus.

Unter <span class="ui">Firmware</span> siehst du, welche Firmware das Board hat und ob der Designer eine neuere mitbringt. Stimmen beide überein, steht dort <span class="ui">Up to date with the release.</span>

Darunter weist der Dialog darauf hin, dass dein Screen keinen Button für die Einstellungen des Boards hat. Für den Anfang ist das in Ordnung: Die Einstellungen öffnest du dann mit einem Finger, den du fünf Sekunden auf das Display hältst, siehe [Später wieder in die Einstellungen](/geraete/einrichten#spaeter-wieder-in-die-einrichtung).

<Screenshot narrow name="deploy-dialog" alt="Der Dialog Deploy to Device mit dem ausgewählten Board" />

Klicke auf <span class="ui">Deploy</span>. Das Board lädt das Projekt herunter, prüft es und startet neu. Der Dialog zeigt jeden Schritt. Das Display kann dabei dunkel werden. Lass das Board trotzdem eingeschaltet. Fertig ist es, wenn <span class="ui">Deploy successful</span> dasteht.

<Screenshot narrow name="deploy-fertig" alt="Der Dialog meldet Deploy successful: das Board ist mit dem Projekt zurück" />

Nach dem Neustart zeigt das Board deinen Screen, mit den Werten deines Vans. Tippst du auf den Schalter, geht das Licht an.

## Wie es weitergeht

- Ohne Board kannst du Screens auch nur [in der Vorschau ausprobieren](/einfuehrung/ausprobieren).
- Ein [altes Android-Handy](/geraete/android) wird mit der Schaltli-App zum zweiten Bedienteil.
- Jede Änderung überträgst du genauso: im Designer ändern, dann wieder <span class="ui">Deploy to Device</span>.
