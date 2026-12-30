# M5Stack PaperS3

Ein E-Paper-Display mit 960 × 540 Pixeln in 16 Graustufen und Touch. E-Paper ist auch in praller Sonne gut lesbar und sieht aus wie bedrucktes Papier. Dafür ist es langsamer als ein LCD: Ein Screen baut sich sichtbar auf, und Bewegungen folgen dem Finger nicht.

<Screenshot narrow name="geraet-m5stack-papers3.webp" alt="Tankanzeige und Lichtschalter auf dem PaperS3 in Graustufen" caption="Der Screen im Designer, im Rahmen des PaperS3." />

## Auf einen Blick

| | |
|---|---|
| Display | E-Paper, 960 × 540 Pixel, 16 Graustufen, nur quer |
| Bedienung | Touch |
| Strom | USB-C oder der eingebaute [Akku](#akku) |
| Schriften | Helvetica, Lucida Sans, Logisoso, FreeUniversal und Sieben-Segment-Ziffern, scharfkantig, siehe [Schriftgrössen und Typografie](/objekte/anzeigen#stile) |
| Im Designer | «M5Stack PaperS3» |
| Einstellungen | ohne Button dafür: einen Finger zehn Sekunden still auf das obere linke Viertel halten |

## Farben werden Grau

Für den PaperS3 gibt es ein eigenes [Theme](/designer/themes#die-themes), Paper: schwarz auf weiss, dazwischen Grautöne, die sich auf E-Paper gut unterscheiden. Der leere Teil eines Balkens oder Rings ist darin hellgrau mit einem schwarzen Rand, so hebt er sich von der schwarzen Füllung und vom weissen Hintergrund ab. Ein neues Projekt fängt damit an, und es ist das einzige, das der Designer hier anbietet. Die farbigen Themes würden in Graustufen fast gleich aussehen, und ihre Balken wären ein blasses Grau.

Hat ein Screen trotzdem ein farbiges Theme, etwa nach einem Gerätewechsel, rechnet der Designer jede Farbe in eine der 16 Graustufen um, nach ihrer Helligkeit. Was im Designer zu sehen ist, entspricht dem, was das Display zeigt. Eine dunkle Variante gibt es auf dem PaperS3 nicht.

## Bedienung

Ein Tippen wirkt nach etwa einer Drittelsekunde. Wischgesten und Slider wirken erst beim Loslassen: Der Screen wechselt, wenn der Finger das Display verlässt, und ein Slider springt dorthin, wo du loslässt. Ein Slider schickt dabei genau einen Wert.

Jede Änderung zeichnet das Display nur an der Stelle neu, die sich geändert hat. Das geht schnell, hinterlässt mit der Zeit aber leichte Schatten. Nach zehn solchen Teiländerungen zeichnet der PaperS3 den ganzen Screen einmal sauber neu, sobald zehn Sekunden lang niemand das Display berührt hat. Beim Wechsel auf einen anderen Screen zeichnet er immer alles neu.

Bewegung gibt es auf E-Paper nicht. Ein [Energy diagram](/objekte/anzeigen#energiediagramm) steht still, mit seinen Punkten an der Stelle, an der sie im Designer stehen. Ändert sich ein Wert, zeichnet der PaperS3 das Diagramm neu.

Auch das PaperS3 erkennt zwei Finger, <span class="ui">Pinch in</span> und <span class="ui">Pinch out</span> wirken wie auf dem 4.3B. In einem [Chart](/objekte/anzeigen#chart) sind Bänder und Balken schraffiert und Linien gestrichelt, damit sich die Datenreihen in Grau unterscheiden. Ein Chart mit <span class="ui">Scrolling</span> ziehst du seitwärts durch die Zeit. Es folgt dem Finger nicht, sondern springt beim Loslassen dorthin, wo du losgelassen hast, ab 24 Stunden auf ganze Tage.

## Der Akku {#akku}

Das PaperS3 hat einen Akku eingebaut. Wie voll er ist und ob er lädt, kann ein Screen anzeigen, siehe [Der Akku des Displays](/designer/topics#akku). Den Ladestand schätzt das Gerät aus der Spannung, in Schritten von 5 %. Weil sie beim Laden höher ist, springt der Wert, wenn du das Kabel ein- oder aussteckst.

## Die Einstellungen öffnen

Die [Einstellungen](/geraete/einrichten) öffnet ein Button, der im Designer mit <span class="ui">Open device settings</span> belegt ist. Hat das Projekt keinen solchen Button, halte einen Finger zehn Sekunden still auf das obere linke Viertel des Displays. Nach drei Sekunden erscheint ein Kasten mit <span class="ui fw">Settings in</span> und einem Countdown. Lässt du vorher los, passiert nichts, auch das Tippen darunter wird nicht ausgelöst.

Die Geste ist länger als bei den anderen Boards und auf eine Ecke beschränkt, damit sie beim normalen Bedienen nicht versehentlich passiert.

## Was es anzeigt

Ohne Projekt zeigt der PaperS3 seine Einstellungen, schwarz auf weiss, mit <span class="ui fw">No project yet - build a screen in the designer and deploy it.</span> Findet er sein WLAN nicht, zeigt er sie auch, mit dem Netz in der Zeile <span class="ui fw">WiFi</span>, und versucht es weiter. Ist das WLAN zurück, kommt das Projekt wieder. Unter <span class="ui fw">Display</span> gibt es auf dem PaperS3 <span class="ui fw">Idle after</span>, <span class="ui fw">Then</span>, <span class="ui fw">On wake</span> und die Tastatur. Er wird nie dunkel; mit einem Screen bei <span class="ui fw">Then</span> wechselt er nach der eingestellten Zeit auf diesen [Nachtscreen](/geraete/einrichten#nachtscreen), und die erste Berührung bringt ihn zurück.
