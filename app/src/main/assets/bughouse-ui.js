"use strict";

(function () {
  const NAMES = { P: "Bauer", N: "Springer", B: "Läufer", R: "Turm", Q: "Dame", K: "König" };
  const COLOR = { w: "Weiß", b: "Schwarz" };
  const BOARDS = ["A", "B"];
  const FILES = "abcdefgh";
  let screen, status, match, loading, message, active = "A", notice = "";
  let picked = { A: null, B: null };
  let panes = {};
  let tabs = {};
  let generation = 0;
  let previousFocus = null;
  let promo;
  let confirm;
  let homeWasHidden = false;

  function el(tag, name, value, parent) {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (value) node.textContent = value;
    if (parent) parent.appendChild(node);
    return node;
  }

  function button(label, parent, click, className) {
    const node = el("button", className, label, parent);
    node.type = "button";
    if (click) node.addEventListener("click", click);
    return node;
  }

  function pieceImage(piece) {
    const img = document.createElement("img");
    img.src = "pieces/" + piece.color + piece.type + ".svg";
    img.alt = "";
    img.draggable = false;
    return img;
  }

  function promptConfirm(text, action) {
    confirm.replaceChildren();
    el("p", null, text, confirm);
    const line = el("div", "bh-dialog-actions", null, confirm);
    button("Abbrechen", line, () => confirm.close());
    button("Bestätigen", line, () => { confirm.close(); action(); }, "bh-primary");
    confirm.showModal();
  }

  async function newMatch() {
    const attempt = ++generation;
    loading.hidden = false;
    loading.textContent = "Tandem-Regeln werden geladen …";
    status.hidden = true;
    try {
      const engine = await window.SchachNovaAdvancedVariants.loadEngine();
      if (attempt !== generation || screen.hidden) return;
      const next = new window.SchachNovaBughouseRules.Match(engine);
      match?.dispose();
      match = next;
      picked = { A: null, B: null };
      notice = "";
      active = "A";
      loading.hidden = true;
      status.hidden = false;
      render();
    } catch (error) {
      if (attempt !== generation || screen.hidden) return;
      console.error("Tandem konnte nicht geladen werden:", error);
      loading.textContent = "Tandem konnte nicht geladen werden. Tippe auf „Neue Partie“, um es erneut zu versuchen.";
    }
  }

  function init() {
    if (screen) return;
    screen = el("section", "bh-screen", null, document.body);
    screen.id = "novaBughouseScreen";
    screen.hidden = true;
    screen.setAttribute("aria-labelledby", "novaBughouseTitle");
    const header = el("header", "bh-header", null, screen);
    const h = el("h1", null, "Tandemschach", header);
    h.id = "novaBughouseTitle";
    button("Zurück", header, close);
    const help = el("details", "bh-help", null, screen);
    el("summary", null, "So spielt ihr", help);
    el("p", null, "Vier Personen am selben Gerät, zwei Bretter, keine Uhr. Team 1: A Weiß + B Schwarz. Team 2: A Schwarz + B Weiß.", help);
    el("p", null, "Schlägst du eine Figur, erhält dein Teammitglied sie für sein Brett. Wähle eine Reservefigur und ein freies Feld. Bauern dürfen nicht auf die erste oder letzte Reihe. Eine umgewandelte Figur kommt als Bauer in die Reserve.", help);
    el("p", null, "Wenn ein künftiger Einsatz noch retten könnte, darf dein Team auf Nachschub warten. Andernfalls entscheidet Matt oder Zugunfähigkeit die Tandem-Partie.", help);
    loading = el("p", "bh-loading", null, screen);
    loading.setAttribute("role", "status");
    status = el("p", "bh-status", null, screen);
    status.setAttribute("role", "status");
    message = el("p", "bh-update", null, screen);
    message.setAttribute("role", "status");
    const toolbar = el("div", "bh-toolbar", null, screen);
    const switcher = el("div", "bh-switch", null, toolbar);
    switcher.setAttribute("aria-label", "Brett wechseln");
    for (const id of BOARDS) tabs[id] = button("Brett " + id, switcher, () => { active = id; render(); });
    button("Neue Partie", toolbar, () => {
      if (match?.state.moveCount && !match.state.end) {
        promptConfirm("Die laufende Partie verwerfen?", newMatch);
      } else void newMatch();
    });
    const grid = el("div", "bh-grid", null, screen);
    for (const id of BOARDS) {
      const panel = el("article", "bh-panel", null, grid);
      const top = el("header", "bh-board-header", null, panel);
      el("h2", null, "Brett " + id, top);
      const turn = el("p", "bh-turn", null, top);
      const full = button("Vollbild", top);
      full.id = "novaBughouseFull" + id;
      // The app registers the shared fullscreen controller; hide the button in standalone use.
      full.hidden = true;
      const stage = el("div", "bh-stage", null, panel);
      stage.id = "novaBughouseStage" + id;
      const board = el("div", "bh-board", null, stage);
      board.id = "novaBughouseBoard" + id;
      board.setAttribute("role", "group");
      board.setAttribute("aria-label", "Schachbrett " + id);
      const squares = {};
      for (let rank = 8; rank >= 1; rank--) {
        for (let f = 0; f < 8; f++) {
          const key = FILES[f] + rank;
          const sq = button(null, board, () => tap(id, key), (f + 8 - rank) % 2 ? "bh-dark" : "bh-light");
          sq.dataset.square = key;
          sq.setAttribute("aria-label", key);
          squares[key] = sq;
        }
      }
      const pockets = {};
      for (const color of ["w", "b"]) {
        const row = el("div", "bh-pocket-row", null, stage);
        const title = el("span", "bh-pocket-title", null, row);
        title.textContent = COLOR[color] + " · Team " + window.SchachNovaBughouseRules.teamOf(id, color);
        const items = el("div", "bh-pocket-items", null, row);
        pockets[color] = {};
        for (const type of window.SchachNovaBughouseRules.TYPES) {
          const token = button(null, items, () => selectDrop(id, color, type), "bh-token");
          token.appendChild(pieceImage({ type, color }));
          const count = el("span", null, "0", token);
          pockets[color][type] = { token, count };
        }
      }
      panes[id] = { panel, turn, squares, pockets, stage, board, full };
    }

    const endControls = el("details", "bh-help bh-end-controls", null, screen);
    el("summary", null, "Partie beenden", endControls);
    const opts = el("div", "bh-toolbar", null, endControls);
    button("Team 1 gibt auf", opts, () => promptConfirm("Gibt Team 1 auf?", () => { match?.resign("A", "w"); render(); }));
    button("Team 2 gibt auf", opts, () => promptConfirm("Gibt Team 2 auf?", () => { match?.resign("A", "b"); render(); }));
    button("Auf Remis einigen", opts, () => promptConfirm("Sind beide Teams einverstanden?", () => { match?.draw(); render(); }));
    promo = el("dialog", "bh-dialog", null, screen);
    promo.id = "novaBughousePromotion";
    confirm = el("dialog", "bh-dialog", null, screen);
    confirm.id = "novaBughouseConfirm";
  }

  async function open() {
    init();
    if (!screen.hidden) return;
    const home = document.getElementById("homeScreen");
    homeWasHidden = Boolean(home?.hidden);
    if (home) home.hidden = true;
    previousFocus = document.activeElement;
    screen.hidden = false;
    screen.querySelector(".bh-header button").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    window.dispatchEvent(new CustomEvent("schachnova:bughouse-open"));
    if (!match) await newMatch();
    else render();
  }

  function close() {
    if (!screen || screen.hidden) return false;
    if (promo.open) { promo.close(); return true; }
    if (confirm.open) { confirm.close(); return true; }
    generation++;
    screen.hidden = true;
    const home = document.getElementById("homeScreen");
    if (home) home.hidden = homeWasHidden;
    previousFocus?.focus?.({ preventScroll: true });
    return true;
  }

  function describe(state) {
    if (state.end) {
      if (!state.end.team) return "Remis vereinbart.";
      const reason = { checkmate: "Schachmatt", stalemate: "Zugunfähigkeit", resignation: "Aufgabe" }[state.end.reason];
      return "Team " + state.end.team + " gewinnt · " + reason + " auf Brett " + state.end.board + ".";
    }
    return "Team 1: A Weiß + B Schwarz · Team 2: A Schwarz + B Weiß";
  }

  function candidates(state, selection) {
    if (!selection) return [];
    return state.legalMoves.filter(move => selection.drop
      ? move.startsWith(selection.drop + "@")
      : move[1] !== "@" && move.startsWith(selection.square));
  }

  function render() {
    if (!match || screen.hidden) return;
    const state = match.state;
    const mode = window.SchachNovaBughouseRules;
    status.textContent = describe(state);
    message.textContent = notice || (state.transfer
      ? "Brett " + state.transfer.to + " · " + COLOR[state.transfer.color] + " erhält „" + NAMES[state.transfer.piece] + "“."
      : "");
    for (const id of BOARDS) {
      const view = panes[id];
      const b = state.boards[id];
      const selected = picked[id];
      const lastSquares = b.lastMove ? [b.lastMove.slice(0, 2), b.lastMove.slice(2, 4)] : [];
      const targets = new Set(candidates(b, selected).map(m => m.slice(2, 4)));
      view.panel.classList.toggle("bh-current", id === active);
      tabs[id].setAttribute("aria-pressed", String(id === active));
      tabs[id].textContent = "Brett " + id + " · " + COLOR[b.turn] + (b.waiting ? " wartet" : "");
      view.turn.textContent = state.end ? "Beendet" : COLOR[b.turn] + " am Zug · Team " +
        mode.teamOf(id, b.turn) + (b.waiting ? " · wartet auf Reserve" : b.check ? " · Schach" : "");
      for (const [square, btn] of Object.entries(view.squares)) {
        const piece = b.cells[square];
        const description = square + (piece ? ": " + COLOR[piece.color] + " " + NAMES[piece.type] + (piece.promoted ? ", umgewandelt" : "") : ": frei");
        btn.setAttribute("aria-label", description);
        const signature = piece ? piece.color + piece.type : "";
        if (btn.dataset.piece !== signature) {
          btn.replaceChildren(...(piece ? [pieceImage(piece)] : []));
          btn.dataset.piece = signature;
        }
        btn.classList.toggle("bh-selected", selected?.square === square);
        btn.classList.toggle("bh-target", targets.has(square));
        btn.classList.toggle("bh-last", lastSquares.includes(square));
        btn.disabled = Boolean(state.end || b.waiting);
      }
      for (const color of ["w", "b"]) for (const type of mode.TYPES) {
        const { token, count } = view.pockets[color][type];
        const amount = b.pockets[color][type] || 0;
        count.textContent = amount;
        token.disabled = Boolean(state.end || color !== b.turn ||
          !amount || !b.legalMoves.some(move => move.startsWith(type + "@")));
        token.setAttribute("aria-label", NAMES[type] + ", " + COLOR[color] + ", Reserve: " + amount);
        token.setAttribute("aria-pressed", String(!token.disabled && selected?.drop === type));
      }
    }
  }

  function selectDrop(id, color, type) {
    if (!match) return;
    const { boards, end } = match.state;
    const b = boards[id];
    if (end || color !== b.turn || !b.legalMoves.some(move => move.startsWith(type + "@"))) return;
    picked[id] = picked[id]?.drop === type ? null : { drop: type };
    notice = picked[id] ? "Wähle ein markiertes freies Feld." : "";
    render();
  }

  function makeMove(id, move) {
    if (!match?.play(id, move)) return;
    picked[id] = null;
    notice = "";
    render();
  }

  function tap(id, square) {
    if (!match) return;
    const { boards, end } = match.state;
    const b = boards[id];
    if (end || b.waiting) return;
    const opts = candidates(b, picked[id]).filter(move => move.slice(2, 4) === square);
    if (opts.length === 1) return makeMove(id, opts[0]);
    if (opts.length > 1) {
      promo.replaceChildren();
      el("h2", null, "Bauer umwandeln", promo);
      const actions = el("div", "bh-dialog-actions", null, promo);
      for (const move of opts) button(NAMES[move[4].toUpperCase()], actions, () => {
        promo.close();
        makeMove(id, move);
      });
      button("Abbrechen", actions, () => promo.close());
      promo.showModal();
      return;
    }
    const selected = picked[id];
    picked[id] = b.cells[square]?.color === b.turn && selected?.square !== square ? { square } : null;
    notice = "";
    render();
  }

  window.SchachNovaBughouse = Object.freeze({ open, close, isOpen: () => Boolean(screen && !screen.hidden) });
})();
