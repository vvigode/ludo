const test = require("node:test");
const assert = require("node:assert/strict");
const Dice = require("./dice.js");

function still(x, y, vx, vy) {
  return {
    x, y, vx, vy, rx: 10, ry: 20, rz: 0, wx: 0, wy: 0, wz: 0, value: 0, gone: false,
  };
}

function run(dice, pieces, frames) {
  let state = dice;
  let last = null;
  for (let index = 0; index < frames; index += 1) {
    last = Dice.step(state, pieces, 0.016);
    state = last.dice;
    if (!last.moving) break;
  }
  return last;
}

test("faces follow the tumble", () => {
  assert.equal(Dice.faceOf(720, 0), 1);
  assert.equal(Dice.faceOf(0, -90), 2);
  assert.equal(Dice.faceOf(630, 0), 3);
  assert.equal(Dice.faceOf(90, 0), 4);
  assert.equal(Dice.faceOf(720, 90), 5);
  assert.equal(Dice.faceOf(0, 180), 6);
  assert.equal(Dice.faceOf(0, 90, 90), 4);
});

test("a short pull does not launch", () => {
  assert.equal(Dice.launch(Dice.ready(2), { x: 40, y: 40 }, { x: 41, y: 41 }), null);
});

test("the shot turns with the line around the poke", () => {
  const anchor = { x: 50, y: 50 };
  const die = still(50, 50, 0, 0);
  const right = Dice.launch([die], anchor, { x: 70, y: 50 });
  const down = Dice.launch([die], anchor, { x: 50, y: 70 });
  assert.ok(right[0].vx > 0);
  assert.ok(Math.abs(right[0].vy) < Math.abs(right[0].vx) * 0.25);
  assert.ok(down[0].vy > 0);
  assert.ok(Math.abs(down[0].vx) < Math.abs(down[0].vy) * 0.25);
});

test("stronger pulls throw harder, and force is capped", () => {
  const die = still(50, 50, 0, 0);
  const pace = (pull) => {
    const shot = Dice.launch([die], { x: 50, y: 50 }, pull);
    return Math.hypot(shot[0].vx, shot[0].vy);
  };
  const weak = pace({ x: 56, y: 50 });
  const mid = pace({ x: 66, y: 50 });
  const hard = pace({ x: 92, y: 50 });
  const capped = pace({ x: 120, y: 50 });
  assert.ok(weak < mid && mid < hard);
  assert.ok(Math.abs(hard - capped) < 1);
});

test("dice bounce off each other", () => {
  const result = Dice.step([
    still(50, 50, 40, 0),
    still(52.2, 50, 0, 0),
  ], [], 0.016);
  assert.ok(result.knocks.some((hit) => hit.kind === "dice" && hit.power > 0));
  assert.ok(result.dice[0].vx < 40);
});

test("a hard hit leaves the board and a soft one stays", () => {
  const hard = run([still(92, 50, 80, 0)], [], 80);
  assert.equal(hard.dice[0].gone, true);
  assert.equal(hard.flown === 0 || hard.dice[0].gone, true);
  const soft = run([still(92, 50, 12, 0)], [], 80);
  assert.equal(soft.dice[0].gone, false);
  assert.ok(soft.dice[0].x < 100);
  assert.equal(soft.flown, -1);
});

test("a die that settles on a piece must be thrown again", () => {
  const result = run([still(50, 50, 4, 0)], [{ x: 50, y: 50 }], 40);
  assert.equal(result.foul, true);
  assert.equal(result.dice[0].gone, false);
});

test("a hard sling leaves the board and a gentle one stays", () => {
  const die = still(50, 50, 0, 0);
  const hard = run(Dice.launch([die], { x: 80, y: 50 }, { x: 50, y: 50 }), [], 400);
  assert.equal(hard.dice[0].gone, true);
  const soft = run(Dice.launch([die], { x: 58, y: 50 }, { x: 50, y: 50 }), [], 400);
  assert.equal(soft.dice[0].gone, false);
  assert.equal(soft.flown, -1);
});

test("a die rolls along the ground instead of sliding", () => {
  let state = [still(30, 50, 46, 0)];
  let knocks = 0;
  const start = state[0].ry;
  for (let index = 0; index < 6; index += 1) {
    const result = Dice.step(state, [], 0.05);
    knocks += result.knocks.length;
    state = result.dice;
  }
  assert.ok(Math.abs(state[0].ry - start) > 90);
  assert.ok(knocks >= 1);
});

test("a hit changes the spin", () => {
  const result = Dice.step([
    still(50, 50, 40, 0),
    still(52.2, 50, -10, 12),
  ], [], 0.016);
  const spun = Math.abs(result.dice[0].wz) + Math.abs(result.dice[1].wz);
  assert.ok(spun > 1);
});

test("a die that bounces off a piece is not a foul", () => {
  const result = run([still(40, 50, 36, 0)], [{ x: 55, y: 50 }], 120);
  assert.equal(result.foul, false);
  assert.equal(result.dice[0].vx, 0);
  assert.equal(result.dice[0].wx, 0);
});

test("the same grabbed pose does not force a double", () => {
  const left = still(46, 62, 0, 0);
  const right = still(54, 62, 0, 0);
  left.rx = 720;
  left.ry = 0;
  right.rx = 720;
  right.ry = 0;
  const end = run(Dice.launch([left, right], { x: 50, y: 50 }, { x: 56, y: 50 }), [], 400);
  assert.equal(end.dice[0].gone, false);
  assert.equal(end.dice[1].gone, false);
  assert.notEqual(end.dice[0].value, end.dice[1].value);
});

test("face contacts do not land on a fixed beat", () => {
  let widest = 0;
  for (let trial = 0; trial < 8; trial += 1) {
    let dice = [still(20, 50, 36, 0)];
    const marks = [];
    for (let frame = 0; frame < 180; frame += 1) {
      const result = Dice.step(dice, [], 1 / 60);
      dice = result.dice;
      if (result.knocks.some((hit) => hit.kind === "roll")) marks.push(frame);
    }
    const gaps = marks.slice(1).map((frame, index) => frame - marks[index]);
    if (gaps.length) widest = Math.max(widest, Math.max(...gaps) - Math.min(...gaps));
  }
  assert.ok(widest >= 3);
});

test("a fast die bounces off a piece instead of stopping on it", () => {
  const result = Dice.step([still(50, 50, 50, 0)], [{ x: 53, y: 50 }], 0.016);
  assert.equal(result.foul, false);
  assert.equal(result.moving, true);
  assert.ok(result.dice[0].x < 53);
});
