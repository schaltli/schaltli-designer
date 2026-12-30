# Auf ein Gerät übertragen

<span class="ui">File</span> › <span class="ui">Deploy to Device</span> schickt das Projekt auf ein Gerät. Das Gerät holt es sich vom Designer, prüft es und startet damit neu.

<Screenshot narrow name="deploy-dialog" alt="Der Dialog Deploy to Device mit ausgewähltem Board" />

## Das Gerät wählen

Der Dialog verbindet sich mit dem Broker und listet alle Geräte, die sich dort melden. Oben stehen die, für die das Projekt gemacht ist, darunter die übrigen mit dem Vermerk <span class="ui">Other device</span>. Jedes Gerät steht mit seinem [Namen](/geraete/einrichten#name) da, bei einem Android-Handy steht klein das Modell dahinter.

- Ein grünes WLAN-Zeichen heisst: Das Gerät ist online.
- <span class="ui">offline</span>: Das Gerät ist gerade nicht erreichbar. Übertragen geht erst, wenn es wieder online ist. Wählst du es aus, nennt der Dialog, was zu prüfen ist: Das Gerät muss eingeschaltet sein, im selben Netz wie der Designer hängen und als Broker die Adresse eingetragen haben, die der Dialog angibt, zum Beispiel `192.168.8.107:1883`. Etwas auf Vorrat zu schicken, das ein Gerät erst Tage später übernimmt, ist bewusst nicht möglich.

Unter der Liste steht beim gewählten Gerät, welches Projekt darauf läuft und wann es exportiert wurde: <span class="ui">Project on it:</span> mit Name und Datum.

### Umbenennen {#umbenennen}

Beim gewählten Gerät steht <span class="ui">Name:</span> mit seinem Namen und daneben <span class="ui">Rename</span>. Der Knopf erscheint nur bei einem Gerät, das online ist und dessen Firmware Namen kennt. <span class="ui">Rename</span> öffnet ein Feld mit dem jetzigen Namen. Es gelten dieselben Regeln wie am Gerät: kleine Buchstaben, Ziffern und Bindestrich, höchstens 31 Zeichen. Der Dialog sagt, wenn etwas nicht passt, und auch, wenn ein anderes Gerät, das online ist, den Namen schon trägt. Den Namen eines Geräts, das offline ist, darfst du nehmen, so ersetzt du ein Display durch ein neues.

Vor dem Speichern nennt der Dialog, wohin die Befehle an das Gerät danach gehen: Mit dem Namen ändert sich das Topic, zum Beispiel von `schaltli/cmnd/device/kueche` zu `schaltli/cmnd/device/kueche-oben`. Passe deine Automationen entsprechend an. <span class="ui">Save</span> schickt den Namen ans Gerät, das ihn noch einmal prüft und dann übernimmt. <span class="ui">Cancel</span> lässt alles, wie es war.

Die Einstellungs-PIN des Projekts schützt das Umbenennen nicht. Wer auf den Broker schreiben darf, kann ohnehin ein Projekt übertragen.

### Ein anderes Gerät

Ein Projekt ist für ein bestimmtes Gerät gemacht, mit dessen Bildschirmgrösse und Ausrichtung. Auf ein anderes Gerät überträgt der Dialog es nicht: Ein Projekt für den 4.3B mit 800×480 Pixeln wäre auf einem Tablet abgeschnitten oder winzig, und Teile würden fehlen.

Wählst du ein Gerät mit <span class="ui">Other device</span>, sagt der Dialog, für welches Gerät das Projekt gemacht ist. Mit <span class="ui">Switch this project to</span> stellst du das Projekt auf das gewählte Gerät um, wie unter <span class="ui">Settings</span> › <span class="ui">Device</span>. Bildschirmgrösse, Schriften und Tasten kommen dann vom neuen Gerät, deine Objekte bleiben, wo sie sind. Hat sich die Grösse geändert, sagt der Dialog das: Prüf deine Screens, bevor du überträgst, denn Objekte können jetzt ausserhalb liegen. <kbd>Strg</kbd>+<kbd>Z</kbd> nimmt das Umstellen zurück.

Unter der Liste steht, von welcher Adresse die Geräte Projekt und Firmware herunterladen. Normalerweise findet der Designer sie selbst. Läuft er in einer VM mit NAT, trägst du mit <span class="ui">Change address</span> die richtige ein, siehe [Designer in einer VM](/betrieb/verbindungen#vm). Gibt der Server die Adresse mit `SCHALTLI_DEVICE_ADDRESS` vor, steht das dort, und ändern lässt sie sich nur auf dem Server, siehe [Designer in Docker](/betrieb/verbindungen#docker).

## Übertragen

Wähle das Gerät. Unter der Liste steht in einer Zeile, welche Firmware es hat und was <span class="ui">Deploy</span> tun wird, etwa «Firmware fw-2026.10.04.2 · Deploy installs fw-2026.10.09.1 first». Bringt der Designer eine neuere Firmware mit, als das Board hat, spielt er sie zuerst auf, wartet, bis das Board mit ihr zurück ist, und überträgt dann das Projekt. Der Knopf heisst dann <span class="ui">Update & Deploy</span>. Eine neuere Firmware, etwa eine Testversion, ersetzt er dabei nie durch eine ältere. Mehr dazu unter [Firmware-Updates](/geraete/firmware-updates).

Eine selbst gebaute Firmware ersetzt der Designer nicht ungefragt. Als selbst gebaut gilt sie, wenn sie Commits oder nicht eingecheckte Änderungen über einer Version trägt oder gar keinen Versionsnamen hat. Die Zeile sagt dann <span class="ui">own build</span>, und neben <span class="ui">Deploy</span> steht <span class="ui">Update & Deploy</span>. Mit <span class="ui">Deploy</span> geht nur das Projekt aufs Board, und deine Firmware bleibt. Mit <span class="ui">Update & Deploy</span> spielt der Designer zuerst seine eigene auf, und was du an deiner geändert hast, ist weg. Braucht das Projekt die Firmware des Designers, bleibt nur <span class="ui">Update & Deploy</span>, und die Zeile sagt, dass sie deine ersetzt.

Darunter können Hinweise stehen. Hat das Projekt keinen Button und keine Taste mit <span class="ui">Open device settings</span>, steht dort «No settings button - the device opens its settings only through its setup hold». Die Einstellungen des Geräts erreichst du dann nur mit seiner Geste, siehe [Später wieder in die Einstellungen](/geraete/einrichten#spaeter-wieder-in-die-einrichtung). Kennt die Firmware oder App des gewählten Geräts noch keine Geräteeinstellungen, sagt der Dialog, dass der Button und die <span class="ui">Settings PIN</span> dort nichts tun. Übertragen kannst du in beiden Fällen.

Liest das Projekt den [Akku des Displays](/designer/topics#akku) und kann das gewählte Gerät ihn nicht messen, steht das ebenfalls hier. Auch dann kannst du übertragen, nur bleibt die Stelle auf dem Screen leer. Hilft eine neuere App, sagt der Hinweis das. Ein Board, dem dafür nur die neuere Firmware fehlt, bekommt sie zuerst.

Klick auf <span class="ui">Deploy</span>. Vorher speichert der Designer das Projekt, denn was auf einem Gerät läuft, soll auch im Designer liegen. Hat das Projekt noch keinen Namen, fragt er zuerst danach, wie beim ersten [Speichern](/designer/projekte#speichern). Brichst du dort ab, wird nichts übertragen.

Danach zeigt der Dialog, was gerade läuft, wie weit es ist und wie lange es schon dauert. Darunter sammelt er die Schritte, vom Laden bis zur Rückkehr des Geräts.

Auf dem Waveshare 4", 4.3B und 7" kündigt das Display an, dass es dunkel wird, und bleibt dann bis zum Neustart schwarz. Lass das Gerät eingeschaltet und starte es nicht neu, es arbeitet weiter. Hört der Designer 30 Sekunden lang nichts vom Gerät, steht das im Dialog. Warte dann noch ein paar Minuten.

Schliesst du den Dialog, während etwas läuft, fragt er nach. Mit <span class="ui">Keep watching</span> bleibt er offen. Mit <span class="ui">Close anyway</span> siehst du nicht mehr, wie es ausgeht, und ein Projekt, das noch nicht unterwegs ist, wird nicht mehr übertragen.

Oben steht jeweils der Stand:

| Anzeige | Bedeutung |
|---|---|
| <span class="ui">Downloading</span> | das Gerät lädt das Projekt |
| <span class="ui">Verifying</span> | es prüft das Projekt |
| <span class="ui">Applying</span> | es entpackt und übernimmt das Projekt; der Balken zeigt, wie weit. Auf dem Waveshare 4" dauert das bei einem grossen Projekt gut eine Minute |
| <span class="ui">Rebooting</span> | es startet neu; der Dialog wartet, bis es wieder da ist |
| <span class="ui">Deploy successful</span> | das Board ist mit dem neuen Projekt zurück, fertig |
| <span class="ui">Done</span> | fertig (Android-App, ohne Neustart) |
| <span class="ui">Already up to date</span> | das Gerät hat genau dieses Projekt schon |
| <span class="ui">Device is busy with another deploy</span> | es ist noch mit einer anderen Übertragung beschäftigt |
| <span class="ui">Failed</span> | etwas ging schief, darunter steht der Grund |

<Screenshot narrow name="deploy-fertig" alt="Der Dialog meldet Deploy successful" />

Kommt ein Board nach dem Neustart nicht innerhalb von drei Minuten zurück, sagt der Dialog das. Antwortet das Gerät nicht innerhalb von 30 Sekunden, nimmt der Designer den Auftrag zurück und meldet <span class="ui">The device did not respond</span>. Mit <span class="ui">Try again</span> versuchst du es noch einmal. Scheitert das Firmware-Update, wird das Projekt nicht übertragen, und das Board läuft mit seiner bisherigen Firmware weiter.

## Wenn der Dialog nicht überträgt

Übertragen wird nur, was das Gerät ganz zeigen kann. Lieber gar nichts als ein Projekt mit Lücken. Statt <span class="ui">Deploy</span> steht dann, woran es liegt und was zu tun ist:

- **Die Android-App ist zu alt** für Teile des Projekts, etwa Popups oder den Navigator. Aktualisiere die App, der Dialog verlinkt sie.
- **Die Firmware ist zu alt, und der Designer bringt keine neuere mit.** Spiel eine neuere über den [Flasher](/geraete/flashen) auf.
- **Das Gerät kennt einen Objekttyp gar nicht**, etwa einen Navigator auf dem runden Knob. Der Dialog nennt ihn. Entferne ihn aus dem Projekt oder wähle ein anderes Gerät.
- **Das Gerät kennt keine Screens über oder unter anderen.** Der Dialog nennt die Screens ausserhalb der Hauptreihe. Bringt der Designer eine Firmware mit, die sie kennt, spielt er sie zuerst auf. Sonst holst du die Screens in die Hauptreihe, siehe [Screens über- und untereinander](/designer/screens#position).

## Nach dem Übertragen

In den [Versionen](/designer/versionen) ist die übertragene Version mit dem Gerät markiert, in der Projektliste steht es beim Projekt. Ausserdem behält das Gerät eine Kopie des Projekts, die du später zurückholen kannst.

Unten im Dialog steht, welcher Designer, welche Systemgeneration und welche Firmware-Version hier laufen. Das hilft, wenn etwas nicht zusammenpasst.
