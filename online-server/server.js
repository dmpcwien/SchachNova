import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { serveBrowserAsset } from './browser-static.js';
import { makeTandem } from './tandem.js';
import { pathToFileURL } from 'node:url';
import * as rules from './rules.js';
import format from '../app/src/main/assets/online-board-format.js';
import { roomCatalog } from './variant-catalog.js';
import duck from '../app/src/main/assets/online-duck-format.js';
const { createGame, supportsVariant, validUci } = rules;
const catalog = roomCatalog(rules.ONLINE_VARIANTS, rules.ONLINE_VARIANT_REGISTRY);
const listedVariants = new Set(catalog.variants.map(item => item.id));
import { WebSocket, WebSocketServer } from 'ws';

const SIDES = ['white', 'black'];
const other = side => side === 'white' ? 'black' : 'white';
const roomCode = /^[0-9A-F]{10}$/;
const reconnectToken = /^[0-9a-f]{64}$/;
const secretEquals = (a, b) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const maxPlies = 2000;

export function makeServer({
  roomTtlMs = 86_400_000,
  maxRooms = 500,
  maxConnections = 1_100,
  heartbeatMs = 25_000,
  now = Date.now,
  tandemOptions = {},
} = {}) {
  const rooms = new Map();
  const server = createServer({
    requestTimeout: 10_000,
    headersTimeout: 8_000,
  }, (req, res) => {
    if (serveBrowserAsset(req, res)) return;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    if (req.method === 'GET' && req.url === '/healthz') {
      res.writeHead(200).end('{"ok":true}');
    } else {
      res.writeHead(404).end('{"error":"Not found"}');
    }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  const tandemNow = now === Date.now ? () => Math.floor(performance.timeOrigin + performance.now()) : now;
  const tandem = makeTandem({ now: tandemNow, roomTtlMs, heartbeatMs,
    maxRooms: Math.min(maxRooms, 100), maxConnections: Math.min(maxConnections, 420), ...tandemOptions });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.method === 'GET' && req.url === '/tandem') return tandem.upgrade(req, socket, head);
    if (req.method !== 'GET' || req.url !== '/game' || wss.clients.size >= maxConnections) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });

  function send(ws, data) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 131_072) {
      ws.terminate();
      return;
    }
    ws.send(JSON.stringify(data), err => { if (err) ws.terminate(); });
  }

  const reject = (ws, code, reason) => send(ws, { type: 'rejected', reason, code });

  function sendState(room, side) {
    const ws = room.seats[side]?.ws;
    if (!ws) return;
    const turn = room.game.turn();
    const active = room.status === 'playing' && turn === side;
    send(ws, {
      type: 'state', room: room.id, variant: room.variant, revision: room.revision,
      moves: room.moves, status: room.status, turn, winner: room.winner, reason: room.reason,
      online: Object.fromEntries(SIDES.map(name => [name, room.seats[name]?.ws?.readyState === WebSocket.OPEN])),
      fen: room.game.fen(),
      ...room.game.meta(),
      legalMoves: active ? room.game.moves() : [],
      ...(room.variant === 'duck' ? { duckTargets:active ? room.game.options() : {} } : {}),
    });
  }

  function broadcast(room) {
    for (const side of SIDES) sendState(room, side);
  }

  function announce(room, side, type) {
    send(room.seats[other(side)]?.ws, { type, room: room.id, role: side });
  }

  function detach(ws) {
    const room = ws.room;
    const side = ws.side;
    ws.room = null;
    ws.side = null;
    if (!room || room.seats[side]?.ws !== ws) return;
    room.seats[side].ws = null;
    announce(room, side, 'opponent_left');
    broadcast(room);
  }

  function expireRooms() {
    const at = now();
    for (const [id, room] of rooms) {
      if (at - room.touched < roomTtlMs) continue;
      rooms.delete(id);
      room.game.dispose();
      for (const side of SIDES) {
        const ws = room.seats[side]?.ws;
        if (!ws) continue;
        ws.room = null;
        ws.side = null;
        room.seats[side].ws = null;
        reject(ws, 'expired', 'Der Einladungsraum ist abgelaufen.');
        ws.close(1000, 'Room expired');
      }
    }
  }

  function attach(ws, room, side) {
    const seat = room.seats[side] ?? (room.seats[side] = {
      token: randomBytes(32).toString('hex'), ws: null,
    });
    const replaced = seat.ws;
    const wasOnline = replaced?.readyState === WebSocket.OPEN;
    if (replaced && replaced !== ws) {
      replaced.room = null;
      replaced.side = null;
    }
    seat.ws = ws;
    ws.room = room;
    ws.side = side;
    if (room.status === 'waiting' && SIDES.every(name => room.seats[name])) room.status = 'playing';
    room.touched = now();
    send(ws, {
      type: 'joined', room: room.id, role: side, variant: room.variant, revision: room.revision,
      token: seat.token,
    });
    if (replaced && replaced !== ws) replaced.close(1008, 'Seat resumed elsewhere');
    if (!wasOnline) announce(room, side, 'opponent_joined');
    broadcast(room);
  }

  function pregame(ws, msg) {
    if (ws.room) return reject(ws, 'already_joined', 'Du bist bereits in einem Spielraum.');
    expireRooms();
    function canUse(variant) {
      if (variant === 'duck') return msg.duckFormat === duck.capability;
      if (format.placementId(variant)) return msg.placementFormat === format.placementCapability;
      if (format.extinctionId(variant)) return msg.extinctionFormat === format.extinctionCapability;
      if (format.extendedHandId(variant)) {
        return msg.boardFormat === format.capability && msg.extendedHandFormat === format.extendedHandCapability;
      }
      if (format.extendedId(variant)) return msg.extendedBoardFormat === format.extendedCapability;
      return !format.rectangularId(variant) || msg.boardFormat === format.capability;
    }
    function requireUpdate() {
      return reject(ws, 'client_update_required', 'Diese Variante braucht die neue SchachNova-App oder den PC-Browser.');
    }
    if (msg.type === 'create') {
      const variant = msg.variant === undefined ? 'standard' : msg.variant;
      if (!supportsVariant(variant) || !listedVariants.has(variant)) {
        return reject(ws, 'variant_unsupported', 'Diese Variante ist online nicht verfügbar.');
      }
      if (!canUse(variant)) return requireUpdate();
      if (!['white', 'black', 'random'].includes(msg.color)) {
        return reject(ws, 'bad_color', 'Ungültige Farbwahl.');
      }
      if (rooms.size >= maxRooms) return reject(ws, 'capacity', 'Alle Spielräume sind belegt.');
      let id;
      do { id = randomBytes(5).toString('hex').toUpperCase(); } while (rooms.has(id));
      const host = msg.color === 'random' ? SIDES[randomInt(2)] : msg.color;
      const room = {
        id, host, variant, touched: now(), game: createGame(variant), moves: [], seats: {}, status: 'waiting',
        revision: 0, winner: null, reason: null,
      };
      rooms.set(id, room);
      return attach(ws, room, host);
    }

    const room = typeof msg.room === 'string' && roomCode.test(msg.room) ? rooms.get(msg.room) : null;
    if (msg.type === 'resume') {
      const token = msg.token;
      const side = room && typeof token === 'string' && reconnectToken.test(token)
        && SIDES.find(name => room.seats[name] && secretEquals(room.seats[name].token, token));
      if (!side) return reject(ws, 'resume_failed', 'Der Spielerplatz konnte nicht wiederhergestellt werden.');
      if (!canUse(room.variant)) return requireUpdate();
      return attach(ws, room, side);
    }
    if (!room || room.status === 'cancelled') return reject(ws, 'not_found', 'Kein Spielraum mit diesem Einladungs-Code gefunden.');
    if (msg.variant !== undefined && msg.variant !== room.variant) {
      return reject(ws, 'variant_mismatch', 'Der Einladungscode gehört zu einer anderen Schachvariante.');
    }
    if (!canUse(room.variant)) return requireUpdate();
    const side = SIDES.find(name => !room.seats[name]);
    if (!side) return reject(ws, 'room_full', 'Beide Spielerplätze sind bereits vergeben.');
    return attach(ws, room, side);
  }

  function updateOutcome(room) {
    const outcome = room.game.outcome();
    if (outcome) Object.assign(room, outcome);
    else if (room.moves.length >= maxPlies) {
      room.status = 'draw';
      room.reason = 'move_limit';
    }
  }

  function handle(ws, msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return reject(ws, 'bad_message', 'Ungültige Nachricht.');
    }
    if (['create', 'join', 'resume'].includes(msg.type)) return pregame(ws, msg);
    if (!['move', 'resign', 'leave', 'cancel'].includes(msg.type)) return reject(ws, 'bad_message', 'Unbekannte Aktion.');
    const { room, side } = ws;
    if (!room || room.id !== msg.room || room.seats[side]?.ws !== ws) {
      return reject(ws, 'not_seated', 'Du sitzt nicht in diesem Spielraum.');
    }
    if (msg.type === 'leave') return detach(ws);
    if (!Number.isSafeInteger(msg.revision) || msg.revision !== room.revision) {
      reject(ws, 'stale_revision', 'Dieser Spielstand ist nicht mehr aktuell.');
      return sendState(room, side);
    }
    if (msg.type === 'cancel') {
      if (room.status !== 'waiting' || room.host !== side) {
        return reject(ws, 'cannot_cancel', 'Nur der Gastgeber kann eine offene Einladung verwerfen.');
      }
      room.status = 'cancelled';
      room.reason = 'host_cancelled';
    } else if (room.status !== 'playing') {
      return reject(ws, 'not_playing', 'Die Partie läuft nicht.');
    } else if (msg.type === 'resign') {
      room.status = 'resigned';
      room.winner = other(side);
      room.reason = 'resignation';
    } else {
      if (room.game.turn() !== side) {
        return reject(ws, 'out_of_turn', 'Dein Gegenüber ist am Zug.');
      }
      if (!validUci(msg.uci, room.variant)) {
        return reject(ws, 'illegal_move', 'Der Zug ist ungültig.');
      }
      if (!room.game.play(msg.uci)) return reject(ws, 'illegal_move', 'Dieser Zug ist nicht erlaubt.');
      room.moves.push(msg.uci);
      updateOutcome(room);
    }
    room.revision++;
    room.touched = now();
    broadcast(room);
  }

  wss.on('connection', ws => {
    ws.alive = true;
    send(ws, catalog);
    ws.room = null;
    ws.side = null;
    let rateAt = now();
    let messages = 0;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => detach(ws));
    ws.on('message', (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const at = now();
      if (at - rateAt >= 1000) { rateAt = at; messages = 0; }
      if (++messages > 20 || binary) {
        ws.close(1008, 'Unsupported or too many messages');
        return;
      }
      let msg;
      try { msg = JSON.parse(raw.toString('utf8')); }
      catch { reject(ws, 'bad_message', 'Ungültige Nachricht.'); return; }
      if (ws.room && at - ws.room.touched >= roomTtlMs) {
        expireRooms();
        return;
      }
      handle(ws, msg);
    });
  });

  const heartbeat = setInterval(() => {
    expireRooms();
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping(undefined, false, err => { if (err) ws.terminate(); });
      }
    }
  }, heartbeatMs).unref();

  function close() {
    tandem.close();
    clearInterval(heartbeat);
    for (const ws of wss.clients) {
      ws.room = null;
      ws.side = null;
      ws.terminate();
    }
    for (const room of rooms.values()) room.game.dispose();
    rooms.clear();
    return new Promise((resolve, rejectClose) => {
      wss.close();
      server.close(err => { if (err) rejectClose(err); else resolve(); });
    });
  }

  return { server, close };
}

function integerEnv(key, fallback, min, max) {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = integerEnv('PORT', 8080, 1, 65535);
  const maxRooms = integerEnv('CHESS_MAX_ROOMS', 500, 1, 1000);
  const { server, close } = makeServer({
    maxRooms,
    maxConnections: Math.max(100, maxRooms * 2 + 100),
    roomTtlMs: integerEnv('CHESS_ROOM_TTL_MS', 86_400_000, 30_000, 604_800_000),
  });
  server.listen(port, '0.0.0.0', () => console.log(`SchachNova server listening on port ${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { close().catch(() => { process.exitCode = 1; }); });
  }
}
