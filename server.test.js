process.env.LUDO_COUNT_MS = "400";
process.env.LUDO_GRACE_MS = "400";
process.env.LUDO_HOLD_MS = "2000";
const http = require("http");
const test = require("node:test");
const assert = require("node:assert/strict");
const { server, clipLive } = require("./server.js");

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
  const rolled = await post(port, `/api/rooms/${room}/roll`, {
    token: first,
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
  assert.equal(falling.data.seats[0].ready, true);
  assert.equal((await post(port, `/api/rooms/${hangId}/hold`, { token: watch.body.token })).status, 200);
  const longer = await waitHang((item) => item.type === "presence" && item.data.seats[0].filled && item.data.seats[0].left > falling.data.seats[0].left);
  assert.ok(longer.data.seats[0].left > falling.data.seats[0].left);
  await new Promise((resolve) => setTimeout(resolve, 2800));
  const again = await post(port, `/api/rooms/${hangId}/join`, { name: "Снова", token: hangToken });
  assert.notEqual(again.body.token, hangToken);
  assert.equal(again.body.seats[0].ready, false);
  assert.equal(again.body.seats[1].name, "Жду");
  watchReq.destroy();
});
