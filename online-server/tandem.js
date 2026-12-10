import { randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { createTandemMatch } from './rules.js';

export const TANDEM_FORMAT = 'tandem-v1';
const seats = ['Aw', 'Ab', 'Bw', 'Bb'];
const boards = ['A', 'B'];
const minutes = [3, 5, 10];
const codePattern = /^[0-9A-F]{10}$/;
const tokenPattern = /^[0-9a-f]{64}$/;
const teamOf = seat => ['Aw', 'Bb'].includes(seat) ? 1 : 2;
const otherTeam = seat => 3 - teamOf(seat);
const isOpen = ws => ws?.readyState === WebSocket.OPEN;
const sameToken = (a, b) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const maxPlies = 2000;

export function makeTandem({
  now, roomTtlMs, heartbeatMs, maxRooms, maxConnections,
  tickMs = 250, makeMatch = createTandemMatch,
}) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  // This pool is separate from traditional two-player rooms.
  function upgrade(req, socket, head) {
    if (wss.clients.size >= maxConnections) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  }

  function send(ws, data) {
    if (!isOpen(ws)) return;
    if (ws.bufferedAmount > 131_072) return ws.terminate();
    ws.send(JSON.stringify(data), err => { if (err) ws.terminate(); });
  }

  const reject = (ws, code, reason) => send(ws, { type: 'rejected', code, reason });

  function clockSnapshot(room, at) {
    const clocks = { ...room.clocks };
    if (room.status === 'playing') {
      for (const board of boards) {
        const seat = board + room.state.boards[board].turn;
        clocks[seat] = Math.max(0, clocks[seat] - Math.max(0, at - room.running[board]));
      }
    }
    return clocks;
  }

  function sendState(room, seat, at = now()) {
    const ws = room.seats[seat]?.ws;
    if (!isOpen(ws)) return;
    const visible = Object.fromEntries(boards.map(board => {
      const current = room.state.boards[board];
      const active = room.status === 'playing' && seat === board + current.turn;
      return [board, { ...current, revision: room.boardRevisions[board], legalMoves: active ? current.legalMoves : [] }];
    }));
    send(ws, {
      type: 'state', room: room.id, status: room.status, revision: room.revision,
      host: room.host, boards: visible, seats: Object.fromEntries(seats.map(name => [
        name, { occupied: Boolean(room.seats[name]), online: isOpen(room.seats[name]?.ws), team: teamOf(name) },
      ])),
      end: room.end, transfer: room.state.transfer, clocks: clockSnapshot(room, at),
      serverNow: at, startedAt: room.startedAt,
    });
  }

  function broadcast(room, at = now()) {
    for (const seat of seats) sendState(room, seat, at);
  }

  function finish(room, outcome, at) {
    room.clocks = clockSnapshot(room, at);
    room.status = 'ended';
    room.end = outcome;
    room.revision++;
    room.touched = at;
  }

  function expireClock(room, nowAt) {
    if (room.status !== 'playing') return false;
    const deadlines = boards.map(board => {
      const loser = board + room.state.boards[board].turn;
      return { board, team: otherTeam(loser), at: room.running[board] + room.clocks[loser] };
    }).sort((a, b) => a.at - b.at);
    const [first, second] = deadlines;
    if (first.at > nowAt) return false;
    const tied = first.at === second.at;
    finish(room, {
      board: tied ? null : first.board,
      team: tied && first.team !== second.team ? null : first.team,
      reason: tied ? 'double_timeout' : 'timeout',
    }, first.at);
    broadcast(room, nowAt);
    return true;
  }

  function cancel(room, at) {
    room.status = 'cancelled';
    room.end = { board: null, team: null, reason: 'host_cancelled' };
    room.revision++;
    room.touched = at;
  }

  function detach(ws, explicit = false) {
    const { room, seat } = ws;
    ws.room = null;
    ws.seat = null;
    if (!room || room.seats[seat]?.ws !== ws) return;
    room.seats[seat].ws = null;
    const at = now();
    if (explicit && room.status === 'waiting') {
      if (seat === room.host) cancel(room, at);
      delete room.seats[seat];
      room.touched = at;
    }
    broadcast(room, at);
  }

  function expireRooms(at = now()) {
    for (const [id, room] of rooms) {
      // A legitimate live game can exceed TTL and must not disappear mid-clock.
      if (room.status === 'playing' || at - room.touched < roomTtlMs) continue;
      rooms.delete(id);
      room.game.dispose();
      for (const seat of seats) {
        const ws = room.seats[seat]?.ws;
        if (!ws) continue;
        ws.room = null;
        ws.seat = null;
        reject(ws, 'expired', 'Der Einladungsraum ist abgelaufen.');
        ws.close(1000, 'Room expired');
      }
    }
  }

  function attach(ws, room, name, at) {
    const seat = room.seats[name] ?? (room.seats[name] = { token: randomBytes(32).toString('hex'), ws: null });
    const replaced = seat.ws;
    if (replaced && replaced !== ws) {
      replaced.room = null;
      replaced.seat = null;
    }
    seat.ws = ws;
    ws.room = room;
    ws.seat = name;
    room.touched = at;
    // Do not start a player's clock until all four players are present.
    if (room.status === 'waiting' && seats.every(name => isOpen(room.seats[name]?.ws))) {
      room.status = 'playing';
      room.startedAt = at;
      room.running = { A: at, B: at };
      room.revision++;
    }
    send(ws, { type: 'joined', room: room.id, seat: name, token: seat.token });
    if (replaced && replaced !== ws) replaced.close(1008, 'Seat resumed elsewhere');
    broadcast(room, at);
  }

  function pregame(ws, msg, at) {
    if (ws.room) return reject(ws, 'already_joined', 'Du bist bereits in einem Spielraum.');
    if (msg.format !== TANDEM_FORMAT) return reject(ws, 'client_update_required', 'Tandemschach braucht die neue App oder den Browser.');
    expireRooms(at);
    if (msg.type === 'create') {
      if (!seats.includes(msg.seat)) return reject(ws, 'bad_seat', 'Ungültiger Sitzplatz.');
      if (!minutes.includes(msg.minutes)) return reject(ws, 'bad_clock', 'Erlaubt sind 3, 5 oder 10 Minuten.');
      if (rooms.size >= maxRooms) return reject(ws, 'capacity', 'Alle Tandem-Spielräume sind belegt.');
      let id;
      do { id = randomBytes(5).toString('hex').toUpperCase(); } while (rooms.has(id));
      const game = makeMatch();
      const state = game.state;
      const room = {
        id, host: msg.seat, seats: {}, game, state,
        status: 'waiting', touched: at, startedAt: null, running: null,
        boardRevisions: { A: 0, B: 0 }, revision: 0, end: null,
        clocks: Object.fromEntries(seats.map(name => [name, msg.minutes * 60_000])),
      };
      rooms.set(id, room);
      return attach(ws, room, room.host, at);
    }
    const room = typeof msg.room === 'string' && codePattern.test(msg.room) ? rooms.get(msg.room) : null;
    if (msg.type === 'resume') {
      const token = msg.token;
      const seat = room && typeof token === 'string' && tokenPattern.test(token)
        && seats.find(name => room.seats[name] && sameToken(room.seats[name].token, token));
      if (!seat || room.status === 'cancelled') return reject(ws, 'resume_failed', 'Der Spielerplatz konnte nicht wiederhergestellt werden.');
      expireClock(room, at);
      return attach(ws, room, seat, at);
    }
    if (!room || room.status === 'cancelled') return reject(ws, 'not_found', 'Kein Tandem-Spielraum mit diesem Code gefunden.');
    if (room.status !== 'waiting') return reject(ws, 'room_full', 'Die Tandem-Partie ist bereits gestartet.');
    if (msg.seat !== undefined && !seats.includes(msg.seat)) return reject(ws, 'bad_seat', 'Ungültiger Sitzplatz.');
    const seat = msg.seat ?? seats.find(name => !room.seats[name]);
    if (!seat) return reject(ws, 'room_full', 'Vier Plätze sind bereits vergeben.');
    if (room.seats[seat]) return reject(ws, 'seat_taken', 'Dieser Platz ist bereits vergeben.');
    return attach(ws, room, seat, at);
  }

  function handle(ws, msg, at) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return reject(ws, 'bad_message', 'Ungültige Nachricht.');
    if (['create', 'join', 'resume'].includes(msg.type)) return pregame(ws, msg, at);
    if (!['move', 'resign', 'leave', 'cancel'].includes(msg.type)) return reject(ws, 'bad_message', 'Unbekannte Aktion.');
    const { room, seat } = ws;
    if (!room || room.id !== msg.room || room.seats[seat]?.ws !== ws) return reject(ws, 'not_seated', 'Du sitzt nicht in diesem Spielraum.');
    if (msg.type === 'leave') {
      send(ws, { type: 'left', room: room.id });
      return detach(ws, true);
    }
    if (msg.type === 'cancel') {
      if (room.status !== 'waiting' || room.host !== seat) return reject(ws, 'cannot_cancel', 'Nur der Gastgeber kann eine offene Einladung verwerfen.');
      cancel(room, at);
      return broadcast(room, at);
    }
    expireClock(room, at);
    if (room.status !== 'playing') return reject(ws, 'not_playing', 'Die Partie läuft nicht.');
    const [board, color] = seat;
    if (msg.type === 'resign') {
      room.game.resign(board, color);
      room.state = room.game.state;
      finish(room, room.state.end, at);
      return broadcast(room, at);
    }
    if (!Number.isSafeInteger(msg.boardRevision) || msg.boardRevision !== room.boardRevisions[board]) {
      reject(ws, 'stale_revision', 'Dieser Brettstand ist nicht mehr aktuell.');
      return sendState(room, seat, at);
    }
    if (color !== room.state.boards[board].turn) return reject(ws, 'out_of_turn', 'Dein Gegenüber ist am Zug.');
    // Partner transfers can add legal drops without moving this board; validate
    // against current pocket/state, but do not invalidate concurrent board moves.
    const elapsed = Math.max(0, at - room.running[board]);
    if (!room.game.play(board, msg.uci)) return reject(ws, 'illegal_move', 'Dieser Zug ist nicht erlaubt.');
    room.clocks[seat] -= elapsed;
    room.running[board] = at;
    room.boardRevisions[board]++;
    room.revision++;
    room.state = room.game.state;
    room.touched = at;
    if (room.state.end) finish(room, room.state.end, at);
    else if (room.state.moveCount >= maxPlies) finish(room, { board: null, team: null, reason: 'move_limit' }, at);
    broadcast(room, at);
  }

  wss.on('connection', ws => {
    ws.alive = true;
    ws.room = null;
    ws.seat = null;
    let rateAt = now();
    let messages = 0;
    send(ws, { type: 'hello', format: TANDEM_FORMAT });
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => detach(ws));
    ws.on('message', (raw, binary) => {
      if (!isOpen(ws)) return;
      const at = now();
      if (at - rateAt >= 1000) { rateAt = at; messages = 0; }
      if (++messages > 20 || binary) return ws.close(1008, 'Unsupported or too many messages');
      let msg;
      try { msg = JSON.parse(raw.toString('utf8')); }
      catch { return reject(ws, 'bad_message', 'Ungültige Nachricht.'); }
      if (ws.room?.status !== 'playing' && ws.room && at - ws.room.touched >= roomTtlMs) return expireRooms(at);
      try { handle(ws, msg, at); }
      catch (err) {
        // An internal failure must not take down either service. Never log client data.
        console.error('Internal tandem game error:', err?.name ?? 'Error');
        reject(ws, 'internal', 'Der Zug konnte auf dem Server nicht verarbeitet werden.');
      }
    });
  });

  const ticker = setInterval(() => {
    const at = now();
    for (const room of rooms.values()) expireClock(room, at);
  }, tickMs).unref();
  const heartbeat = setInterval(() => {
    expireRooms();
    for (const ws of wss.clients) {
      if (!isOpen(ws)) continue;
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping(undefined, false, err => { if (err) ws.terminate(); });
      }
    }
  }, heartbeatMs).unref();

  function close() {
    clearInterval(ticker);
    clearInterval(heartbeat);
    for (const ws of wss.clients) {
      ws.room = null;
      ws.seat = null;
      ws.terminate();
    }
    for (const room of rooms.values()) room.game.dispose();
    rooms.clear();
    wss.close();
  }
  return { upgrade, close };
}
