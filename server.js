const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Ludo = require("./game.js");

const PORT = Number(process.env.PORT) || 8787;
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

function publicSeat(seat, index) {
  const presence = seat && seat.presence === "away" ? "away" : seat && seat.presence === "online" ? "online" : "offline";
  return {
    color: Ludo.COLORS[index].id,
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

function touch(room) {
  room.blockG = Math.max(room.blockG || 0, room.liveG || 0);
  if (room.live) {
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
}

function signal(room) {
  const count = room.countUntil ? Math.max(0, room.countUntil - Date.now()) : 0;
  const body = `event: presence\ndata: ${JSON.stringify({ seats: room.seats.map(publicSeat), count })}\n\n`;
  for (const client of room.streams) {
    try { client.res.write(body); } catch (error) { room.streams.delete(client); }
  }
}

function copySeat(seat, patch) {
  return Object.assign({
    token: seat.token,
    name: seat.name,
    presence: seat.presence || "offline",
    ready: Boolean(seat.ready),
    extra: seat.extra || 0,
    deadline: seat.deadline || 0,
  }, patch);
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
  signal(room);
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

function beginGame(room) {
  clearCount(room);
  room.game = Ludo.createGame({
    names: room.seats.map((seat) => seat.name),
    start: 0,
  });
  [...room.kicks.keys()].forEach((token) => clearKick(room, token));
  room.seats = room.seats.map((seat) => (seat ? copySeat(seat, { deadline: 0 }) : null));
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
      if (size > 4096) {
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
    if (req.method === "POST" && pathname === "/api/rooms") {
      const body = await readBody(req);
      const token = crypto.randomBytes(24).toString("hex");
      const room = {
        id: freshCode(),
        seats: [{ token, name: clean(body.name, Ludo.COLORS[0].name), presence: "offline" }, null, null, null],
        game: null,
        streams: new Set(),
        kicks: new Map(),
        stamp: 0,
        live: null,
        liveSeat: -1,
        liveG: 0,
        blockG: 0,
        rest: null,
      };
      rooms.set(room.id, room);
      const timer = setTimeout(() => rooms.delete(room.id), 6 * 60 * 60 * 1000);
      timer.unref();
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
      room.seats[index] = copySeat(room.seats[index], { presence: "online", deadline: 0 });
      room.streams.add(client);
      res.write(`data: ${JSON.stringify(view(room, token))}\n\n`);
      signal(room);
      if (room.live) res.write(`event: live\ndata: ${JSON.stringify({ seat: room.liveSeat, live: room.live })}\n\n`);
      const beat = setInterval(() => res.write(": ping\n\n"), 20000);
      beat.unref();
      req.on("close", () => {
        clearInterval(beat);
        room.streams.delete(client);
        const index = seatOf(room, token);
        if (index < 0 || links(room, token) > 0) return;
        if (room.game) {
          if (mark(room, index, "offline")) signal(room);
          return;
        }
        armKick(room, index);
        signal(room);
      });
      return;
    }

    if (req.method !== "POST") return send(res, 404, { error: "Не найдено" });
    const body = await readBody(req);

    if (action === "join") {
      let token = String(body.token || "");
      let seat = seatOf(room, token);
      if (seat < 0) {
        const wanted = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 16);
        const same = wanted
          ? room.seats.findIndex((item) => item && item.name.toLowerCase() === wanted.toLowerCase())
          : -1;
        if (same >= 0) {
          token = adopt(room, same);
          return send(res, 200, { token, ...view(room, token) });
        }
        seat = room.seats.findIndex((item) => !item);
        if (seat < 0) return send(res, 403, { error: "Стол уже полный" });
        token = crypto.randomBytes(24).toString("hex");
        room.seats[seat] = { token, name: clean(body.name, Ludo.COLORS[seat].name), presence: "offline" };
        touch(room);
      }
      return send(res, 200, { token, ...view(room, token) });
    }

    const token = String(body.token || "");
    const seat = seatOf(room, token);
    if (seat < 0) return send(res, 403, { error: "Нет места за столом" });

    if (action === "presence") {
      if (links(room, token) > 0) {
        clearKick(room, token);
        const current = room.seats[seat];
        const presence = body.away ? "away" : "online";
        if (current.presence !== presence || current.deadline) {
          room.seats[seat] = copySeat(current, { presence, deadline: 0 });
          signal(room);
        }
      }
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
      touch(room);
      return send(res, 200, { ok: true });
    }

    if (!room.game) return send(res, 409, { error: "Ждём четырёх игроков" });

    if (action === "restart") {
      room.game = Ludo.createGame({
        names: room.seats.map((item) => item.name),
      });
      room.rest = null;
      room.paused = false;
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
      if (g <= (room.blockG || 0)) return send(res, 200, { ok: true });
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
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (action === "move") {
      if (!Object.prototype.hasOwnProperty.call(body, "cell")) {
        return send(res, 400, { error: "Не понял запрос" });
      }
      const step = Ludo.move(room.game, String(body.piece || ""), body.cell);
      if (!step.ok) return send(res, 409, { error: step.note });
      room.game = step.state;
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

module.exports = { server, clipLive };

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`http://localhost:${PORT}`);
  });
}
