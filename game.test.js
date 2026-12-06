const test = require("node:test");
const assert = require("node:assert/strict");
const Ludo = require("./game.js");

const Match = Ludo.Match;
const Board = Ludo.Board;

function last(state) {
  return state.log[state.log.length - 1];
}

function piece(state, id) {
  return state.pieces.find((item) => item.id === id);
}

function draw(state, face) {
  const shown = Match.roll(state, face);
  assert.equal(shown.state.turn, state.turn);
  assert.equal(shown.state.awaiting, true);
  assert.equal(shown.state.phase, "order");
  return Match.confirm(shown.state).state;
}

test("highest roll starts", () => {
  let state = Match.fresh();
  state = draw(state, 1);
  state = draw(state, 4);
  state = draw(state, 2);
  state = draw(state, 3);
  assert.equal(state.phase, "play");
  assert.equal(state.turn, 1);
});

test("tied leaders roll again until one remains", () => {
  let state = Match.fresh();
  state = draw(state, 3);
  state = draw(state, 5);
  state = draw(state, 5);
  state = draw(state, 5);
  assert.equal(state.phase, "order");
  assert.deepEqual(state.contenders, [1, 2, 3]);
  assert.match(last(state), /перебрасывают/);
  state = draw(state, 1);
  state = draw(state, 1);
  state = draw(state, 2);
  assert.equal(state.phase, "play");
  assert.equal(state.turn, 3);
  assert.equal(last(state), "Первым ходит Ночные эльфы");
});

test("any piece can land on any cell", () => {
  const state = Object.assign({}, Match.fresh(), {
    phase: "play",
    turn: 0,
    rolled: true,
    steps: [5, 4],
  });
  const cell = Board.track(0, 3).id;
  const first = Match.move(state, "0-0", cell);
  assert.equal(first.ok, true);
  assert.deepEqual(first.state.steps, [5, 4]);
  const second = Match.move(first.state, "1-0", cell);
  assert.equal(second.ok, true);
  assert.equal(second.state.pieces.filter((item) => item.cell === cell).length, 2);
  const hut = Board.cells.find((item) => item.kind === "HUT" && item.side === 0).id;
  const stepCell = Board.cells.find((item) => item.kind === "ROCKET" && item.pips === 1 && item.side === 0).id;
  const sharedHut = Match.move(Match.move(first.state, "0-0", hut).state, "1-0", hut);
  assert.equal(sharedHut.ok, true);
  assert.equal(Match.move(Match.move(first.state, "0-0", stepCell).state, "1-0", stepCell).ok, true);
  const jailed = Match.move(first.state, "1-0", "prison-0");
  assert.equal(jailed.ok, true);
  const out = Match.move(jailed.state, "1-0", Board.track(0, 8).id);
  assert.equal(out.ok, true);
  assert.equal(piece(out.state, "1-0").cell, Board.track(0, 8).id);
  assert.equal(Match.move(first.state, "0-1", "a-0").ok, true);
  assert.equal(Match.move(first.state, "0-2", null).ok, true);
  assert.equal(Match.move(Match.fresh(), "2-0", "start-3").ok, true);
  assert.equal(Match.move(state, "9-9", cell).ok, false);
  assert.equal(Match.move(state, "0-0", "nowhere").ok, false);
  assert.match(last(first.state), /на/);
});

test("a prison holds twelve pieces and refuses the thirteenth", () => {
  let state = Match.fresh();
  const ids = state.pieces.map((item) => item.id);
  for (let index = 0; index < 12; index += 1) {
    const step = Match.move(state, ids[index], "prison-0");
    assert.equal(step.ok, true);
    state = step.state;
  }
  assert.equal(state.pieces.filter((item) => item.cell === "prison-0").length, 12);
  assert.equal(Match.move(state, ids[12], "prison-0").ok, false);
  const marks = Ludo.layout(state.pieces, 0).filter((mark) => mark.piece.cell === "prison-0");
  assert.equal(marks.length, 12);
  for (let left = 0; left < marks.length; left += 1) {
    for (let right = left + 1; right < marks.length; right += 1) {
      const gap = Math.hypot(marks[left].at.x - marks[right].at.x, marks[left].at.y - marks[right].at.y);
      assert.ok(gap >= 0.8);
    }
  }
});

test("double allows another roll and pass moves the turn", () => {
  let state = Object.assign({}, Match.fresh(), { phase: "play", turn: 0 });
  state = Object.assign({}, state, {
    pieces: state.pieces.map((item) => {
      if (item.id === "0-0") return Object.assign({}, item, { cell: Board.track(0, 8).id });
      if (item.id === "0-1") return Object.assign({}, item, { cell: Board.track(0, 9).id });
      return item;
    }),
  });
  assert.equal(Match.pass(state).ok, false);
  state = Match.roll(state, 6, 6).state;
  assert.equal(state.doubles, true);
  assert.equal(Match.pass(state).ok, false);
  assert.equal(Match.again(state).ok, true);
  state = Match.spend(state, 6).state;
  assert.deepEqual(state.steps, [6]);
  assert.equal(Match.canPass(state), false);
  state = Match.again(state).state;
  assert.equal(state.rolled, false);
  state = Match.roll(state, 2, 3).state;
  assert.equal(Match.canPass(state), true);
  assert.equal(Match.again(state).ok, false);
  state = Match.pass(state).state;
  assert.equal(state.turn, 1);
  assert.equal(state.rolled, false);
});

test("a move does not spend the dice and the turn can still pass", () => {
  const from = Board.track(0, 2).id;
  const past = Board.track(0, 11).id;
  let state = Object.assign({}, Match.fresh(), {
    phase: "play",
    turn: 0,
    rolled: true,
    steps: [5, 3],
    pieces: Match.fresh().pieces.map((item) => {
      if (item.id === "0-0") return Object.assign({}, item, { cell: from });
      if (item.id === "1-0") return Object.assign({}, item, { cell: Board.track(0, 8).id });
      return item;
    }),
  });
  const moved = Match.move(state, "0-0", past);
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.state.steps, [5, 3]);
  assert.equal(piece(moved.state, "0-0").cell, past);
  assert.equal(Match.canPass(moved.state), true);
  const handed = Match.pass(moved.state);
  assert.equal(handed.ok, true);
  assert.equal(handed.state.turn, 1);
  assert.equal(handed.state.steps.length, 0);
  assert.doesNotMatch(last(handed.state), /не походил/);
});

test("hut is closed while fourteen is busy", () => {
  const door = Board.track(0, 14).id;
  const hut = Board.cells.find((item) => item.kind === "HUT" && item.side === 0).id;
  assert.equal(Match.hutClosed([{ id: "0-0", seat: 0, cell: hut }, { id: "1-0", seat: 1, cell: door }], hut), true);
  assert.equal(Match.hutClosed([{ id: "0-0", seat: 0, cell: hut }], hut), false);
});

test("loop is eighty distinct cells", () => {
  const start = Board.track(0, 1);
  const seen = new Set([start.id]);
  let cell = start;
  for (let index = 0; index < 79; index += 1) {
    cell = Board.next(cell);
    seen.add(cell.id);
  }
  assert.equal(Board.next(cell).id, start.id);
  assert.equal(seen.size, 80);
});

test("track steps are neighbours", () => {
  let cell = Board.track(0, 1);
  for (let index = 0; index < 80; index += 1) {
    const next = Board.next(cell);
    assert.equal(Math.abs(next.x - cell.x) + Math.abs(next.y - cell.y), 1);
    cell = next;
  }
});

test("center is the bur", () => {
  const bur = Board.cell("bur");
  assert.equal(bur.kind, "BUR");
  assert.equal(Board.label(bur), "Бур");
  assert.equal(bur.x, 10);
  assert.equal(bur.y, 10);
});

test("cells do not share a square", () => {
  const points = Board.cells.map((cell) => `${cell.x},${cell.y}`);
  assert.equal(new Set(points).size, points.length);
});

test("each side has the named squares", () => {
  for (let side = 0; side < 4; side += 1) {
    const sideCells = Board.cells.filter((cell) => cell.side === side);
    assert.equal(sideCells.filter((cell) => cell.kind === "TRACK").length, 20);
    assert.equal(sideCells.filter((cell) => cell.kind === "GOVNO").length, 1);
    assert.equal(sideCells.filter((cell) => cell.kind === "OCHKO").length, 1);
    assert.equal(sideCells.filter((cell) => cell.kind === "HUT").length, 1);
    assert.equal(sideCells.filter((cell) => cell.kind === "ROCKET").length, 6);
    assert.deepEqual(
      sideCells.filter((cell) => cell.kind === "HOME").map((cell) => cell.number).sort((a, b) => a - b),
      [21, 22, 23, 24],
    );
    assert.deepEqual(
      sideCells.filter((cell) => cell.kind === "ROCKET").map((cell) => cell.number).sort((a, b) => a - b),
      [7, 8, 9, 10, 11, 12],
    );
    [ ["GOVNO", 5], ["OCHKO", 17], ["HUT", 14], ["ROCKET", 7], ["ROCKET", 12] ].forEach(([kind, number]) => {
      const track = Board.track(side, number);
      const mark = Board.cells.find((cell) => (
        cell.side === side && cell.kind === kind && (kind !== "ROCKET" || cell.number === number)
      ));
      assert.equal(Math.abs(mark.x - track.x) + Math.abs(mark.y - track.y), 1);
    });
    assert.equal(sideCells.find((cell) => cell.kind === "ROCKET" && cell.number === 7).pips, 1);
    assert.equal(sideCells.find((cell) => cell.kind === "ROCKET" && cell.number === 12).pips, 6);
    const tail = Board.track(side, 20);
    const stretch = sideCells.filter((cell) => cell.kind === "HOME").sort((a, b) => a.number - b.number);
    assert.equal(Math.abs(stretch[0].x - tail.x) + Math.abs(stretch[0].y - tail.y), 1);
    for (let index = 1; index < stretch.length; index += 1) {
      const prev = stretch[index - 1];
      const stepCell = stretch[index];
      assert.equal(Math.abs(stepCell.x - prev.x), 1);
      assert.equal(Math.abs(stepCell.y - prev.y), 1);
    }
  }
});

test("a die that leaves the board skips the turn", () => {
  const state = Match.roll(Object.assign({}, Match.fresh(), { phase: "play", turn: 0 }), 4, 2).state;
  const skipped = Match.fly(state, 1);
  assert.equal(skipped.ok, true);
  assert.equal(skipped.state.turn, 1);
  assert.equal(skipped.state.rolled, false);
  assert.deepEqual(skipped.state.steps, []);
  assert.deepEqual(skipped.state.dice, [4, 2]);
  assert.equal(skipped.state.flown, 1);
  assert.match(last(skipped.state), /вылетел/);
  assert.equal(Match.roll(skipped.state, 3, 3).ok, true);
  assert.equal(Match.maybeFly(state, () => 0.5), null);
  const rare = Match.maybeFly(state, () => 0);
  assert.equal(rare.state.flown, 0);
  assert.equal(rare.state.turn, 1);
});

test("a viewed point comes back to the same place", () => {
  [[0, 0], [14, 10], [-0.45, 20.77], [10, 10], [7.36, 23.48]].forEach(([x, y]) => {
    for (let seat = 0; seat < 4; seat += 1) {
      const seen = Ludo.view(x, y, seat);
      const back = Ludo.unview(seen.x, seen.y, seat);
      assert.ok(Math.abs(back.x - x) < 1e-9);
      assert.ok(Math.abs(back.y - y) < 1e-9);
    }
  });
});

test("own side turns to the bottom", () => {
  const left = Board.track(1, 1);
  const view = Board.view(left.x, left.y, 1);
  const bottom = Board.track(0, 1);
  assert.equal(view.x, bottom.x);
  assert.equal(view.y, bottom.y);
});
