"use strict";
/* The module does not use or mutate the standard renderer/position. */
(function (root) {
  const variants = Object.freeze({
    grand: { shape: [10, 10] }, seirawan: { shape: [8, 8], reserves: true },
    placement: { shape: [8, 8], reserves: true }, extinction: { shape: [8, 8] },
    knightmate: { shape: [8, 8] }, shogi: { shape: [9, 9], reserves: true },
    minishogi: { shape: [5, 5], reserves: true }, xiangqi: { shape: [9, 10], lines: true },
    janggi: { shape: [9, 10], lines: true }, makruk: { shape: [8, 8] },
    shatranj: { shape: [8, 8] }, amazon: { shape: [8, 8] }, losalamos: { shape: [6, 6] },
    capahouse: { shape: [10, 8], reserves: true }, crazyhouse: { shape: [8, 8], reserves: true },
    capablanca: { shape: [10, 8] }, janus: { shape: [10, 8] }
  });
  const letters = "abcdefghijkl";
  const choices = s => s.trim() ? s.trim().split(/\s+/) : [];
  function parseFen(fen) {
    const [placement, turn] = fen.split(" ");
    const [layout, pocket = ""] = placement.split("[");
    const rows = layout.split("/").map(rank => (rank.match(/\d+|\+?[A-Za-z]~?|\*/g) || []).flatMap(token =>
      /^\d+$/.test(token) ? Array(Number(token)).fill(null) : [token]));
    return { rows, turn, pocket: pocket.replace("]", "") };
  }
  function moveInfo(move) {
    const [mainMove, duckMove] = move.split(",");
    const duck = duckMove ? /([a-z]\d+)$/.exec(duckMove)?.[1] : undefined;
    if (duckMove && !duck) throw new Error("Unbekannter Entenzug: " + move);
    const drop = /^([a-z])@([a-z]\d+)(.*)$/i.exec(mainMove);
    if (drop) return { raw: move, from: drop[1].toUpperCase() + "@", to: drop[2], extra: drop[3] };
    const normal = /^([a-z]\d+)([a-z]\d+)(.*)$/.exec(mainMove);
    if (normal) return { raw: move, from: normal[1], to: normal[2], extra: normal[3], duck };
    throw new Error("Unbekannte Zugnotation: " + move);
  }
  function replay(board, moves) {
    if (!Array.isArray(moves) || moves.length > 2000) throw new Error("Ungültige Zugliste");
    for (const move of moves) {
      if (typeof move !== "string" || board.isGameOver() || !choices(board.legalMoves()).includes(move) || !board.push(move)) {
        throw new Error("Ungültiger Zug im Speicherstand");
      }
    }
  }
  let engine;
  function loadEngine() {
    if (engine) return engine;
    engine = new Promise((resolve, reject) => {
      const script = root.document.createElement("script");
      const timeout = root.setTimeout(() => failed(), 10000);
      function failed() {
        root.clearTimeout(timeout);
        script.remove();
        reject(new Error("Lokale Varianten-Engine nicht verfügbar."));
      }
      root.SchachNovaFFishModule = {
        onRuntimeInitialized() {
          root.clearTimeout(timeout);
          try { (new this.Board("chess")).delete(); resolve(this); }
          catch (error) { reject(error); }
        },
        onAbort: failed
      };
      script.src = "advanced-variants-engine/ffish-browser.js";
      script.onerror = failed;
      root.document.head.append(script);
    }).catch(error => { engine = undefined; throw error; });
    return engine;
  }
  const api = { variants, parseFen, moveInfo, replay, loadEngine };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (!root.document) return;
  root.SchachNovaAdvancedVariants = api;

  const doc = root.document;
  const get = id => doc.getElementById(id);
  const pieceSets = {
    common: { K: "♚ König", Q: "♛ Dame", B: "♝ Läufer", N: "♞ Springer", R: "♜ Turm", P: "♟ Bauer",
      A: "A Erzbischof", C: "C Kanzler", J: "J Janus", E: "E Elefant", H: "H Falke", M: "M Mann" },
    shogi: { K: "玉 König", G: "金 Goldgeneral", S: "銀 Silbergeneral", N: "桂 Springer", L: "香 Lanze",
      B: "角 Läufer", R: "飛 Turm", P: "歩 Bauer" },
    xiangqi: { K: "將 General", A: "士 Berater", B: "象 Elefant", N: "馬 Pferd", R: "車 Wagen", P: "卒 Soldat", C: "炮 Kanone" },
    janggi: { K: "將 General", A: "士 Wächter", B: "象 Elefant", N: "馬 Pferd", R: "車 Wagen", P: "卒 Soldat", C: "包 Kanone" },
    makruk: { K: "♚ König", M: "M Met", S: "S Khon", N: "♞ Springer", R: "♜ Turm", P: "♟ Bauer", F: "F Umgewandelter Bauer" },
    shatranj: { K: "♚ König", Q: "F Fers", B: "A Alfil", N: "♞ Springer", R: "♜ Turm", P: "♟ Bauer" }
  };
  const labels = () => Object.fromEntries((root.SchachNovaVariantCatalog || []).map(x => [x.id, x.name]));
  const keyOf = piece => piece.replace(/[+~]/g, "").toUpperCase();
  const colorOf = piece => piece === piece.toUpperCase() ? "w" : "b";
  const playerName = color => color === "w" ? "Weiß" : "Schwarz";
  let board, screen, id, selected, flipped, full, moved, targets, pending, rulesEngine, launching, claimed;
  const storageKey = () => "schachnova-adv-game-v1:" + id;
  function side(player) { return player === "w" ? "nv-w" : "nv-b"; }
  function pieceInfo(piece) {
    const kind = keyOf(piece);
    const set = pieceSets[id === "minishogi" ? "shogi" : id] || pieceSets.common;
    const label = id === "amazon" && kind === "A" ? "A Amazone" :
      id === "knightmate" && kind === "K" ? "♞ Königsspringer" : (set[kind] || pieceSets.common[kind] || kind + " Figur");
    const [icon, ...name] = label.split(" ");
    return { icon: (piece.startsWith("+") ? "+" : "") + icon, name: name.join(" ") + (piece.startsWith("+") ? " (befördert)" : "") };
  }
  function elem(tag, text, cls) {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function button(text, fn, cls) {
    const e = elem("button", text, cls);
    e.type = "button";
    e.addEventListener("click", fn);
    return e;
  }
  function save() {
    try { root.localStorage.setItem(storageKey(), JSON.stringify({ moves: moved, claimed })); } catch (_) {}
  }
  function setFull(value) {
    full = value;
    screen.classList.toggle("nv-full", value);
    try { root.AndroidBoardView?.setImmersive(value); } catch (_) {}
    get("nvFull").textContent = value ? "Vollbild verlassen" : "Nur Brett";
    get("nvFull").setAttribute("aria-pressed", String(value));
    get("nvFull").focus({preventScroll:true});
  }
  function close() {
    if (!screen || screen.hidden) return;
    if (pending) { dismissChoice(); render(); return; }
    if (full) { setFull(false); return; }
    board.delete();
    board = null;
    screen.hidden = true;
    get("homeScreen").hidden = false;
    get("launchGame").focus({preventScroll:true});
  }
  function closeFromAndroid() {
    if (!screen || screen.hidden) return false;
    if (pending) { dismissChoice(); render(); } else close();
    return true;
  }
  function startFresh() {
    board?.delete();
    board = new rulesEngine.Board(id);
    moved = [];
    claimed = false;
    selected = null;
    pending = null;
  }
  function createScreen() {
    screen = elem("section", "", "nv-screen");
    screen.id = "novaAdvancedVariantScreen";
    screen.hidden = true;
    screen.innerHTML = '<header class="nv-header"><div class="nv-tools"></div><h1 id="nvTitle"></h1></header>' +
      '<div id="nvStatus" role="status" aria-live="polite"></div><div class="nv-board-wrap">' +
      '<div id="nvBoard" class="nv-board" aria-label="Schachbrett" tabindex="-1"></div></div>' +
      '<div id="nvPockets" class="nv-pockets"></div><div id="nvChoice" class="nv-choice" role="group" aria-label="Zugoptionen" hidden></div>' +
      '<div id="nvActions" class="nv-tools"></div><details id="nvRules"><summary>Regeln und Figuren</summary><p id="nvDescription"></p><p id="nvLegend"></p><p>Regel-Engine: <a href="advanced-variants-engine/SOURCE.txt" target="_blank" rel="noopener">Fairy-Stockfish · GPL-3.0</a></p></details>';
    get("homeScreen").after(screen);
    const back = button("Zurück", close);
    const fullscreen = button("Nur Brett", () => setFull(!full));
    fullscreen.id = "nvFull";
    fullscreen.setAttribute("aria-pressed", "false");
    screen.querySelector(".nv-tools").append(back, fullscreen);
    const undo = button("Zug zurück", () => {
      dismissChoice();
      if (!moved.length) return;
      board.pop(); moved.pop(); claimed = false; selected = null; save(); render();
    });
    undo.id = "nvUndo";
    const draw = button("Remis beanspruchen", () => {
      if (board.isGameOver(true) && board.result(true) === "1/2-1/2") { claimed = true; save(); render(); }
    });
    draw.id = "nvClaim";
    get("nvActions").append(undo, draw, button("Brett drehen", () => { flipped = !flipped; render(); }), button("Neue Partie", () => {
      if (moved.length && !root.confirm("Aktuelle Partie ersetzen?")) return;
      startFresh(); save(); render();
    }));
    screen.addEventListener("keydown", event => {
      if (event.key === "Escape" && (pending || full)) { event.stopPropagation(); if (pending) { dismissChoice(); render(); } else setFull(false); }
    });
  }
  function dismissChoice() {
    pending = null;
    get("nvChoice").hidden = true;
  }
  function play(move) {
    if (claimed || board.isGameOver() || !choices(board.legalMoves()).includes(move.raw) || !board.push(move.raw)) return;
    moved.push(move.raw); selected = null; dismissChoice(); save(); render();
    get("nvBoard").querySelector('[data-square="' + move.to + '"]')?.focus({preventScroll:true});
  }
  function chooseUpgrade(available) {
    if (available.length === 1) { play(available[0]); return; }
    const panel = get("nvChoice");
    panel.replaceChildren(elem("strong", "Zug wählen"));
    pending = true;
    for (const move of available) {
      const name = !move.extra ? "Ohne Zusatz" : move.extra === "+" ? "Befördern" :
        id === "seirawan" ? pieceInfo(move.extra[0]).name + " einsetzen (" + move.from + ")" :
          "Umwandeln: " + pieceInfo(move.extra[0]).name;
      panel.append(button(name, () => play(move)));
    }
    panel.append(button("Abbrechen", () => { dismissChoice(); render(); get("nvBoard").focus({preventScroll:true}); }));
    panel.hidden = false;
    panel.querySelector("button")?.focus({preventScroll:true});
  }
  function pick(square) {
    if (pending) return;
    const available = targets.filter(m => m.from === selected && m.to === square);
    if (available.length) { chooseUpgrade(available); return; }
    selected = selected === square ? null : targets.some(m => m.from === square) ? square : null;
    render();
    get("nvBoard").querySelector('[data-square="' + square + '"]')?.focus({preventScroll:true});
  }
  function render() {
    const { rows, pocket, turn } = parseFen(board.fen(true));
    const [width, height] = variants[id].shape;
    const ended = board.isGameOver(claimed);
    const result = ended ? board.result(claimed) : "*";
    const label = labels()[id] || id;
    const checked = choices(board.checkedPieces());
    const last = moved.length ? moveInfo(moved[moved.length - 1]) : {};
    get("nvTitle").textContent = label;
    const status = ended ? ({ "1/2-1/2": "Remis", "1-0": "Weiß gewinnt", "0-1": "Schwarz gewinnt" })[result] || "Partie beendet" :
      playerName(turn) + " am Zug" + (board.isCheck() ? " · Schach" : "");
    const fullStatus = status + " · " + width + " × " + height + " · Lokal ohne Uhr";
    if (get("nvStatus").textContent !== fullStatus) get("nvStatus").textContent = fullStatus;
    get("nvUndo").disabled = !moved.length;
    get("nvClaim").hidden = ended || !board.isGameOver(true) || board.result(true) !== "1/2-1/2";
    targets = ended ? [] : choices(board.legalMoves()).map(moveInfo);
    const surface = get("nvBoard");
    screen.style.setProperty("--nv-stage-cols", width);
    screen.style.setProperty("--nv-stage-rows", height);
    surface.style.setProperty("--nv-width", width);
    surface.style.setProperty("--nv-height", height);
    surface.classList.toggle("nv-lined", !!variants[id].lines);
    surface.classList.toggle("nv-river", id === "xiangqi");
    const squares = doc.createDocumentFragment();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const row = flipped ? height - 1 - y : y, col = flipped ? width - 1 - x : x;
      const square = letters[col] + (height - row), figure = rows[row][col];
      const isTarget = targets.some(m => m.from === selected && m.to === square);
      const e = button("", () => pick(square), "nv-square");
      e.dataset.square = square;
      e.classList.toggle("nv-dark", (row + col) % 2 !== 0);
      e.classList.toggle("nv-active", selected === square);
      e.classList.toggle("nv-target", isTarget);
      e.classList.toggle("nv-last", last.from === square || last.to === square);
      e.classList.toggle("nv-check", checked.includes(square));
      e.classList.toggle("nv-start", x === 0);
      e.classList.toggle("nv-end", x === width - 1);
      e.classList.toggle("nv-top", y === 0);
      e.classList.toggle("nv-bottom", y === height - 1);
      e.classList.toggle("nv-river-adjacent", y === 4 || y === 5);
      if (variants[id].lines && x >= 3 && x <= 5 && (y <= 2 || y >= height - 3)) {
        const localRow = y % (height - 3);
        if (x === 3 + localRow) e.classList.add("nv-diagonal-down");
        if (x === 5 - localRow) e.classList.add("nv-diagonal-up");
      }
      const figureName = figure ? playerName(colorOf(figure)) + " · " + pieceInfo(figure).name : "leer";
      e.setAttribute("aria-label", square + " · " + figureName + (isTarget ? " · legales Ziel" : ""));
      e.setAttribute("aria-pressed", String(selected === square));
      if (figure) e.append(elem("span", pieceInfo(figure).icon, "nv-piece " + side(colorOf(figure))));
      if (y === height - 1 || x === 0) e.append(elem("span", y === height - 1 && x === 0 ? square : y === height - 1 ? letters[col] : String(height - row), "nv-coordinate"));
      squares.append(e);
    }
    surface.replaceChildren(squares);
    const reserves = get("nvPockets");
    reserves.replaceChildren();
    reserves.hidden = !variants[id].reserves;
    if (variants[id].reserves) for (const color of ["w", "b"]) {
      const elements = elem("div", "", "nv-reserve");
      elements.append(elem("span", "Reserve " + playerName(color) + ":"));
      const pieces = [...pocket].filter(p => colorOf(p) === color);
      if (!pieces.length) elements.append(elem("span", "–"));
      for (const p of new Set(pieces)) {
        const key = keyOf(p) + "@";
        const b = button(pieceInfo(p).icon + " ×" + pieces.filter(c => c === p).length,
          () => { dismissChoice(); selected = selected === key ? null : key; render();
            get("nvPockets").querySelector('[data-pocket="' + color + key + '"]')?.focus({preventScroll:true}); }, "nv-pocket");
        b.dataset.pocket = color + key;
        b.disabled = color !== turn || !targets.some(m => m.from === key);
        b.setAttribute("aria-label", playerName(color) + " · " + pieceInfo(p).name + " einsetzen");
        b.setAttribute("aria-pressed", String(selected === key));
        elements.append(b);
      }
      reserves.append(elements);
    }
    const meta = (root.SchachNovaVariantCatalog || []).find(v => v.id === id);
    get("nvDescription").textContent = meta?.description || "";
    const pieces = new Set(rows.flat().filter(p => p && p !== "*").map(keyOf).concat([...pocket].map(keyOf)));
    get("nvLegend").textContent = [...pieces].map(p => pieceInfo(p).icon + " " + pieceInfo(p).name).join(" · ");
  }
  async function launch(variant) {
    if (launching) return;
    launching = true;
    const notice = get("homeNotice");
    const launchButton = get("launchGame");
    launchButton.disabled = true;
    notice.textContent = "Lokale Varianten-Engine wird geladen …";
    try {
      rulesEngine = await loadEngine();
      if (!choices(rulesEngine.variants()).includes(variant)) throw new Error("Variante nicht in dieser Engine verfügbar");
      if (get("homeScreen").hidden || get("novaGameSetup").hidden ||
          get("variantSelect").value !== variant ||
          doc.querySelector('#novaPlaySection [data-mode="variants"].active') == null) return;
      id = variant;
      flipped = false;
      full = false;
      startFresh();
      try {
        const saved = JSON.parse(root.localStorage.getItem(storageKey()) || "[]");
        const moves = Array.isArray(saved) ? saved : saved.moves;
        replay(board, moves); moved = moves.slice();
        claimed = saved.claimed === true && board.isGameOver(true) && board.result(true) === "1/2-1/2";
      } catch (_) { startFresh(); }
      if (!screen) createScreen();
      screen.hidden = false;
      setFull(false); dismissChoice();
      get("nvRules").open = false;
      render();
      get("homeScreen").hidden = true;
      notice.textContent = "";
      root.scrollTo(0, 0);
      get("nvBoard").focus({preventScroll:true});
    } catch (error) {
      board?.delete(); board = null;
      if (screen) screen.hidden = true;
      notice.textContent = "Lokale Variante konnte nicht geöffnet werden. Ist die Varianten-Engine in diesem Build enthalten?";
      console.error("SchachNova Lokale Varianten:", error);
    } finally { launchButton.disabled = false; launching = false; }
  }
  api.goBack = closeFromAndroid;

  function initialize() {
    const select = get("variantSelect"); const launchButton = get("launchGame");
    if (!select || !launchButton) return;
    const statuses = root.SchachNovaVariantStatus;
    root.SchachNovaVariantStatus = key => Object.prototype.hasOwnProperty.call(variants, key)
      ? { ...statuses?.(key), id: key, label: labels()[key] || key, localRules: true, engineConfigured: true, analysisEligible: false,
          requiresImplementation: false, reason: "Lokal zu zweit · separate Varianten-Engine" }
      : statuses?.(key);
    for (const key of Object.keys(variants)) {
      let option = [...select.options].find(o => o.value === key);
      if (!option) { option = doc.createElement("option"); option.value = key; select.append(option); }
      option.disabled = false; option.hidden = false;
      option.textContent = (labels()[key] || key) + " · lokal";
    }
    const sync = () => {
      const advanced = doc.querySelector('#novaPlaySection [data-mode="variants"].active') != null && Object.prototype.hasOwnProperty.call(variants, select.value);
      const time = get("timeChooser");
      if (time) time.classList.toggle("nv-advanced-no-clock", advanced);
      const opponent = get("variantOpponent");
      for (const option of opponent.options) if (option.value !== "local") {
        if (advanced && !option.disabled) { option.disabled = true; option.dataset.advancedLocalOnly = "1"; }
        if (!advanced && option.dataset.advancedLocalOnly) { option.disabled = false; delete option.dataset.advancedLocalOnly; }
      }
      if (!advanced) return;
      if (opponent.value !== "local") opponent.value = "local";
      const vsBot = get("variantVsBot");
      vsBot.checked = false; vsBot.disabled = true;
      get("homeBotStrength").hidden = true;
      get("variantModeAvailability").textContent = "Nur lokal zu zweit, ohne Uhr. Der letzte Stand je Variante wird auf diesem Gerät gespeichert.";
    };
    select.addEventListener("change", sync);
    get("variantOpponent")?.addEventListener("change", sync);
    get("variantVsBot")?.addEventListener("change", sync);
    doc.querySelectorAll('#novaPlaySection [data-mode]').forEach(b => b.addEventListener("click", sync));
    // Capture only the explicitly supported variants; standard/online routing is untouched.
    launchButton.addEventListener("click", event => {
      if (doc.querySelector('#novaPlaySection [data-mode="variants"].active') == null || !Object.prototype.hasOwnProperty.call(variants, select.value)) return;
      event.stopImmediatePropagation();
      if (get("variantOpponent").value !== "local") { sync(); return; }
      void launch(select.value);
    }, true);
    sync();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
})(typeof window === "undefined" ? globalThis : window);
