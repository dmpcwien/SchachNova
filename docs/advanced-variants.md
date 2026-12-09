# Erweiterte lokale SchachNova-Varianten

Die Regeln kommen aus dem offiziellen Fairy-Stockfish-WASM-Binding `ffish@0.7.10`.
Vor dem Android-Build `scripts/install-advanced-variants.sh` (npm-SHA-512 und
Lizenz-SHA-256 fest gepinnt) aufrufen. Die Lizenz und der exakte korrespondierende
Quellcode (Commit `43b66c8abfebfcab893a3a4c349aa790d18df148`) stehen im generierten
Ordner `advanced-variants-engine`. Dieser Ordner gehört nicht in Git.

Aktiv: Capablanca, Janus, Grand, Seirawan, Aufstellungsschach, Extinction,
Knightmate, Shogi, Mini-Shogi, Xiangqi, Janggi, Makruk, Shatranj, Amazon,
Los Alamos, Capahouse, Crazyhouse. Jeweils lokal zu zweit ohne Zeitkontrolle;
keine Computer-/Onlineanbindung oder Archivanalyse in diesem Modul.
Die letzte Partie pro Variante wird als Zugliste lokal gespeichert. Das
Programm überprüft die Züge beim Wiederöffnen erneut mit der Regel-Engine.

## Prüfungen und Stolperfallen

- Die native Brettgröße stammt von der geprüften Variantenliste und wird gegen
  die Engine-FEN getestet (Grand: 10×10; Mini-Shogi: 5×5; Los Alamos: 6×6;
  Xiangqi/Janggi: 9×10; Capablanca/Janus/Capahouse: 10×8; sonst 8×8).
- Bei npm 0.7.10 ist `variants()` nach dem WASM-Lade-Callback zunächst leer:
  Ein seiteneffektfreies kurzlebiges Standardbrett initialisiert die Kartei.
- `fen(true)` liefert bei beförderten Stücken +/~-Markierungen und farbige
  Reserven im Klammerpaar; ein einfacher Buchstaben-Parser zerstört diese.
  `board.pocket(true)` gibt hier überraschend die schwarze Reserve zurück,
  obwohl `board.turn()` mit Weiß am Zug true liefert. Das UI liest stattdessen
  Reserven und Zugrecht aus FEN.
- Der veröffentlichte npm-README-Katalog ist unvollständig (z. B. Duck).
  Das ausgelieferte WASM wird direkt getestet. Duck und Bughouse sind
  ausdrücklich nicht von diesem UI aktivierbar, weil sie eigene Abläufe haben.
- Die unmodifizierte alte Node-Bindung probiert mit neueren Node-Versionen für
  lokale WASM-Dateien fälschlich das globale Fetch. Der Node-Test deaktiviert
  Fetch im Testprozess; die Browser-Bindung lädt regulär vom APK-Asset-Host.
- Chromium-Smoke-Test unter 360 px: alle Varianten gestartet und Brettgröße
  geprüft; Grand Zug/Wiederaufnahme/Undo/Vollbild, Seirawan Reservefigur,
  Crazyhouse Bauer einsetzen, Janggi Passzug manuell im Browser verifiziert.
  Android-WebView/echtes Samsung-Gerät muss separat abgenommen werden.
