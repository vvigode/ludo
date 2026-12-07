const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const Ludo = require("./game.js");

const PORT = Number(process.env.PORT) || 8787;
const PALETTE = [
  "#2f7a28", "#1d6ea8", "#c9a227", "#8a245c",
  "#d4652f", "#5b3d9e", "#c43b3b", "#148f86",
  "#6b4423", "#3a5fcd", "#7a8f2a", "#d45a8a",
  "#0e6b4f", "#8b3a2f", "#4c6a8a", "#a67c2d",
];
const accountFile = process.env.LUDO_ACCOUNTS || path.join(__dirname, "data", "accounts.json");
const dbFile = process.env.LUDO_DB || path.join(__dirname, "data", "ludo.sqlite");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = new DatabaseSync(dbFile);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    nick TEXT NOT NULL,
    avatar TEXT NOT NULL DEFAULT '',
    wins INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL
  );
`);
const saveAccountStmt = db.prepare(`
  INSERT INTO accounts (id, nick, avatar, wins) VALUES (?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET nick = excluded.nick, avatar = excluded.avatar, wins = excluded.wins
`);
const saveRoomStmt = db.prepare(`
  INSERT INTO rooms (id, data) VALUES (?, ?)
  ON CONFLICT(id) DO UPDATE SET data = excluded.data
`);
const deleteRoomStmt = db.prepare("DELETE FROM rooms WHERE id = ?");
const rooms = new Map();
const files = {
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/game.js": "game.js",
  "/dice.js": "dice.js",
  "/dice-audio.js": "dice-audio.js",
  "/dice-listen.html": "dice-listen.html",
  "/heroes.js": "heroes.js",
  "/style.css": "style.css",
  "/wood.jpg": "wood.jpg",
  "/iron.jpg": "iron.jpg",
  "/parchment.jpg": "parchment.jpg",
  "/dice-roll.mp3": "dice-roll.mp3",
  "/dice-hit.mp3": "dice-hit.mp3",
};
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
};

function heroFile(pathname) {
  return /^\/heroes\/[a-z0-9-]+\.(webp|gif)$/.test(pathname);
}

function audioFile(pathname) {
  return /^\/audio\/(?:[a-z]+-\d+\.wav|CREDITS\.txt)$/.test(pathname);
}

function clean(value, fallback) {
  const name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 16);
  return name || fallback;
}

function roomPassword(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 32);
}

function passwordOk(room, value) {
  if (!room.password) return true;
  return roomPassword(value) === room.password;
}

function clipId(value) {
  const id = String(value || "");
  return /^[a-zA-Z0-9_-]{8,64}$/.test(id) ? id : "";
}

function clipAvatar(value) {
  const text = String(value || "");
  if (!text.startsWith("data:image/jpeg;base64,")) return "";
  if (text.length > 24000) return "";
  return text;
}

function readAccountFile() {
  try {
    const data = JSON.parse(fs.readFileSync(accountFile, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch (error) {
    return {};
  }
}

function loadAccounts() {
  const map = {};
  for (const row of db.prepare("SELECT id, nick, avatar, wins FROM accounts").all()) {
    map[row.id] = { id: row.id, nick: row.nick, avatar: row.avatar || "", wins: row.wins || 0 };
  }
  if (Object.keys(map).length) return map;
  const legacy = readAccountFile();
  for (const item of Object.values(legacy)) {
    if (!item || !item.id || !item.nick) continue;
    map[item.id] = {
      id: item.id,
      nick: item.nick,
      avatar: item.avatar || "",
      wins: Number(item.wins) || 0,
    };
    saveAccountStmt.run(map[item.id].id, map[item.id].nick, map[item.id].avatar, map[item.id].wins);
  }
  return map;
}

const accounts = loadAccounts();

function saveAccounts() {
  db.exec("BEGIN");
  try {
    for (const item of Object.values(accounts)) {
      if (!item || !item.id) continue;
      saveAccountStmt.run(item.id, item.nick, item.avatar || "", item.wins || 0);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function rememberAccount(seat) {
  if (!seat || !seat.account) return;
  const prev = accounts[seat.account] || { wins: 0 };
  accounts[seat.account] = {
    id: seat.account,
    nick: seat.name,
    avatar: seat.avatar || prev.avatar || "",
    wins: Number(prev.wins) || 0,
  };
  saveAccounts();
}

function nickOwner(name) {
  const key = String(name || "").toLowerCase();
  if (!key) return null;
  return Object.values(accounts).find((item) => item && String(item.nick || "").toLowerCase() === key) || null;
}

function claimNick(seat) {
  if (!seat) return false;
  const owner = nickOwner(seat.name);
  if (owner && owner.id !== seat.account) return false;
  rememberAccount(seat);
  return true;
}

function freeHue(room) {
  const used = new Set(room.seats.filter(Boolean).map((seat) => seat.hue));
  return PALETTE.find((hue) => !used.has(hue)) || PALETTE[0];
}

function openSeat(room, token, index, body) {
  return {
    token,
    name: clean(body && body.name, Ludo.COLORS[index].name),
    presence: "offline",
    hue: freeHue(room),
    avatar: clipAvatar(body && body.avatar),
    account: clipId(body && body.account),
  };
}

function freshCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = "";
    const bytes = crypto.randomBytes(4);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
  } while (rooms.has(code));
  return code;
}

function seatOf(room, token) {
  return room.seats.findIndex((seat) => seat && seat.token === token);
}

const COUNT_MS = Number(process.env.LUDO_COUNT_MS) || 5000;
const BASE_GRACE = Number(process.env.LUDO_GRACE_MS) || 90000;
const HOLD_ADD = Number(process.env.LUDO_HOLD_MS) || 180000;
const HOLD_MAX = 15 * 60 * 1000;
const VOTE_MS = Number(process.env.LUDO_VOTE_MS) || 30000;

function publicSeat(seat, index) {
  const presence = seat && seat.presence === "away" ? "away" : seat && seat.presence === "online" ? "online" : "offline";
  return {
    color: Ludo.COLORS[index].id,
    hue: seat && seat.hue ? seat.hue : "",
    avatar: seat && seat.avatar ? seat.avatar : "",
    name: seat ? seat.name : Ludo.COLORS[index].name,
    filled: Boolean(seat),
    presence,
    ready: Boolean(seat && seat.ready),
    left: seat && seat.deadline ? Math.max(0, seat.deadline - Date.now()) : 0,
  };
}

function view(room, token) {
  return {
    roomId: room.id,
    you: seatOf(room, token),
    stamp: room.stamp,
    seats: room.seats.map(publicSeat),
    game: room.game,
    rest: room.rest || null,
    paused: Boolean(room.paused),
    count: room.countUntil ? Math.max(0, room.countUntil - Date.now()) : 0,
    won: room.won >= 0 ? room.won : -1,
    vote: votePublic(room, token),
  };
}

function adopt(room, index) {
  const seat = room.seats[index];
  const old = seat.token;
  const token = crypto.randomBytes(24).toString("hex");
  clearKick(room, old);
  room.seats[index] = copySeat(seat, { token, presence: "offline", deadline: 0 });
  const note = "event: moved\ndata: {}\n\n";
  for (const client of [...room.streams]) {
    if (client.token !== old) continue;
    try {
      client.res.write(note);
      client.res.end();
    } catch (error) {
      room.streams.delete(client);
    }
  }
  signal(room);
  return token;
}

function packRoom(room) {
  return JSON.stringify({
    id: room.id,
    password: room.password || "",
    born: room.born || Date.now(),
    game: room.game,
    rest: room.rest,
    paused: Boolean(room.paused),
    won: room.won,
    stamp: room.stamp || 0,
    block: Array.isArray(room.block) ? room.block : [0, 0, 0, 0],
    seats: room.seats.map((seat) => (seat ? {
      token: seat.token,
      name: seat.name,
      presence: seat.presence || "offline",
      ready: Boolean(seat.ready),
      extra: seat.extra || 0,
      deadline: seat.deadline || 0,
      parked: Boolean(seat.parked),
      hue: seat.hue || "",
      avatar: seat.avatar || "",
      account: seat.account || "",
    } : null)),
    vote: room.vote ? {
      seat: room.vote.seat,
      until: room.vote.until,
      ballots: [...room.vote.ballots.entries()],
    } : null,
  });
}

function saveRoom(room) {
  if (!room || room.closed || !room.id) return;
  saveRoomStmt.run(room.id, packRoom(room));
}

function reviveRoom(data) {
  const room = {
    id: data.id,
    seats: (data.seats || [null, null, null, null]).map((seat) => (seat ? { ...seat } : null)),
    game: data.game || null,
    streams: new Set(),
    kicks: new Map(),
    stamp: data.stamp || 0,
    live: null,
    liveSeat: -1,
    liveG: 0,
    block: Array.isArray(data.block) ? data.block : [0, 0, 0, 0],
    rest: data.rest || null,
    paused: Boolean(data.paused),
    won: Number.isInteger(data.won) ? data.won : -1,
    born: data.born || Date.now(),
    password: data.password || "",
    vote: null,
    quiet: null,
    life: null,
    closed: false,
  };
  if (data.vote && room.seats[data.vote.seat]) {
    const left = data.vote.until - Date.now();
    if (left > 0) {
      const timer = setTimeout(() => {
        if (!room.vote) return;
        clearVote(room);
        signal(room);
      }, left);
      timer.unref();
      room.vote = {
        seat: data.vote.seat,
        until: data.vote.until,
        ballots: new Map(data.vote.ballots || []),
        timer,
      };
    }
  }
  room.seats.forEach((seat, index) => {
    if (!seat || room.game || seat.parked || !seat.deadline || seat.deadline <= Date.now()) return;
    const token = seat.token;
    const timer = setTimeout(() => dropSeat(room, token), seat.deadline - Date.now());
    timer.unref();
    room.kicks.set(token, timer);
  });
  return room;
}

function loadRooms() {
  for (const row of db.prepare("SELECT data FROM rooms").all()) {
    const data = JSON.parse(row.data);
    if (!data || !data.id) continue;
    rooms.set(data.id, reviveRoom(data));
  }
}

function reload() {
  for (const room of rooms.values()) {
    room.kicks.forEach((timer) => clearTimeout(timer));
    if (room.vote) clearTimeout(room.vote.timer);
    if (room.quiet) clearTimeout(room.quiet);
    if (room.life) clearTimeout(room.life);
    for (const client of [...room.streams]) {
      try { client.res.end(); } catch (error) {}
    }
  }
  rooms.clear();
  for (const key of Object.keys(accounts)) delete accounts[key];
  Object.assign(accounts, loadAccounts());
  loadRooms();
}

loadRooms();

function touch(room, sealSeat, seal) {
  if (!Array.isArray(room.block)) room.block = [0, 0, 0, 0];
  const sealed = Number.isInteger(sealSeat) && sealSeat >= 0 && Number.isInteger(seal) && seal > 0;
  if (sealed) {
    room.block[sealSeat] = Math.max(room.block[sealSeat] || 0, seal);
  } else if (room.liveSeat >= 0) {
    room.block[room.liveSeat] = Math.max(room.block[room.liveSeat] || 0, room.liveG || 0);
  }
  const staleLive = room.live && (!sealed || (room.liveSeat === sealSeat && (room.liveG || 0) <= seal));
  if (staleLive) {
    room.live = null;
    room.liveSeat = -1;
    const blank = `event: live\ndata: ${JSON.stringify({ seat: -1, live: null })}\n\n`;
    for (const client of room.streams) client.res.write(blank);
  }
  room.stamp += 1;
  const packet = new Map();
  for (const client of room.streams) {
    if (!packet.has(client.token)) packet.set(client.token, JSON.stringify(view(room, client.token)));
    client.res.write(`data: ${packet.get(client.token)}\n\n`);
  }
  saveRoom(room);
}

function signal(room) {
  const count = room.countUntil ? Math.max(0, room.countUntil - Date.now()) : 0;
  const seats = room.seats.map(publicSeat);
  for (const client of room.streams) {
    const body = `event: presence\ndata: ${JSON.stringify({ seats, count, vote: votePublic(room, client.token) })}\n\n`;
    try { client.res.write(body); } catch (error) { room.streams.delete(client); }
  }
  saveRoom(room);
}

function copySeat(seat, patch) {
  return Object.assign({
    token: seat.token,
    name: seat.name,
    presence: seat.presence || "offline",
    ready: Boolean(seat.ready),
    extra: seat.extra || 0,
    deadline: seat.deadline || 0,
    parked: Boolean(seat.parked),
    hue: seat.hue || "",
    avatar: seat.avatar || "",
    account: seat.account || "",
  }, patch);
}

function award(room, index) {
  if (room.won >= 0 || !room.game) return;
  const mine = room.game.pieces.filter((piece) => piece.seat === index);
  if (mine.length !== 4) return;
  const home = mine.every((piece) => {
    const cell = Ludo.Board.cell(piece.cell);
    return cell && cell.kind === "HOME" && cell.side === index;
  });
  if (!home) return;
  room.won = index;
  const seat = room.seats[index];
  if (seat && seat.account && accounts[seat.account]) {
    accounts[seat.account].wins += 1;
    saveAccounts();
  }
}

function graceOf(seat) {
  return BASE_GRACE + Math.min(HOLD_MAX, seat.extra || 0);
}

function clearKick(room, token) {
  const timer = room.kicks.get(token);
  if (timer) clearTimeout(timer);
  room.kicks.delete(token);
}

function dropSeat(room, token) {
  clearKick(room, token);
  const index = seatOf(room, token);
  if (index < 0 || links(room, token) > 0 || room.game) return;
  clearCount(room);
  room.seats[index] = null;
  if (!room.seats.some((item) => item)) {
    closeRoom(room);
    return;
  }
  signal(room);
  watchRoom(room);
}

function armKick(room, index) {
  const seat = room.seats[index];
  if (!seat || room.game) return;
  clearKick(room, seat.token);
  const wait = graceOf(seat);
  const token = seat.token;
  room.seats[index] = copySeat(seat, { presence: "offline", deadline: Date.now() + wait });
  const timer = setTimeout(() => dropSeat(room, token), wait);
  timer.unref();
  room.kicks.set(token, timer);
}

function links(room, token) {
  let count = 0;
  for (const client of room.streams) if (client.token === token) count += 1;
  return count;
}

function mark(room, index, presence) {
  const seat = room.seats[index];
  if (!seat || seat.presence === presence) return false;
  room.seats[index] = copySeat(seat, { presence });
  return true;
}

function clearCount(room) {
  if (room.countTimer) clearTimeout(room.countTimer);
  room.countTimer = null;
  room.countUntil = 0;
}

function closeRoom(room) {
  if (!room || room.closed) return;
  room.closed = true;
  if (room.life) clearTimeout(room.life);
  if (room.quiet) clearTimeout(room.quiet);
  if (room.vote) clearTimeout(room.vote.timer);
  room.kicks.forEach((timer) => clearTimeout(timer));
  room.kicks.clear();
  clearCount(room);
  const note = "event: closed\ndata: {}\n\n";
  for (const client of [...room.streams]) {
    room.streams.delete(client);
    try {
      client.res.write(note);
      client.res.end();
    } catch (error) {}
  }
  rooms.delete(room.id);
  deleteRoomStmt.run(room.id);
}

function watchRoom(room) {
  if (!room || room.closed || !rooms.has(room.id)) return;
  if (!room.seats.some((item) => item)) closeRoom(room);
}

function voteVoters(room, target) {
  const list = [];
  room.seats.forEach((seat, index) => {
    if (seat && index !== target) list.push(index);
  });
  return list;
}

function votePublic(room, token) {
  if (!room.vote) return null;
  const voters = voteVoters(room, room.vote.seat);
  let yes = 0;
  let cast = "";
  voters.forEach((index) => {
    const mark = room.vote.ballots.get(room.seats[index].token);
    if (mark === true) yes += 1;
    if (room.seats[index].token === token) cast = mark === true ? "yes" : mark === false ? "no" : "";
  });
  return {
    seat: room.vote.seat,
    yes,
    need: Math.floor(voters.length / 2) + 1,
    left: Math.max(0, room.vote.until - Date.now()),
    cast,
  };
}

function clearVote(room) {
  if (!room.vote) return;
  clearTimeout(room.vote.timer);
  room.vote = null;
}

function expel(room, index) {
  const seat = room.seats[index];
  if (!seat) return;
  const token = seat.token;
  clearKick(room, token);
  room.seats[index] = null;
  clearCount(room);
  const note = "event: kicked\ndata: {}\n\n";
  for (const client of [...room.streams]) {
    if (client.token !== token) continue;
    room.streams.delete(client);
    try {
      client.res.write(note);
      client.res.end();
    } catch (error) {}
  }
  if (!room.seats.some((item) => item)) {
    closeRoom(room);
    return;
  }
  syncCount(room);
  signal(room);
  watchRoom(room);
}

function tally(room) {
  const vote = room.vote;
  if (!vote || room.closed) return;
  const voters = voteVoters(room, vote.seat);
  if (!room.seats[vote.seat] || !voters.length) {
    clearVote(room);
    signal(room);
    return;
  }
  let yes = 0;
  let no = 0;
  voters.forEach((index) => {
    const mark = vote.ballots.get(room.seats[index].token);
    if (mark === true) yes += 1;
    else if (mark === false) no += 1;
  });
  const need = Math.floor(voters.length / 2) + 1;
  if (yes >= need) {
    const target = vote.seat;
    clearVote(room);
    expel(room, target);
    return;
  }
  if (no > voters.length - need) clearVote(room);
  signal(room);
}

function scrubVote(room) {
  if (!room.vote || room.closed) return;
  if (!room.seats[room.vote.seat]) {
    clearVote(room);
    signal(room);
    return;
  }
  for (const key of [...room.vote.ballots.keys()]) {
    if (seatOf(room, key) < 0) room.vote.ballots.delete(key);
  }
  tally(room);
}

function beginGame(room) {
  clearCount(room);
  clearVote(room);
  room.won = -1;
  room.game = Ludo.createGame({
    names: room.seats.map((seat) => seat.name),
    start: 0,
  });
  [...room.kicks.keys()].forEach((token) => clearKick(room, token));
  room.seats = room.seats.map((seat) => (seat ? copySeat(seat, { deadline: 0 }) : null));
}

function dropReady(room, index) {
  const seat = room.seats[index];
  if (!seat || !seat.ready) return false;
  room.seats[index] = copySeat(seat, { ready: false });
  syncCount(room);
  return true;
}

function syncCount(room) {
  const all = !room.game && room.seats.every((seat) => seat && seat.ready);
  if (!all) {
    clearCount(room);
    return;
  }
  if (room.countTimer) return;
  room.countUntil = Date.now() + COUNT_MS;
  room.countTimer = setTimeout(() => {
    room.countTimer = null;
    if (room.game || room.seats.some((seat) => !seat || !seat.ready)) {
      room.countUntil = 0;
      signal(room);
      return;
    }
    beginGame(room);
    touch(room);
  }, COUNT_MS);
  room.countTimer.unref();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 65536) {
        req.destroy();
        reject(new Error("big"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function clampNum(value, min, max, digits) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const clamped = Math.max(min, Math.min(max, number));
  const scale = 10 ** digits;
  return Math.round(clamped * scale) / scale;
}

function clipPoint(point) {
  if (!point || typeof point !== "object") return null;
  const x = clampNum(point.x, -40, 140, 1);
  const y = clampNum(point.y, -40, 140, 1);
  if (x == null || y == null) return null;
  return { x, y };
}

function clipDie(die) {
  const at = clipPoint(die);
  if (!at) return null;
  const rx = clampNum(die.rx, -9000, 9000, 0);
  const ry = clampNum(die.ry, -9000, 9000, 0);
  const rz = clampNum(die.rz, -9000, 9000, 0);
  const hop = clampNum(die.hop, 0, 12, 1);
  const vx = clampNum(die.vx, -220, 220, 1);
  const vy = clampNum(die.vy, -220, 220, 1);
  const wx = clampNum(die.wx, -9000, 9000, 0);
  const wy = clampNum(die.wy, -9000, 9000, 0);
  if ([rx, ry, rz, hop, vx, vy, wx, wy].some((item) => item == null)) return null;
  return { x: at.x, y: at.y, rx, ry, rz, hop, vx, vy, wx, wy, gone: Boolean(die.gone) };
}

function clipLive(body) {
  const kind = body && body.kind;
  if (kind === "clear") return null;
  if (kind === "ready") return { kind: "ready" };
  if (kind === "held" || kind === "ready") {
    if (!Array.isArray(body.dice) || body.dice.length < 1 || body.dice.length > 2) return undefined;
    const dice = body.dice.map(clipDie);
    if (dice.some((die) => !die)) return undefined;
    return { kind, dice };
  }
  if (kind === "aim") {
    const anchor = clipPoint(body.anchor);
    const pull = clipPoint(body.pull);
    if (!anchor || !pull || !Array.isArray(body.dice) || body.dice.length < 1 || body.dice.length > 2) return undefined;
    const dice = body.dice.map(clipDie);
    if (dice.some((die) => !die)) return undefined;
    return { kind: "aim", anchor, pull, dice };
  }
  if (kind === "drag") {
    const at = clipPoint(body);
    if (!at || !/^\d-\d$/.test(String(body.piece || ""))) return undefined;
    return { kind: "drag", piece: String(body.piece), x: at.x, y: at.y };
  }
  if (kind === "fly") {
    if (!Array.isArray(body.dice) || body.dice.length < 1 || body.dice.length > 2) return undefined;
    const dice = body.dice.map(clipDie);
    if (dice.some((die) => !die)) return undefined;
    const names = new Set(["roll", "table", "dice", "wall", "piece", "stop"]);
    const knocks = Array.isArray(body.knocks) ? body.knocks.slice(0, 8).map((hit) => {
      if (!hit || !names.has(hit.kind)) return null;
      const at = clipPoint(hit);
      const power = clampNum(hit.power, 0, 1, 2);
      const who = Number(hit.who);
      if (!at || power == null || !Number.isInteger(who) || who < -1 || who > 3) return null;
      return { kind: hit.kind, power, x: at.x, y: at.y, who };
    }).filter(Boolean) : [];
    return { kind: "fly", dice, knocks };
  }
  return undefined;
}

function throwing(game) {
  return Boolean(game && !game.rolled && !game.awaiting && (game.phase === "order" || game.phase === "play"));
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function serveFile(res, pathname) {
  const name = files[pathname] || (heroFile(pathname) || audioFile(pathname) ? pathname.slice(1) : "");
  if (!name) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const file = path.join(__dirname, name);
  fs.readFile(file, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(name)],
      "Cache-Control": [".webp", ".gif"].includes(path.extname(name)) ? "public, max-age=86400" : "no-store",
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const pathname = url.pathname;
  if (req.method === "GET" && (files[pathname] || heroFile(pathname) || audioFile(pathname))) return serveFile(res, pathname);
  try {
    if (req.method === "GET" && pathname === "/api/board") {
      const list = Object.values(accounts)
        .filter((item) => item && item.nick)
        .sort((a, b) => (b.wins || 0) - (a.wins || 0) || String(a.nick).localeCompare(String(b.nick), "ru"))
        .slice(0, 12)
        .map((item) => ({ nick: item.nick, wins: item.wins || 0, avatar: item.avatar || "" }));
      return send(res, 200, { list });
    }

    if (req.method === "GET" && pathname === "/api/rooms") {
      const now = Date.now();
      const roomsList = [...rooms.values()]
        .map((room) => {
          const free = room.seats.filter((seat) => !seat).length;
          if (free === 4) return null;
          return {
            id: room.id,
            age: Math.max(0, now - (room.born || now)),
            free,
            locked: Boolean(room.password),
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.age - b.age);
      return send(res, 200, { rooms: roomsList });
    }

    if (req.method === "POST" && pathname === "/api/rooms") {
      const body = await readBody(req);
      const token = crypto.randomBytes(24).toString("hex");
      const room = {
        id: freshCode(),
        seats: [null, null, null, null],
        game: null,
        streams: new Set(),
        kicks: new Map(),
        stamp: 0,
        live: null,
        liveSeat: -1,
        liveG: 0,
        block: [0, 0, 0, 0],
        rest: null,
        won: -1,
        born: Date.now(),
        password: roomPassword(body.password),
        vote: null,
      };
      room.seats[0] = openSeat(room, token, 0, body);
      if (!claimNick(room.seats[0])) return send(res, 409, { error: "Этот ник уже занят" });
      rooms.set(room.id, room);
      saveRoom(room);
      return send(res, 200, { token, ...view(room, token) });
    }

    const code = decodeURIComponent(pathname.split("/")[3] || "").toUpperCase();
    const room = rooms.get(code);
    const action = pathname.split("/")[4] || "";
    if (!pathname.startsWith("/api/rooms/") || !room) {
      return send(res, 404, { error: "Комната не найдена" });
    }

    if (req.method === "GET" && action === "stream") {
      const token = url.searchParams.get("token") || "";
      if (seatOf(room, token) < 0) return send(res, 403, { error: "Нет места за столом" });
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write("\n");
      const client = { token, res };
      const index = seatOf(room, token);
      clearKick(room, token);
      room.seats[index] = copySeat(room.seats[index], { presence: "online", deadline: 0, parked: false });
      room.streams.add(client);
      watchRoom(room);
      res.write(`data: ${JSON.stringify(view(room, token))}\n\n`);
      signal(room);
      if (room.live) res.write(`event: live\ndata: ${JSON.stringify({ seat: room.liveSeat, live: room.live })}\n\n`);
      const beat = setInterval(() => res.write(": ping\n\n"), 20000);
      beat.unref();
      req.on("close", () => {
        clearInterval(beat);
        room.streams.delete(client);
        const index = seatOf(room, token);
        if (index >= 0 && links(room, token) === 0) {
          const dropped = dropReady(room, index);
          if (room.seats[index].parked) {
            room.seats[index] = copySeat(room.seats[index], { presence: "away", deadline: 0 });
            signal(room);
          } else if (room.game) {
            if (mark(room, index, "offline") || dropped) signal(room);
          } else {
            armKick(room, index);
            signal(room);
          }
        }
        watchRoom(room);
      });
      return;
    }

    if (req.method !== "POST") return send(res, 404, { error: "Не найдено" });
    const body = await readBody(req);

    if (action === "join") {
      let token = String(body.token || "");
      let seat = seatOf(room, token);
      if (seat < 0) {
        if (!passwordOk(room, body.password)) return send(res, 403, { error: "Неверный пароль" });
        const wanted = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 16);
        const same = wanted
          ? room.seats.findIndex((item) => item && item.name.toLowerCase() === wanted.toLowerCase())
          : -1;
        if (same >= 0) {
          token = adopt(room, same);
          const current = room.seats[same];
          const avatar = clipAvatar(body.avatar);
          const owner = nickOwner(current.name);
          const account = clipId(body.account);
          room.seats[same] = copySeat(current, {
            avatar: avatar || current.avatar || "",
            account: owner ? owner.id : (account || current.account || ""),
          });
          rememberAccount(room.seats[same]);
          saveRoom(room);
          return send(res, 200, { token, ...view(room, token) });
        }
        seat = room.seats.findIndex((item) => !item);
        if (seat < 0) return send(res, 403, { error: "Стол уже полный" });
        token = crypto.randomBytes(24).toString("hex");
        const next = openSeat(room, token, seat, body);
        if (!claimNick(next)) return send(res, 409, { error: "Этот ник уже занят" });
        room.seats[seat] = next;
        touch(room);
      }
      return send(res, 200, { token, ...view(room, token) });
    }

    const token = String(body.token || "");
    const seat = seatOf(room, token);
    if (seat < 0) return send(res, 403, { error: "Нет места за столом" });

    if (action === "menu") {
      clearKick(room, token);
      room.seats[seat] = copySeat(room.seats[seat], { parked: true, presence: "away", deadline: 0, ready: false });
      syncCount(room);
      signal(room);
      return send(res, 200, { ok: true });
    }

    if (action === "presence") {
      if (links(room, token) > 0) {
        clearKick(room, token);
        const current = room.seats[seat];
        const presence = body.away ? "away" : "online";
        const ready = body.away ? false : current.ready;
        if (current.presence !== presence || current.deadline || current.ready !== ready) {
          room.seats[seat] = copySeat(current, { presence, deadline: 0, ready });
          if (current.ready && !ready) syncCount(room);
          signal(room);
        }
      }
      return send(res, 200, { ok: true });
    }

    if (action === "vote") {
      if (room.game) return send(res, 409, { error: "Игра уже идёт" });
      const target = Number(body.seat);
      if (!Number.isInteger(target) || target < 0 || target > 3 || !room.seats[target]) {
        return send(res, 400, { error: "Нет такого места" });
      }
      if (target === seat) return send(res, 400, { error: "Себя выгнать нельзя" });
      const yes = Boolean(body.yes);
      if (!room.vote && !yes) return send(res, 400, { error: "Голосования нет" });
      if (room.vote && room.vote.seat !== target) return send(res, 409, { error: "Уже идёт другое голосование" });
      if (!room.vote) {
        const timer = setTimeout(() => {
          if (!room.vote) return;
          clearVote(room);
          signal(room);
        }, VOTE_MS);
        timer.unref();
        room.vote = { seat: target, ballots: new Map(), until: Date.now() + VOTE_MS, timer };
      }
      room.vote.ballots.set(token, yes);
      tally(room);
      return send(res, 200, { ok: true });
    }

    if (action === "ready") {
      if (room.game) return send(res, 409, { error: "Игра уже идёт" });
      const current = room.seats[seat];
      room.seats[seat] = copySeat(current, { ready: !current.ready });
      syncCount(room);
      signal(room);
      return send(res, 200, { ok: true });
    }

    if (action === "color") {
      if (room.game) return send(res, 409, { error: "Игра уже идёт" });
      const hue = String(body.color || "").toLowerCase();
      if (!PALETTE.includes(hue)) return send(res, 400, { error: "Нет такого цвета" });
      if (room.seats.some((item, index) => item && index !== seat && item.hue === hue)) {
        return send(res, 409, { error: "Этот цвет уже занят" });
      }
      room.seats[seat] = copySeat(room.seats[seat], { hue });
      signal(room);
      return send(res, 200, { ok: true });
    }

    if (action === "profile") {
      if (room.game) return send(res, 409, { error: "Игра уже идёт" });
      const current = room.seats[seat];
      const avatar = Object.prototype.hasOwnProperty.call(body, "avatar") ? clipAvatar(body.avatar) : current.avatar;
      const next = copySeat(current, {
        name: clean(body.name, current.name),
        avatar,
      });
      if (!claimNick(next)) return send(res, 409, { error: "Этот ник уже занят" });
      room.seats[seat] = next;
      signal(room);
      return send(res, 200, { ok: true });
    }

    if (action === "hold") {
      room.seats.forEach((item, index) => {
        if (!item) return;
        if (index !== seat && item.presence !== "offline") return;
        const extra = Math.min(HOLD_MAX, (item.extra || 0) + HOLD_ADD);
        room.seats[index] = copySeat(item, { extra });
        if (!room.game && item.presence === "offline") armKick(room, index);
      });
      signal(room);
      return send(res, 200, { ok: true });
    }

    if (action === "leave") {
      clearKick(room, token);
      clearCount(room);
      room.seats[seat] = null;
      room.game = null;
      room.rest = null;
      room.paused = false;
      room.won = -1;
      if (!room.seats.some((item) => item)) {
        closeRoom(room);
        return send(res, 200, { ok: true });
      }
      scrubVote(room);
      touch(room);
      watchRoom(room);
      return send(res, 200, { ok: true });
    }

    if (!room.game) return send(res, 409, { error: "Ждём четырёх игроков" });

    if (action === "restart") {
      room.game = Ludo.createGame({
        names: room.seats.map((item) => item.name),
      });
      room.rest = null;
      room.paused = false;
      room.won = -1;
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (action === "pause") {
      room.paused = !room.paused;
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (room.paused) return send(res, 409, { error: "Пауза" });

    if (room.game.turn !== seat) return send(res, 409, { error: "Сейчас не ваш ход" });

    if (action === "live") {
      const g = Number(body.g);
      if (!Number.isInteger(g) || g < 1 || g > 1000000) return send(res, 400, { error: "Не понял жест" });
      if (!Array.isArray(room.block)) room.block = [0, 0, 0, 0];
      if (g <= (room.block[seat] || 0)) return send(res, 200, { ok: true });
      const live = clipLive(body);
      if (live === undefined) return send(res, 400, { error: "Не понял жест" });
      if (live && live.kind !== "drag" && !throwing(room.game)) return send(res, 200, { ok: true });
      room.liveG = g;
      room.liveSeat = seat;
      room.live = live;
      const packet = `event: live\ndata: ${JSON.stringify({ seat, live })}\n\n`;
      for (const client of room.streams) client.res.write(packet);
      return send(res, 200, { ok: true });
    }

    if (action === "roll") {
      const count = room.game.phase === "order" ? 1 : 2;
      const given = Array.isArray(body.faces) ? body.faces.map(Number) : [];
      if (given.length !== count || given.some((face) => face < 1 || face > 6)) {
        return send(res, 400, { error: "Не понял бросок" });
      }
      const step = Ludo.roll(room.game, ...given);
      if (!step.ok) return send(res, 409, { error: step.note });
      const flown = Number.isInteger(body.flown) ? body.flown : -1;
      const skipped = flown >= 0 && flown < count ? Ludo.fly(step.state, flown) : null;
      room.game = skipped && skipped.ok ? skipped.state : step.state;
      const poses = Array.isArray(body.poses) ? body.poses.map(clipDie) : [];
      room.rest = poses.length === room.game.dice.length && poses.every(Boolean)
        ? { seat, dice: poses }
        : null;
      const thrown = Number(body.g);
      touch(room, seat, Number.isInteger(thrown) ? thrown : 0);
      return send(res, 200, view(room, token));
    }

    if (action === "move") {
      if (!Object.prototype.hasOwnProperty.call(body, "cell")) {
        return send(res, 400, { error: "Не понял запрос" });
      }
      const step = Ludo.move(room.game, String(body.piece || ""), body.cell);
      if (!step.ok) return send(res, 409, { error: step.note });
      room.game = step.state;
      award(room, seat);
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (action === "spend") {
      const step = Ludo.spend(room.game, Number(body.face));
      if (!step.ok) return send(res, 409, { error: step.note });
      room.game = step.state;
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (action === "pass") {
      const step = room.game.phase === "order" ? Ludo.confirm(room.game) : Ludo.pass(room.game);
      if (!step.ok) return send(res, 409, { error: step.note });
      room.game = step.state;
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (action === "again") {
      const step = Ludo.again(room.game);
      if (!step.ok) return send(res, 409, { error: step.note });
      room.game = step.state;
      touch(room);
      return send(res, 200, view(room, token));
    }

    return send(res, 404, { error: "Не найдено" });
  } catch (error) {
    return send(res, 400, { error: "Не понял запрос" });
  }
});

module.exports = { server, clipLive, reload, storedRoom };

function storedRoom(id) {
  const row = db.prepare("SELECT data FROM rooms WHERE id = ?").get(id);
  return row ? JSON.parse(row.data) : null;
}

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`http://localhost:${PORT}`);
  });
}
