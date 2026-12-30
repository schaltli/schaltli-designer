# MQTT-Topics

Alles, was ein Screen anzeigt oder schaltet, läuft über Topics auf dem MQTT-Broker. Ein Topic ist ein Name wie `schaltli/state/tank/1/level`, unter dem ein Wert liegt, etwa `62`. Die [Baugruppen](/designer/baugruppen) erledigen das von selbst für alles, was Geräte auf dem Broker ankündigen. Diese Seite ist für alles andere.

## Lesen und schalten

Schaltli trennt, was ist, von dem, was werden soll:

- Unter `schaltli/state/…` liegt der **Zustand**: der Füllstand, ob das Licht an ist. Diese Werte bleiben auf dem Broker liegen («retained»), damit ein Gerät nach dem Einschalten sofort den aktuellen Stand kennt.
- An `schaltli/cmnd/…` gehen **Befehle**: «Licht an», «Dimmer auf 40». Befehle bleiben nicht liegen.

Ein Schalter liest deshalb das eine Topic und schreibt in ein anderes. Er zeigt «an», wenn die Anlage meldet, dass das Licht an ist, nicht schon, wenn jemand getippt hat. So stimmt die Anzeige immer mit dem Van überein.

Wie das im Einzelnen abläuft, zeigt [MQTT an drei Beispielen](/designer/mqtt-beispiele) an einem Tank, einem Dimmer und einer Heizung.

## Topics im Projekt

Die Topics eines Projekts stehen unter <span class="ui">Settings</span> › <span class="ui">Topics</span>.

<Screenshot narrow name="einstellungen-topics" alt="Die Projekteinstellungen mit der Liste der Topics" caption="Die Topics, die die Baugruppen eingetragen haben." />

<span class="ui">Add Topic</span> trägt eines von Hand ein:

- <span class="ui">Topic Name</span>: der vollständige Name.
- <span class="ui">Type</span>: <span class="ui">Text</span>, <span class="ui">Numeric</span> für Zahlen oder <span class="ui">JSON</span>, wenn eine Nachricht mehrere Werte enthält.
- <span class="ui">Examples</span>: Beispielwerte. Der erste ist das, was der Editor anzeigt, damit du beim Gestalten etwas siehst. Die Simulation in der Vorschau benutzt sie auch.
- <span class="ui">Mock Responses</span>: nur für die [Simulation](/designer/vorschau#simulation). Hier legst du fest, wie ein Befehl beantwortet wird, etwa dass «on» auf dem Befehls-Topic den Zustand auf «on» setzt.
- Bei JSON zusätzlich <span class="ui">Subtopics</span>: die einzelnen Felder der Nachricht. <span class="ui">Detect from examples</span> liest sie aus den Beispielwerten.

<span class="ui">Remove unused topics</span> entfernt auf einmal alle Topics, die nichts im Projekt liest oder schreibt: kein Objekt, keine Aktion, kein Wert im Text und kein Combined topic. Die Zahl in Klammern sagt, wie viele es sind. Der Designer fragt nicht nach, <kbd>Strg</kbd>+<kbd>Z</kbd> holt sie zurück.

## Was auf dem Broker los ist {#topics-vom-broker-holen}

Der Designer hört im Hintergrund mit, sobald er mit dem Broker verbunden ist, und merkt sich jedes Topic, das vorbeikommt, mit seinen letzten 20 Nachrichten. Der Schalter <span class="ui">Listening</span> unten in der Statusleiste schaltet das aus und wieder ein, der Browser merkt sich die Wahl. Was der Designer gehört hat, behält er nur, solange der Tab offen ist. Ins Projekt kommt davon nichts von selbst: Ein Topic trägst du dort ein, wo du es brauchst, siehe [Ein Topic an ein Objekt binden](#ein-topic-an-ein-objekt-binden).

<span class="ui">Listen to Broker</span> oben rechts zeigt, was der Designer gehört hat. Der Punkt davor ist grün, solange er mithört. Links steht der Broker als Baum, eine Zeile pro Ebene, beim Öffnen ganz zugeklappt. Jeder Ast sagt, wie viele Topics und Nachrichten darunter liegen. So siehst du, wo viel los ist, bevor du etwas aufklappst. Kommt eine Nachricht, leuchten ihre Zeile und alle Äste darüber kurz auf, auch an einem zugeklappten Ast.

Ein Topic zeigt den Anfang seines letzten Werts und den Typ, den der Designer aus den Nachrichten erkennt. <span class="ui">retained</span> heisst, der Broker hielt den Wert schon bereit; <span class="ui">live</span>, er kam erst, als jemand ihn schickte. Mit <span class="ui">in project</span> markiert sind Topics, die das Projekt schon hat.

Klickst du ein Topic an, steht rechts der ganze Name, der letzte Wert, bei JSON eingerückt, und wann er kam. Darunter liegen die letzten Nachrichten, die du mit den Pfeilen oder per Klick durchgehst. Ist das Topic im Projekt, ersetzt <span class="ui">Use as examples</span> seine Beispielwerte durch diese Nachrichten. <kbd>Strg</kbd>+<kbd>Z</kbd> nimmt das zurück.

Das Feld <span class="ui">Filter topic or payload</span> sucht im Namen und im letzten Wert und klappt den Baum bis zu den Treffern auf. <span class="ui">Collapse all</span> klappt alles wieder zu.

Kündigen Geräte sich für Home Assistant an, sagt ein Hinweis über dem Baum, wie viele es sind. <span class="ui">Open Prebuilt ›</span> öffnet die Palette auf dem Reiter mit den [Baugruppen](/designer/baugruppen), die aus diesen Ankündigungen entstehen. Der Baum zeigt Topics, wie sie auf dem Broker liegen, auch die Ankündigungen selbst unter `homeassistant`; die Geräte und ihre Dinge findest du unter <span class="ui">Prebuilt</span>.

Der Designer verbindet sich selbst mit dem Broker auf dem Rechner, auf dem er läuft. Unter <span class="ui">Connection settings</span> stellst du einen anderen ein: <span class="ui">WebSocket URL</span> ist seine Adresse, <span class="ui">Discovery prefix</span> das Topic, unter dem sich Geräte für Home Assistant anmelden. Meist ist das `homeassistant`, und leer gilt genau das. <span class="ui">Connect</span> verbindet, merkt sich beides im Browser und hört von da an diesen Broker ab. Antwortet kein Broker, stehen die Felder mit der Fehlermeldung von selbst da. Sie bleiben stehen, bis eine Verbindung zustande kommt, auch wenn der Designer es im Hintergrund alle paar Sekunden neu versucht.

## Ein Topic an ein Objekt binden

In den Eigenschaften eines Objekts steht unter <span class="ui">Data</span>, welches Topic es liest und, bei Schaltern und Reglern, in welches es schreibt. Die Auswahl zeigt einen Baum mit einer Zeile pro Ebene, zugeklappt bis zum Topic, das gerade gewählt ist. Im Baum stehen die Topics des Projekts, mit ✓ markiert, und alles, was der Designer auf dem Broker gehört hat, jeweils mit dem letzten Wert. Ein Topic des Projekts, auf dem nichts kam, steht blass da, mit «not heard». <span class="ui">Project only</span> blendet alles andere aus.

Ins Suchfeld tippst du einen Teil des Namens, etwa `water` oder `tele/water`. Der Baum zeigt dann nur noch die Äste mit einem Treffer und ist bis zu ihnen aufgeklappt, egal auf welcher Ebene der Teil steht. Gesucht wird nur im Namen, nicht im Wert.

<kbd>Tab</kbd> ergänzt den Namen wie in einer Konsole. Grau hinter dem Getippten steht, was dazukommt. Aus `sch` wird so `schaltli`, so weit alle passenden Topics übereinstimmen. Gibt es danach mehrere Möglichkeiten, etwa `schaltli/` und `schaltli2/`, blättert jedes weitere <kbd>Tab</kbd> eine weiter und am Ende wieder zur ersten, <kbd>Shift</kbd>+<kbd>Tab</kbd> rückwärts. Ergänzt wird bis zum nächsten `/`. Das geht auch mitten im Namen: `heater` ergänzt in `schaltli/state/heater/status` weiter zu `heater/status`. Es muss aber am Anfang eines Abschnitts stehen. Passt kein Abschnitt, tut <kbd>Tab</kbd> nichts.

Wählst du ein gehörtes Topic, das noch nicht im Projekt ist, trägt der Designer es gleich ein: mit dem Typ, den er aus den Nachrichten erkannt hat, bei JSON mit den Feldern, und als Beispielwerte mit dem, was er gehört hat. Bei einem Schreib-Topic bleiben die Beispielwerte leer, denn was andere dorthin geschickt haben, ist kein Befehl dieses Screens. Ein <kbd>Strg</kbd>+<kbd>Z</kbd> nimmt Eintrag und Wahl zusammen zurück.

Gibt es das Topic noch nicht, weil gerade niemand darauf sendet, tippst du den ganzen Namen ins Suchfeld. Darunter steht dann <span class="ui">Add topic</span> mit dem Namen. Ein Klick auf einen der Typen dahinter trägt es ohne Beispielwerte ein und wählt es. Den Umweg über die Projekteinstellungen brauchst du dafür nicht. Ganz unten führt <span class="ui">Manage Topics...</span> trotzdem dorthin.

Auch die Suche nach einem Wert im Text, die <kbd>{</kbd> öffnet, zeigt die gehörten Topics, in derselben Liste wie die des Projekts und gleich markiert: ✓ für eines im Projekt, blass mit «not heard», wenn darauf nichts kam. Ohne Suchtext stehen die Topics des Projekts vorne. <kbd>Tab</kbd> ergänzt dort genauso. Wählst du ein gehörtes Topic, kommt es ebenso ins Projekt.

Bei einem JSON-Topic wählst du daneben das Feld. Ohne Wahl gilt <span class="ui">Whole payload</span>, die ganze Nachricht. Ein Feld schreibst du als Pfad: `temp`, `nested.temp` oder `readings[0].value`. Geschrieben wird immer die ganze Nachricht, deshalb gibt es bei Schreib-Topics keine Feldauswahl.

Liest ein Objekt ein Topic, das nicht im Projekt eingetragen ist, markiert der Designer es mit <span class="ui">unregistered</span>.

## Combined topics {#combined}

Manches hängt an mehr als einem Wert: Glatt wird es, wenn es friert und nass ist, Licht brennt im Van, sobald irgendeine Lampe an ist. Ein Combined topic fasst das zusammen. Es ist «ja», wenn alle oder irgendeine seiner Bedingungen zutreffen, und lässt sich danach überall lesen, wo ein Wert gelesen wird: in einem [Wert im Text](/objekte/anzeigen#platzhalter) und in einem [Icon mit Live](/objekte/anzeigen#icon). Das Gerät rechnet es selbst aus. Es schickt nichts an den Broker, und auf die Brücke oder Node-RED musst du dafür nicht zugreifen.

Unter <span class="ui">Settings</span> › <span class="ui">Topics</span> legt <span class="ui">Add combined topic</span> eines an. Gib ihm einen Namen ohne Leerzeichen. Dann wählst du, ob es ja ist, wenn alle (<span class="ui">all</span>) oder irgendeine (<span class="ui">any</span>) seiner Bedingungen zutreffen, und fügst mit <span class="ui">+ Add condition</span> Bedingungen hinzu. Eine Bedingung vergleicht einen Wert wie eine Regel in einem Wert im Text, mit `<`, `==`, «is yes» und so weiter.

Eine Bedingung darf auch ein anderes Combined topic lesen. So entsteht Schritt für Schritt, was sich in einem einzigen Formular nicht sagen liesse:

| Name | ist ja, wenn |
|---|---|
| `frost` | all: Aussentemperatur < 1 |
| `nass` | any: Regen is yes, Feuchte > 90 |
| `glaette` | all: `frost` is yes, `nass` is yes |

Solange noch nicht alle Werte angekommen sind, gilt: Bei «any» genügt ein Ja, bei «all» ein Nein. Sonst hat das Combined topic noch keinen Wert, und ein Text oder Icon, das es liest, zeigt seinen Eintrag für <span class="ui">No value yet</span>.

Ein Combined topic darf nicht über andere wieder auf sich selbst verweisen. Diese zirkuläre Referenz bietet die Auswahl gar nicht erst an. Steht sie trotzdem im Projekt, etwa nach einer Bearbeitung von Hand, zeigt der Designer sie rot und verweigert das Übertragen, bis du sie auflöst. Mehr als acht Stufen ineinander gehen ebenfalls nicht.

Ein Combined topic, das noch gelesen wird, lässt sich nicht löschen. Der Designer sagt dann, wer es liest. Benennst du es um, ziehen alle Verweise mit.

Ein Combined topic kann auch eine Zahl sein, die das Gerät aus einem anderen Wert umrechnet. Wähle dafür statt <span class="ui">all</span> oder <span class="ui">any</span> <span class="ui">a scaled number</span>. Es liest dann genau einen Wert (ein Topic, ein JSON-Feld oder ein anderes Combined topic), multipliziert ihn mit ×, teilt durch ÷, zählt + dazu und rundet auf <span class="ui">Decimals</span> Stellen. So werden aus Metern pro Sekunde Kilometer pro Stunde (× 18 ÷ 5) und aus Kelvin Grad Celsius (+ -273.15, mindestens zwei Stellen). Unter den Feldern steht, was aus dem Beispiel der Quelle wird. Ist der Wert keine Zahl, hat das Combined topic keinen Wert. Lesen können es ein Wert im Text und die Bedingung eines anderen Combined topic, etwa «windig, wenn km/h > 50». Auch Bar, Slider, Gauge und Dial können es zeigen: Eine Baugruppe setzt sie darauf, oder du wählst es in ihrem <span class="ui">Topic</span> unter <span class="ui">Combined topics</span>.

::: warning Ältere Firmware
Combined topics rechnen Knob, 4.3B, PaperS3 und die Android-App ab Systemgeneration 1.4 selbst. Mit älterer Firmware oder einer älteren App bleibt ein Wert im Text, der eines liest, leer. Ein Icon zeigt dort auf den Boards sein <span class="ui">Otherwise</span> und in der App gar keines. Beim Übertragen nennt der Dialog die betroffenen Objekte.

Ein Combined topic als skalierte Zahl und das <span class="ui">Send as</span> eines Sliders brauchen auf Knob, 4.3B und PaperS3 die Firmware fw-2026.10.28.1, in der Android-App Version 0.14.0. Ist ein Gerät älter, spielt der Designer beim Übertragen zuerst die neue Firmware auf oder bittet dich, die App zu aktualisieren, wie bei Local topics.
:::

## Local topics {#local}

Manche Werte gehen nur das Display etwas an, das sie zeigt: ob ein Screen das Energiediagramm als Flow oder als Sankey zeigt, welcher Teil einer Seite gerade offen ist. Als MQTT-Topic gälte so ein Wert für alle Displays im Van zugleich, und auf dem Broker müsste ihn jemand halten. Ein Local topic hält das Display selbst. Ein Schalter oder Button setzt es, und lesen kann es alles, was sonst ein Topic liest. Das Gerät verlässt es nie, es wird weder publiziert noch abonniert. So hat jedes Display seinen eigenen Wert.

Local topics stehen unter <span class="ui">Settings</span> › <span class="ui">Topics</span> in einer eigenen Liste, unter den Combined topics. <span class="ui">Add local topic</span> legt eines an:

- Der Name ist frei, ohne Leerzeichen, `#` und `+`, und kein anderes Topic darf ihn schon haben. Der Designer schlägt einen unter `local/` vor, damit man ihm ansieht, was er ist. Ob ein Topic lokal ist, entscheidet aber die Liste, in der es steht, nicht sein Name.
- Der Typ ist <span class="ui">text</span> oder <span class="ui">numeric</span>.
- <span class="ui">Initial value</span> ist der Wert, mit dem das Display startet, nach jedem Neustart und jedem Übertragen wieder. Ohne ihn hat das Topic zuerst keinen Wert, und ein Switcher zeigt sein erstes Panel.

In der Auswahl eines Objekts stehen Local topics wie alle anderen. Die [Vorschau](/designer/vorschau) hält sie in der Simulation und im Live-Modus gleich: Ein Tipp setzt den Wert sofort, auf den Broker geht nichts. Rechts in den Topic-Werten sind sie mit <span class="ui">local</span> markiert und lassen sich auch live ändern.

Trägt der Broker ein echtes Topic mit dem Namen eines Local topics, erreicht es das Display nicht. <span class="ui">Listen to Broker</span> markiert es mit <span class="ui">local topic</span> und sagt das über dem Baum.

::: warning Ältere Firmware
Knob, 4.3B und PaperS3 kennen Local topics ab der Firmware fw-2026.10.13.2, die Android-App ab Version 0.11.0. Eine ältere Version würde eines wie ein gewöhnliches Topic behandeln: Sie abonniert es auf dem Broker und publiziert, was ein Schalter hineinschreibt. Deshalb überträgt <span class="ui">Deploy</span> ein Projekt mit Local topics nur auf ein Gerät, das sie kennt. Ein älteres Board bringt der Designer vorher auf den neuen Stand. Bei der App bittet er um ein Update.
:::

## Der Akku des Displays {#akku}

Manche Displays laufen mit einem eigenen Akku, etwa das PaperS3 oder ein Handy mit der Android-App. Wie voll er ist, kann ein Screen anzeigen. Gemeint ist immer der Akku im Display oder am Display, nicht die Batterie des Vans: Deren Werte kommen über MQTT, wie alles andere auch.

Den Akku schaltest du unter <span class="ui">Settings</span> › <span class="ui">Topics</span> ein, mit <span class="ui">Display battery</span> im Abschnitt <span class="ui">This device</span>. Den Abschnitt gibt es nur, wenn das Gerät des Projekts seinen Akku messen kann. Das können der [Waveshare 4"](/geraete/waveshare-4#akku), das [PaperS3](/geraete/papers3#akku) und die [Android-App](/geraete/android#akku) auf einem Gerät mit Akku. Danach hat das Projekt zwei Topics mehr:

| Topic | Wert |
|---|---|
| `device/battery` | der Ladestand in Prozent, eine ganze Zahl von 0 bis 100 |
| `device/charging` | `true`, solange der Akku lädt, sonst `false`; ist er am Kabel voll, steht hier `false` |

Beide liest ein Objekt wie jedes andere Topic, und in der Auswahl stehen sie in einer eigenen Gruppe <span class="ui">This device</span>. Schreiben kann sie niemand ausser dem Display selbst. Auf den Broker gehen sie nicht: Jedes Display zeigt seinen eigenen Akku, auch ohne Verbindung. Am schnellsten setzt du ihn als [fertige Baugruppe](/designer/baugruppen#akku) auf den Screen. Willst du die Zahl sehen, bindest du einen Text an `device/battery`.

Findet das Display keinen Akku, haben die Topics keinen Wert, und die Stelle auf dem Screen bleibt leer. Ein Projekt passt so für das Display an der Wand und für das auf dem Tisch. In der [Vorschau](/designer/vorschau) steht der Beispielwert. Leerst du ihn rechts in den Topic-Werten, siehst du den Screen ohne Akku.

Schaltest du <span class="ui">Display battery</span> wieder aus, während noch Objekte den Akku lesen, fragt der Designer nach. Mit <span class="ui">Switch off</span> bleiben die Objekte auf ihren Screens und zeigen nichts mehr. Hat das Projekt schon ein eigenes Topic mit einem der beiden Namen, lässt sich der Akku erst einschalten, wenn du dieses gelöscht hast.

::: warning Ältere Firmware
Der Akku braucht auf den Boards eine Firmware, die neuer ist als fw-2026.12.30.1, und eine Android-App, die neuer ist als Version 0.22.0. Auf einem älteren Gerät bleibt die Stelle leer.
:::

## Welcher Broker?

Der Designer spricht den Broker über WebSocket an, unter derselben Adresse, unter der du den Designer geöffnet hast, auf Port 9001. Gibt der Server mit `SCHALTLI_BROKER_URL` einen anderen vor, nimmt er diesen, siehe [Designer in Docker](/betrieb/verbindungen#docker). Auf einem Pekaway-System richtet das [Installationsskript](/installieren/pekaway) das ein. Gibst du in einem der Dialoge eine andere Adresse ein, merkt sich der Browser sie. Von da an spricht alles mit diesem Broker: das Mithören, die Live-Vorschau, Geräte finden und Übertragen. Wechseln kannst du ihn jederzeit unter <span class="ui">Listen to Broker</span> › <span class="ui">Connection settings</span>, auch wenn der bisherige antwortet. Oben im Fenster steht, mit welchem Broker der Designer gerade spricht. Benutzername und Passwort für den Broker behält der Designer selbst, für jeden Browser, siehe [Anmeldung am Broker](/betrieb/verbindungen#anmeldung).
