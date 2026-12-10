"use strict";

/* One human (A white), three local computer seats, using the same two-board
 * match as four-player hot-seat. No network or speculative state mutation. */
(function (root) {
  const rules = typeof module === "object" && module.exports
    ? require("./bughouse-rules.js") : root.SchachNovaBughouseRules;
  const BOARDS = ["A", "B"];
  const FIVE_MINUTES = 5 * 60 * 1000;
  const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
  const reverse = color => color === "w" ? "b" : "w";
  const human = (board, color) => board === "A" && color === "w";
  const center = sq => 7 - Math.abs("abcdefgh".indexOf(sq[0]) - 3.5) - Math.abs(Number(sq[1]) - 4.5);
  const target = move => move.slice(2, 4);
  const source = move => move.slice(0, 2);
  const legal = board => board.legalMoves().split(" ").filter(Boolean);
  function victim(cells, move, board) {
    if (move[1] === "@") return null;
    return cells[target(move)] || (board.isCapture(move) ? cells[move[2] + move[1]] : null);
  }

  function chooseMove(engine, state, id) {
    const b = state.boards[id];
    if (state.end || !b.legalMoves.length) return null;
    const board = new engine.Board("bughouse", b.fen);
    try {
      const byMove = legal(board);
      if (!byMove.length) return null;
      const partner = state.boards[id === "A" ? "B" : "A"];
      const ranked = byMove.map((move, order) => {
        const to = target(move);
        const drop = move[1] === "@";
        const taken = victim(b.cells, move, board);
        const type = drop ? move[0] : b.cells[source(move)].type;
        let score = center(to) * (drop ? 7 : 6) - (drop ? VALUES[type] * .08 : center(source(move)) * 3);
        if (!drop && (type === "N" || type === "B") && /[18]$/.test(source(move))) score += 12;
        if (type === "K" && Math.abs(to.charCodeAt(0) - move.charCodeAt(0)) === 2) score += 40;
        if (taken) {
          score += VALUES[taken.type] + .55 * VALUES[taken.promoted ? "P" : taken.type];
          if (partner.waiting && partner.turn === reverse(b.turn)) score += 240;
        }
        if (move[4]) score += VALUES[move[4].toUpperCase()] - 100;
        return { move, order, score };
      });
      // Drop-heavy positions can have hundreds of moves. Check all of them for
      // tactical checks, then examine replies to a bounded shortlist.
      for (const candidate of ranked) {
        if (!board.push(candidate.move)) continue;
        try { if (board.isCheck()) candidate.score += 175; }
        finally { board.pop(); }
      }
      ranked.sort((a, b) => b.score - a.score || a.order - b.order);
      let best = null;
      for (const candidate of ranked.slice(0, 24)) {
        const { move } = candidate;
        if (!board.push(move)) continue;
        try {
          const replies = legal(board);
          let score = candidate.score;
          if (!replies.length && board.isCheck()) {
            // A legal hypothetical drop means check, not guaranteed mate.
            const reserve = b.turn === "w" ? "pnbrq" : "PNBRQ";
            const withPieces = new engine.Board("bughouse", board.fen(true).replace("]", reserve + "]"));
            try { score += legal(withPieces).some(reply => reply[1] === "@") ? 300 : 100000; }
            finally { withPieces.delete(); }
          }
          const after = rules.parseFen(board.fen(true)).cells;
          let liability = 0;
          for (const reply of replies) {
            const taken = victim(after, reply, board);
            if (!taken) continue;
            const cost = VALUES[taken.type] * (target(reply) === target(move) ? 1 : .55);
            liability = Math.max(liability, cost);
          }
          score -= liability;
          if (!best || score > best.score) best = { move, score };
        } finally { board.pop(); }
      }
      return best?.move || byMove[0];
    } finally { board.delete(); }
  }

  class Match {
    #engine;
    #game;
    #clock;
    #time;
    #last = null;
    #end = null;
    #disposed = false;
    constructor(engine, { now = () => performance.now(), clockMs = FIVE_MINUTES, position } = {}) {
      if (!Number.isFinite(clockMs) || clockMs <= 0) throw new RangeError("Ungültige Tandem-Bedenkzeit.");
      this.#engine = engine;
      this.#game = new rules.Match(engine, { ...position, strictHypotheticalDrops: true });
      this.#time = now;
      this.#clock = { A: { w: clockMs, b: clockMs }, B: { w: clockMs, b: clockMs } };
    }

    resume() {
      if (!this.#disposed && this.#last === null && !this.#end && !this.#game.state.end) this.#last = this.#time();
    }

    pause() {
      this.tick();
      this.#last = null;
    }

    tick() {
      if (this.#last === null || this.#disposed || this.#end) return false;
      const now = this.#time();
      const elapsed = Math.max(0, now - this.#last);
      if (!elapsed) return false;
      const { boards, end } = this.#game.state;
      if (end) { this.#last = null; return false; }
      const remaining = BOARDS.map(board => this.#clock[board][boards[board].turn]);
      const first = Math.min(...remaining);
      const used = Math.min(elapsed, first);
      BOARDS.forEach(board => { this.#clock[board][boards[board].turn] -= used; });
      this.#last = now;
      if (elapsed < first) return false;
      const index = remaining.indexOf(first);
      const board = BOARDS[index];
      this.#end = remaining[0] === remaining[1]
        ? { board: null, team: null, reason: "double-timeout" }
        : { board, team: rules.teamOf(board, reverse(boards[board].turn)), reason: "timeout" };
      this.#last = null;
      return true;
    }

    get clock() { return { A: { ...this.#clock.A }, B: { ...this.#clock.B } }; }
    get state() {
      const state = this.#game.state;
      return { ...state, end: this.#end ? { ...this.#end } : state.end };
    }

    play(id, move) {
      this.tick();
      if (this.#disposed || this.#end || !BOARDS.includes(id) || !human(id, this.#game.state.boards[id].turn)) return false;
      return this.#game.play(id, move);
    }

    botMove(id) {
      this.tick();
      if (this.#last === null || this.#disposed || !BOARDS.includes(id)) return false;
      const state = this.state;
      if (state.end || human(id, state.boards[id].turn)) return false;
      const move = chooseMove(this.#engine, state, id);
      this.tick(); // Thinking uses the same clocks as manual play.
      return !!move && !this.#end && this.#game.play(id, move);
    }

    resign(id, color) {
      this.tick();
      return !this.#disposed && !this.#end && human(id, color) && this.#game.resign(id, color);
    }

    dispose() {
      if (this.#disposed) return;
      this.#disposed = true;
      this.#last = null;
      this.#game.dispose();
    }
  }

  const api = Object.freeze({ Match, human, chooseMove });
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SchachNovaBughouseBot = api;
})(globalThis);
