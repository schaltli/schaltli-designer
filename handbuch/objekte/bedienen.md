# Bedienen

Objekte, die etwas schalten oder einstellen. Sie brauchen ein Gerät mit Touch.

Allen gemeinsam ist: Was du antippst, geht als Befehl an ein Topic, und angezeigt wird, was die Anlage zurückmeldet. Ein Schalter springt also erst ganz auf «an», wenn das Licht wirklich an ist. So stimmt die Anzeige immer mit dem Van überein, auch wenn jemand am anderen Ende des Vans schaltet. Mehr dazu unter [MQTT-Topics](/designer/topics#lesen-und-schalten).

## Slider {#slider}

Ein Balken, den der Finger einstellt: Dimmer, Lüfter, Solltemperatur. Eine [Baugruppe](/designer/baugruppen) aus einer angekündigten Zahl setzt einen Slider und darüber einen Text mit ihrem Namen. Der Slider hat dieselben Eigenschaften wie der [Bar](/objekte/anzeigen#bar), dazu unter <span class="ui">Data</span>:

- <span class="ui">Write topic</span>: wohin der eingestellte Wert geht. Immer das ganze Topic, nie ein JSON-Feld.
- <span class="ui">Step</span>: in welchen Schritten der Wert springt, etwa 5 für einen Dimmer oder 0.5 für eine Temperatur. Der Designer zeigt darunter, wie viele Stufen das ergibt und ob der Schritt zum Bereich passt.
- <span class="ui">Send as</span>: was der Slider schickt, wenn die Anlage mehr als die blosse Zahl erwartet, etwa `{"brightness":{value}}`. Das Gerät setzt den eingestellten Wert an die Stelle von `{value}`. Mit ×, ÷, + und <span class="ui">Decimals</span> rechnet es ihn vorher um, etwa von Prozent auf 0 bis 255. Darunter steht, was für den höchsten Wert gesendet würde. Bleibt das Feld leer, schickt der Slider die Zahl allein. Die Anzeige bleibt beim eingestellten Wert.

Der einstellbare Bereich reicht vom kleinsten bis zum grössten [Kalibrierpunkt](/objekte/gemeinsames#kalibrierung).

**Am Gerät:** Der Finger setzt den Wert dort, wo er den Balken berührt, und zieht ihn mit. Während des Ziehens schickt der Slider höchstens alle 100 Millisekunden einen Wert, beim Loslassen immer den letzten. Ein Licht folgt so dem Finger, während du ziehst.

Was der Balken dabei zeigt, hängt davon ab, ob er ein <span class="ui">Setpoint topic</span> hat:

- **Ohne**, etwa bei einem Dimmer: Füllung und Zahl folgen dem Finger. Nach dem Loslassen wartet der Slider auf die Meldung der Anlage zu diesem Wert. Kommt sie nicht innert zweieinhalb Sekunden, zeigt er, was die Anlage meldet.
- **Mit**, etwa bei einer Heizung: Der Finger bewegt die Markierung, nicht die Füllung. Die Füllung zeigt weiter den gemessenen Wert, die Zahl den gewünschten.

Meldet die Anlage einen neuen Wert, gilt dieser, auch wenn er vom gewünschten abweicht. Geht ein Befehl verloren, stimmt die Anzeige spätestens nach der nächsten Meldung der Anlage wieder.

Ein Wischen, das auf einem Slider beginnt, gehört dem Slider und blättert nicht den Screen um. Auf dem [PaperS3](/geraete/papers3) wirkt ein Slider erst beim Loslassen und schickt genau einen Wert.

Mit <span class="ui">Convert to</span> machst du aus einem Slider einen Dial, siehe [Umwandeln](/objekte/gemeinsames#umwandeln).

## Dial {#dial}

Wie Slider, aber als Ring, etwa für eine Heizung. Er hat dieselben Eigenschaften wie der [Gauge](/objekte/anzeigen#gauge), dazu <span class="ui">Write topic</span>, <span class="ui">Step</span> und <span class="ui">Send as</span>. Am Gerät verhält er sich wie ein Slider auf einem Kreisbogen. Mit <span class="ui">Convert to</span> wird er zum Slider, siehe [Umwandeln](/objekte/gemeinsames#umwandeln).

## Switch {#switch}

Ein Schalter mit Knopf in einer Spur, wie man ihn von Handys kennt. Eine [Baugruppe](/designer/baugruppen) aus einem angekündigten Schalter setzt allerdings eine [Button Group](#button-group) mit «Aus» und «An», weil dort jeder Knopf sagt, was er tut. Mit <span class="ui">Convert to</span> wird daraus ein Switch, und jeder Switch wird so auch wieder zur Button Group, siehe [Umwandeln](/objekte/gemeinsames#umwandeln).

- <span class="ui">Read topic</span>: der gemeldete Zustand.
- <span class="ui">Write topic</span>: wohin der Befehl geht.
- <span class="ui">Style</span>: <span class="ui">Full colour</span> für eine kräftige Spur oder <span class="ui">Tint</span> für eine zurückhaltende.
- <span class="ui">Size</span>: wie hoch der Schalter ist, in vier Stufen, <span class="ui">XS</span>, <span class="ui">S</span>, <span class="ui">M</span> und <span class="ui">L</span> (5, 6, 8 und 11 mm). <span class="ui">M</span> ist fingergross, <span class="ui">XS</span> gerade noch zu treffen, für eine Taste, die du selten drückst. Die Breite bleibt deine, der Designer macht sie aber nie schmaler, als die Beschriftungen brauchen. Ziehst du den Schalter auf dem Screen höher oder niedriger, springt er auf die nächste Stufe. «Custom» und «Snap to …» wie beim [Bar](/objekte/anzeigen#bar).
- <span class="ui">States</span>: die Zustände, meist zwei, «Aus» und «An». Jeder hat:
  - <span class="ui">Label</span>: den Text neben dem Schalter.
  - <span class="ui">Read / write</span>: den Wert, der für diesen Zustand auf dem Lese-Topic ankommt, und den, der beim Wählen geschickt wird. Oft dasselbe Wort, etwa `on`.
  - <span class="ui">Icon</span>: ein Icon auf dem Knopf.
  - <span class="ui">Shows as on</span>: ob dieser Zustand als «an» gilt. Dann hat die Spur volle Farbe.
- <span class="ui">Text size</span> und <span class="ui">Bold</span> (oder <span class="ui">Font</span>): wie gross die Beschriftungen stehen, siehe [Schriftgrössen](/designer/schriftgroessen).
- <span class="ui">Colour</span>: die eine Farbe des Schalters. Alles andere leitet der Designer daraus ab.

**Am Gerät:** Bei zwei Zuständen schaltet ein Tippen irgendwo auf den Schalter um. Bei mehr Zuständen wählt ein Tippen auf die Spur die Stelle unter dem Finger, ein Tippen daneben den nächsten Zustand. Der Knopf springt sofort an die gewünschte Stelle; die Farbe folgt, wenn die Anlage den neuen Zustand meldet.

Ohne Wert zeigt der Schalter eine leere Spur ohne Knopf und ein «?».

## Button Group {#button-group}

Mehrere Schaltflächen nebeneinander, von denen immer eine gewählt ist, etwa Heizstufen «Aus», «Eco», «Komfort». Die Eigenschaften sind dieselben wie beim [Switch](#switch). Statt <span class="ui">Shows as on</span> hat jeder Zustand <span class="ui">Icon when active</span>: ein anderes Icon, solange er gewählt ist, etwa eine gefüllte statt einer leeren Lampe.

<span class="ui">Style</span> kennt hier drei Formen. <span class="ui">Full colour</span> und <span class="ui">Tint</span> füllen die gewählte Schaltfläche. <span class="ui">LED</span> hat keinen eigenen Rahmen: Die Schaltflächen stehen nebeneinander, zwischen zweien eine feine Linie, und unter jeder Beschriftung liegt ein Streifen. Unter der gewählten leuchtet er in der <span class="ui">Colour</span>, ihre Beschriftung steht hell, die anderen gedämpft. Diese Form gehört in eine [Karte](/objekte/anordnen#card), die den Rahmen und den Namen gibt. So legen auch die [Baugruppen](/designer/baugruppen) eine Auswahl an.

**Am Gerät:** Ein Tippen auf eine Schaltfläche schickt ihren Wert. Die gemeldete hat eine gefüllte Fläche, die gewünschte bekommt einen Ring, bis die Anlage antwortet. Bei <span class="ui">LED</span> pulsiert stattdessen der Streifen der gewünschten, bis die Anlage antwortet. Ohne Wert ist keine Schaltfläche markiert.

Hat die Button Group genau zwei Schaltflächen, etwa «Aus» und «An», schaltet ein Tippen irgendwo darauf zum jeweils anderen Zustand um, sobald einer gemeldet ist. Du musst also nicht die richtige Hälfte treffen, und die Gruppe darf klein sein, auch wenn die Beschriftung dann nicht mehr ganz hineinpasst. Solange noch kein Zustand gemeldet ist, zählt die Schaltfläche unter dem Finger. Bei drei und mehr Schaltflächen zählt immer die getroffene.

Mit <span class="ui">Convert to</span> machst du aus einer Button Group mit zwei Schaltflächen einen [Switch](#switch), siehe [Umwandeln](/objekte/gemeinsames#umwandeln).

## Toggle Button {#toggle-button}

Eine Kachel mit einem Licht, das ihren Zustand zeigt: «Wasserpumpe», darunter ein Fenster, das leuchtet, solange sie läuft. Ein Tippen schaltet um. Die Kachel selbst bleibt ruhig und sieht aus wie eine Karte des Themes, mit deren Farbe und Rand. Nur das Licht ändert sich. Die Eigenschaften sind dieselben wie beim [Switch](#switch), dazu unter <span class="ui">Text</span>:

- <span class="ui">Name</span>: was auf der Kachel steht, immer links. Hat der Zustand ein Icon, steht es klein davor.

<span class="ui">Style</span> wählt das Licht:

- <span class="ui">Korry</span>: unter dem Name ein eckiges Fenster über die ganze Breite, wie die beleuchteten Tasten im Cockpit. Leuchtet es, ist es ganz in der <span class="ui">Colour</span> gefüllt, das <span class="ui">Label</span> des Zustands steht in Grossbuchstaben darauf, schwarz oder weiss, je nachdem, was sich besser liest. Sonst ist es dunkel und das Label schwach.
- <span class="ui">LED Horizontal</span>: unter dem Name ein Streifen über die ganze Breite, das Label am Ende der Zeile.
- <span class="ui">LED Vertical</span>: ein Streifen links über die ganze Höhe der Kachel, daneben der Name und darunter das Label.

Das Licht leuchtet bei einem Zustand mit <span class="ui">Shows as on</span>. Die <span class="ui">Colour</span> ist seine Farbe, etwa «Warning» für warmes Wasser, «Accent» für Wasser und «Good» für Licht. Ohne <span class="ui">Button radius</span> unter <span class="ui">Settings</span> › <span class="ui">Cards</span> hat die Kachel die Ecken einer Karte, mit einem Wert die Ecken der Buttons. Sie wird nie schmaler als ihre Beschriftung und nie niedriger als ihre Zeilen und ihr Licht.

**Am Gerät:** Ein Tippen irgendwo auf die Kachel schickt den nächsten Zustand, nach dem letzten wieder den ersten. Bei zwei Zuständen schaltet sie also um, bei drei geht sie der Reihe nach weiter. Bis die Anlage antwortet, pulsiert das Licht mit halber Kraft und zeigt das Label des gewünschten Zustands. Auf dem PaperS3, der nichts bewegt, steht es still auf halber Kraft. Ohne Wert steht «?» im Licht, und ein Tippen schickt den ersten Zustand, der als «an» gilt.

Mit <span class="ui">Convert to</span> wird ein Toggle Button zur Button Group oder, mit genau zwei Zuständen, zum Switch. Der Name geht dabei verloren, siehe [Umwandeln](/objekte/gemeinsames#umwandeln).

## Button {#button}

Eine Schaltfläche, die beim Antippen etwas tut.

- <span class="ui">Text</span> und <span class="ui">Icon</span>: die Beschriftung. Lässt du den Text leer und wählst ein Icon, zeigt der Button nur das Icon, gross und in der Mitte, etwa ein Zahnrad.
- <span class="ui">Does</span>: die Aktion:
  - <span class="ui">Next screen</span>, <span class="ui">Previous screen</span> oder <span class="ui">Go to a screen</span>
  - <span class="ui">Send an MQTT message</span>, mit <span class="ui">Topic</span> und <span class="ui">Message</span>
  - <span class="ui">Open device settings</span>: die [Einstellungen](/geraete/einrichten) des Geräts öffnen
  - <span class="ui">Device action</span>: etwas, das nur dieses Gerät kann
  - <span class="ui">Open a popup</span>, mit <span class="ui">Popup</span>: ein [Popup](/designer/screens#popups) öffnen; auf einem Popup auch <span class="ui">Close this popup</span>
- <span class="ui">Style</span>: <span class="ui">Filled</span>, <span class="ui">Tonal</span>, <span class="ui">Outlined</span> oder <span class="ui">Text</span>. <span class="ui">Text</span> hat weder Fläche noch Rand, nur die Beschriftung in der Farbe, für eine leise Aktion in einer Karte wie «Nullen».
- <span class="ui">Size</span>: wie hoch der Button ist, wie beim [Switch](#switch).
- <span class="ui">Text size</span> und <span class="ui">Bold</span> (oder <span class="ui">Font</span>): wie gross die Beschriftung steht, siehe [Schriftgrössen](/designer/schriftgroessen).
- <span class="ui">Colour</span>: die eine Farbe des Buttons. Ob die Schrift weiss oder schwarz wird, rechnet der Designer daraus aus.
- <span class="ui">Button radius</span> unter <span class="ui">Settings</span> › <span class="ui">Cards</span>: Ohne Eintrag ist ein Button eine Pille mit runden Enden. Ein Wert in Millimetern gibt allen Buttons des Projekts Ecken mit diesem Radius. Gedrückt wird ein Button eckiger, nie runder als in Ruhe.

Bei <span class="ui">Send an MQTT message</span> darf die <span class="ui">Message</span> `{topic:…}` enthalten. Beim Antippen steht an dieser Stelle, was das Topic gerade hält, etwa der Code, den jemand in ein [Text field](#text-field) getippt hat. Alle anderen geschweiften Klammern bleiben stehen, ein JSON-Befehl geht also unverändert hinaus. Zwei Felder gehören dazu:

- <span class="ui">Only when</span>: ein [Combined topic](/designer/topics#combined). Der Button schickt nur, wenn es «ja» ist, etwa wenn der Code stimmt.
- <span class="ui">Then clear</span>: ein [Local topic](/designer/topics#local), das nach dem Senden leer wird. So bleibt ein Code nicht im Feld stehen.

Das können Knob, 4.3B und PaperS3 ab der Firmware fw-2026.10.28.1, die Android-App ab Version 0.14.0. Kann es ein Gerät nicht, sagt dir das der Deploy.

Seit November 2026 zeichnen die Geräte und die Android-App den Button selbst. Der Designer schickt nur noch seine Farben und Masse, und ein Projekt braucht auf dem Gerät viel weniger Platz. Läuft auf einem Gerät noch eine ältere Firmware, fehlen nach dem nächsten Deploy die Buttons. Spiel dann zuerst die neue Firmware auf.

Ein Button liest kein Topic und zeigt keinen Zustand. Für etwas, das an oder aus ist, nimm einen [Switch](#switch).

Den gedrückten Zustand zeigt derzeit nur der [4.3B](/geraete/waveshare-4-3b).

## Guard {#guard}

Manches im Van soll nicht aus Versehen schalten: Die Heizung soll nicht angehen, weil jemand den Screen gestreift hat, und Kühlschrank oder Router sollen nicht ausgehen. Mit <span class="ui">Guard</span> braucht ein Control zuerst einen bewussten Griff, bevor es schaltet. Den Schalter dafür findest du beim [Switch](#switch), bei der [Button Group](#button-group) und beim [Toggle Button](#toggle-button) unter <span class="ui">Data</span>, beim [Button](#button) unter <span class="ui">Action</span>.

Der Guard gilt für das ganze Control und jeden Zustand: an, aus, jede Schaltfläche einer Gruppe, jeden Druck auf einen Button. Er gehört zum Control, nicht zum Topic. Zwei Controls auf demselben Topic sind also unabhängig voneinander geschützt.

In Ruhe sieht ein geschütztes Control aus wie sonst, mit einem kleinen Schloss darauf. Beim Switch sitzt es auf dem Knopf und wandert mit ihm, statt des Icons. Beim Button und beim Toggle Button steht es oben rechts in der Ecke, bei der Button Group als runde Plakette auf der Ecke oben rechts.

**Am Gerät:** Legst du den Finger auf ein geschütztes Control, liegt sofort ein gelb gestreifter Deckel darüber, mit Schloss und Doppelpfeil nach oben. Geschaltet ist noch nichts. Schieb den Deckel in einem Zug nach oben. Ist er gut halb so weit gewandert, wie das Control hoch ist, rastet er ein und springt über das Control. Dort wartet er halb durchsichtig, und das Control schaltet wie ohne Guard, so oft du willst. Nach 5 Sekunden fällt der Deckel zurück und verschwindet; nur das Schloss bleibt. Jedes Umschalten verlängert die Wartezeit auf mindestens 2 Sekunden, so kannst du eine Gruppe in Ruhe durchschalten.

Lässt du los, bevor der Deckel eingerastet ist, verschwindet er. Nach einem blossen Antippen steht unten am Screen kurz <span class="ui fw">Slide up to unlock</span>. Ein Wischen, das auf einem geschützten Control beginnt, gehört dem Deckel und blättert den Screen nicht um. Wechselst du den Screen, geht das Display aus oder schliesst sich das Panel des Controls, ist es sofort wieder gesperrt.

Der Guard schützt nur vor dem Finger auf dem Glas. Meldet die Anlage über MQTT einen neuen Zustand, zeigt das Control ihn wie immer. Auch der Drehknopf des [Knob](/geraete/knob) kümmert sich nicht um den Guard: Er löst die Aktion aus, die du ihm gegeben hast. Auf dem [PaperS3](/geraete/papers3) folgt der Deckel dem Finger nicht. Er erscheint, wenn du drückst, steht nach genug Weg oben und verschwindet ohne Bewegung.

Ein Gerät, das den Guard nicht kennt, würde auf einen Tipp schalten. Darum geht ein Projekt mit Guard nur auf ein Gerät, das ihn kennt: Bei älterer Firmware oder App bietet dir der [Deploy](/designer/deploy) das Update an oder lehnt ab.

In der [Vorschau](/designer/vorschau) probierst du den Guard mit der Maus aus.

## Text field {#text-field}

Ein Feld mit einem Text, den du am Gerät neu eintippst, etwa den Namen, den ein Display im Van anzeigt, oder ein Passwort. Der Text kommt von einem Topic und geht an ein anderes.

- <span class="ui">Topic</span>: was im Feld steht. Ohne Topic zeigt das Feld, was zuletzt gesendet wurde.
- <span class="ui">Write topic</span>: wohin der getippte Text geht.
- <span class="ui">Min length</span> und <span class="ui">Max length</span>: wie viele Zeichen der Text haben darf, höchstens 255. Gezählt werden Zeichen, ein «ü» zählt also einmal.
- <span class="ui">Keyboard</span>: <span class="ui">Letters</span> oder <span class="ui">Digits</span>. Mit <span class="ui">Digits</span> öffnet die Tastatur bei den Ziffern, für einen Code aus Zahlen.
- <span class="ui">Hide text</span>: Punkte statt Buchstaben, für ein Passwort.
- <span class="ui">Text size</span> und <span class="ui">Bold</span> (oder <span class="ui">Font</span>): wie beim [Button](#button).
- <span class="ui">Field</span>, <span class="ui">Line</span> und <span class="ui">Text</span>: die Farben des Feldes, der Linie darunter und der Schrift. Ohne eigene Wahl nimmt das Feld die Farben des Themes.

Klickst du in der Vorschau auf das Feld, öffnet sich unten eine Eingabezeile mit dem jetzigen Text, und du tippst auf der Tastatur des Computers. <span class="ui">OK</span> oder die Eingabetaste schickt den Text so, wie er ist, <span class="ui">Cancel</span> oder Escape schickt nichts. Unter der Mindestlänge bleibt <span class="ui">OK</span> grau, bei der Höchstlänge nimmt die Zeile nichts mehr an. Bis das Topic den neuen Text meldet, zeigt das Feld den gesendeten.

**Am Gerät:** Ein Tippen auf das Feld öffnet eine Tastatur mit dem jetzigen Text. Auf dem 4.3B und dem PaperS3 liegt sie über dem unteren Teil des Screens, auf dem Knob und dem T-Encoder Pro füllt sie den ganzen runden Screen, und der Drehring tut nichts, solange sie offen ist. Du schreibst nur am Ende weiter: Der Pfeil nach links löscht das letzte Zeichen, der Pfeil nach oben macht den nächsten Buchstaben gross, <span class="ui fw">123</span> wechselt zu Ziffern und Zeichen. <span class="ui fw">OK</span> schickt den Text, <span class="ui fw">Cancel</span> nichts. Welche Tasten ein Board hat, stellst du dort unter [Keyboard](/geraete/einrichten#geraet) ein.

Auf dem Handy öffnet sich seine eigene Tastatur, in der Sprache, die auf dem Handy eingestellt ist. <span class="ui fw">OK</span> oder die Eingabetaste schickt den Text, <span class="ui fw">Cancel</span> oder Zurück nichts.

## Time field {#time-field}

Ein Feld mit einer Uhrzeit, die du am Gerät neu einstellst, etwa die Startzeit der Standheizung. Die Zeit kommt von einem Topic und geht an ein anderes.

- <span class="ui">Topic</span>: welche Zeit im Feld steht. Ohne Topic zeigt das Feld, was zuletzt gesendet wurde.
- <span class="ui">Write topic</span>: wohin die eingestellte Zeit geht.
- <span class="ui">Minute step</span>: in welchen Schritten sich die Minuten einstellen lassen, voreingestellt sind 5 Minuten. Was gesendet wird, liegt immer auf dem Schritt: 06:43 wird bei 5 Minuten zu 06:45.
- <span class="ui">Text size</span> und <span class="ui">Bold</span> (oder <span class="ui">Font</span>), <span class="ui">Field</span>, <span class="ui">Line</span> und <span class="ui">Text</span>: wie beim [Text field](#text-field).

Das Feld zeigt die Zeit immer mit 24 Stunden, etwa 18:30. Es liest eine Zeit wie `06:45` oder `06:45:00` und auch ein Datum mit Zeit wie `2026-10-27T06:45:00+01:00`, davon die Zeit, wie sie dasteht. Steht nichts Lesbares im Topic, zeigt es «--:--». Gesendet wird die Zeit so, wie Home Assistant sie schreibt: `06:45:00`.

In der Vorschau öffnet ein Klick auf das Feld unten die Zeiteingabe des Browsers mit der jetzigen Zeit, auf den Schritt gerundet. <span class="ui">OK</span> oder die Eingabetaste schickt die Zeit, <span class="ui">Cancel</span> oder Escape schickt nichts.

**Am Gerät:** Ein Tippen auf das Feld öffnet einen Wähler mit der jetzigen Zeit, auf den Schritt gerundet. Auf dem 4.3B, dem Knob und dem T-Encoder Pro stehen Stunden und Minuten auf zwei Rädern. Sie folgen dem Finger und rasten beim Loslassen ein, schnell angestossen laufen sie ein paar Werte weiter. Tippst du auf einen Wert über oder unter der Mitte, rückt er in die Mitte. Der Drehring tut nichts, solange der Wähler offen ist. Auf dem PaperS3 hat jede Zahl einen Knopf darüber und darunter. <span class="ui fw">OK</span> schickt die Zeit, <span class="ui fw">Cancel</span> nichts.

Auf dem Handy öffnet sich der Zeitwähler von Android mit 24 Stunden. Er kennt keinen Schritt: <span class="ui fw">OK</span> rundet die gewählte Minute auf den Schritt, bevor die Zeit geht.
