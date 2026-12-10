"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const assets = path.join(__dirname, "../app/src/main/assets");
const { variants, parseFen, moveInfo, replay } = require(path.join(assets, "advanced-variants.js"));
const binding = path.join(assets, "advanced-variants-engine/ffish.js");

// Upstream's non-module Node build predates Node's global fetch. Use local bytes.
global.fetch = undefined;
const ffish = require(binding);
ffish.onRuntimeInitialized = () => {
  (new ffish.Board("chess")).delete();
  const available = ffish.variants().split(" ");
  function test(id, fen, fn) {
    const b = fen ? new ffish.Board(id, fen) : new ffish.Board(id);
    try { return fn(b); } finally { b.delete(); }
  }
  function push(board, move) {
    assert.ok(board.legalMoves().split(" ").includes(move), "legal: " + move);
    assert.ok(board.push(move));
  }
  assert.equal(Object.keys(variants).length, 21);
  for (const [id, { shape: [width, height] }] of Object.entries(variants)) {
    assert.ok(available.includes(id));
    test(id, null, board => {
      const firstFen = board.fen(true);
      const played = [];
      let rand = 0x7f492;
      for (let ply = 0; ply < 180 && !board.isGameOver(); ply++) {
        const { rows } = parseFen(board.fen(true));
        assert.equal(rows.length, height, id);
        assert.ok(rows.every(row => row.length === width), id);
        const legal = board.legalMoves().split(/\s+/).filter(Boolean);
        assert.ok(legal.length > 0, id);
        for (const raw of legal) {
          const { from, to } = moveInfo(raw);
          for (const key of [from, to, moveInfo(raw).duck].filter(Boolean)) {
            if (key.endsWith("@")) continue;
            const rank = Number(key.slice(1));
            const file = key.charCodeAt(0) - 97;
            assert.ok(rank >= 1 && rank <= height && file >= 0 && file < width, id + ": " + raw);
          }
        }
        rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
        const chosen = legal[rand % legal.length];
        assert.ok(board.push(chosen));
        played.push(chosen);
      }
      assert.ok(played.length >= 16, id);
      test(id, null, reloaded => {
        replay(reloaded, played);
        assert.equal(reloaded.fen(true), board.fen(true), id + " reload");
        assert.equal(reloaded.result(), board.result(), id + " outcome");
      });
      for (let i = 0; i < played.length; i++) board.pop();
      assert.equal(firstFen, board.fen(true), id + " undo");
    });
  }
  test("seirawan", null, b => {
    push(b, "g1f3h");
    assert.equal(parseFen(b.fen(true)).rows[7][6], "H");
    assert.equal(parseFen(b.fen(true)).pocket, "Eeh");
  });
  test("placement", null, b => {
    push(b, "K@e1");
    assert.equal(parseFen(b.fen(true)).rows[7][4], "K");
    assert.match(b.legalMoves(), /K@e8/);
  });
  test("janggi", null, b => {
    push(b, "e2e2");
    assert.equal(parseFen(b.fen(true)).turn, "b");
  });
  test("duck", null, b => {
    assert.equal(b.legalMoves().split(" ").includes("e2e4"), false);
    push(b, "e2e4,e4e3");
    assert.equal(parseFen(b.fen(true)).rows[5][4], "*");
    assert.equal(parseFen(b.fen(true)).turn, "b");
    assert.ok(b.legalMoves().split(" ").every(m => moveInfo(m).duck !== "e3"));
  });
  test("xiangqi", null, b => {
    assert.doesNotMatch(b.legalMoves(), /e1e9/);
    assert.match(b.legalMoves(), /a1a2/);
  });
  test("crazyhouse", null, b => {
    replay(b, ["e2e4", "d7d5", "e4d5", "d8d5"]);
    assert.equal(parseFen(b.fen(true)).pocket, "Pp");
    assert.doesNotMatch(b.legalMoves(), /P@[a-h][18](?:\s|$)/);
    assert.throws(() => replay(b, ["P@h8"]), /Ungültiger Zug/);
    push(b, "P@e2");
    assert.equal(parseFen(b.fen(true)).pocket, "p");
  });
  test("losalamos", "r4k/1P4/6/6/6/4K1 w - - 0 1", b => {
    assert.match(b.legalMoves(), /b5b6q/);
    assert.doesNotMatch(b.legalMoves(), /b5b6b/);
    push(b, "b5b6n");
    assert.equal(parseFen(b.fen(true)).rows[0][1], "N~");
  });
  test("shogi", "8k/9/4P4/9/9/9/9/9/K8[] w - - 0 1", b => {
    assert.match(b.legalMoves(), /e7e8\+/);
    push(b, "e7e8+");
    assert.equal(parseFen(b.fen(true)).rows[1][4], "+P");
  });
  test("crazyhouse", null, b => {
    replay(b, ["f2f3", "e7e5", "g2g4", "d8h4"]);
    assert.equal(b.isGameOver(), true);
    assert.equal(b.result(), "0-1");
    assert.throws(() => replay(b, ["a2a3"]), /Ungültiger Zug/);
  });
  console.log(Object.keys(variants).length+" Varianten: Engine-Start, native Brettform, legale Züge, Reload und Undo; Spezialzüge, Spielende-API und unabhängiger Duck-Regel-Lauf geprüft.");
};
