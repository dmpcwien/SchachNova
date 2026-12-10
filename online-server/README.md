# SchachNova: Online-Freundschaftspartien

Der Server prüft **Klassisch, Schach960, Drei-Schach, King of the Hill,
Atomschach, Crazyhouse, Horde und Racing Kings**. Kein Konto, keine Uhr,
keine Rangliste, keine Online-Bots. Andere Katalogvarianten bleiben lokal.
Standardschach verwendet `chess.js`; die Varianten laufen mit
`ffish@0.7.10` ([Fairy-Stockfish, GPLv3](https://github.com/fairy-stockfish/Fairy-Stockfish)).
Der Server entscheidet über legale Züge und den Abschluss. Die technische
Obergrenze beträgt 2.000 Halbzüge. Ein Verbindungsabbruch ist keine Aufgabe.

Einladungen als Code oder als HTTPS-Link `/play#CODE`. Auf der PC-Browserseite
ist keine Installation nötig. Der Link enthält nur den beitretbaren Raum,
keinen Sitzplatzschlüssel. Der Browser speichert seinen eigenen Schlüssel nur
lokal für das Wiederverbinden.

## Start und Test

Node.js 22 oder neuer. Im Ordner `online-server`:

```sh
npm ci
npm test
npm start
```

Der Server lauscht auf `0.0.0.0` und verwendet `PORT` (lokal standardmäßig 8080).
Er bietet `GET /healthz`, Browser-Spiel unter `/play` und WebSocket unter `/game`. Die Browser-Seite verwendet die gleichen clientseitigen Dateien wie die App, daher muss der Checkout auch `app/src/main/assets/` enthalten. Für ein Deployment muss der
Reverse-Proxy TLS anbieten und WebSocket-Upgrades weiterleiten. Den App-Endpunkt
auf `wss://<hostname>/game` einstellen, nicht `ws://`. Auf Render: Root
Directory leer, Build Command `cd online-server && npm ci --omit=dev`, Start Command
`cd online-server && npm start`, Health Check Path `/healthz`. Eine Instanz verwenden; dieser Server
teilt keinen Zustand zwischen Prozessen.

`CHESS_MAX_ROOMS`: Standardwert 500, zulässig 1–1.000.
`CHESS_ROOM_TTL_MS`: Standardwert 24 Stunden, zulässig 30 Sekunden bis 7 Tage.
Erfolgreiches Beitreten, Wiederverbinden, Ziehen, Aufgeben und das Verwerfen einer Einladung zählen als
Aktivität. Ein einmal gestarteter Raum hält beide Plätze für dieselben Tokens
reserviert, auch wenn ein Spieler nicht mehr verbunden ist.

**Sitzungsspeicherung:** Räume, Züge und Sitzplatz-Tokens sind nur im
Arbeitsspeicher gespeichert. Nach Ablauf, Server-Neustart, einem neuen Deployment
oder der Stilllegung durch einen Gratisanbieter können sie nicht
wiederhergestellt werden. Nach einem bloßen Netzwerkwechsel ist Wiederverbinden
möglich, wenn dieselbe Instanz den Raum noch hat. Der Server benötigt keine
Namen, E-Mails oder Konten. Der Hostinganbieter kann eigene Verbindungsprotokolle
führen. Der Spielcode ist zum Teilen gedacht, ein Sitzplatz-Token nicht.

## Protokoll

Ein WebSocket empfängt und sendet JSON-Objekte. Die Felder `type`, `room` und
`revision` sind Groß-/Kleinschreibung-sensitiv. Einladungscodes bestehen aus zehn
großgeschriebenen Hex-Zeichen.

Client-Anfragen:

- `{type:"create",variant,color:"white"|"black"|"random"}`
- `{type:"join",room,variant?}`: Der Raum bestimmt die Variante; eine abweichend gewünschte Variante wird abgewiesen. Belegt den freien Platz, erstellt nie
  einen Raum.
- `{type:"resume",room,token}`: Ersetzt eine alte Verbindung desselben Platzes.
- `{type:"move",room,revision,uci}`: UCI, z. B. `e2e4`, `e7e8q` oder `P@e4` für einen Crazyhouse-Einsatz. Schach960-Rochaden laufen per König-auf-Turm.
- `{type:"resign",room,revision}`: Beendet die laufende Partie für beide.
- `{type:"cancel",room,revision}`: Der Gastgeber verwirft eine noch nicht
  angenommene Einladung; ein Gast kann ihr danach nicht mehr beitreten.
- `{type:"leave",room}`: Trennt den Platz vom Socket, ohne Aufgabe oder
  Verlust des Tokens.

Server-Nachrichten:

- `joined`: `room`, `role` (`white`/`black`), `variant`, `revision`,
  privater `token` (nur für die eigene Verbindung).
- `state`: `room`, `variant`, `revision`, `moves` (UCI-Folge), `fen`, `status`
  (`waiting`, `playing`, `checkmate`, `variant_win`, `draw`, `resigned`, `cancelled`), `turn`,
  `winner` (Farbe oder null), `reason` (Code oder null), `online`
  (`{white:boolean, black:boolean}`), `legalMoves`. Der Server sendet dem jeweils
  anderen Platz eine leere `legalMoves`-Liste. Variantenzusätze: `pockets` für Crazyhouse und `checksRemaining` für Drei-Schach.
- `opponent_joined` / `opponent_left`: `room`, `role` des Gegenübers.
- `rejected`: stabiler `code` und lesbarer deutscher `reason`. Bei
  `stale_revision` folgt zusätzlich der aktuelle eigene `state`.
- Abschlussgründe in `state.reason`: `checkmate`, `stalemate`,
  `insufficient_material`, `threefold_repetition`, `fifty_move_rule`,
  `move_limit`, `resignation`, `host_cancelled`, sowie variantenabhängig z. B. `third_check`, `hill_reached`, `king_exploded`, `horde_eliminated`, `finish_reached` oder `both_finished`. Bei `create` ohne Variante gilt Klassisch (kompatibel mit 1.1).

`revision` steigt nur bei einem akzeptierten Zug, einer Aufgabe oder einem Verwerfen; Anwesenheit
kann sich bei unveränderter Revision ändern. Regelprüfung und aktueller Zug
lassen sich nicht durch eine veraltete oder ungültige Anfrage überschreiben.
Der Server begrenzt Nachrichten auf 2 KiB, blockiert Nachrichtenfluten pro
Verbindung, begrenzt aktive Räume/Sockets und erkennt tote Verbindungen per
Ping/Pong. Für einen großen öffentlichen Dienst sind zusätzliche Verkehrs- und
Ratenbegrenzungen am Reverse-Proxy sowie persistente Spielräume sinnvoll.

## Prüfergebnisse und Entscheidungen

- `npm test`: Zwei echte WebSocket-Verbindungen im lokalen Test für Beitritt,
  Sitzplatz-Tokens, Züge, Matt, Remis, Aufgabe und Wiederverbinden. Weitere Tests
  decken vollen Raum, falsches Token, ungültige/nicht aktuelle/zu große Anfragen,
  konkurrierende Sitzplatz-Verbindungen und Raumablauf ab.
- Die ursprüngliche Client-Schnittstelle hatte nur den generischen Beitritt.
  Dieser legt absichtlich keine Räume an: Die getrennte Erstellung verhindert
  Tippfehler-Räume und erratbare, frei gewählte Einladungen.
- Wenn npm lokal nicht ins Standard-Cacheverzeichnis schreiben kann, einen
  beschreibbaren Pfad mit `npm --cache /tmp/schachnova-npm ci` verwenden. Das ist
  eine Eigenschaft des Entwicklungsrechners, keine Servervoraussetzung.

### Unterschiedliche Brettgrößen (App 1.3.2)
Los Alamos (6×6) und Capablanca (10×8) verwenden die gepinnten Fairy-Stockfish-Regeln.
Der Katalog bleibt Version 1: ältere Apps ignorieren die neuen Formate, können
aber weiterhin ihre bisherigen Partien spielen. Erstellen, Beitreten und
Wiederverbinden in den beiden neuen Varianten erfordern `boardFormat: "rect-v1"`.
Damit kann ein älterer Client keinen Platz in einem Raum belegen, dessen Brett
er nicht anzeigen kann. PC und Android verwenden dieselbe Darstellung und
denselben Decoder; Züge werden ausschließlich vom Server freigegeben.


### Entenschach online

Beide Clients müssen `duckFormat: "duck-v1"` beim Erstellen, Beitreten oder
Wiederverbinden melden. Auf dem Bildschirm zieht man erst die Figur und setzt
dann die Ente. Bis beide Teile feststehen, bleibt der Serverzustand unverändert.
Ein vollständiger Zug ist zum Beispiel `e2e4,d5`. Beim Königsschlag entfällt das
Setzen der Ente. Wer keinen legalen Figuren-Zug mehr hat, gewinnt. Die Ente ist
kein angreifbarer Spielstein, sondern blockiert ihr Feld. Server und lokales
Entenschach verwenden dieselbe SchachNova-Regeldatei nach Tim Paulden.

Im Zugrecht sendet der Server pro Figuren-Zug eine kompakte 64-Bit-Maske für
die Entenfelder, statt alle Kombinationen aufzulisten. Der Nullwert bezeichnet
einen sofortigen Königsschlag. Beim Verbindungsabbruch bleibt nur der letzte
vollständige Zug erhalten. Das Standardprotokoll bleibt unverändert.

Test mit echtem Server und zwei Browserprofilen:
`CHROMIUM_PATH=/pfad/zu/chromium python tests/online-duck.browser.py`.
