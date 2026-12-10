"use strict";

(() => {
  const SITE = "https://schachnova-play-wien.onrender.com";
  const FORMAT = "tandem-v1";
  const KEY = "schachnova.tandem.online.v1";
  const FILES = "abcdefgh";
  const IDS = ["A", "B"];
  const SEATS = ["Aw", "Ab", "Bw", "Bb"];
  const NAMES = { P: "Bauer", N: "Springer", B: "Läufer", R: "Turm", Q: "Dame", K: "König" };
  const labels = { Aw: "Brett A · Weiß", Ab: "Brett A · Schwarz", Bw: "Brett B · Weiß", Bb: "Brett B · Schwarz" };
  const standalone = document.documentElement.dataset.schachnovaTandem === "true";
  const validRoom = x => typeof x === "string" && /^[A-F0-9]{10}$/.test(x);
  const validToken = x => typeof x === "string" && /^[A-Za-z0-9_-]{24,128}$/.test(x);
  const movePattern = /^(?:[a-h][1-8][a-h][1-8][qrbn]?|[PNBRQ]@[a-h][1-8])$/;
  const endpoint = standalone ? (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/tandem" :
    SITE.replace(/^https:/, "wss:") + "/tandem";
  const el = (tag, cls, value, parent) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value) n.textContent = value;
    if (parent) parent.append(n);
    return n;
  };
  const button = (label, parent, handler, cls) => {
    const node = el("button", cls, label, parent);
    node.type = "button";
    node.onclick = handler;
    return node;
  };
  const field = (tag, label, parent, id) => {
    const wrap = el("label", "", label, parent);
    const input = el(tag, "", "", wrap);
    input.id = id;
    return input;
  };
  const options = (select, values) => values.forEach(([key, label]) => {
    const option = el("option", "", label, select); option.value = key;
  });
  const piece = (color, type) => {
    return window.SchachNovaPieceAppearance.image(color,type);
  };

  let root, heading, status, lobby, resume, enter, preference, joinSeat, invite, inviteCode, inviteLink,
      match, tabs, transfer, controls, reconnect, leave, resign, restart, dialog, full;
  let ws, responseDeadline, request, identity, state, selected, pending, receivedAt, note, failedMove, openedBy;
  let activeTab = "A", fullBoard = null, underlay;
  const panes = {};

  function saved() {
    try {
      const t = JSON.parse(localStorage.getItem(KEY));
      if (validRoom(t?.room) && validToken(t.token) && SEATS.includes(t.seat)) return t;
    } catch {}
    return null;
  }
  function save(t) {
    try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY); } catch {}
  }
  function parseInvite(raw) {
    const input = raw.trim();
    const code = input.replace(/^#/, "").toUpperCase();
    if (validRoom(code)) return code;
    try {
      const u = new URL(input);
      if ((u.origin === SITE || (standalone && u.origin === location.origin)) &&
          /^\/play\/tandem\/?$/.test(u.pathname) && !u.search && validRoom(u.hash.slice(1).toUpperCase()))
        return u.hash.slice(1).toUpperCase();
    } catch {}
    return null;
  }
  function connect(action) {
    disconnect();
    request = action;
    note = "Verbindung wird aufgebaut …";
    render();
    let socket;
    try { socket = new WebSocket(endpoint); } catch { failure("Der Server ist gerade nicht erreichbar."); return; }
    ws = socket;
    responseDeadline = setTimeout(() => {
      if (ws === socket) failure("Keine Antwort vom Spielserver. Bitte versuch es erneut.");
    }, 45000);
    socket.onopen = () => { if (ws === socket) socket.send(JSON.stringify({ format: FORMAT, ...action })); };
    socket.onclose = socket.onerror = () => {
      if (ws === socket) failure("Verbindung getrennt. Die Uhren auf dem Server laufen weiter.");
    };
    socket.onmessage = event => {
      if (ws !== socket || typeof event.data !== "string" || event.data.length > 96000) return;
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (m.type === "joined" && request && validRoom(m.room) && validToken(m.token) && SEATS.includes(m.seat)
         && (!request.room || request.room === m.room)) {
        identity = { room: m.room, token: m.token, seat: m.seat };
        save(identity);
        activeTab = m.seat[0];
        return;
      }
      if (m.type === "left" && identity && m.room === identity.room && state?.status === "waiting") {
        save(null); reset(); note = "Du hast die Einladung verlassen."; render(); return;
      }
      if (m.type === "rejected") {
        if (m.code === "expired" && !request) {
          save(null); reset(); note = "Der Einladungsraum ist abgelaufen."; render(); return;
        }
        if (request) {
          const remembered = saved();
          if (request.type === "resume" && identity?.room === request.room && ["resume_failed"].includes(m.code)) {
            if (remembered?.token === request.token) save(null);
            identity = state = null;
          }
          failure(typeof m.reason === "string" ? m.reason.slice(0, 180) : "Beim Beitritt ist ein Fehler aufgetreten.");
          return;
        }
        pending = null; selected = null; failedMove = true;
        note = typeof m.reason === "string" ? m.reason.slice(0, 180) : "Dieser Zug ist nicht möglich.";
        render();
        return;
      }
      if (m.type !== "state" || !identity || m.room !== identity.room ||
          !Number.isSafeInteger(m.revision) || state?.revision > m.revision ||
          !["waiting", "playing", "ended", "cancelled"].includes(m.status) ||
          !IDS.every(x => m.boards?.[x]?.cells && m.boards[x].pockets && Array.isArray(m.boards[x].legalMoves)) ||
          !m.seats || !m.clocks) return;
      clearTimeout(responseDeadline);
      request = null;
      const mine = identity.seat[0];
      if (m.boards[mine].revision !== state?.boards?.[mine]?.revision || m.status !== "playing") {
        selected = pending = null;
        failedMove = false;
        if (dialog.open) dialog.close();
      }
      const api=window.SchachNovaMoveAnimator, prior=state;
      const moves=IDS.flatMap(id=>{
        const old=prior?.boards[id], now=m.boards[id], view=panes[id];
        if(!api||!old||!view||now.revision!==old.revision+1||!now.lastMove||old.lastMove===now.lastMove)return [];
        const map=b=>Object.fromEntries(Object.entries(b.cells).map(([sq,p])=>[sq,p.color==="w"?p.type:p.type.toLowerCase()]));
        const [from,to]=now.lastMove.includes("@")?now.lastMove.split("@"):[now.lastMove.slice(0,2),now.lastMove.slice(2,4)];
        const cell=sq=>view.cells[sq];
        if(now.lastMove.includes("@"))return [{view,cell,reveal:to}];
        const animation=api.capture(view.board,api.transitionSpecs(map(old),map(now),from,to),cell);
        return animation?[{view,cell,animation}]:[];
      });
      state = m; receivedAt = performance.now();
      if (!failedMove) note = "";
      if (["ended", "cancelled"].includes(state.status)) save(null);
      render();
      for(const m of moves){api.play(m.animation);if(m.reveal)api.reveal(m.view.board,m.cell,[m.reveal]);}
    };
  }
  function disconnect() {
    clearTimeout(responseDeadline);
    const old = ws;
    ws = request = null;
    if (old) { old.onclose = old.onerror = old.onmessage = old.onopen = null; old.close(); }
  }
  function failure(message) {
    disconnect();
    selected = pending = null;
    if (dialog.open) dialog.close();
    note = message;
    render();
  }
  function emit(type, payload = {}) {
    if (ws?.readyState !== WebSocket.OPEN || !identity) return false;
    ws.send(JSON.stringify({ type, format: FORMAT, room: identity.room, ...payload }));
    return true;
  }
  function resumeMatch() {
    const t = saved();
    if (!t) return;
    if (identity?.room !== t.room) state = null;
    identity = t;
    connect({ type: "resume", token: t.token, room: t.room });
  }

  function build() {
    if (root) return;
    root = el("section", "tn-root", "", document.body);
    root.id = "tandemOnline"; root.hidden = true;
    root.setAttribute("aria-labelledby", "tandemTitle");
    const outer = el("div", "tn-outer", "", root);
    const header = el("header", "tn-header", "", outer);
    heading = el("h1", "", "Tandemschach online", header);
    heading.id = "tandemTitle"; heading.tabIndex = -1;
    button("← Online-Übersicht", header, close);
    status = el("p", "tn-status", "", outer); status.setAttribute("role", "status");
    lobby = el("div", "tn-lobby", "", outer);
    const create = el("form", "tn-panel", "", lobby);
    el("h2", "", "Partie erstellen", create);
    el("p", "", "Vier Personen spielen in zwei Teams. Dein Partner hat auf dem anderen Brett die Gegenfarbe.", create);
    preference = field("select", "Dein Sitz", create, "tandemCreateSeat");
    options(preference, Object.entries(labels));
    const time = field("select", "Zeit pro Person", create, "tandemMinutes");
    options(time, [3, 5, 10].map(m => [m, m + " Minuten"])); time.value = "5";
    const newRoom = button("Einladung erstellen", create, null, "tn-primary");
    newRoom.type = "submit";
    create.onsubmit = e => { e.preventDefault(); identity = state = null; connect({ type: "create", seat: preference.value, minutes: +time.value }); };
    window.SchachNovaOnlineRulesCard?.mount(el("div", "tn-rules", "", lobby))("bughouse", "Tandemschach");
    const join = el("form", "tn-panel", "", lobby);
    el("h2", "", "Partie beitreten", join);
    enter = field("input", "Code oder Einladungslink", join, "tandemJoinCode");
    enter.maxLength = 180; enter.autocomplete = "off"; enter.spellcheck = false; enter.required = true;
    joinSeat = field("select", "Dein gewünschter Sitz", join, "tandemJoinSeat");
    options(joinSeat, [["", "Nächster freier Sitz"], ...Object.entries(labels)]);
    const joinButton = button("Beitreten", join, null, "tn-primary"); joinButton.type = "submit";
    join.onsubmit = e => {
      e.preventDefault();
      const room = parseInvite(enter.value);
      if (!room) { note = "Der Einladungscode ist ungültig."; render(); return; }
      identity = state = null;
      connect({ type: "join", room, ...(joinSeat.value ? { seat: joinSeat.value } : {}) });
    };
    resume = button("Letzte Tandempartie fortsetzen", lobby, resumeMatch, "tn-resume");
    match = el("div", "tn-match", "", outer);
    invite = el("section", "tn-panel", "", match);
    el("h2", "", "Personen einladen", invite);
    const inviteRow = el("div", "tn-invite", "", invite);
    inviteCode = el("strong", "", "", inviteRow);
    inviteCode.id = "tandemInviteCode";
    inviteLink = field("input", "Einladungslink", invite, "tandemInviteLink");
    inviteLink.readOnly = true;
    button("Link kopieren", invite, async () => {
      try {
        if (!navigator.clipboard) throw Error();
        await navigator.clipboard.writeText(inviteLink.value);
        note = "Einladungslink kopiert."; render();
      } catch {
        inviteLink.focus(); inviteLink.select();
        note = "Der Link ist markiert. Du kannst ihn jetzt kopieren."; render();
      }
    });
    const seats = el("div", "tn-seats", "", invite);
    for (const id of SEATS) {
      const n = el("span", "", labels[id], seats); n.dataset.tnSeat = id;
    }
    tabs = el("nav", "tn-tabs", "", match); tabs.setAttribute("aria-label", "Bretter");
    for (const id of IDS) {
      const t = button("Brett " + id, tabs, () => { activeTab = id; render(); });
      t.dataset.tnTab = id;
    }
    transfer = el("p", "tn-transfer", "", match);
    const boards = el("div", "tn-boards", "", match);
    for (const id of IDS) buildBoard(id, boards);
    controls = el("div", "tn-controls", "", match);
    full = button("⛶ Brett im Vollbild", controls, () => fullscreen(activeTab));
    reconnect = button("Neu verbinden", controls, resumeMatch);
    leave = button("Raum verlassen", controls, () => confirm("Diese Einladung verlassen?", () => emit(state.host === identity?.seat ? "cancel" : "leave")));
    resign = button("Aufgeben", controls, () => confirm("Damit verliert dein Team auf beiden Brettern. Wirklich aufgeben?", () => emit("resign")));
    restart = button("Neue Tandempartie", controls, reset);
    window.SchachNovaOnlineRulesCard?.mount(el("div", "", "", match), { collapsible: true })("bughouse", "Tandemschach");
    dialog = el("dialog", "tn-dialog", "", root);
    dialog.setAttribute("aria-label", "Tandemschach: Auswahl");
    setInterval(() => { if (!root.hidden && state?.status === "playing") drawClocks(); }, 200);
    window.addEventListener("pagehide", () => { if (ws) disconnect(); });
    window.addEventListener("pageshow", e => { if (e.persisted && !root.hidden && saved()) resumeMatch(); });
  }

  function buildBoard(id, parent) {
    const box = el("section", "tn-board-card", "", parent); box.dataset.tnBoard = id;
    const title = el("h2", "", "Brett " + id, box);
    const clocks = el("div", "tn-clocks", "", box);
    for (const c of ["w", "b"]) {
      const clock = el("span", "", "", clocks); clock.dataset.tnClock = id + c;
    }
    const reserves = el("div", "tn-reserves", "", box);
    const board = el("div", "tn-board", "", box);
    board.setAttribute("role", "group"); board.setAttribute("aria-label", "Brett " + id);
    const cells = {};
    for (let rank = 8; rank >= 1; rank--) for (const file of FILES) {
      const square = file + rank;
      const cell = button("", board, () => { if (id === identity?.seat[0]) choose(square); });
      cell.dataset.square = square;
      cell.className = (FILES.indexOf(file) + rank) % 2 ? "tn-dark" : "tn-light";
      cell.tabIndex = -1;
      cells[square] = cell;
    }
    board.addEventListener("keydown", event => {
      const dir = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[event.key];
      if (!dir || !event.target.matches("button[data-square]")) return;
      const arr = Array.from(board.children), index = arr.indexOf(event.target), target = index + dir;
      if (target < 0 || target >= arr.length || (Math.abs(dir) === 1 && (index >> 3) !== (target >> 3))) return;
      event.preventDefault(); event.target.tabIndex = -1; arr[target].tabIndex = 0; arr[target].focus();
    });
    const exit = button("×", box, () => fullscreen(null), "tn-full-exit");
    exit.setAttribute("aria-label", "Vollbild verlassen");
    panes[id] = { box, title, reserves, board, cells, exit, pockets: {} };
    for (const c of ["w", "b"]) {
      const row = el("div", "tn-pocket", "", reserves);
      el("span", "", c === "w" ? "Weiß" : "Schwarz", row);
      const pieces = el("div", "tn-pocket-pieces", "", row);
      for (const type of "PNBRQ") {
        const name = NAMES[type];
        const node = button("", pieces, () => { selected = selected === type + "@" ? null : type + "@"; render(); });
        node.append(piece(c, type));
        node.dataset.tnPocket = c + type;
        const count = el("span", "", "", node);
        panes[id].pockets[c + type] = { node, count, name };
      }
    }
  }

  function available() {
    if (!identity || !state || state.status !== "playing" || ws?.readyState !== WebSocket.OPEN ||
        request || pending) return [];
    const board = state.boards[identity.seat[0]];
    return board.turn === identity.seat[1] ? board.legalMoves.filter(x => movePattern.test(x)) : [];
  }
  function choose(square) {
    const moves = available();
    if (!moves.length) return;
    const matching = moves.filter(m => m.slice(0, 2) === selected && m.slice(2, 4) === square);
    if (matching.length === 1) return play(matching[0]);
    if (matching.length > 1) {
      dialog.replaceChildren();
      el("h2", "", "Bauernumwandlung", dialog);
      for (const m of matching) button(NAMES[m.at(-1).toUpperCase()], dialog, () => { dialog.close(); play(m); });
      button("Abbrechen", dialog, () => dialog.close());
      dialog.showModal();
      return;
    }
    selected = selected !== square && moves.some(m => m.startsWith(square)) ? square : null;
    render();
  }
  function play(uci) {
    if (!available().includes(uci)) return;
    if (emit("move", { uci, boardRevision: state.boards[identity.seat[0]].revision })) {
      pending = uci; selected = null; failedMove = false; note = "";
      render();
    }
  }
  function drawClocks() {
    if (!state) return;
    for (const id of SEATS) {
      const running = state.status === "playing" && state.boards[id[0]].turn === id[1];
      const ms = Math.max(0, (Number(state.clocks[id]) || 0) - (running ? performance.now() - receivedAt : 0));
      const seconds = Math.ceil(ms / 1000);
      const node = match.querySelector('[data-tn-clock="' + id + '"]');
      const value = (id[1] === "w" ? "Weiß" : "Schwarz") + " " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      if (node.textContent !== value) node.textContent = value;
      node.classList.toggle("tn-running", running);
    }
  }
  function render() {
    if (!root) return;
    const connected = ws?.readyState === WebSocket.OPEN && !request;
    const desc = state?.status === "playing" ? (() => {
      const b = state.boards[identity.seat[0]];
      if (b.turn !== identity.seat[1]) return "Gegner ist am Zug.";
      if (b.waiting) return "Dein König steht unter Schach. Warte auf eine passende Figur aus Brett " + (identity.seat[0] === "A" ? "B." : "A.");
      return b.check ? "Du bist am Zug · Schach!" : "Du bist am Zug.";
    })() : state?.status === "waiting" ? "Warte auf " + (4 - SEATS.filter(id => state.seats[id]?.occupied).length) + " weitere Personen." :
      state?.status === "cancelled" ? "Einladung beendet." : state?.end ?
      ((state.end.team == null ? "Remis" : state.end.team === state.seats[identity.seat]?.team ? "Dein Team gewinnt" : "Das andere Team gewinnt") +
        (state.end.board ? " · Brett " + state.end.board : "") + " · " +
        ({ checkmate: "Schachmatt", timeout: "Zeit abgelaufen", resignation: "Aufgabe", stalemate: "Patt", agreement: "Remis", double_timeout: "Beide Uhren abgelaufen", move_limit: "Zuglimit erreicht" }[state.end.reason] || "Partie beendet")) :
      "Tandempartie erstellen oder mit einem Code beitreten.";
    status.textContent = note || (pending ? "Zug wird bestätigt …" : desc);
    const t = saved();
    resume.hidden = !t || Boolean(request);
    lobby.hidden = Boolean(state);
    lobby.querySelectorAll("form button").forEach(n => n.disabled = Boolean(request));
    match.hidden = !state;
    if (!state) return;
    invite.hidden = state.status !== "waiting";
    inviteCode.textContent = identity.room;
    inviteLink.value = (standalone ? location.origin : SITE) + "/play/tandem/#" + identity.room;
    for (const id of SEATS) {
      const player = state.seats[id];
      match.querySelector('[data-tn-seat="' + id + '"]').textContent = labels[id] + " · " +
        (id === identity.seat ? "Du" : player?.occupied ? player.online ? "Verbunden" : "Getrennt" : "Frei");
    }
    tabs.hidden = invite.hidden === false || state.status === "cancelled";
    controls.hidden = false;
    reconnect.hidden = connected || Boolean(request) || !t;
    leave.hidden = !connected || state.status !== "waiting";
    resign.hidden = !connected || state.status !== "playing";
    restart.hidden = !["ended", "cancelled"].includes(state.status);
    full.hidden = !invite.hidden || state.status === "cancelled";
    const bnd = state.status === "waiting" || state.status === "cancelled";
    const choices = available();
    const target = new Set(choices.filter(x => x.startsWith(selected || "\\")).map(x => x.slice(2, 4)));
    for (const id of IDS) {
      const b = state.boards[id];
      const pane = panes[id];
      const mine = identity.seat[0] === id;
      const color = mine ? identity.seat[1] : identity.seat[1] === "w" ? "b" : "w";
      pane.box.hidden = bnd;
      pane.box.classList.toggle("tn-active-board", activeTab === id);
      pane.box.classList.toggle("tn-is-mine", mine);
      const teammate = state.seats[id + color]?.online;
      pane.title.textContent = "Brett " + id + (mine ? " · Du: " : " · Partner: ") + (color === "w" ? "Weiß" : "Schwarz") +
        (!mine && !teammate && state.status === "playing" ? " (getrennt)" : "");
      tabs.querySelector('[data-tn-tab="' + id + '"]').setAttribute("aria-pressed", String(activeTab === id));
      if (pane.board.dataset.facing !== color) {
        const previousFocus = document.activeElement;
        const cells = Object.values(pane.cells);
        pane.board.append(...(color === "b" ? [...cells].reverse() : cells));
        pane.board.firstElementChild.tabIndex = 0;
        pane.board.dataset.facing = color;
        if (pane.board.contains(previousFocus)) previousFocus.focus();
      }
      const last = b.lastMove || "";
      for (const [square, cell] of Object.entries(pane.cells)) {
        const info = b.cells[square];
        const data = info && /^[wb]$/.test(info.color) && /^[PNBRQK]$/.test(info.type) ? info.color + info.type : "";
        if ((cell.dataset.piece || "") !== data) {
          cell.replaceChildren(...(data ? [piece(info.color, info.type)] : []));
          cell.dataset.piece = data;
        }
        cell.setAttribute("aria-label", square + (data ? " · " + NAMES[info.type] + (info.color === "w" ? " (weiß)" : " (schwarz)") : " · leer"));
        cell.setAttribute("aria-disabled", String(!mine || !choices.length));
        cell.classList.toggle("tn-selected", mine && selected === square);
        cell.classList.toggle("tn-target", mine && target.has(square));
        cell.classList.toggle("tn-last", last.slice(0, 2) === square || last.slice(2, 4) === square);
      }
      for (const [key, p] of Object.entries(pane.pockets)) {
        const count = b.pockets[key[0]]?.[key[1]] || 0;
        p.count.textContent = count; p.node.hidden = !count;
        p.node.disabled = !mine || key[0] !== color || !choices.some(move => move.startsWith(key[1] + "@"));
        p.node.setAttribute("aria-label", p.name + " in " + (key[0] === "w" ? "weißer" : "schwarzer") + " Reserve: " + count);
        p.node.setAttribute("aria-pressed", String(mine && key[0] === color && selected === key[1] + "@"));
      }
    }
    const n = state.transfer;
    const text = n && NAMES[n.piece] ? NAMES[n.piece] + " von Brett " + n.from + " an " + (n.color === "w" ? "Weiß" : "Schwarz") + " auf Brett " + n.to + "." : "";
    transfer.textContent = text; transfer.hidden = !text;
    drawClocks();
  }
  function fullscreen(id) {
    if (id && (!state || panes[id].box.hidden)) return;
    fullBoard = id;
    if (id) root.dataset.tnFullscreen = id; else delete root.dataset.tnFullscreen;
    try { window.AndroidBoardView?.setImmersive?.(Boolean(id)); } catch {}
    (id ? panes[id].board.querySelector('[tabindex="0"]') : full).focus({preventScroll: true});
  }
  function confirm(text, yes) {
    dialog.replaceChildren();
    el("p", "", text, dialog);
    button("Abbrechen", dialog, () => dialog.close());
    button("Bestätigen", dialog, () => { dialog.close(); yes(); });
    dialog.showModal();
  }
  function reset() {
    if (fullBoard) fullscreen(null);
    disconnect(); identity = state = selected = pending = null; note = "";
    render();
  }
  function close() {
    if (dialog?.open) { dialog.close(); return true; }
    if (fullBoard) { fullscreen(null); return true; }
    if (standalone) { window.location.assign("/play/"); return true; }
    reset(); root.hidden = true;
    if (underlay) underlay.inert = false;
    openedBy?.focus({preventScroll: true});
    return true;
  }
  function open(trigger) {
    build();
    openedBy = trigger;
    underlay = standalone ? null : document.querySelector("body > main");
    if (underlay) underlay.inert = true;
    root.hidden = false;
    heading.focus({preventScroll: true});
    const code = parseInvite(location.hash);
    if (code) enter.value = code;
    render();
  }
  document.addEventListener("click", e => {
    const launch = e.target.closest("[data-tandem-online]");
    if (launch) { e.preventDefault(); open(launch); }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && root && !root.hidden && fullBoard && !dialog.open) { e.preventDefault(); fullscreen(null); }
  });
  const parentBack = window.schachNovaGoBack;
  window.schachNovaGoBack = () => root && !root.hidden ? close() : parentBack?.() === true;
  window.SchachNovaTandemOnline = Object.freeze({ open });
  if (standalone) open(null);
})();
