"use strict";
/* SchachNova's board/rules contract for the pinned ffish@0.7.10 engine.
 * Shared by independent WebView, browser and Node consumers; never loads
 * a network resource or trusts a move solely because its notation is valid.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SchachNovaFairyRules = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const SOURCE = "https://github.com/fairy-stockfish/Fairy-Stockfish/blob/43b66c8abfebfcab893a3a4c349aa790d18df148/src/variant.cpp";
  // Only modes with a tested matching online board protocol are exposed.
  // Local rule coverage is broader than product support for a game mode.
  const onlineReady = new Set([
    "standard", "chess960", "kingofthehill", "threecheck", "atomic", "crazyhouse",
    "horde", "racingkings", "hoppelpoppel", "torpedo", "berolina", "nocastling", "antichess", "fivecheck", "losalamos", "capablanca", "janus", "grand", "capahouse", "placement", "extinction"
  ]);
  const installedBot = new Set(["standard", "kingofthehill", "threecheck", "fivecheck", "antichess", "atomic", "torpedo"]);
  const variant = (engine, label, width = 8, height = width, options = {}) => ({
    engine, label, width, height, reserves: false, notation: "uci", rulesAvailable: true,
    botCompatible: true, source: SOURCE, ...options
  });
  const reserves = { reserves: true };
  const descriptors = {
    standard: variant("chess", "Klassisch"),
    chess960: variant("chess", "Schach960", 8, 8, { chess960: true }),
    kingofthehill: variant("kingofthehill", "King of the Hill"),
    threecheck: variant("3check", "Drei-Schach"),
    fivecheck: variant("5check", "Fünf-Schach"),
    antichess: variant("antichess", "Räuberschach"),
    atomic: variant("atomic", "Atomschach"),
    horde: variant("horde", "Horde"),
    racingkings: variant("racingkings", "Racing Kings"),
    hoppelpoppel: variant("hoppelpoppel", "Hoppel-Poppel", 8, 8, {
      description: "Läufer und Springer ziehen wie gewohnt, tauschen aber ihre Schlagarten: Läufer schlagen wie Springer, Springer schlagen wie Läufer.",
      source: "https://www.pychess.org/variants/hoppelpoppel"
    }),
    torpedo: variant("torpedo", "Torpedo-Schach"),
    berolina: variant("berolina", "Berolina-Schach"),
    nocastling: variant("nocastle", "Schach ohne Rochade"),
    crazyhouse: variant("crazyhouse", "Crazyhouse", 8, 8, reserves),
    capablanca: variant("capablanca", "Capablanca-Schach", 10, 8),
    janus: variant("janus", "Janus-Schach", 10, 8),
    capahouse: variant("capahouse", "Capablanca-Crazyhouse", 10, 8, reserves),
    grand: variant("grand", "Grand Chess", 10),
    seirawan: variant("seirawan", "Seirawan-Schach", 8, 8, { ...reserves, notation: "uci-gate" }),
    placement: variant("placement", "Aufstellungsschach", 8, 8, reserves),
    extinction: variant("extinction", "Extinction"),
    knightmate: variant("knightmate", "Knightmate"),
    shogi: variant("shogi", "Shogi", 9, 9, reserves),
    minishogi: variant("minishogi", "Mini-Shogi", 5, 5, reserves),
    xiangqi: variant("xiangqi", "Xiangqi", 9, 10, { lines: true }),
    janggi: variant("janggi", "Janggi", 9, 10, { lines: true }),
    makruk: variant("makruk", "Makruk"),
    shatranj: variant("shatranj", "Shatranj"),
    amazon: variant("amazon", "Amazonenschach"),
    losalamos: variant("losalamos", "Los-Alamos-Schach", 6),
    duck: variant("duck", "Entenschach", 8, 8, { notation: "uci-duck", online: false }),
    shako: variant("shako", "Shako", 10, 10, {
      description: "Schach auf 10×10 mit Kanonen und Elefanten. Die Kanone zieht wie ein Turm, benötigt beim Schlagen aber genau eine Figur als Sprungstein. Ziel: Schachmatt.",
      pieceSet: "shako", source: "https://www.pychess.org/variants/shako"
    }),
    cambodian: variant("cambodian", "Ouk Chaktrang", 8, 8, {
      description: "Kambodschanisches Schach, verwandt mit Makruk. König und Met haben einen besonderen ersten Zug. Ziehen und Zählen folgen den Ouk-Regeln.",
      pieceSet: "makruk", source: "https://www.pychess.org/variants/cambodian"
    }),
    chaturanga: variant("chaturanga", "Chaturanga", 8, 8, {
      description: "Moderne Rekonstruktion nach der Fairy-Stockfish-Regelfassung. Der Minister zieht diagonal ein Feld; der Elefant springt diagonal zwei Felder. Keine Rochade und kein Bauern-Doppelschritt.",
      pieceSet: "shatranj", source: "https://www.pychess.org/variants/chaturanga"
    }),
    euroshogi: variant("euroshogi", "Euro-Shogi", 8, 8, {
      ...reserves, description: "Shogi-Variante auf 8×8. Geschlagene Figuren gehen in die Hand und können eingesetzt werden. In den letzten drei Reihen gilt die Beförderungszone.",
      pieceSet: "shogi"
    })
  };
  const registry = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(
    Object.entries(descriptors).map(([id, descriptor]) => [id, Object.freeze({
      ...descriptor, bot: installedBot.has(id), online: onlineReady.has(id)
    })])
  )));
  const ONLINE_VARIANT_REGISTRY = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(
    Object.entries(registry).filter(([, descriptor]) => descriptor.online).map(([id, descriptor]) => [id, Object.freeze({
      ...descriptor, symbols: id === "capablanca" || id === "capahouse" || id === "grand" ? "PNBRQKAC" : id === "janus" ? "PNBRQKJ" : id === "losalamos" ? "PNRQK" : "PNBRQK", kings: id === "horde" ? "black-only" : id === "atomic" ? "atomic" :
        id === "antichess" || id === "extinction" ? "nonroyal" : id === "fivecheck" ? "fivecheck" : "both",
      checks: id === "threecheck" || id === "fivecheck"
    })])
  )));
  const unavailable = Object.freeze({
    bughouse: Object.freeze({ online: false, bot: false, requires: "four_seats_two_boards" }),
    duck: Object.freeze({ online: false, requires: "compound_move_ui" })
  });
  function resolve(id) {
    if (typeof id !== "string") return null;
    const canonical = id === "hill" ? "kingofthehill" : id;
    return Object.prototype.hasOwnProperty.call(registry, canonical) ? canonical : null;
  }

  function parseFen(fen) {
    if (typeof fen !== "string" || fen.length > 1024) throw Error("Invalid FEN");
    const [placement, turn] = fen.trim().split(/\s+/);
    const match = /^([A-Za-z1-9*+~/0]+)(?:\[([A-Za-z-]*)\])?$/.exec(placement);
    if (!match || (turn !== "w" && turn !== "b")) throw Error("Invalid FEN");
    const rows = match[1].split("/").map(rank => {
      const tokens = rank.match(/(?:[1-9][0-9]?|\+?[A-Za-z]~?|\*)/g);
      if (!tokens || tokens.join("") !== rank || tokens.some(value => Number(value) > 12)) throw Error("Invalid FEN rank");
      return tokens.flatMap(value => /^\d+$/.test(value) ? Array(Number(value)).fill(null) : [value]);
    });
    if (rows.length > 12 || rows.some(row => row.length !== rows[0].length || row.length > 12)) throw Error("Invalid FEN geometry");
    const pocket = (match[2] || "").replace(/-/g, "");
    const pockets = { white: {}, black: {} };
    for (const piece of pocket) {
      const type = piece.toUpperCase();
      const p = pockets[type === piece ? "white" : "black"];
      p[type] = (p[type] || 0) + 1;
    }
    return { rows, turn, pocket, pockets };
  }

  function moveInfo(raw, variantId) {
    if (typeof raw !== "string" || raw.length > 24) return null;
    const id = resolve(variantId);
    if (!id) return null;
    const variant = registry[id];
    const [primary, duckMove, extraSegment] = raw.split(",");
    if (extraSegment !== undefined || (duckMove !== undefined && variant.notation !== "uci-duck")) return null;
    const coordinate = square => /^[a-l](?:[1-9]|1[0-2])$/.test(square || "") &&
      square.charCodeAt(0) - 97 < variant.width && Number(square.slice(1)) <= variant.height;
    const drop = /^([A-Z])@([a-l][0-9]{1,2})$/.exec(primary);
    if (drop) return variant.reserves && coordinate(drop[2]) && duckMove === undefined
      ? { raw, from: drop[1] + "@", to: drop[2], extra: "", drop: drop[1] } : null;
    const m = /^([a-l][0-9]{1,2})([a-l][0-9]{1,2})([a-z+-](?:[a-l][0-9]{1,2})?)?$/.exec(primary);
    if (!m || !coordinate(m[1]) || !coordinate(m[2])) return null;
    const suffix = m[3] || "";
    if (suffix.length > 1 && (variant.notation !== "uci-gate" || !coordinate(suffix.slice(1)))) return null;
    let duck;
    if (duckMove !== undefined) {
      const match = /^([a-l][0-9]{1,2})([a-l][0-9]{1,2})$/.exec(duckMove);
      if (!match || !coordinate(match[1]) || !coordinate(match[2])) return null;
      duck = match[2];
    }
    return { raw, from: m[1], to: m[2], extra: suffix, duck };
  }

  const files = "abcdefgh";
  const knightPairs = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) knightPairs.push([i, j]);
  function chess960Fen(index) {
    if (!Number.isInteger(index) || index < 0 || index >= 960) throw Error("Invalid Chess960 position");
    const rank = Array(8).fill(null);
    const remaining = () => rank.flatMap((piece, i) => piece === null ? [i] : []);
    rank[2 * (index % 4) + 1] = "B";
    index = Math.floor(index / 4);
    rank[2 * (index % 4)] = "B";
    index = Math.floor(index / 4);
    rank[remaining()[index % 6]] = "Q";
    const open = remaining();
    for (const i of knightPairs[Math.floor(index / 6)]) rank[open[i]] = "N";
    const [left, king, right] = remaining();
    rank[left] = rank[right] = "R";
    rank[king] = "K";
    const white = rank.join("");
    const rights = files[right] + files[left];
    return white.toLowerCase() + "/pppppppp/8/8/8/8/PPPPPPPP/" + white + " w " +
      rights.toUpperCase() + rights + " - 0 1";
  }

  // Published Extinction precedence: after a last-pawn promotion that
  // removes the opponent's last piece of a type as well, the mover wins.
  function extinctionEnding(fen) {
    if(typeof fen!=="string"||fen.length>180)return null;
    const [wire,turn]=fen.split(" ");
    // ffish.fen(true) marks promoted figures with a tilde; it has no species.
    if(!/^(?:[PNBRQKpnbrqk]~?|[1-8/])+$/.test(wire)||!["w","b"].includes(turn))return null;
    const layout=wire.replace(/~/g,"");
    const ranks=layout.split("/");
    if(ranks.length!==8||ranks.some(rank=>[...rank].reduce((size,c)=>size+(Number(c)||1),0)!==8))return null;
    const missing=(pieces)=>[...pieces].filter(p=>!layout.includes(p)).map(p=>p.toUpperCase());
    const white=missing("PNBRQK"),black=missing("pnbrqk");
    if(!white.length&&!black.length)return null;
    const opponent=turn,mover=turn==="w"?"b":"w";
    const opponentMissing=opponent==="w"?white:black;
    const ownMissing=mover==="w"?white:black;
    const winner=opponentMissing.length?mover:opponent;
    return Object.freeze({winner,result:winner==="w"?"1-0":"0-1",missing:opponentMissing.length?opponentMissing:ownMissing});
  }

  function create(engine, variantId, { fen, index, chess960 } = {}) {
    const id = resolve(variantId);
    if (!id || !engine || typeof engine.Board !== "function") throw Error("Unsupported variant");
    const info = registry[id];
    const random = chess960 ?? Boolean(info.chess960);
    if (random !== Boolean(info.chess960)) throw Error("Chess960 must use its distinct variant id");
    // ffish initializes its tables on the first Board, not on module load.
    if (!engine.variants()) (new engine.Board("chess")).delete();
    if (!engine.variants().split(" ").includes(info.engine)) throw Error("Variant unavailable in pinned engine");
    const start = fen ?? (random ? chess960Fen(index ?? 518) : engine.startingFen(info.engine));
    const { rows } = parseFen(start);
    if (rows.length !== info.height || rows.some(row => row.length !== info.width) ||
        engine.validateFen(start, info.engine, random) !== 1) throw Error("Invalid variant position");
    const board = new engine.Board(info.engine, start, random);
    let ply = 0, cached, released = false;
    function open() {
      if (released) throw Error("Board already disposed");
    }
    function available() {
      open();
      if (!cached) {
        const list = board.isGameOver(false) ? [] : board.legalMoves().split(/\s+/).filter(Boolean);
        if (!list.every(move => moveInfo(move, id))) throw Error("Unrecognized engine move in " + id);
        cached = new Set(list);
      }
      return cached;
    }
    function position() { open(); return board.fen(true); }
    return Object.freeze({
      id, info,
      legalMoves: () => [...available()],
      fen: position,
      turn: () => position().split(" ")[1],
      status(claimDraw = false) {
        open();
        const over = board.isGameOver(Boolean(claimDraw));
        const corrected=over&&id==="extinction"?extinctionEnding(position()):null;
        return { over, result: over ? corrected?.result??board.result(Boolean(claimDraw)) : "*", check: board.isCheck() };
      },
      san(move) {
        return available().has(move) ? board.sanMove(move) : null;
      },
      play(move) {
        if (!available().has(move) || !board.push(move)) return false;
        ply++; cached = undefined; return true;
      },
      undo() {
        open();
        if (!ply) return false;
        board.pop(); ply--; cached = undefined; return true;
      },
      dispose() {
        if (!released) { released = true; cached = undefined; board.delete(); }
      }
    });
  }

  return Object.freeze({ registry, ONLINE_VARIANT_REGISTRY, unavailable, resolve, chess960Fen, parseFen, moveInfo, extinctionEnding, create });
});
