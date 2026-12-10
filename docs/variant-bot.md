# Varianten gegen den Computer

Android: **Spielen → Varianten → Variante → Gegen Computer**. Der bestehende Schachmodus mit Stockfish bleibt für klassisches Schach unverändert. Browser: **/play/bot** startet denselben Varianten-Brettmodus und nutzt lokale Browserdaten; es wird kein Multiplayer-Raum erstellt.

33 zusätzliche Varianten plus Klassisch im Browser wählen Züge nur aus dem aktuellen Fairy-Stockfish-Regelsatz. Große Bretter, Schach960-Rochade, Umwandlungen, Einsetzen, Schachzählung und asymmetrische Siegbedingungen kommen aus demselben Regelkern. Der Varianten-Bot ist eine zeitlich begrenzte Zugauswahl, keine klassische Stockfish-Analyse auf allen Brettern. Stärke gewichtet Suchaufwand; die Partien laufen ohne Uhr und werden getrennt von Partien zu zweit gespeichert. Entenschach (zweiteilige Züge) und Bughouse (zwei gekoppelte Bretter) sind nicht für den Bot freigeschaltet.

Der Bot analysiert eine Kopie. Die aktive Partie prüft den zurückgegebenen Zug nochmals auf Aktualität und Legalität. Schließen, Neustart und Zug zurück brechen die alte Suche ab. Spielende wird nie vom Schätzwert, sondern vom Regelkern bestimmt.

Prüfung: `bash scripts/install-advanced-variants.sh`, `node scripts/test-variant-bot.cjs`, `node scripts/test-advanced-variants.cjs` und `CHROMIUM_PATH=/path/to/chromium python scripts/test-variant-bot-browser.py --pc-url http://127.0.0.1:8080/play/bot` (mit gestartetem lokalem Spielserver). Browserprüfung ersetzt keinen Test auf einem physischen Android-Gerät.

Der gepinnte ffish-Node-Code funktioniert unverändert. Der ursprüngliche Web-Wrapper brach dagegen unter der PC-Sicherheitsrichtlinie bei drei dynamischen Funktionsfabriken ab. Der Build ersetzt genau diese Fabriken durch überprüfte Closures; das originale GPL-Asset und alle Quellenhinweise bleiben erhalten. Die PC-Seite benötigt weiterhin kein allgemeines JavaScript-`unsafe-eval`, nur WebAssembly unter `wasm-unsafe-eval`.
