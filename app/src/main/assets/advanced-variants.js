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
    capablanca: { shape: [10, 8] }, janus: { shape: [10, 8] },
    shako: { shape: [10, 10] }, cambodian: { shape: [8, 8] }, chaturanga: { shape: [8, 8] },
    euroshogi: { shape: [8, 8], reserves: true }
  });
  const hybrid = Object.freeze({
    standard:"chess",hill:"kingofthehill",threecheck:"3check",fivecheck:"5check",
    hoppelpoppel:"hoppelpoppel",torpedo:"torpedo",nocastling:"nocastle",berolina:"berolina",
    antichess:"antichess",atomic:"atomic",horde:"horde",racingkings:"racingkings",chess960:"chess"
  });
  const letters = "abcdefghijkl";
  const metaOf = key => variants[key] || (Object.hasOwn(hybrid,key) ? {shape:[8,8]} : undefined);
  const engineId = key => hybrid[key] || key;
  const isPC = root.document?.documentElement?.dataset.schachnovaBot === "true";
  const ffishAssets = root.document?.documentElement?.dataset.schachnovaFfishRoot || "advanced-variants-engine/";
  function random960(random = Math.random) {
    if(root.SchachNovaFairyRules)return root.SchachNovaFairyRules.chess960Fen(Math.floor(random()*960));
    const rank = Array(8).fill("");
    const free = () => rank.map((p,i) => p ? -1 : i).filter(i => i>=0);
    const take = entries => entries[Math.min(entries.length-1,Math.floor(random()*entries.length))];
    rank[take([1,3,5,7])]="B"; rank[take([0,2,4,6])]="B";
    rank[take(free())]="Q"; rank[take(free())]="N"; rank[take(free())]="N";
    const [west,king,east]=free();rank[west]="R";rank[king]="K";rank[east]="R";
    const files=letters[east]+letters[west],row=rank.join("");
    return row.toLowerCase()+"/pppppppp/8/8/8/8/PPPPPPPP/"+row+" w "+files.toUpperCase()+files+" - 0 1";
  }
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
        onAbort: failed,
        locateFile(file){ return ffishAssets+file; }
      };
      script.src = ffishAssets+"ffish-browser.js";
      script.onerror = failed;
      root.document.head.append(script);
    }).catch(error => { engine = undefined; throw error; });
    return engine;
  }
  const api = { variants, hybrid, parseFen, moveInfo, replay, loadEngine, random960,
    supportsBot:key=>Boolean(root.SchachNovaVariantBot&&root.SchachNovaFairyRules?.resolve(key)&&metaOf(key)) };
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
  const labels = () => ({
    ...Object.fromEntries((root.SchachNovaVariantCatalog || []).map(x => [x.id, x.name])),
    ...Object.fromEntries(Object.entries(root.SchachNovaVariants || {}).map(([key,v]) => [key,v.label])),
    standard:"Klassisch",hill:"King of the Hill",nocastling:"Schach ohne Rochade",
    shako:"Shako",cambodian:"Kambodschanisches Schach",chaturanga:"Chaturanga",euroshogi:"EuroShogi"
  });
  const keyOf = piece => piece.replace(/[+~]/g, "").toUpperCase();
  const colorOf = piece => piece === piece.toUpperCase() ? "w" : "b";
  const playerName = color => color === "w" ? "Weiß" : "Schwarz";
  let board, screen, id, selected, flipped, full, moved, targets, pending, rulesEngine, launching, claimed;
  let bot=false, botLevel=9, botSide="b", botWork=null, botError="", initialFen="";
  const isBotTurn=()=>bot&&board&&parseFen(board.fen(true)).turn===botSide&&!claimed&&!board.isGameOver();
  const cancelBot=()=>{botWork?.abort();botWork=null;botError="";};
  const storageKey = () => "schachnova-adv-game-v1:" + id + (bot?":bot":"");
  function side(player) { return player === "w" ? "nv-w" : "nv-b"; }
  function pieceInfo(piece) {
    const kind = keyOf(piece);
    const faction={minishogi:"shogi",euroshogi:"shogi",cambodian:"makruk",chaturanga:"shatranj"}[id]||id;
    const set = pieceSets[faction] || pieceSets.common;
    const label = id === "shako"&&kind==="C"?"C Kanone":id === "amazon" && kind === "A" ? "A Amazone" :
      id === "knightmate" && kind === "K" ? "♞ Königsspringer" : (set[kind] || pieceSets.common[kind] || kind + " Figur");
    const [icon, ...name] = label.split(" ");
    return { icon: (piece.startsWith("+") ? "+" : "") + icon, name: name.join(" ") + (piece.startsWith("+") ? " (befördert)" : "") };
  }
  function visual(piece) {
    const kind=keyOf(piece), color=colorOf(piece), skin=root.SchachNovaPieceAppearance;
    const localArt={
      xiangqi:"KABPRNC",janggi:"KABPRNC",shogi:"GSL",minishogi:"GSL",euroshogi:"GSL",
      makruk:"MSF",cambodian:"MSF",shatranj:"QB",chaturanga:"QB"
    };
    const ordinary=!localArt[id]?.includes(kind)&&!(id==="knightmate"&&kind==="K")&&!(id==="shako"&&kind==="C")&&!(id==="amazon"&&kind==="A");
    if (skin&&ordinary&&/^[PNBRQKACJ]$/.test(kind)){
      const icon=skin.image(color,kind==="J"?"A":kind);
      if(!piece.startsWith("+"))return icon;
      const wrap=elem("span","","nv-piece-wrap");
      wrap.append(icon,elem("span","+","nv-promotion-badge"));
      return wrap;
    }
    const node=elem("span",pieceInfo(piece).icon,"nv-piece nova-special "+side(color));
    node.setAttribute("aria-hidden","true");return node;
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
    try { root.localStorage.setItem(storageKey(), JSON.stringify({ moves: moved, claimed, initialFen, botSide })); } catch (_) {}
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
    root.SchachNovaMoveAnimator?.cancel(get("nvBoard"));
    if (full) { setFull(false); return; }
    cancelBot();board.delete();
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
  function startFresh(fen) {
    cancelBot();board?.delete();
    initialFen=fen||(id==="chess960"?random960():"");
    board = new rulesEngine.Board(engineId(id),initialFen,id==="chess960");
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
      '<div id="nvActions" class="nv-tools"></div><details id="nvRules"><summary>Regeln und Figuren</summary><p id="nvDescription"></p><p id="nvLegend"></p><p>Regel-Engine: <a id="nvEngineSource" target="_blank" rel="noopener">Fairy-Stockfish · GPL-3.0</a></p></details>';
    get("homeScreen").after(screen);
    get("nvEngineSource").href=ffishAssets+"SOURCE.txt";
    const back = button("Zurück", close);
    const fullscreen = button("Nur Brett", () => setFull(!full));
    fullscreen.id = "nvFull";
    fullscreen.setAttribute("aria-pressed", "false");
    screen.querySelector(".nv-tools").append(back, fullscreen);
    const undo = button("Zug zurück", () => {
      dismissChoice();
      if (!moved.length) return;
      cancelBot();
      do {board.pop();moved.pop();} while(bot&&moved.length&&parseFen(board.fen(true)).turn===botSide);
      claimed=false;selected=null;save();render();scheduleBot();
    });
    undo.id = "nvUndo";
    const draw = button("Remis beanspruchen", () => {
      if (board.isGameOver(true) && board.result(true) === "1/2-1/2") { cancelBot();claimed = true; save(); render(); }
    });
    draw.id = "nvClaim";
    const retry=button("Bot erneut versuchen",()=>{botError="";render();scheduleBot();});
    retry.id="nvBotRetry";retry.hidden=true;
    get("nvActions").append(undo, draw, retry, button("Brett drehen", () => { flipped = !flipped; render(); }), button("Neue Partie", () => {
      if (moved.length && !root.confirm("Aktuelle Partie ersetzen?")) return;
      startFresh(); save(); render();scheduleBot();
    }));
    screen.addEventListener("keydown", event => {
      if (event.key === "Escape" && (pending || full)) { event.stopPropagation(); if (pending) { dismissChoice(); render(); } else setFull(false); }
    });
  }
  function dismissChoice() {
    pending = null;
    get("nvChoice").hidden = true;
  }
  function play(move, fromBot=false) {
    if(fromBot!==Boolean(isBotTurn())||claimed||board.isGameOver()||!choices(board.legalMoves()).includes(move.raw))return;
    const before=parseFen(board.fen(true)), surface=get("nvBoard"), animator=root.SchachNovaMoveAnimator;
    if(!board.push(move.raw))return;
    const after=parseFen(board.fen(true)), cell=sq=>surface.querySelector('[data-square="'+sq+'"]');
    const map=rows=>Object.fromEntries(rows.flatMap((row,y)=>row.map((piece,x)=>[letters[x]+(rows.length-y),piece])));
    const drop=move.from.endsWith("@");
    const steps=drop?[{from:before.turn+move.from,to:move.to}]:animator?.transitionSpecs(map(before.rows),map(after.rows),move.from,move.to)||[];
    const eligible=sq=>sq.endsWith("@")?get("nvPockets").querySelector('[data-pocket="'+sq+'"]'):cell(sq);
    const motion=animator?.capture(surface,steps,eligible);
    moved.push(move.raw); selected = null; dismissChoice(); save(); render();
    animator?.play(motion);
    if(drop&&!motion)animator?.reveal(surface,cell,[move.to]);
    scheduleBot();
    if(!fromBot)get("nvBoard").querySelector('[data-square="' + move.to + '"]')?.focus({preventScroll:true});
  }
  function scheduleBot(){
    if(!isBotTurn()||botWork||botError||screen?.hidden)return;
    const controller=new AbortController(),turnBoard=board,ply=moved.length,fen=turnBoard.fen(true);
    botWork=controller;
    // Allow the human move and 'Bot überlegt' to paint before starting analysis.
    root.setTimeout(async()=>{
      if(controller.signal.aborted)return;
      let clone;
      try{
        clone=root.SchachNovaFairyRules.create(rulesEngine,id,{fen});
        let raw=await root.SchachNovaVariantBot.choose(clone,{variant:id,level:botLevel,signal:controller.signal});
        if(controller.signal.aborted||board!==turnBoard||moved.length!==ply||screen?.hidden)return;
        botWork=null;
        if(!isBotTurn())return;
        const moves=choices(board.legalMoves());
        if(!moves.includes(raw))raw=moves[0];
        if(raw)play(moveInfo(raw),true);
        else{botError="Bot konnte keinen regelkonformen Zug finden.";render();}
      }catch(error){
        if(!controller.signal.aborted&&board===turnBoard){
          botWork=null;botError="Bot konnte nicht ziehen. Bitte erneut versuchen.";render();
          console.error("SchachNova Varianten-Bot:",error);
        }
      }finally{clone?.dispose();}
    },20);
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
    if (pending||isBotTurn()) return;
    const available = targets.filter(m => m.from === selected && m.to === square);
    if (available.length) { chooseUpgrade(available); return; }
    selected = selected === square ? null : targets.some(m => m.from === square) ? square : null;
    render();
    get("nvBoard").querySelector('[data-square="' + square + '"]')?.focus({preventScroll:true});
  }
  function render() {
    const { rows, pocket, turn } = parseFen(board.fen(true));
    const [width, height] = metaOf(id).shape;
    const ended = board.isGameOver(claimed);
    const extinction = ended && id==="extinction" ? root.SchachNovaFairyRules?.extinctionEnding(board.fen(true)) : null;
    const result = ended ? extinction?.result??board.result(claimed) : "*";
    const label = labels()[id] || id;
    const checked = choices(board.checkedPieces());
    const last = moved.length ? moveInfo(moved[moved.length - 1]) : {};
    get("nvTitle").textContent = label;
    const status = ended ? ({ "1/2-1/2": "Remis", "1-0": "Weiß gewinnt", "0-1": "Schwarz gewinnt" })[result] || "Partie beendet" :
      playerName(turn) + " am Zug" + (board.isCheck() ? " · Schach" : "");
    const botNotice=isBotTurn()?"Computer ("+playerName(botSide)+") überlegt …":"Du bist am Zug ("+playerName(turn)+")."+(board.isCheck()?" Schach!":"");
    const fullStatus=ended ? status+(extinction?" · Letzte Figur einer Art fehlt":"") : (botError || (bot?botNotice:status)) + " · " + width + " × " + height +
      (bot?" · Gegen Computer":" · Lokal ohne Uhr");
    get("nvBotRetry").hidden=!botError||ended;
    if (get("nvStatus").textContent !== fullStatus) get("nvStatus").textContent = fullStatus;
    get("nvUndo").disabled = !moved.length;
    get("nvClaim").hidden = ended || !board.isGameOver(true) || board.result(true) !== "1/2-1/2";
    targets = ended||isBotTurn() ? [] : choices(board.legalMoves()).map(moveInfo);
    const surface = get("nvBoard");
    screen.style.setProperty("--nv-stage-cols", width);
    screen.style.setProperty("--nv-stage-rows", height);
    surface.style.setProperty("--nv-width", width);
    surface.style.setProperty("--nv-height", height);
    surface.classList.toggle("nv-lined", !!metaOf(id).lines);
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
      if (metaOf(id).lines && x >= 3 && x <= 5 && (y <= 2 || y >= height - 3)) {
        const localRow = y % (height - 3);
        if (x === 3 + localRow) e.classList.add("nv-diagonal-down");
        if (x === 5 - localRow) e.classList.add("nv-diagonal-up");
      }
      const figureName = figure ? playerName(colorOf(figure)) + " · " + pieceInfo(figure).name : "leer";
      e.setAttribute("aria-label", square + " · " + figureName + (isTarget ? " · legales Ziel" : ""));
      e.setAttribute("aria-pressed", String(selected === square));
      if (figure) e.append(visual(figure));
      if (y === height - 1 || x === 0) e.append(elem("span", y === height - 1 && x === 0 ? square : y === height - 1 ? letters[col] : String(height - row), "nv-coordinate"));
      squares.append(e);
    }
    surface.replaceChildren(squares);
    const reserves = get("nvPockets");
    reserves.replaceChildren();
    reserves.hidden = !metaOf(id).reserves;
    if (metaOf(id).reserves) for (const color of ["w", "b"]) {
      const elements = elem("div", "", "nv-reserve");
      elements.append(elem("span", "Reserve " + playerName(color) + ":"));
      const pieces = [...pocket].filter(p => colorOf(p) === color);
      if (!pieces.length) elements.append(elem("span", "–"));
      for (const p of new Set(pieces)) {
        const key = keyOf(p) + "@";
        const b = button("",
          () => { dismissChoice(); selected = selected === key ? null : key; render();
            get("nvPockets").querySelector('[data-pocket="' + color + key + '"]')?.focus({preventScroll:true}); }, "nv-pocket");
        b.append(visual(p),elem("span"," ×"+pieces.filter(c=>c===p).length));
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
  async function launch(variant,againstBot=false) {
    if (launching) return;
    launching = true;
    const notice = get("homeNotice");
    const launchButton = get("launchGame");
    launchButton.disabled = true;
    notice.textContent = "Lokale Varianten-Engine wird geladen …";
    try {
      rulesEngine = await loadEngine();
      if (!choices(rulesEngine.variants()).includes(engineId(variant))) throw new Error("Variante nicht in dieser Engine verfügbar");
      if(get("homeScreen").hidden||get("variantSelect").value!==variant||
         (!isPC&&(get("novaGameSetup").hidden||doc.querySelector('#novaPlaySection [data-mode="variants"].active')==null)))return;
      if(againstBot&&(!root.SchachNovaVariantBot||!root.SchachNovaFairyRules))throw Error("Varianten-Bot fehlt");
      bot=againstBot;botSide="b";botLevel=Number(get("homeBotLevel")?.value||9);
      id = variant;
      flipped = false;
      full = false;
      startFresh();
      try {
        const saved = JSON.parse(root.localStorage.getItem(storageKey()) || "[]");
        const moves = Array.isArray(saved) ? saved : saved.moves;
        if(id==="chess960"&&typeof saved.initialFen==="string"&&saved.initialFen)startFresh(saved.initialFen);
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
      get("nvBoard").focus({preventScroll:true});scheduleBot();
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
    const botAvailable=()=>api.supportsBot(select.value);
    const addOption=(key,tag="")=>{
      let option=[...select.options].find(o=>o.value===key);
      if(!option){option=doc.createElement("option");option.value=key;select.append(option);}
      option.disabled=false;option.hidden=false;option.textContent=(labels()[key]||key)+tag;
    };
    if(isPC){
      for(const key of [...Object.keys(hybrid),...Object.keys(variants)])if(api.supportsBot(key))addOption(key);
      const syncPC=()=>{launchButton.disabled=!api.supportsBot(select.value);};
      syncPC();select.addEventListener("change",syncPC);
      launchButton.addEventListener("click",()=>void launch(select.value,true));
      return;
    }
    const statuses=root.SchachNovaVariantStatus;
    root.SchachNovaVariantStatus=key=>Object.hasOwn(variants,key)
      ?{...statuses?.(key),id:key,label:labels()[key]||key,localRules:true,engineConfigured:true,analysisEligible:false,
         requiresImplementation:false,reason:"Lokal oder gegen Computer · Varianten-Regeln aktiv"}
      :statuses?.(key);
    for(const key of Object.keys(variants))addOption(key);
    const sync=()=>{
      const active=doc.querySelector('#novaPlaySection [data-mode="variants"].active')!=null,key=select.value;
      const advanced=active&&Object.hasOwn(variants,key),hybridBot=active&&key!=="standard"&&Object.hasOwn(hybrid,key);
      const time=get("timeChooser"),opponent=get("variantOpponent"),vsBot=get("variantVsBot");
      if(time)time.classList.toggle("nv-advanced-no-clock",advanced||(hybridBot&&opponent.value==="bot"));
      if(!advanced&&!hybridBot)return;
      const botOption=[...opponent.options].find(o=>o.value==="bot");
      if(botOption&&botAvailable())botOption.disabled=false;
      if(botAvailable()){
        vsBot.disabled=false;vsBot.checked=opponent.value==="bot";
        get("homeBotStrength").hidden=!vsBot.checked;
        get("variantModeAvailability").textContent=opponent.value==="bot"
          ?"Computer mit Varianten-Regeln · ohne Uhr. Der Stand wird getrennt gespeichert."
          :advanced&&opponent.value==="local"?"Lokal ohne Uhr. Der letzte Stand je Variante wird auf diesem Gerät gespeichert."
          :opponent.value==="online"?"Online · Verfügbare Varianten zeigt die Online-Lobby.":"";
      }
    };
    select.addEventListener("change",sync);
    const opponent=get("variantOpponent"),vsBot=get("variantVsBot");
    opponent?.addEventListener("change",sync);
    vsBot?.addEventListener("change",()=>{
      if(metaOf(select.value)&&botAvailable()&&doc.querySelector('#novaPlaySection [data-mode="variants"].active')){
        if(opponent.value!=="online")opponent.value=vsBot.checked?"bot":"local";
      }
      sync();
    });
    doc.querySelectorAll('#novaPlaySection [data-mode]').forEach(b=>b.addEventListener("click",sync));
    launchButton.addEventListener("click",event=>{
      const key=select.value,mode=opponent.value,vs=mode==="bot"&&botAvailable();
      if(doc.querySelector('#novaPlaySection [data-mode="variants"].active')==null||mode==="online")return;
      if(!(Object.hasOwn(variants,key)||(key!=="standard"&&vs&&Object.hasOwn(hybrid,key))))return;
      if(mode!=="local"&&!vs)return;
      event.stopImmediatePropagation();
      void launch(key,vs);
    },true);
    sync();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
})(typeof window === "undefined" ? globalThis : window);
