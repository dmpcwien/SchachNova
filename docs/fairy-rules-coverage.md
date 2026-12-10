# SchachNova: gemeinsame Variantenregeln

Der Zweig basiert auf SchachNova 1.2.0 (`7b917208`). Die Regelschicht nutzt keine neue Schach-Engine, sondern die offizielle vorhandene WASM-Bindung `ffish@0.7.10`. Die Version ist im App-Installer und in der Node-Dependency gepinnt. [Lizenz und korrespondierender Quellcode](https://github.com/fairy-stockfish/Fairy-Stockfish/tree/43b66c8abfebfcab893a3a4c349aa790d18df148) verbleiben beim bestehenden Installer.

## Umfang

- 35 kanonische Ein-Brett-Regeldefinitionen. `hill` ist ein Alias und wird nicht zusätzlich gezählt.
- Vier neue Definitionen: [Shako](https://www.pychess.org/variants/shako), [Ouk Chaktrang](https://www.pychess.org/variants/cambodian), [Chaturanga](https://www.pychess.org/variants/chaturanga) und Euro-Shogi. Chaturanga ist ausdrücklich die moderne Regelfassung aus Fairy-Stockfish, kein Anspruch auf eine sicher rekonstruierte antike Fassung.
- Online-Kandidaten für das vorhandene Zwei-Spieler-Protokoll sind genau die acht bisherigen Varianten plus Hoppel-Poppel, Torpedo, Berolina und Schach ohne Rochade. Kandidaten werden erst durch Serverrouting und Oberfläche tatsächlich auswählbar. Im Client muss die vom Server gemeldete Auswahl maßgeblich sein.
- Bot-Kompatibilität bedeutet, dass legale Varianten-Züge und Ergebnis abfragbar sind. Daraus allein folgt noch kein spielbarer Bot-Modus. Bei neuer Aktivierung muss der Bot das eigene Regelbrett verwenden und ein geprüfter UI-Test vorliegen.
- Duck nutzt zwei Teilschritte innerhalb eines atomaren Zugs. Der Parser kennt das Token, das bisherige Online-UI nicht.
- Bughouse erfordert zwei Bretter und vier Plätze. Nicht als Zwei-Spieler-Regel oder als Alias für Crazyhouse behandeln.

## Prüfungen

`npm ci --prefix online-server` und `node tests/fairy-rules.test.cjs`. Geprüft sind alle 960 Scharnagl-Stellungen, Brettformen, reproduzierbare Züge/Undo an 35 Varianten und charakteristische Fixtures. Beispiele: Shako-Kanone mit/einmal ohne Sprungstein, Ouk-Einmalsprünge, Chaturanga-Patt als Gewinn, Euro-Shogi-Beförderung und Bauerneinsetzverbote. Android-/Browser-Spielabläufe und öffentliches Deployment sind ein eigener Integrationsschritt.

## Stolperfallen

- Die Engine meldet im WASM-Lade-Callback zunächst eine leere Variantenliste. Erst ein kurzes Standard-Regelbrett initialisiert die eingebaute Kartei.
- `fen(true)` muss `+`, `~`, `*` und optionale Reserveklammern bewahren. Die Engine selbst ist die Autorität für legale Züge — Syntaxprüfung allein reicht nicht.
- Emscripten-Regelbretter müssen nach dem Spiel freigegeben werden. Ein Bot braucht einen eigenen aus der aktuellen Stellung abgeleiteten Spielzustand oder getrennten Zug-Stack.
- Bei Torpedo kann das en-passant-Ziel z. B. `e4` lauten; die klassische Beschränkung auf Reihen 3 bzw. 6 ist im Variantenprotokoll falsch.
- Hoppel-Poppel tauscht die Schlagarten von Läufern und Springern, nicht deren normalen Züge.
