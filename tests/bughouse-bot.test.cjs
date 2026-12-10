"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const rules = require("../app/src/main/assets/bughouse-rules.js");
const bot = require("../app/src/main/assets/bughouse-bot.js");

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

let engine;
test.before(async () => {
  const file = findEngine();
  assert.ok(file, "Bundle advanced variants before running this test");
  engine = await loadEngine(file);
});
function fixture(t, options = {}) {
  let ms = 0;
  const game = new bot.Match(engine, { now: () => ms, ...options });
  t.after(() => game.dispose());
  return { game, at: value => { ms = value; } };
}

test("human only controls A White; all three bot seats take fully legal turns", t => {
  const { game } = fixture(t);
  game.resume();
  assert.equal(game.botMove("A"), false);
  assert.equal(game.play("B", "e2e4"), false);
  assert.equal(game.play("A", "e2e5"), false);
  assert.equal(game.play("A", "e2e4"), true);
  assert.equal(game.play("A", "e7e5"), false);
  assert.equal(game.botMove("A"), true);
  assert.equal(game.botMove("B"), true);
  assert.equal(game.botMove("B"), true);
  assert.deepEqual([game.state.boards.A.turn, game.state.boards.B.turn], ["w", "w"]);
  assert.equal(game.state.moveCount, 4);
});

test("partner bot sends a piece, freeing the human from a provisional mate", t => {
  const { game } = fixture(t, { position: {
    A:"7k/8/8/8/8/8/7r/K6r[] w - - 0 1",
    B:"7k/8/8/8/8/1r6/1N6/K7[] b - - 0 1",
  } });
  game.resume();
  assert.equal(game.state.end, null);
  assert.equal(game.state.boards.A.waiting, true);
  assert.equal(game.play("A", "N@c1"), false);
  assert.equal(game.botMove("B"), true);
  assert.deepEqual(game.state.transfer, { piece:"N", from:"B", to:"A", color:"w" });
  assert.equal(game.state.boards.A.waiting, false);
  assert.equal(game.play("A", "N@c1"), true);
  assert.equal(game.state.boards.A.cells.c1.type, "N");
});

test("bot finds a mate by dropping a reserved queen and ends both boards", t => {
  const { game } = fixture(t, { position: { B:"7k/5K2/8/8/8/8/8/8[Q] w - - 0 1" } });
  game.resume();
  const before = game.state;
  const choice = bot.chooseMove(engine, before, "B");
  assert.match(choice, /^Q@/);
  assert.deepEqual(game.state, before, "search does not mutate live match");
  assert.equal(game.botMove("B"), true);
  assert.deepEqual(game.state.end, { board:"B", team:2, reason:"checkmate" });
  assert.equal(game.play("A", "e2e4"), false);
  assert.equal(game.botMove("B"), false);
});

test("two running clocks; earliest timeout immediately stops whole match", t => {
  const { game, at } = fixture(t, { clockMs: 1000 });
  game.resume();
  at(200);
  assert.equal(game.play("A", "e2e4"), true);
  assert.deepEqual(game.clock, { A:{ w:800,b:1000 }, B:{ w:800,b:1000 } });
  at(1400);
  assert.equal(game.botMove("A"), false);
  assert.deepEqual(game.state.end, { board:"B", team:1, reason:"timeout" });
  assert.deepEqual(game.clock, { A:{ w:800,b:200 }, B:{ w:0,b:1000 } });
  at(2400);
  assert.equal(game.tick(), false);
  assert.equal(game.clock.A.b, 200);
});

test("tie on both running clocks; pause and resume do not lose time or make stale moves", t => {
  const { game, at } = fixture(t, { clockMs: 1000 });
  game.resume();
  at(100);
  game.pause();
  at(6000);
  assert.equal(game.botMove("B"), false);
  assert.deepEqual(game.clock, { A:{ w:900,b:1000 }, B:{ w:900,b:1000 } });
  game.resume();
  at(6900);
  assert.equal(game.tick(), true);
  assert.deepEqual(game.state.end, { board:null, team:null, reason:"double-timeout" });
});

test("first-reserved-rank pawn can move two spaces; promoted captures revert even in computer match", t => {
  const { game } = fixture(t, { position: {
    A:"1r5k/P7/8/8/8/8/8/K7[] w - - 0 1",
    B:"7k/8/8/8/8/8/8/K7[] w - - 0 1",
  } });
  game.resume();
  assert.equal(game.play("A", "a7a8q"), true);
  assert.equal(game.botMove("A"), true);
  assert.equal(game.state.boards.B.pockets.w.P, 1);
  assert.equal(game.state.transfer.piece, "P");
  const checkDroppedPawn = new rules.Match(engine, { A:"7k/8/8/8/8/8/8/K7[P] w - - 0 1" });
  try {
    assert.equal(checkDroppedPawn.play("A", "P@e2"), true);
    assert.equal(checkDroppedPawn.play("A", "h8g8"), true);
    assert.ok(checkDroppedPawn.state.boards.A.legalMoves.includes("e2e4"));
  } finally { checkDroppedPawn.dispose(); }
});
