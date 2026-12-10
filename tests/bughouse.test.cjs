"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const rules = require("../app/src/main/assets/bughouse-rules.js");

function findEngine() {
  if (process.env.BUGHOUSE_FFISH_JS) return path.resolve(process.env.BUGHOUSE_FFISH_JS);
  const assets = path.resolve(__dirname, "../app/src/main/assets");
  return fs.readdirSync(assets, { recursive: true })
    .filter(file => path.basename(file) === "ffish.js")
    .map(file => path.join(assets, file))
    .find(file => fs.existsSync(path.join(path.dirname(file), "ffish.wasm")));
}

function loadEngine(file) {
  // The upstream Emscripten wrapper otherwise tries fetch() on a local path in
  // recent Node. Let it use its bundled Node fs transport, not the web transport.
  return new Promise((resolve, reject) => {
    const fetch = global.fetch;
    try {
      global.fetch = undefined;
      const module = require(file);
      if (typeof module.Board === "function") resolve(module);
      else {
        module.onRuntimeInitialized = () => resolve(module);
        module.onAbort = reject;
      }
    } catch (err) { reject(err); }
    finally { global.fetch = fetch; }
  });
}

const file = findEngine();
if (!file) {
  test("requires bundled native ffish or BUGHOUSE_FFISH_JS", () => {
    assert.fail("ffish.js and ffish.wasm not found. Integrate the shared Fairy-Stockfish assets.");
  });
} else {
  let engine;
  test.before(async () => { engine = await loadEngine(file); });
  function fixture(t, options) {
    const game = new rules.Match(engine, options);
    t.after(() => game.dispose());
    return game;
  }
  const go = (game, id, ...moves) => moves.forEach(move => assert.equal(game.play(id, move), true, move));

  test("two independent turn sequences; captured piece goes only to opposite-color teammate", t => {
    const game = fixture(t);
    assert.deepEqual([game.state.boards.A.turn, game.state.boards.B.turn], ["w", "w"]);
    assert.equal(rules.teamOf("A", "w"), rules.teamOf("B", "b"));
    assert.equal(rules.teamOf("A", "b"), rules.teamOf("B", "w"));
    assert.equal(game.play("B", "P@a3"), false);
    go(game, "A", "e2e4", "d7d5", "e4d5");
    assert.deepEqual(game.state.boards.A.pockets, { w: {}, b: {} });
    assert.deepEqual(game.state.boards.B.pockets, { w: {}, b: { P: 1 } });
    assert.deepEqual(game.state.transfer, { piece: "P", from: "A", to: "B", color: "b" });
    assert.equal(game.play("B", "P@a3"), false, "wrong color still to move");
    go(game, "B", "g1f3");
    assert.equal(game.play("B", "P@e1"), false, "pawns cannot drop on first rank");
    assert.equal(game.play("B", "P@a7"), false, "cannot drop onto occupied square");
    go(game, "B", "P@a3");
    assert.deepEqual(game.state.boards.B.cells.a3, { type: "P", color: "b", promoted: false });
    assert.deepEqual(game.state.boards.B.pockets, { w: {}, b: {} });
    assert.equal(game.state.boards.A.turn, "b");
  });

  test("en passant transfers pawn without confusing the landing square", t => {
    const game = fixture(t);
    go(game, "A", "e2e4", "a7a5", "e4e5", "d7d5", "e5d6");
    assert.equal(game.state.boards.A.cells.d5, undefined);
    assert.equal(game.state.boards.B.pockets.b.P, 1);
    assert.deepEqual(game.state.transfer, { piece: "P", from: "A", to: "B", color: "b" });
  });

  test("standard castling is not a capture; transfers preserve recipient en passant", t => {
    const castle = fixture(t, { A: "4k3/8/8/8/8/8/8/R3K2R[] w KQ - 0 1" });
    go(castle, "A", "e1g1");
    assert.equal(castle.state.boards.A.cells.g1.type, "K");
    assert.equal(castle.state.boards.A.cells.f1.type, "R");
    assert.equal(castle.state.transfer, null);
    const game = fixture(t);
    go(game, "B", "e2e4", "a7a5", "e4e5", "d7d5");
    go(game, "A", "e2e4", "d7d5", "e4d5");
    assert.equal(game.state.boards.B.pockets.b.P, 1);
    go(game, "B", "e5d6");
    assert.equal(game.state.boards.A.pockets.b.P, 1);
  });

  test("captured promoted piece reverts to pawn; dropped pieces keep normal rules", t => {
    const game = fixture(t, { A: "1r5k/P7/8/8/8/8/8/K7[] w - - 0 1" });
    go(game, "A", "a7a8q");
    assert.equal(game.state.boards.A.cells.a8.promoted, true);
    go(game, "A", "b8a8");
    assert.deepEqual(game.state.boards.B.pockets, { w: { P: 1 }, b: {} });
    go(game, "B", "P@a3", "h7h6", "a3a4");
    assert.equal(game.state.boards.B.cells.a4.type, "P");
  });

  test("waiting for a possible interposition, then teammate delivery rescues the board", t => {
    const game = fixture(t, {
      A: "7k/8/8/8/8/8/7r/K6r[] w - - 0 1",
      B: "7k/8/8/8/8/1r6/1N6/K7[] b - - 0 1",
    });
    assert.equal(game.state.boards.A.check, true);
    assert.equal(game.state.boards.A.waiting, true);
    assert.deepEqual(game.state.boards.A.legalMoves, []);
    assert.equal(game.state.end, null);
    go(game, "B", "b3b2");
    assert.equal(game.state.boards.A.waiting, false);
    assert.equal(game.state.boards.A.pockets.w.N, 1);
    go(game, "A", "N@c1");
    assert.equal(game.state.end, null);
  });

  test("strict timed rule considers hypothetically blockable check even without material to deliver", t => {
    const positions = { A: "7k/8/8/8/8/8/7r/K6r[] w - - 0 1", B: "7k/8/8/8/8/8/8/K7[] w - - 0 1" };
    const game = fixture(t, { ...positions, strictHypotheticalDrops: true });
    assert.equal(game.state.boards.A.check, true);
    assert.deepEqual(game.state.boards.A.legalMoves, []);
    assert.equal(game.state.boards.A.waiting, true);
    assert.equal(game.state.end, null);
    const untimed = fixture(t, positions);
    assert.deepEqual(untimed.state.end, { board: "A", team: 2, reason: "checkmate" });
  });

  test("legal drop mate terminates both boards", t => {
    const game = fixture(t, { A: "7k/5K2/8/8/8/8/8/8[Q] w - - 0 1" });
    go(game, "A", "Q@g7");
    assert.deepEqual(game.state.end, { board: "A", team: 1, reason: "checkmate" });
    assert.equal(game.play("B", "e2e4"), false);
    assert.equal(game.resign("B", "b"), false);
  });

  test("resignation uses team assignment; agreed draw has no winner", t => {
    const game = fixture(t);
    assert.equal(game.resign("B", "b"), true);
    assert.deepEqual(game.state.end, { board: "B", team: 2, reason: "resignation" });
    const draw = fixture(t);
    assert.equal(draw.draw(), true);
    assert.deepEqual(draw.state.end, { board: null, team: null, reason: "agreement" });
  });
}
