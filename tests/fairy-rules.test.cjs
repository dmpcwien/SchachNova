"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const rules = require("../app/src/main/assets/fairy-rules.js");
const serverPackage = path.join(__dirname, "../online-server/package.json");

// This is an isolated test process. The old ffish CommonJS build should
// load its own local WASM through fs rather than Node's modern global fetch.
global.fetch = undefined;
const engine = require("node:module").createRequire(serverPackage)("ffish");

function run() {
  const withGame = (id, fen, fn) => {
    const b = rules.create(engine, id, { fen });
    try { return fn(b); } finally { b.dispose(); }
  };
  const expected = Object.keys(rules.registry);
  assert.equal(expected.length, 35);
  assert.equal(rules.resolve("hill"), "kingofthehill");
  assert.equal(rules.resolve("toString"), null);
  assert.equal(rules.resolve("bughouse"), null);
  assert.equal(rules.registry.duck.online, false);
  assert.equal(rules.unavailable.bughouse.bot, false);
  assert.equal(Object.keys(rules.ONLINE_VARIANT_REGISTRY).length, 12);
  for (const id of ["hoppelpoppel", "torpedo", "berolina", "nocastling"]) {
    const { width, height, symbols, kings } = rules.ONLINE_VARIANT_REGISTRY[id];
    assert.deepEqual({width,height,symbols,kings}, {width:8,height:8,symbols:"PNBRQK",kings:"both"});
  }
  for (const id of ["antichess", "placement", "fivecheck", "grand", "duck", "shako"]) {
    assert.equal(rules.ONLINE_VARIANT_REGISTRY[id], undefined);
  }
  assert.equal(new Set(Array.from({ length: 960 }, (_, i) => rules.chess960Fen(i))).size, 960);
  assert.equal(rules.chess960Fen(518).split("/").at(-1).split(" ")[0], "RNBQKBNR");
  assert.throws(() => rules.create(engine, "chess960", { index: -1 }), /Invalid Chess960/);
  assert.throws(() => rules.create(engine, "shako", { fen: "8/8/8/8/8/8/8/8 w - - 0 1" }), /Invalid variant position/);
  assert.equal(rules.moveInfo("a1a11", "shako"), null);
  assert.equal(rules.moveInfo("P@d4", "standard"), null);
  assert.equal(rules.moveInfo("a2a3,a3a2", "standard"), null);

  for (const id of expected) withGame(id, undefined, board => {
    const initial = board.fen();
    let seed = 1801, count = 0;
    for (; count < 180 && !board.status().over; count++) {
      const current = rules.parseFen(board.fen());
      assert.equal(current.rows.length, board.info.height, id);
      assert.ok(current.rows.every(row => row.length === board.info.width), id);
      const legal = board.legalMoves();
      assert.ok(legal.length > 0, id);
      assert.ok(legal.every(move => rules.moveInfo(move, id)), id);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const move = legal[seed % legal.length];
      assert.equal(typeof board.san(move), "string", id);
      assert.ok(board.play(move), id + " " + move);
    }
    assert.ok(count >= 8, id);
    if (board.status().over) assert.equal(board.legalMoves().length, 0, id);
    while (count--) assert.equal(board.undo(), true);
    assert.equal(board.undo(), false);
    assert.equal(board.fen(), initial, id);
  });

  // Orthogonal online variants: exact rules and wire coordinates.
  withGame("hoppelpoppel", "k7/8/5p2/8/3N4/5p2/3B4/K7 w - - 0 1", b => {
    assert.ok(b.legalMoves().includes("d4f6")); // knight's diagonal capture
    assert.ok(!b.legalMoves().includes("d4f3")); // no knight-jump capture
    assert.ok(b.legalMoves().includes("d2f3")); // bishop's knight-jump capture
    assert.ok(b.legalMoves().includes("d4f5")); // the knight still moves normally into an empty square
  });
  withGame("torpedo", "7k/8/8/3p4/8/4P3/8/K7 w - - 0 1", b => {
    assert.ok(b.play("e3e5")); // double-step from rank 3
    assert.equal(b.fen().split(" ")[3], "e4");
    assert.ok(b.play("d5e4")); // rank-4 en passant; standard validator would reject
    assert.equal(rules.parseFen(b.fen()).rows[3][4], null);
  });
  withGame("berolina", "7k/8/8/8/4p3/4P3/8/K7 w - - 0 1", b => {
    assert.ok(b.legalMoves().includes("e3d4")); // diagonal quiet
    assert.ok(b.legalMoves().includes("e3f4"));
    assert.ok(b.play("e3e4")); // straight capture
  });
  withGame("berolina", "7k/8/8/8/8/4P3/8/K7 w - - 0 1", b => {
    assert.ok(!b.legalMoves().includes("e3e4")); // but no straight quiet
  });
  withGame("nocastling", "4k3/8/8/8/8/8/8/R3K2R w - - 0 1", b => {
    assert.ok(!b.legalMoves().includes("e1g1"));
    assert.ok(!b.legalMoves().includes("e1c1"));
  });

  // Independent expected-move fixtures, not a comparison of the UI to itself.
  withGame("shako", "9k/10/10/10/10/p9/10/P9/10/C8K w - - 0 1", b => {
    assert.ok(b.legalMoves().includes("a1a5"));   // capture with one screen
    assert.ok(!b.legalMoves().includes("a1a4")); // cannot jump in a quiet move
    assert.ok(b.legalMoves().includes("a1a2"));
    assert.equal(b.play("a1a4"), false);
    assert.ok(b.play("a1a5"));
    assert.equal(rules.parseFen(b.fen()).rows[5][0], "C");
  });
  withGame("shako", "9k/7K2/8Q1/10/10/10/10/10/10/10 b - - 0 1", b => {
    assert.deepEqual(b.status(), { over: true, result: "1/2-1/2", check: false });
    assert.equal(b.play("j10i10"), false);
  });
  withGame("shako", "8Qk/7K2/10/10/10/10/10/10/10/10 b - - 0 1", b => {
    assert.deepEqual(b.status(), { over: true, result: "1-0", check: true });
  });

  const ouk = "7k/8/8/8/8/8/8/R2MK3 w ";
  withGame("cambodian", ouk + "DE - 0 1", b => {
    assert.ok(b.legalMoves().includes("e1c2")); // king's opening knight-leap
    assert.ok(b.legalMoves().includes("d1d3")); // Met's opening leap
    assert.ok(b.play("d1d3"));
    assert.ok(b.play("h8h7"));
    assert.ok(b.play("d3c2"));
    assert.ok(b.play("h7h8"));
    assert.ok(!b.legalMoves().includes("c2c4")); // only from the unmoved start
  });
  withGame("cambodian", ouk + "- - 0 1", b => {
    assert.ok(!b.legalMoves().includes("e1c2"));
    assert.ok(!b.legalMoves().includes("d1d3"));
  });
  withGame("cambodian", "7k/8/8/8/8/8/8/3MK3 w - - 0 1", b => {
    assert.equal(b.status().result, "1/2-1/2");
  });

  withGame("chaturanga", undefined, b => {
    assert.ok(b.legalMoves().includes("c1a3")); // the alfil leaps over b2
    assert.ok(!b.legalMoves().includes("e2e4")); // no double step
  });
  const stalemate = "7k/5KR1/8/8/8/8/8/8 b - - 0 1";
  withGame("chaturanga", stalemate, b => assert.deepEqual(b.status(), { over: true, result: "1-0", check: false }));
  withGame("standard", stalemate, b => assert.equal(b.status().result, "1/2-1/2"));

  withGame("euroshogi", "7k/8/8/8/2P5/8/8/K7[Pp] w - - 0 1", b => {
    assert.deepEqual(rules.parseFen(b.fen()).pockets, { white: { P: 1 }, black: { P: 1 } });
    assert.ok(!b.legalMoves().includes("P@c5")); // existing unpromoted pawn on c-file
    assert.ok(!b.legalMoves().includes("P@e8"));
    assert.ok(b.play("P@d5"));
    assert.deepEqual(rules.parseFen(b.fen()).pockets, { white: {}, black: { P: 1 } });
  });
  withGame("euroshogi", "7k/8/4P3/8/8/8/8/K7[] w - - 0 1", b => {
    assert.ok(!b.legalMoves().includes("e6e7"));
    assert.ok(b.play("e6e7+"));
    assert.equal(rules.parseFen(b.fen()).rows[1][4], "+P");
    assert.equal(b.turn(), "b");
  });
  withGame("duck", undefined, b => {
    assert.ok(!b.play("e2e4"));
    assert.ok(b.play("e2e4,e4e3"));
    assert.equal(rules.parseFen(b.fen()).rows[5][4], "*");
  });

  // Different boards must not share variant state despite sharing the WASM runtime.
  withGame("shako", undefined, large => withGame("chaturanga", undefined, small => {
    assert.ok(large.play("a3a5"));
    assert.ok(small.play("e2e3"));
    assert.ok(large.play("j8j6"));
    assert.ok(small.play("e7e6"));
    assert.equal(rules.parseFen(large.fen()).rows.length, 10);
    assert.equal(rules.parseFen(small.fen()).rows.length, 8);
  }));
  console.log("35 engine variants tested; Shako/Ouk/Chaturanga/Euro-Shogi rules fixtures passed.");
}

engine.onRuntimeInitialized = () => {
  try { run(); }
  catch (error) { console.error(error.stack); process.exitCode = 1; }
};
