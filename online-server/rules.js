import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { compileFunction } from 'node:vm';
import { Chess } from 'chess.js';
import format from '../app/src/main/assets/online-board-format.js';
import duck from '../app/src/main/assets/online-duck-format.js';
import bughouse from '../app/src/main/assets/bughouse-rules.js';

const LEGACY_FAIRY = Object.freeze({
  chess960: 'chess',
  threecheck: '3check',
  kingofthehill: 'kingofthehill',
  atomic: 'atomic',
  crazyhouse: 'crazyhouse',
  horde: 'horde',
  racingkings: 'racingkings',
});

const localRequire = createRequire(import.meta.url);
const sharedPath = '../app/src/main/assets/fairy-rules.js';
const shared = (() => {
  let file;
  try { file = localRequire.resolve(sharedPath); }
  catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
  return localRequire(file);
})();

export const ONLINE_VARIANT_REGISTRY = shared?.ONLINE_VARIANT_REGISTRY ?? {};
const FAIRY = Object.freeze({
  ...LEGACY_FAIRY,
  ...Object.fromEntries(Object.entries(ONLINE_VARIANT_REGISTRY)
    .filter(([id, cfg]) => id !== 'standard' && cfg.online === true && format.supportsShape({ ...cfg, id }) && cfg.notation === 'uci')
    .map(([id, cfg]) => [id, cfg.engine])),
});
export const ONLINE_VARIANTS = Object.freeze(['standard', ...Object.keys(FAIRY), 'duck']);
const choices = new Set(ONLINE_VARIANTS);
export const supportsVariant = value => choices.has(value);
export const validUci = (value, id) => id === 'duck' ? Boolean(duck.parseTurn(value)) : supportsVariant(id) && format.validMove(value, {
  ...format.geometry(id), id, kings: id === 'antichess' || id === 'extinction' ? 'nonroyal' : 'both', reserves: Boolean(format.handPieces(id)),
});
export const colorName = value => value === 'w' || value === true ? 'white' : 'black';

const files = 'abcdefgh';
const knightPairs = [];
for (let i = 0; i < 5; i++) {
  for (let j = i + 1; j < 5; j++) knightPairs.push([i, j]);
}

// Enumerate all legal Chess960 positions with Scharnagl numbering. The
// initial castling-right letters refer to the rook files in Shredder-FEN.
export function chess960Fen(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 960) throw Error('Invalid Chess960 position');
  const rank = Array(8).fill(null);
  const remaining = () => rank.flatMap((piece, i) => piece === null ? [i] : []);
  rank[2 * (index % 4) + 1] = 'B';
  index = Math.floor(index / 4);
  rank[2 * (index % 4)] = 'B';
  index = Math.floor(index / 4);
  rank[remaining()[index % 6]] = 'Q';
  index = Math.floor(index / 6);
  const open = remaining();
  for (const i of knightPairs[index]) rank[open[i]] = 'N';
  const [left, king, right] = remaining();
  rank[left] = rank[right] = 'R';
  rank[king] = 'K';
  const white = rank.join('');
  const rights = files[right] + files[left];
  return `${white.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${white} w ${rights.toUpperCase()}${rights} - 0 1`;
}

function loadFairy() {
  const localRequire = createRequire(import.meta.url);
  const file = localRequire.resolve('ffish/ffish.js');
  const folder = dirname(file);
  const libraryRequire = createRequire(file);
  // ffish@0.7.10's legacy CommonJS wrapper otherwise fetches a local
  // pathname on modern Node and installs global process error handlers.
  // Provide the official WASM bytes and scope its process hooks/exit;
  // no global fetch/uncaughtException changes and no patched dependency.
  const engineProcess = Object.create(process, {
    on: { value: () => engineProcess },
    exit: { value: code => { throw Error('Fairy-Stockfish exited: ' + code); } },
  });
  const initialise = compileFunction(readFileSync(file, 'utf8'),
    ['Module', 'module', 'exports', 'require', '__dirname', '__filename', 'process'],
    { filename: file });
  return new Promise((resolve, reject) => {
    const module = { exports: {} };
    const options = {
      wasmBinary: readFileSync(join(folder, 'ffish.wasm')),
      onRuntimeInitialized() {
        try {
          for (const [mode, engineVariant] of Object.entries(FAIRY)) {
            const fen = mode === 'chess960' ? chess960Fen(0) : this.startingFen(engineVariant);
            if (!fen) throw Error('Missing local rules: ' + mode);
            const board = new this.Board(engineVariant, fen, mode === 'chess960');
            try {
              if (!board.numberLegalMoves()) throw Error('No starting moves: ' + mode);
            } finally { board.delete(); }
          }
          resolve(this);
        } catch (error) { reject(error); }
      },
      onAbort: status => reject(Error('Fairy-Stockfish aborted: ' + status)),
    };
    initialise(options, module, module.exports, libraryRequire, folder, file, engineProcess);
  });
}

const fairy = await loadFairy();
export const createTandemMatch = positions => new bughouse.Match(fairy, { ...positions, strictHypotheticalDrops: true });
const win = (status, winner, reason) => ({ status, winner, reason });
const draw = reason => ({ status: 'draw', winner: null, reason });
const toUci = move => move.from + move.to + (move.promotion ?? '');
const placementOf = fen => fen.split(' ', 1)[0].split('[', 1)[0];

function reserveFromFen(fen, id) {
  // After WASM validation, still check that the hand fits this wire format.
  const allowed = format.handPieces(id);
  const letters = /\[([A-Za-z]*)\]/.exec(fen)?.[1];
  if (letters === undefined || [...letters].some(c => !allowed.includes(c.toUpperCase()))) {
    throw Error('Unexpected online variant reserves');
  }
  const result = { white: {}, black: {} };
  for (const char of letters) {
    const type = char.toUpperCase();
    const pocket = result[char === type ? 'white' : 'black'];
    pocket[type] = (pocket[type] ?? 0) + 1;
  }
  return result;
}

function checkCountsFromFen(fen, goal) {
  const value = /\s([0-5])\+([0-5])\s/.exec(fen);
  if (!value || Number(value[1]) > goal || Number(value[2]) > goal) throw Error('Invalid remaining-check count in engine FEN');
  return { white: Number(value[1]), black: Number(value[2]) };
}

class StandardGame {
  constructor(fen) {
    this.board = new Chess(fen);
  }
  turn() { return colorName(this.board.turn()); }
  fen() { return this.board.fen(); }
  meta() { return {}; }
  moves() { return this.board.moves({ verbose: true }).map(toUci); }
  play(uci) {
    const move = this.board.moves({ verbose: true }).find(next => toUci(next) === uci);
    if (!move) return false;
    this.board.move({ from: move.from, to: move.to, promotion: move.promotion });
    return true;
  }
  outcome() {
    const board = this.board;
    if (board.isCheckmate()) return win('checkmate', this.turn() === 'white' ? 'black' : 'white', 'checkmate');
    if (board.isStalemate()) return draw('stalemate');
    if (board.isInsufficientMaterial()) return draw('insufficient_material');
    if (board.isThreefoldRepetition()) return draw('threefold_repetition');
    if (board.isDrawByFiftyMoves()) return draw('fifty_move_rule');
    return null;
  }
  dispose() {}
}

class VariantGame {
  constructor(variant, { fen, index } = {}) {
    this.variant = variant;
    const mode = FAIRY[variant];
    this.board = new fairy.Board(mode,
      fen ?? (variant === 'chess960' ? chess960Fen(index ?? randomInt(960)) : fairy.startingFen(mode)),
      variant === 'chess960');
    try { this.recompute(); }
    catch (error) { this.board.delete(); throw error; }
  }
  recompute() {
    this.currentFen = this.board.fen(true);
    this.currentTurn = colorName(this.board.turn());
    this.legal = this.board.legalMoves().split(' ').filter(Boolean);
    if (!this.legal.every(move => validUci(move, this.variant))) throw Error('Unexpected online variant move');
    this.legalSet = new Set(this.legal);
  }
  turn() { return this.currentTurn; }
  fen() { return this.currentFen; }
  meta() {
    if (format.handPieces(this.variant)) return { pockets: reserveFromFen(this.currentFen, this.variant) };
    if (this.variant === 'threecheck' || this.variant === 'fivecheck') {
      return { checksRemaining: checkCountsFromFen(this.currentFen, this.variant === 'fivecheck' ? 5 : 3) };
    }
    return {};
  }
  moves() { return this.legal; }
  play(uci) {
    if (!this.legalSet.has(uci) || !this.board.push(uci)) return false;
    this.recompute();
    return true;
  }
  outcome() {
    const board = this.board;
    // Match chess.js's automatic threefold/50-move policy where the
    // specific Fairy rules permit claims (e.g. Crazyhouse has no 50-move draw).
    if (!board.isGameOver(true)) return null;
    if (this.variant === 'extinction') {
      const ending = shared.extinctionEnding(this.currentFen);
      if (ending) return win('variant_win', colorName(ending.winner), 'kind_extinguished');
    }
    const result = board.result(true);
    const layout = placementOf(this.currentFen);
    const finishRank = layout.split('/')[0];
    if (result === '1/2-1/2') {
      if (this.variant === 'racingkings' && finishRank.includes('K') && finishRank.includes('k')) {
        return draw('both_finished');
      }
      if (!this.legal.length && !board.isCheck()) return draw('stalemate');
      if (board.isInsufficientMaterial()) return draw('insufficient_material');
      return draw('variant_draw');
    }
    const winner = result === '1-0' ? 'white' : result === '0-1' ? 'black' : null;
    if (!winner) throw Error('Unexpected online variant result: ' + result);
    const king = winner === 'white' ? 'K' : 'k';
    const opponentKing = winner === 'white' ? 'k' : 'K';
    let reason = null;
    if (this.variant === 'threecheck' && this.meta().checksRemaining[winner] === 0) reason = 'third_check';
    if (this.variant === 'fivecheck' && this.meta().checksRemaining[winner] === 0) reason = 'fifth_check';
    if (this.variant === 'antichess') {
      reason = (winner === 'white' ? /[PNBRQK]/ : /[pnbrqk]/).test(layout) ? 'no_legal_moves' : 'no_pieces';
    }
    if (this.variant === 'kingofthehill') {
      const ranks = layout.split('/');
      for (const i of [3, 4]) {
        const rank = ranks[i].replace(/[1-8]/g, c => '.'.repeat(Number(c)));
        if ([3, 4].includes(rank.indexOf(king))) reason = 'hill_reached';
      }
    }
    if (this.variant === 'atomic' && !layout.includes(opponentKing)) reason = 'king_exploded';
    if (this.variant === 'horde' && !/[PNBRQ]/.test(layout)) reason = 'horde_eliminated';
    if (this.variant === 'racingkings' && finishRank.includes(king)) reason = 'finish_reached';
    if (reason) return win('variant_win', winner, reason);
    if (!this.legal.length && board.isCheck()) return win('checkmate', winner, 'checkmate');
    return win('variant_win', winner, 'variant_objective');
  }
  dispose() { this.board.delete(); }
}

class DuckGame {
  constructor({ state } = {}) {
    this.state = state ?? duck.initial();
    this.cache = null;
  }
  turn() { return colorName(this.state.turn === 1); }
  fen() { return duck.fen(this.state); }
  meta() { return { duckSquare:duck.duckSquare(this.state) }; }
  options() { return this.cache ?? (this.cache = duck.options(this.state)); }
  moves() { return Object.keys(this.options()); }
  play(uci) {
    const next = duck.play(this.state, uci);
    if (!next) return false;
    this.state = next;
    this.cache = null;
    return true;
  }
  outcome() {
    const result = this.state.result;
    return result ? win('variant_win', colorName(result.winner === 1),
      result.reason === 'king' ? 'duck_king_capture' : 'duck_fowling') : null;
  }
  dispose() {}
}

// Only server-chosen starting positions are exposed to clients. The options
// let the rule tests verify later positions without replaying long fixtures.
export function createGame(variant, options = {}) {
  if (!supportsVariant(variant)) throw Error('Unsupported variant');
  return variant === 'duck' ? new DuckGame(options) : variant === 'standard' ? new StandardGame(options.fen) : new VariantGame(variant, options);
}
