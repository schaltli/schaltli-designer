# Uhr

Die <span class="ui">Clock</span> zeigt die Uhrzeit, auf Wunsch mit Datum und Sekunden. Sie hat kein Topic. Die Zeit kommt über MQTT auf `schaltli/clock`, denn die Displays haben keine eigene Uhr, die nach einem Stromausfall noch stimmt. Wer `schaltli/clock` schreibt, steht unter [Die Uhrzeit](/betrieb/mqtt#uhrzeit).

![Die zehn Stile der Uhr um 10:09 mit Datum](/bilder/uhr-stile.png)

## Die zehn Stile {#stile}

Sechs Zifferblätter nehmen Farben und Schrift der [Instrumente](/objekte/instrumente) auf. Dazu kommen drei eigene Stile und die Uhr als blosser Text.

| <span class="ui">Style</span> | So sieht sie aus | Datum |
|---|---|---|
| <span class="ui">Pressure gauge</span> | Messingring, cremefarbenes Blatt | Tag im Fenster bei drei Uhr |
| <span class="ui">Roadster</span> | Chromring, schwarzes Blatt, helle Ziffern | Tag im Fenster unten |
| <span class="ui">Cockpit</span> | Platte mit vier Schrauben, innen die Stunden 13 bis 24 | Tag im Fenster bei drei Uhr |
| <span class="ui">Rally</span> | weisses Blatt, roter Minutenring, orange Sekunden | Wochentag und Tag unten |
| <span class="ui">Engraving</span> | Schwarz auf Weiss, römische Ziffern, für E-Paper gemacht | ausgeschrieben unten |
| <span class="ui">Blue and red</span> | blau leuchtende Skala, rote Zeiger | LCD-Fenster unten |
| <span class="ui">Modern</span> | dunkles Blatt nur mit Strichen, die Sekunden blau | Wochentag und Tag unten |
| <span class="ui">VFD</span> | leuchtende Ziffern hinter Rauchglas, doppelt so breit wie hoch | Wochentag links, Tag und Monat rechts |
| <span class="ui">Flip clock</span> | Klappkarten wie im Radiowecker der 80er | drei kleine Karten |
| <span class="ui">Text</span> | die Zeit als Text in einer Schrift des Projekts | vor, nach oder unter der Zeit |

Die Zifferblätter bleiben rund, <span class="ui">VFD</span> und <span class="ui">Flip clock</span> behalten ihr Seitenverhältnis. Ziehst du an der Breite, wächst die Höhe mit. Nur <span class="ui">Text</span> nimmt jede Form an.

Die Uhr zeigt immer 24 Stunden.

## Eigenschaften {#eigenschaften}

- <span class="ui">Date</span>: das Datum dazu, wo es der Stil hinschreibt (siehe Tabelle). Die Namen der Tage und Monate kommen aus der [Datumssprache](/designer/projekte#datumssprache) des Projekts.
- <span class="ui">Seconds</span>: die Sekunden. Ein Zifferblatt bekommt einen Sekundenzeiger, der einmal pro Sekunde springt wie bei einer Quarzuhr. Mit Sekunden rückt auch der Minutenzeiger jede Sekunde ein Stück weiter statt nur einmal pro Minute.
- <span class="ui">Animation</span>, nur bei <span class="ui">Flip clock</span>: Die Karten klappen bei jedem Wechsel um. Ausgeschaltet springen sie sofort, etwa für einen ruhigen Screen in der Nacht.

### Text {#text}

Beim Stil <span class="ui">Text</span> kommen dazu:

- <span class="ui">Date format</span>: <span class="ui">Short (06.12.)</span>, <span class="ui">Medium (So 6. Dez)</span> oder <span class="ui">Long (Sonntag, 6. Dezember)</span>.
- <span class="ui">Date position</span>: <span class="ui">Before the time</span>, <span class="ui">After the time</span> oder <span class="ui">Below the time</span>. Darunter heisst eine zweite Zeile, die Uhr wird dafür doppelt so hoch.
- Schrift, <span class="ui">Align</span> und Farbe wie bei einem Text. Einen Hintergrund hat die Uhr nicht.

## Ohne Uhrzeit {#ohne-zeit}

Solange ein Display keine Zeit bekommen hat, zeigt die Uhr keine Zeiger, `--:--` statt der Ziffern und kein Datum. So siehst du sofort, dass `schaltli/clock` fehlt, statt einer falschen Zeit zu trauen. Nach dem Start fragt das Display selbst nach der Zeit; wer `schaltli/clock` schreibt, antwortet innert einer Sekunde.

Im Designer läuft die Uhr mit der Zeit deines Rechners.

## Auf E-Paper {#e-paper}

Das M5Stack PaperS3 zeigt keine Sekunden, auch wenn <span class="ui">Seconds</span> eingeschaltet ist, und klappt keine Karten. Beides hiesse, den Bildschirm jede Sekunde neu aufzubauen. Die Uhr springt dort einmal pro Minute weiter.
