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

function view(room, token) {
  return {
    roomId: room.id,
    you: seatOf(room, token),
    stamp: room.stamp,
    seats: room.seats.map((seat, index) => ({
      color: Ludo.COLORS[index].id,
      name: seat ? seat.name : Ludo.COLORS[index].name,
      filled: Boolean(seat),
    })),
    game: room.game,
  };
}

function touch(room) {
  room.stamp += 1;
  const packet = new Map();
  for (const client of room.streams) {
    if (!packet.has(client.token)) packet.set(client.token, JSON.stringify(view(room, client.token)));
    client.res.write(`data: ${packet.get(client.token)}\n\n`);
  }
}

function startIfReady(room) {
  if (room.game || room.seats.some((seat) => !seat)) return;
  room.game = Ludo.createGame({
    names: room.seats.map((seat) => seat.name),
    start: 0,
  });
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
        seats: [{ token, name: clean(body.name, Ludo.COLORS[0].name) }, null, null, null],
        game: null,
        streams: new Set(),
        stamp: 0,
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
      room.streams.add(client);
      res.write(`data: ${JSON.stringify(view(room, token))}\n\n`);
      const beat = setInterval(() => res.write(": ping\n\n"), 20000);
      beat.unref();
      req.on("close", () => {
        clearInterval(beat);
        room.streams.delete(client);
      });
      return;
    }

    if (req.method !== "POST") return send(res, 404, { error: "Не найдено" });
    const body = await readBody(req);

    if (action === "join") {
      let token = String(body.token || "");
      let seat = seatOf(room, token);
      if (seat < 0) {
        seat = room.seats.findIndex((item) => !item);
        if (seat < 0) return send(res, 403, { error: "Стол уже полный" });
        token = crypto.randomBytes(24).toString("hex");
        room.seats[seat] = { token, name: clean(body.name, Ludo.COLORS[seat].name) };
        startIfReady(room);
        touch(room);
      }
      return send(res, 200, { token, ...view(room, token) });
    }

    const token = String(body.token || "");
    const seat = seatOf(room, token);
    if (seat < 0) return send(res, 403, { error: "Нет места за столом" });
    if (!room.game) return send(res, 409, { error: "Ждём четырёх игроков" });

    if (action === "restart") {
      room.game = Ludo.createGame({
        names: room.seats.map((item) => item.name),
      });
      touch(room);
      return send(res, 200, view(room, token));
    }

    if (room.game.turn !== seat) return send(res, 409, { error: "Сейчас не ваш ход" });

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

server.listen(PORT, () => {
  console.log(`http://localhost:${PORT}`);
});
