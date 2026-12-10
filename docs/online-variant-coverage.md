# SchachNova: Online-Freigaben und Browser-Bot

Der Server ist die Quelle für Spielregeln und verfügbare Online-Varianten. Beim
Aufbau eines WebSockets sendet er ein zusätzliches versioniertes
`catalog`-Ereignis. Ältere Clients können es ignorieren; ältere Server werden im
neuen Client mit dem bisherigen Acht-Varianten-Katalog erkannt. Ein Raum behält
immer seine Regel-ID und Stellung; Join und Resume übernehmen die Varianten-ID
vom Server. Einladungen enthalten nur den Raumcode, nie den Wiederverbindungstoken.

| Umfang | Server und beide Online-Oberflächen |
|---|---|
| Klassisch, Schach960, Drei-Schach, King of the Hill, Atomschach, Crazyhouse, Horde, Racing Kings | Bestehende acht Varianten; transport-, server- und browsergeprüfte Basis |
| Hoppel-Poppel, Torpedo-Schach, Berolina-Schach, Schach ohne Rochade | Werden durch das gemeinsame, ausdrücklich geprüfte `ONLINE_VARIANT_REGISTRY` aktiviert; FEN/Legalität je Modus testen. Berolina nutzt ggf. zwei Koordinaten im en-passant-Feld. |
| Andere 8×8-Regeln | Keine generische Freigabe. Spezialfiguren, unübliche Könige und Mehrfachaktionen benötigen explizit geprüfte Darstellung/Notation. |
| Andere Brettmaße und Tandem | Nicht durch dieses Online-Protokoll freigeschaltet. Eine Liste lokaler Regeln ist kein Nachweis für mehr Online-Modi. |

Verbindungen und private Sitzplatztokens können auf demselben Gerät nach
Seiten-Neuladen wiederverwendet werden. Der Server speichert Räume im RAM.
Neustart oder Ablauf verlieren alte Partien; ein Einladungslink verschafft
keinen Zugriff auf den Platz eines schon beigetretenen Spielers.

## Prüfen

- `npm ci --prefix online-server && npm test --prefix online-server`
- `node tests/online-client.test.cjs`
- `bash scripts/install-advanced-variants.sh` (stellt die fixierten Browser-Assets bereit).
- `CHESS_TEST_EXPANDED=1 python tests/online-cross-platform.browser.py` mit Playwright/Chromium: gemeinsame mobile App-Oberfläche und echte PC-Seite, beide an denselben lokalen Dienst angeschlossen. Dies ist kein Test auf einem physischen Android-Gerät.
- PC-Bot: Der Server liefert `/play/bot` separat von Freundesräumen. Vor Freigabe die Auswahl, Zugausführung, die Antwort des echten Bots und eine künstlich fehlende Engine im echten Browser prüfen. Build des bestehenden Dienstes: im Ordner `online-server` `npm ci --omit=dev && bash ../scripts/install-advanced-variants.sh`. Client-Engine und Regeldateien sind auf demselben Origin; WASM-Ausführung ist nur im CSP der Bot-Seite freigegeben.

## 1.3.1: Räuberschach und Fünf-Schach
Räuberschach folgt dem [Lichess-Regelprofil](https://lichess.org/variant/antichess): Schlagzwang, nicht königliche Könige, Königs-Umwandlung sowie Sieg ohne Figuren oder legalen Zug. Fünf-Schach nutzt das gepinnte [Fairy-Stockfish-Regelprofil](https://fairy-stockfish.github.io/variants/) mit eigenem Restzähler und fünftem Schach als zusätzlichem Siegkriterium. Der Server bleibt für Züge und Ergebnisse maßgeblich. Alte App-Versionen erkennen die zwei neuen Protokollprofile nicht, führen aber die 12 bisherigen Varianten weiter.
