# SchachNova: Online-Freundschaftspartien

Dieser Server verarbeitet **Standardschach** (keine Online-Varianten, Rangliste,
Uhr oder Spielerprofile). Die Schachregeln prüft der Server mit `chess.js`.
Bei einer dreifachen Stellungswiederholung oder der 50-Züge-Regel endet die
Freundschaftspartie automatisch, ohne gesonderten Remisantrag. Eine technische
Obergrenze von 2.000 Halbzügen beschränkt die Größe eines Spielverlaufs.
Verbindungsabbruch ist keine Aufgabe.

## Start und Test

Node.js 22 oder neuer. Im Ordner `online-server`:

```sh
npm ci
npm test
npm start
```

Der Server lauscht auf `0.0.0.0` und verwendet `PORT` (lokal standardmäßig 8080).
Er bietet `GET /healthz` und WebSocket unter `/game`. Für ein Deployment muss der
Reverse-Proxy TLS anbieten und WebSocket-Upgrades weiterleiten. Den App-Endpunkt
auf `wss://<hostname>/game` einstellen, nicht `ws://`. Auf Render: Root
Directory `online-server`, Build Command `npm ci --omit=dev`, Start Command
`npm start`, Health Check Path `/healthz`. Eine Instanz verwenden; dieser Server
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

- `{type:"create",variant:"standard",color:"white"|"black"|"random"}`
- `{type:"join",room,variant:"standard"}`: Belegt den freien Platz, erstellt nie
  einen Raum.
- `{type:"resume",room,token}`: Ersetzt eine alte Verbindung desselben Platzes.
- `{type:"move",room,revision,uci}`: UCI, z. B. `e2e4` oder `e7e8q`.
- `{type:"resign",room,revision}`: Beendet die laufende Partie für beide.
- `{type:"cancel",room,revision}`: Der Gastgeber verwirft eine noch nicht
  angenommene Einladung; ein Gast kann ihr danach nicht mehr beitreten.
- `{type:"leave",room}`: Trennt den Platz vom Socket, ohne Aufgabe oder
  Verlust des Tokens.

Server-Nachrichten:

- `joined`: `room`, `role` (`white`/`black`), `variant` (`standard`), `revision`,
  privater `token` (nur für die eigene Verbindung).
- `state`: `room`, `variant`, `revision`, `moves` (UCI-Folge), `fen`, `status`
  (`waiting`, `playing`, `checkmate`, `draw`, `resigned`, `cancelled`), `turn`,
  `winner` (Farbe oder null), `reason` (Code oder null), `online`
  (`{white:boolean, black:boolean}`), `legalMoves`. Der Server sendet dem jeweils
  anderen Platz eine leere `legalMoves`-Liste.
- `opponent_joined` / `opponent_left`: `room`, `role` des Gegenübers.
- `rejected`: stabiler `code` und lesbarer deutscher `reason`. Bei
  `stale_revision` folgt zusätzlich der aktuelle eigene `state`.
- Abschlussgründe in `state.reason`: `checkmate`, `stalemate`,
  `insufficient_material`, `threefold_repetition`, `fifty_move_rule`,
  `move_limit`, `resignation`, `host_cancelled`.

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
