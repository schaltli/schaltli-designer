# Firmware-Updates

Ist ein Board einmal eingerichtet, kommt neue Firmware per WLAN, über den Designer. Ein Kabel brauchst du dafür nicht mehr.

Jede Version des Designers bringt die Firmware mit, die zu ihr passt. Das [Installationsskript](/installieren/pekaway) lädt sie bei jedem Update mit herunter, und der Designer gibt sie den Boards im lokalen Netz weiter. Die Boards brauchen dafür keinen Internetzugang.

## Alle Geräte auf einer Seite {#update-seite}

Die Seite `http://<Adresse-deines-Pekaway>:3000/updates` zeigt den Designer und alle Geräte untereinander. Im Pekaway-Dashboard öffnet sie der Knopf «Open updates» im Tab «Schaltli».

Jedes Gerät steht dort so, wie es sich zuletzt gemeldet hat, mit seiner Firmware. Ein Gerät, das gerade aus ist, erscheint ausgegraut mit dem zuletzt bekannten Stand. Bei einem eingeschalteten Gerät steht entweder «up to date» oder ein Knopf <span class="ui">Update to</span> mit der Version, die der Designer mitbringt. Nach einer Rückfrage spielt er sie auf, und die Zeile zeigt, wie weit das Update ist. Geräte werden immer auf die Firmware gebracht, die zum laufenden Designer gehört, nie auf eine andere. Die Android-App aktualisierst du weiterhin über ihre [Releases-Seite](/geraete/android#installieren).

Rufst du die Seite als `/updates?autoUpdate` auf, aktualisiert sie ohne Rückfrage alle eingeschalteten Geräte, die eine ältere Firmware haben, eins nach dem anderen. Schlägt eines fehl, steht der Grund in seiner Zeile, und sie macht mit dem nächsten weiter. Geräte, die aus sind, überspringt sie. Ein Board mit einer selbst gebauten Firmware ersetzt sie dabei nicht, das geht nur mit einem Klick auf seinen Knopf. Am Ende steht eine Zusammenfassung, und der Zusatz verschwindet aus der Adresse, damit ein Neuladen nicht von vorne beginnt.

## Im Deploy-Dialog

Das macht [Deploy to Device](/designer/deploy) von selbst. Wählst du dort ein Board, steht unter der Liste, welche Firmware es hat und ob der Designer eine neuere mitbringt: «Firmware fw-2026.10.04.2 · Deploy installs fw-2026.10.09.1 first». Ein Klick auf <span class="ui">Update & Deploy</span> spielt zuerst die Firmware auf und dann das Projekt.

Das Board lädt die Firmware, prüft sie und startet neu. Der Dialog zeigt jeden Schritt und wie lange er dauert. Fertig ist das Update erst, wenn das Board mit der neuen Firmware zurück ist. Beim Aufspielen ohne Projekt steht dann <span class="ui">Installed</span>.

Auf dem Board steht währenddessen <span class="ui fw">Firmware update</span> und <span class="ui fw">do not switch off</span>. Das Waveshare 4", das 4.3B und das 7" zeigen die Ansage nur ein paar Sekunden und werden dann bis zum Neustart schwarz, weil ihr Bild beim Schreiben der Firmware flackern würde. Mit einer älteren Firmware flackert das Display während des Updates noch. Auch dann läuft das Update weiter.

Geht dabei etwas schief, bricht das Board ab und läuft mit seiner bisherigen Firmware weiter. Es schreibt die neue in einen zweiten Speicherbereich und wechselt erst, wenn sie vollständig und geprüft ist. Das Projekt wird dann nicht übertragen.

Ein Board, das nicht online ist, bekommt kein Update. Der Dialog sagt, was zu prüfen ist.

Eine neuere Firmware als die mitgebrachte, etwa eine Testversion, ersetzt Deploy nie.

## Ohne Projekt

Unter dem Link <span class="ui">Firmware...</span> im selben Dialog spielst du eine Firmware auch ohne Projekt auf. <span class="ui">Install release</span> installiert die Version, die der Designer mitbringt, zum Beispiel um ein Board aktuell zu machen, bevor es ein Projekt bekommt. Hat das Board eine neuere Firmware, fragt der Dialog nach und nennt beide Versionen, denn damit stufst du es herunter.

## Eine Datei aufspielen

<span class="ui">From file...</span> spielt eine Firmware-Datei von deinem Computer auf, etwa eine Testversion. Der Designer prüft vorher, ob sie für dieses Board gebaut ist, und lehnt sie sonst ab.

## Systemgeneration

Designer und Firmware teilen eine Systemgeneration, zum Beispiel 1.0. Ändert sich die erste Zahl, verstehen sich die beiden nicht mehr. Der Designer verweigert dann das Übertragen eines Projekts und verlangt zuerst ein Firmware-Update. Ändert ein Update die Systemgeneration, weist der Dialog darauf hin. Übertrage dein Projekt danach noch einmal.

## Ein Board, das nie im Designer auftaucht

Ein neues Board hat noch keine Schaltli-Firmware, der Designer kann es also nicht aktualisieren. Es muss einmal über USB [geflasht](/geraete/flashen) werden. Der Link <span class="ui">Flash it over USB</span> unter <span class="ui">Firmware...</span> führt zum Flasher.

Android-Handys haben keine Firmware. Neue Versionen der App installierst du wie beim ersten Mal, siehe [Android-App](/geraete/android#installieren).
