process.env.LUDO_COUNT_MS = "400";
process.env.LUDO_GRACE_MS = "400";
process.env.LUDO_HOLD_MS = "2000";
process.env.LUDO_VOTE_MS = "400";
process.env.LUDO_DB = require("path").join(require("os").tmpdir(), `ludo-${process.pid}.sqlite`);
process.env.LUDO_ACCOUNTS = require("path").join(require("os").tmpdir(), `ludo-accounts-${process.pid}.json`);
const http = require("http");
const test = require("node:test");
const assert = require("node:assert/strict");
const { server, clipLive, reload, storedRoom } = require("./server.js");

function post(port, path, body) {
  const data = JSON.stringify(body || {});
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      path,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data),
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = {};
        try { parsed = text ? JSON.parse(text) : {}; } catch (error) { parsed = { raw: text }; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on("error", reject);
    req.end(data);
  });
}

function get(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: "127.0.0.1", port, path }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {} });
      });
    }).on("error", reject);
  });
}

test("a live throw is a small pose, not junk", () => {
  const die = { x: 12, y: 22, rx: 1.2, ry: 2, rz: 0, hop: 0, vx: 0, vy: 0, wx: 0, wy: 0 };
  const aim = clipLive({
    kind: "aim",
    anchor: { x: 10.04, y: 20 },
    pull: { x: 40, y: 80.26 },
    dice: [die],
  });
  assert.equal(aim.anchor.x, 10);
  assert.equal(aim.pull.y, 80.3);
  assert.equal(aim.dice.length, 1);
  assert.equal(clipLive({ kind: "clear" }), null);
  assert.equal(clipLive({ kind: "aim", anchor: { x: 1, y: 1 }, pull: { x: 2, y: 2 } }), undefined);
  assert.equal(clipLive({ kind: "drag", piece: "nope", x: 1, y: 1 }), undefined);
  assert.equal(clipLive({ kind: "nope" }), undefined);
});

test("the other seats see the pull, then only the finished roll", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const created = await post(port, "/api/rooms", { name: "A" });
  const room = created.body.roomId;
  const first = created.body.token;
  const same = await post(port, `/api/rooms/${room}/join`, { name: "Другой", token: first });
  assert.equal(same.status, 200);
  assert.equal(same.body.token, first);
  assert.equal(same.body.you, 0);
  assert.equal(same.body.seats[0].name, "A");
  assert.equal(same.body.seats.filter((seat) => seat.filled).length, 1);
  const second = (await post(port, `/api/rooms/${room}/join`, { name: "B" })).body.token;
  const seatC = (await post(port, `/api/rooms/${room}/join`, { name: "C" })).body.token;
  const seatD = (await post(port, `/api/rooms/${room}/join`, { name: "D" })).body.token;
  const events = [];
  let buf = "";
  const req = http.get({
    hostname: "127.0.0.1",
    port,
    path: `/api/rooms/${room}/stream?token=${second}`,
  }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk) => {
      buf += chunk;
      let cut;
      while ((cut = buf.indexOf("\n\n")) >= 0) {
        const raw = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        if (!raw.trim() || raw.startsWith(":")) continue;
        const type = (raw.match(/^event: (.*)$/m) || [])[1] || "message";
        const dataLine = raw.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
        if (!dataLine) continue;
        events.push({ type, data: JSON.parse(dataLine) });
      }
    });
  });
  t.after(() => {
    req.destroy();
    return new Promise((resolve) => server.close(resolve));
  });
  const wait = async (pred) => {
    for (let i = 0; i < 40; i += 1) {
      const found = events.find(pred);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("no event");
  };
  for (const token of [first, second, seatC, seatD]) {
    assert.equal((await post(port, `/api/rooms/${room}/ready`, { token })).status, 200);
  }
  await wait((item) => item.type === "message" && item.data.game);
  const away = await post(port, `/api/rooms/${room}/presence`, { token: second, away: true });
  assert.equal(away.status, 200);
  const marked = await wait((item) => item.type === "presence" && item.data.seats && item.data.seats[1].presence === "away");
  assert.equal(marked.data.seats[1].presence, "away");
  const die = { x: 40, y: 50, rx: 10, ry: 20, rz: 0, hop: 0, vx: 0, vy: 0, wx: 0, wy: 0 };
  const stranger = await post(port, `/api/rooms/${room}/live`, {
    token: second,
    g: 1,
    kind: "aim",
    anchor: { x: 30, y: 40 },
    pull: { x: 50, y: 60 },
    dice: [die],
  });
  assert.equal(stranger.status, 409);
  const aim = await post(port, `/api/rooms/${room}/live`, {
    token: first,
    g: 1,
    kind: "aim",
    anchor: { x: 30, y: 40 },
    pull: { x: 55, y: 70 },
    dice: [die],
  });
  assert.equal(aim.status, 200);
  const live = await wait((item) => item.type === "live" && item.data.live && item.data.live.kind === "aim");
  assert.equal(live.data.seat, 0);
  assert.equal(live.data.live.pull.x, 55);
  const before = events.length;
  assert.equal((await post(port, `/api/rooms/${room}/live`, {
    token: first,
    g: 3,
    kind: "aim",
    anchor: { x: 30, y: 40 },
    pull: { x: 48, y: 62 },
    dice: [die],
  })).status, 200);
  const rolled = await post(port, `/api/rooms/${room}/roll`, {
    token: first,
    g: 1,
    faces: [4],
    flown: null,
    poses: [Object.assign({}, die, { x: 63, y: 41 })],
  });
  assert.equal(rolled.status, 200);
  const settled = await wait((item) => item.type === "message" && item.data.game && item.data.game.awaiting);
  assert.equal(settled.data.rest.seat, 0);
  assert.equal(settled.data.rest.dice[0].x, 63);
  const stale = await post(port, `/api/rooms/${room}/live`, {
    token: first,
    g: 2,
    kind: "fly",
    dice: [Object.assign({}, die, { x: 80 })],
    knocks: [],
  });
  assert.equal(stale.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(events.slice(before).some((item) => item.type === "live" && item.data.live && item.data.live.kind === "fly"), false);
  const afterStale = events.length;
  assert.equal((await post(port, `/api/rooms/${room}/live`, {
    token: first,
    g: 3,
    kind: "drag",
    piece: "0-0",
    x: 22,
    y: 33,
  })).status, 200);
  const followedThrow = await wait((item) => item.type === "live" && item.data.live && item.data.live.kind === "drag" && item.data.live.x === 22);
  assert.equal(followedThrow.data.seat, 0);
  assert.equal((await post(port, `/api/rooms/${room}/live`, {
    token: first,
    g: 1,
    kind: "drag",
    piece: "0-0",
    x: 9,
    y: 9,
  })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(events.slice(afterStale).some((item) => item.data.live && item.data.live.x === 9), false);
  assert.equal((await post(port, `/api/rooms/${room}/pass`, { token: first })).status, 200);
  const next = await post(port, `/api/rooms/${room}/live`, {
    token: second,
    g: 1,
    kind: "aim",
    anchor: { x: 20, y: 30 },
    pull: { x: 44, y: 66 },
    dice: [die],
  });
  assert.equal(next.status, 200);
  const followed = await wait((item) => item.type === "live" && item.data.seat === 1 && item.data.live && item.data.live.kind === "aim");
  assert.equal(followed.data.live.pull.x, 44);

  const fresh = await post(port, "/api/rooms", { name: "Семён" });
  const code = fresh.body.roomId;
  const host = fresh.body.token;
  const guest = await post(port, `/api/rooms/${code}/join`, { name: "Гость" });
  const left = await post(port, `/api/rooms/${code}/leave`, { token: host });
  assert.equal(left.status, 200);
  const stayed = await post(port, `/api/rooms/${code}/join`, { name: "Гость", token: guest.body.token });
  assert.equal(stayed.body.you, 1);
  assert.equal(stayed.body.game, null);
  assert.equal(stayed.body.seats[0].filled, false);
  assert.equal(stayed.body.seats[1].name, "Гость");
  const returned = await post(port, `/api/rooms/${code}/join`, { name: "Семён" });
  assert.equal(returned.body.you, 0);
  assert.equal(returned.body.seats[0].name, "Семён");

  const home = await post(port, "/api/rooms", { name: "Семён" });
  const phone = await post(port, `/api/rooms/${home.body.roomId}/join`, { name: "семён" });
  assert.equal(phone.status, 200);
  assert.equal(phone.body.you, 0);
  assert.notEqual(phone.body.token, home.body.token);
  assert.equal(phone.body.seats.filter((seat) => seat.filled).length, 1);
  const leftover = await post(port, `/api/rooms/${home.body.roomId}/join`, { name: "Гость", token: home.body.token });
  assert.equal(leftover.body.you, 1);
  const third = await post(port, `/api/rooms/${home.body.roomId}/join`, { name: "В" });
  const fourth = await post(port, `/api/rooms/${home.body.roomId}/join`, { name: "Г" });
  assert.equal(fourth.body.game, null);
  const tokens = [phone.body.token, leftover.body.token, third.body.token, fourth.body.token];
  for (const token of tokens) {
    assert.equal((await post(port, `/api/rooms/${home.body.roomId}/ready`, { token })).status, 200);
  }
  assert.equal((await post(port, `/api/rooms/${home.body.roomId}/ready`, { token: fourth.body.token })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const early = await post(port, `/api/rooms/${home.body.roomId}/pause`, { token: fourth.body.token });
  assert.equal(early.status, 409);
  assert.equal((await post(port, `/api/rooms/${home.body.roomId}/ready`, { token: fourth.body.token })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 600));
  const held = await post(port, `/api/rooms/${home.body.roomId}/pause`, { token: fourth.body.token });
  assert.equal(held.status, 200);
  assert.equal(held.body.paused, true);
  assert.ok(held.body.game);
  const blocked = await post(port, `/api/rooms/${home.body.roomId}/roll`, {
    token: tokens[held.body.game.turn],
    faces: [4],
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "Пауза");
  const released = await post(port, `/api/rooms/${home.body.roomId}/pause`, { token: phone.body.token });
  assert.equal(released.body.paused, false);

  const hang = await post(port, "/api/rooms", { name: "Инкогнито" });
  const hangId = hang.body.roomId;
  const hangToken = hang.body.token;
  const watch = await post(port, `/api/rooms/${hangId}/join`, { name: "Жду" });
  const hangEvents = [];
  let hangBuf = "";
  const watchReq = http.get({
    hostname: "127.0.0.1",
    port,
    path: `/api/rooms/${hangId}/stream?token=${watch.body.token}`,
  }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk) => {
      hangBuf += chunk;
      let cut;
      while ((cut = hangBuf.indexOf("\n\n")) >= 0) {
        const raw = hangBuf.slice(0, cut);
        hangBuf = hangBuf.slice(cut + 2);
        if (!raw.trim() || raw.startsWith(":")) continue;
        const type = (raw.match(/^event: (.*)$/m) || [])[1] || "message";
        const dataLine = raw.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
        if (!dataLine) continue;
        hangEvents.push({ type, data: JSON.parse(dataLine) });
      }
    });
  });
  const ghostReq = http.get({
    hostname: "127.0.0.1",
    port,
    path: `/api/rooms/${hangId}/stream?token=${hangToken}`,
  }, (res) => { res.resume(); });
  const waitHang = async (pred) => {
    for (let i = 0; i < 50; i += 1) {
      const found = hangEvents.find(pred);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error("no hang event");
  };
  await waitHang((item) => item.type === "presence" && item.data.seats[0].presence === "online");
  assert.equal((await post(port, `/api/rooms/${hangId}/ready`, { token: hangToken })).status, 200);
  const flagged = await waitHang((item) => item.type === "presence" && item.data.seats[0].ready);
  assert.equal(flagged.data.seats[0].ready, true);
  ghostReq.destroy();
  const falling = await waitHang((item) => item.type === "presence" && item.data.seats[0].presence === "offline" && item.data.seats[0].left > 0);
  assert.equal(falling.data.seats[0].ready, false);
  assert.equal((await post(port, `/api/rooms/${hangId}/hold`, { token: watch.body.token })).status, 200);
  const longer = await waitHang((item) => item.type === "presence" && item.data.seats[0].filled && item.data.seats[0].left > falling.data.seats[0].left);
  assert.ok(longer.data.seats[0].left > falling.data.seats[0].left);
  await new Promise((resolve) => setTimeout(resolve, 2800));
  const again = await post(port, `/api/rooms/${hangId}/join`, { name: "Снова", token: hangToken });
  assert.notEqual(again.body.token, hangToken);
  assert.equal(again.body.seats[0].ready, false);
  assert.equal(again.body.seats[1].name, "Жду");
  watchReq.destroy();

  const made = await post(port, "/api/rooms", {
    name: "Семён",
    account: "accsemyon1",
    avatar: "data:image/jpeg;base64,qq",
  });
  const table = made.body.roomId;
  assert.equal(made.body.seats[0].hue, "#2f7a28");
  assert.equal(made.body.seats[0].avatar, "data:image/jpeg;base64,qq");
  const takenNick = await post(port, "/api/rooms", { name: "семён", account: "accsemyon2" });
  assert.equal(takenNick.status, 409);
  const ownNick = await post(port, "/api/rooms", { name: "Семён", account: "accsemyon1" });
  assert.equal(ownNick.status, 200);
  const anya = await post(port, `/api/rooms/${table}/join`, { name: "Аня" });
  assert.equal(anya.body.seats[1].hue, "#1d6ea8");
  const clash = await post(port, `/api/rooms/${table}/color`, { token: anya.body.token, color: "#2f7a28" });
  assert.equal(clash.status, 409);
  const swap = await post(port, `/api/rooms/${table}/color`, { token: made.body.token, color: "#5b3d9e" });
  assert.equal(swap.status, 200);
  const seen = await post(port, `/api/rooms/${table}/join`, { name: "Семён", token: made.body.token });
  assert.equal(seen.body.seats[0].hue, "#5b3d9e");
  const borya = await post(port, `/api/rooms/${table}/join`, { name: "Боря" });
  const vera = await post(port, `/api/rooms/${table}/join`, { name: "Вера" });
  const players = [made.body.token, anya.body.token, borya.body.token, vera.body.token];
  for (const player of players) {
    assert.equal((await post(port, `/api/rooms/${table}/ready`, { token: player })).status, 200);
  }
  await new Promise((resolve) => setTimeout(resolve, 900));
  let last = null;
  for (let index = 0; index < 4; index += 1) {
    last = await post(port, `/api/rooms/${table}/move`, {
      token: made.body.token,
      piece: `0-${index}`,
      cell: `h-0-${21 + index}`,
    });
    assert.equal(last.status, 200, last.body.error);
  }
  assert.equal(last.body.won, 0);
  const board = await get(port, "/api/board");
  const row = board.body.list.find((item) => item.nick === "Семён");
  assert.ok(row);
  assert.equal(row.wins, 1);

  const locked = await post(port, "/api/rooms", { name: "Замок", account: "acclock01", password: "тайна" });
  assert.equal(locked.status, 200);
  assert.equal(locked.body.password, undefined);
  assert.equal((await post(port, `/api/rooms/${locked.body.roomId}/join`, { name: "Гость", account: "accguest01" })).status, 403);
  assert.equal((await post(port, `/api/rooms/${locked.body.roomId}/join`, { name: "Замок", password: "нет" })).status, 403);
  const back = await post(port, `/api/rooms/${locked.body.roomId}/join`, { token: locked.body.token });
  assert.equal(back.status, 200);
  assert.equal(back.body.you, 0);
  const visitor = await post(port, `/api/rooms/${locked.body.roomId}/join`, { name: "Гость", account: "accguest01", password: "тайна" });
  assert.equal(visitor.status, 200);
  assert.equal(visitor.body.you, 1);

  const parked = await post(port, "/api/rooms", { name: "Парк", account: "accpark01" });
  assert.equal(parked.status, 200);
  const parkId = parked.body.roomId;
  assert.equal((await post(port, `/api/rooms/${parkId}/ready`, { token: parked.body.token })).status, 200);
  const stream = await new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path: `/api/rooms/${parkId}/stream?token=${parked.body.token}` }, (res) => {
      res.once("data", () => resolve(req));
    });
    req.on("error", reject);
  });
  assert.equal((await post(port, `/api/rooms/${parkId}/presence`, { token: parked.body.token, away: true })).status, 200);
  const hidden = await post(port, `/api/rooms/${parkId}/join`, { token: parked.body.token });
  assert.equal(hidden.body.seats[0].ready, false);
  assert.equal((await post(port, `/api/rooms/${parkId}/presence`, { token: parked.body.token, away: false })).status, 200);
  assert.equal((await post(port, `/api/rooms/${parkId}/join`, { token: parked.body.token })).body.seats[0].ready, false);
  assert.equal((await post(port, `/api/rooms/${parkId}/ready`, { token: parked.body.token })).status, 200);
  assert.equal((await post(port, `/api/rooms/${parkId}/menu`, { token: parked.body.token })).status, 200);
  assert.equal((await post(port, `/api/rooms/${parkId}/join`, { token: parked.body.token })).body.seats[0].ready, false);
  stream.destroy();
  await new Promise((resolve) => setTimeout(resolve, 700));
  const kept = await post(port, `/api/rooms/${parkId}/join`, { token: parked.body.token });
  assert.equal(kept.status, 200);
  assert.equal(kept.body.you, 0);
  assert.equal(kept.body.seats[0].ready, false);
  assert.equal(kept.body.seats[0].presence, "away");

  const listed = await get(port, "/api/rooms");
  assert.equal(listed.status, 200);
  const lockedRow = listed.body.rooms.find((item) => item.id === locked.body.roomId);
  const openRow = listed.body.rooms.find((item) => item.id === parked.body.roomId);
  assert.ok(lockedRow);
  assert.equal(lockedRow.locked, true);
  assert.equal(lockedRow.free, 2);
  assert.equal(lockedRow.password, undefined);
  assert.equal(typeof lockedRow.age, "number");
  assert.ok(openRow);
  assert.equal(openRow.locked, false);
  assert.equal(openRow.free, 3);

  const keptStream = await new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path: `/api/rooms/${parkId}/stream?token=${parked.body.token}` }, (res) => {
      res.once("data", () => resolve(req));
    });
    req.on("error", reject);
  });
  keptStream.destroy();
  assert.equal((await post(port, `/api/rooms/${parkId}/join`, { token: parked.body.token })).status, 200);
  assert.equal(storedRoom(parkId).id, parkId);

  const lonely = await post(port, "/api/rooms", { name: "Пусто" });
  assert.equal((await post(port, `/api/rooms/${lonely.body.roomId}/leave`, { token: lonely.body.token })).status, 200);
  assert.equal((await post(port, `/api/rooms/${lonely.body.roomId}/join`, { name: "Пусто", token: lonely.body.token })).status, 404);
  assert.equal(storedRoom(lonely.body.roomId), null);

  const quiet = await post(port, "/api/rooms", { name: "Тишина" });
  const mates = [quiet.body.token];
  for (const name of ["Нора", "Илья", "Оля"]) {
    const joined = await post(port, `/api/rooms/${quiet.body.roomId}/join`, { name });
    assert.equal(joined.status, 200, joined.body.error);
    mates.push(joined.body.token);
  }
  for (const player of mates) {
    assert.equal((await post(port, `/api/rooms/${quiet.body.roomId}/ready`, { token: player })).status, 200);
  }
  await new Promise((resolve) => setTimeout(resolve, 700));
  const playing = await post(port, `/api/rooms/${quiet.body.roomId}/join`, { token: quiet.body.token });
  assert.ok(playing.body.game);
  const gameStream = await new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path: `/api/rooms/${quiet.body.roomId}/stream?token=${quiet.body.token}` }, (res) => {
      res.once("data", () => resolve(req));
    });
    req.on("error", reject);
  });
  gameStream.destroy();
  assert.equal((await post(port, `/api/rooms/${quiet.body.roomId}/join`, { token: quiet.body.token })).status, 200);
  assert.equal((await post(port, `/api/rooms/${table}/vote`, { token: made.body.token, seat: 1, yes: true })).status, 409);

  const bench = await post(port, "/api/rooms", { name: "Судья" });
  const victim = await post(port, `/api/rooms/${bench.body.roomId}/join`, { name: "Мишень" });
  assert.equal(victim.status, 200);
  assert.equal((await post(port, `/api/rooms/${bench.body.roomId}/vote`, { token: bench.body.token, seat: 0, yes: true })).status, 400);
  assert.equal((await post(port, `/api/rooms/${bench.body.roomId}/vote`, { token: bench.body.token, seat: 1, yes: true })).status, 200);
  const freed = await post(port, `/api/rooms/${bench.body.roomId}/join`, { token: bench.body.token });
  assert.equal(freed.body.seats[1].filled, false);

  const hall = await post(port, "/api/rooms", { name: "Стол" });
  const side = await post(port, `/api/rooms/${hall.body.roomId}/join`, { name: "Левый" });
  const edge = await post(port, `/api/rooms/${hall.body.roomId}/join`, { name: "Правый" });
  assert.equal((await post(port, `/api/rooms/${hall.body.roomId}/vote`, { token: side.body.token, seat: 2, yes: true })).status, 200);
  const openVote = await post(port, `/api/rooms/${hall.body.roomId}/join`, { token: hall.body.token });
  assert.equal(openVote.body.vote.seat, 2);
  assert.equal(openVote.body.vote.need, 2);
  assert.equal((await post(port, `/api/rooms/${hall.body.roomId}/vote`, { token: hall.body.token, seat: 2, yes: false })).status, 200);
  const spared = await post(port, `/api/rooms/${hall.body.roomId}/join`, { token: edge.body.token });
  assert.equal(spared.body.seats[2].filled, true);
  assert.equal(spared.body.vote, null);
  assert.equal((await post(port, `/api/rooms/${hall.body.roomId}/vote`, { token: side.body.token, seat: 2, yes: true })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const expired = await post(port, `/api/rooms/${hall.body.roomId}/join`, { token: hall.body.token });
  assert.equal(expired.body.vote, null);
  assert.equal(expired.body.seats[2].filled, true);

  reload();
  const restored = await post(port, `/api/rooms/${bench.body.roomId}/join`, { token: bench.body.token });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.seats[0].name, "Судья");
  assert.equal(restored.body.seats[1].filled, false);
  const keptWin = await get(port, "/api/board");
  assert.equal(keptWin.body.list.find((item) => item.nick === "Семён").wins, 1);
  assert.equal((await post(port, `/api/rooms/${locked.body.roomId}/join`, { name: "Чужой", account: "accstranger1" })).status, 403);
  assert.equal(storedRoom(bench.body.roomId).seats[0].name, "Судья");
});
