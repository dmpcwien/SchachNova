# Tandemschach online: Protokoll und Regeln

Das bestehende Zwei-Spieler-Protokoll unter `/game` bleibt unverändert. `/tandem`
ist ein separater WebSocket für private, flüchtige Vier-Spieler-Räume. Kein Login
und kein Beobachterplatz; ein Einladungscode ermöglicht das Belegen eines freien
Platzes, ein 256-Bit-Token allein stellt den konkreten eigenen Platz wieder her.
Token gehören weder in Einladungslinks noch in die Statusnachrichten für andere
Spieler. Browser und Android benutzen dieselben Regeln und Nachrichten.

## Konkrete Regeln

SchachNova verwendet die vorhandenen lokalen Bughouse-Regeln, nicht die
Crazyhouse-Einbrett-Reserve. Partner spielen gegensätzliche Farben: A-Weiß und
B-Schwarz gegen A-Schwarz und B-Weiß. Jeder Schlag liefert die Figur unmittelbar
an den Partner, eine geschlagene Umwandlungsfigur zählt als Bauer. Ein Einsetzen
verbraucht den Zug; Bauern dürfen nur in Reihen 2–7 eingesetzt werden und
dürfen von ihrer Grundreihe wie üblich zwei Felder ziehen.

Im Schach zählt ein theoretisch legaler Einsetzzug als mögliche Abwehr,
selbst wenn momentan keine passende Figur in der Reserve oder auf dem
Partnerbrett ist. Die laufende Uhr wird dabei nicht angehalten. Ohne
Schach wartet eine Seite ohne legalen Zug nur, wenn auf dem Partnerbrett
übertragbares Material einen legalen Einsetzzug ermöglichen könnte.
Ein endgültiges Patt bedeutet die Niederlage der blockierten Seite, wie
in der Offline-Variante. Bughouse kennt dafür verschiedene Hausregeln. Ein Matt,
eine Aufgabe oder der erste Zeitablauf beendet beide Bretter für das ganze
Team sofort. Zwei wirklich zeitgleiche Flaggen ergeben Remis, wenn es je
einen Spieler pro Team trifft, sonst verliert das zweimal getroffene Team.
Es gibt keine automatische Wiederholungs- oder 50-Züge-Regel; das technische
Raumlimit von 2.000 Halbzügen beendet einen Raum remis.

Referenz für Figurenübergabe, Umwandlungsfiguren, Bauern und das Warten auf
eine denkbare Schachabwehr: [Chess.com Bughouse](https://support.chess.com/en/articles/8615092-what-is-bughouse).
Diese Regeln legen nicht alle Hausregeln anderer Anbieter fest.

## Nachrichten

Alle Platzanfragen enthalten `format: "tandem-v1"`. Die Sitznamen sind
`Aw`, `Ab`, `Bw`, `Bb`. Nur wenn alle vier Sitze verbunden sind, starten
zwei unabhängige Uhren mit je 3, 5 oder 10 Minuten ohne Inkrement. Eine
Verbindungsunterbrechung pausiert die Uhren nicht. Serverzeit und Partie-Status,
nicht das Spielergerät, sind maßgeblich; ein Server-Neustart beendet
flüchtige Räume.

- `create { seat, minutes, format }`
- `join { room, seat?, format }`
- `resume { room, token, format }`
- `move { room, boardRevision, uci }`; Brett und Farbe kommen vom
  authentifizierten Sitz, nicht aus der Nutzlast. Die Brettrevision zählt
  nur die Züge dieses Bretts. Ein gleichzeitiger Zug auf dem Partnerbrett
  macht sie nicht veraltet. Einsetzungen werden immer mit der tatsächlichen
  Reserve zum Verarbeitungszeitpunkt geprüft.
- `resign { room }`, `leave { room }`, `cancel { room }`

`joined` liefert Code, eigenen Sitz und dessen Token nur an diesen
Client. `left { room }` bestätigt die Trennung vom Raum, bevor weitere
Raumstände an die übrigen Sitze gesendet werden. `state` liefert beide `boards`, `seats`, `status`, `startedAt`,
`serverNow`, die Restzeit je Sitz in `clocks`, `transfer` des letzten
Zugs und den gemeinsamen `end`. Autoritative legale Züge werden nur
für das aktive Brett des eigenen Sitzes geliefert. Alle Sitz- und
Uhrenwerte sind Momentaufnahmen; der Browser kann die beiden laufenden
Uhren lokal weiterzählen, er entscheidet nicht über einen Zeitablauf.
