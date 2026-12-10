"use strict";

(function (root) {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR[] w KQkq - 0 1";
  const TYPES = "PNBRQ";
  const FILES = "abcdefgh";
  const BOARDS = ["A", "B"];
  const opposite = color => color === "w" ? "b" : "w";
  const otherBoard = id => id === "A" ? "B" : "A";
  const teamOf = (id, color) => (id === "A") === (color === "w") ? 1 : 2;
  const pocketChar = (piece, color) => color === "w" ? piece.toUpperCase() : piece.toLowerCase();
  const movesOf = board => board.legalMoves().split(" ").filter(Boolean);
  const positionOf = (file, rank) => FILES[file] + (8 - rank);

  function parseFen(fen) {
    const [placement, turn] = fen.split(" ");
    const match = /^([1-8pnbrqkPNBRQK~/]+)\[([pnbrqPNBRQ]*)\]$/.exec(placement);
    if (!match || !["w", "b"].includes(turn)) throw Error("Bughouse-Stellung konnte nicht gelesen werden.");
    const cells = {};
    match[1].split("/").forEach((line, rank) => {
      let file = 0;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (/[1-8]/.test(c)) file += Number(c);
        else {
          const promoted = line[i + 1] === "~";
          cells[positionOf(file++, rank)] = {
            type: c.toUpperCase(), color: c === c.toUpperCase() ? "w" : "b", promoted,
          };
          if (promoted) i++;
        }
      }
    });
    const pockets = { w: {}, b: {} };
    for (const p of match[2]) {
      const t = p.toUpperCase();
      const bucket = pockets[t === p ? "w" : "b"];
      bucket[t] = (bucket[t] ?? 0) + 1;
    }
    return { cells, turn, pockets };
  }

  function addPocket(fen, pieces) {
    return fen.replace("]", pieces + "]");
  }

  function capturedPiece(board, uci, parsed) {
    if (uci[1] === "@" || !board.isCapture(uci)) return null;
    const dest = uci.slice(2, 4);
    // En passant has an empty destination; the removed pawn shares the origin rank.
    const victim = parsed.cells[dest] || parsed.cells[uci[2] + uci[1]];
    if (!victim || victim.type === "K") throw Error("Geschlagene Figur konnte nicht ermittelt werden.");
    return victim.promoted ? "P" : victim.type;
  }

  class Match {
    #engine;
    #boards;
    #last = { A: null, B: null };
    #end = null;
    #transfer = null;
    #moves = 0;
    #disposed = false;
    #strictHypotheticalDrops;

    constructor(engine, { A = START, B = START, strictHypotheticalDrops = false } = {}) {
      this.#engine = engine;
      this.#strictHypotheticalDrops = strictHypotheticalDrops === true;
      const boardA = new engine.Board("bughouse", A);
      let boardB;
      try { boardB = new engine.Board("bughouse", B); }
      catch (err) { boardA.delete(); throw err; }
      this.#boards = { A: boardA, B: boardB };
      this.#checkEnd();
    }

    #canWait(fen, turn, partner, inCheck) {
      // Only a future legal drop can save this side. Consider pieces of its color
      // still present on the other board (including ones the opponent could drop).
      const boardState = parseFen(partner.fen(true));
      // With a real clock, the timed rule asks whether any hypothetical drop
      // can block check, independent of currently transferable board material.
      const available = new Set(this.#strictHypotheticalDrops && inCheck ? TYPES : Object.keys(boardState.pockets[turn]));
      Object.values(boardState.cells).forEach(piece => {
        if (piece.color === turn && piece.type !== "K") available.add(piece.promoted ? "P" : piece.type);
      });
      if (!available.size) return false;
      const testBoard = new this.#engine.Board(
        "bughouse", addPocket(fen, [...available].map(p => pocketChar(p, turn)).join("")),
      );
      try { return movesOf(testBoard).some(move => move[1] === "@"); }
      finally { testBoard.delete(); }
    }

    #boardState(id) {
      const board = this.#boards[id];
      const fen = board.fen(true);
      const parsed = parseFen(fen);
      const moves = movesOf(board);
      const check = board.isCheck();
      return {
        ...parsed,
        fen,
        legalMoves: moves,
        check,
        waiting: !moves.length && !this.#end &&
          this.#canWait(fen, parsed.turn, this.#boards[otherBoard(id)], check),
        lastMove: this.#last[id],
      };
    }

    #checkEnd() {
      if (this.#end) return;
      for (const id of BOARDS) {
        const state = this.#boardState(id);
        if (!state.legalMoves.length && !state.waiting) {
          this.#end = {
            board: id,
            team: teamOf(id, opposite(state.turn)),
            reason: state.check ? "checkmate" : "stalemate",
          };
          return;
        }
      }
    }

    get state() {
      if (this.#disposed) throw Error("Tandem-Partie wurde beendet.");
      return {
        boards: Object.fromEntries(BOARDS.map(id => [id, this.#boardState(id)])),
        end: this.#end && { ...this.#end },
        transfer: this.#transfer && { ...this.#transfer },
        moveCount: this.#moves,
      };
    }

    play(id, uci) {
      if (this.#disposed || this.#end || !BOARDS.includes(id) ||
        typeof uci !== "string" || !/^(?:[a-h][1-8][a-h][1-8][qrbn]?|[PNBRQ]@[a-h][1-8])$/.test(uci)) return false;
      const source = this.#boards[id];
      if (!movesOf(source).includes(uci)) return false;
      const oldFen = source.fen(true);
      const oldPosition = parseFen(oldFen);
      const piece = capturedPiece(source, uci, oldPosition);
      if (!source.push(uci)) return false;
      this.#transfer = null;
      if (piece) {
        const targetId = otherBoard(id);
        const partner = this.#boards[targetId];
        const receivingColor = opposite(oldPosition.turn);
        const nextFen = addPocket(partner.fen(true), pocketChar(piece, receivingColor));
        try { partner.setFen(nextFen); }
        catch (err) { source.pop(); throw err; }
        this.#transfer = { piece, from: id, to: targetId, color: receivingColor };
      }
      this.#last[id] = uci;
      this.#moves++;
      this.#checkEnd();
      return true;
    }

    resign(id, color) {
      if (this.#disposed || this.#end || !BOARDS.includes(id) || !["w", "b"].includes(color)) return false;
      this.#end = { board: id, team: teamOf(id, opposite(color)), reason: "resignation" };
      return true;
    }

    draw() {
      if (this.#disposed || this.#end) return false;
      this.#end = { board: null, team: null, reason: "agreement" };
      return true;
    }

    dispose() {
      if (this.#disposed) return;
      this.#disposed = true;
      for (const board of Object.values(this.#boards)) board.delete();
    }
  }

  const api = Object.freeze({ Match, parseFen, teamOf, TYPES });
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SchachNovaBughouseRules = api;
})(globalThis);
