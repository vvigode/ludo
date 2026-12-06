(function (root) {
  const Seats = {
    count: 4,
    pieces: 4,
    names: ["Орки", "Нежить", "Люди", "Ночные эльфы"],
  };

  const COLORS = [
    { id: "orc", name: "Орки" },
    { id: "undead", name: "Нежить" },
    { id: "human", name: "Люди" },
    { id: "elf", name: "Ночные эльфы" },
  ];

  function mod(value, size) {
    return ((value % size) + size) % size;
  }

  function readInt(text) {
    if (!/^-?\d+$/.test(text)) return null;
    return Number(text);
  }

  function place(side, at) {
    let x = at.x;
    let y = at.y;
    for (let turn = 0; turn < side; turn += 1) {
      const nx = 20 - y;
      const ny = x;
      x = nx;
      y = ny;
    }
    return { x, y };
  }

  function square(side, id, kind, number, pips, at) {
    return { id, side, kind, number, pips, x: at.x, y: at.y };
  }

  function labelOf(cell) {
    if (cell.kind === "BUR") return "Бур";
    const who = Seats.names[cell.side];
    if (cell.kind === "TRACK") return cell.number === 10 ? `${who}, 10, полёт` : `${who}, ${cell.number}`;
    if (cell.kind === "HOME") return `${who}, дом ${cell.number}`;
    if (cell.kind === "ROCKET") return `${who}, ракета ${cell.pips}`;
    if (cell.kind === "GOVNO") return `${who}, говно`;
    if (cell.kind === "OCHKO") return `${who}, очко`;
    if (cell.kind === "HUT") return `${who}, домик`;
    return "Бур";
  }

  function buildCells() {
    const out = [];
    for (let side = 0; side < Seats.count; side += 1) {
      for (let number = 1; number <= 20; number += 1) {
        const at = place(side, { x: 21 - number, y: 20 });
        out.push(square(side, `t-${side}-${number}`, "TRACK", number, 0, at));
      }
      const inner = (number) => place(side, { x: 21 - number, y: 19 });
      out.push(square(side, `g-${side}`, "GOVNO", 5, 6, inner(5)));
      out.push(square(side, `o-${side}`, "OCHKO", 17, 1, inner(17)));
      out.push(square(side, `k-${side}`, "HUT", 14, 0, inner(14)));
      for (let index = 0; index < 6; index += 1) {
        const number = 7 + index;
        out.push(square(side, `r-${side}-${number}`, "ROCKET", number, index + 1, inner(number)));
      }
      const stretch = [
        [21, { x: 1, y: 19 }],
        [22, { x: 2, y: 18 }],
        [23, { x: 3, y: 17 }],
        [24, { x: 4, y: 16 }],
      ];
      stretch.forEach(([number, at]) => {
        out.push(square(side, `h-${side}-${number}`, "HOME", number, 0, place(side, at)));
      });
    }
    out.push({ id: "bur", side: -1, kind: "BUR", number: 0, pips: 0, x: 10, y: 10 });
    return out;
  }

  const cells = buildCells();
  const byId = new Map(cells.map((cell) => [cell.id, cell]));

  function viewPoint(x, y, seat) {
    let cx = x;
    let cy = y;
    const turns = mod(seat, Seats.count);
    for (let turn = 0; turn < turns; turn += 1) {
      const nx = cy;
      const ny = 20 - cx;
      cx = nx;
      cy = ny;
    }
    return { x: cx, y: cy };
  }

  function unviewPoint(x, y, seat) {
    let cx = x;
    let cy = y;
    const turns = mod(seat, Seats.count);
    for (let turn = 0; turn < turns; turn += 1) {
      const nx = 20 - cy;
      const ny = cx;
      cx = nx;
      cy = ny;
    }
    return { x: cx, y: cy };
  }

  const Board = {
    cells,
    cell(id) {
      return byId.get(id) || null;
    },
    track(side, number) {
      return byId.get(`t-${side}-${number}`);
    },
    next(cell) {
      const side = cell.number < 20 ? cell.side : (cell.side + 1) % Seats.count;
      const number = cell.number < 20 ? cell.number + 1 : 1;
      return Board.track(side, number);
    },
    view: viewPoint,
    unview: unviewPoint,
    label: labelOf,
  };

  function fresh() {
    const pieces = [];
    for (let seat = 0; seat < Seats.count; seat += 1) {
      for (let index = 0; index < Seats.pieces; index += 1) {
        pieces.push({ id: `${seat}-${index}`, seat, cell: null });
      }
    }
    return {
      phase: "order",
      turn: 0,
      contenders: [0, 1, 2, 3],
      rolls: [-1, -1, -1, -1],
      dice: [],
      steps: [],
      rolled: false,
      doubles: false,
      flown: null,
      awaiting: false,
      log: [`Жеребьёвка. Бросает ${Seats.names[0]}`],
      pieces,
      names: Seats.names.slice(),
    };
  }

  function copy(state, patch) {
    return Object.assign({}, state, patch);
  }

  function nameOf(state, seat) {
    const names = state.names;
    if (names && names[seat]) return names[seat];
    return Seats.names[seat];
  }

  function step(state, ok, note) {
    return { state, ok, note };
  }

  function known(cell) {
    if (cell == null) return true;
    if (String(cell).startsWith("prison-")) {
      const seat = readInt(String(cell).slice("prison-".length));
      return seat != null && seat >= 0 && seat < Seats.count;
    }
    if (String(cell).startsWith("start-")) {
      const seat = readInt(String(cell).slice("start-".length));
      return seat != null && seat >= 0 && seat < Seats.count;
    }
    if (String(cell).startsWith("a-")) {
      const side = readInt(String(cell).slice("a-".length));
      return side != null && side >= 0 && side < Seats.count;
    }
    return Board.cell(cell) != null;
  }

  function placeName(cell) {
    if (cell == null) return "за полем";
    const text = String(cell);
    if (text.startsWith("prison-")) {
      const seat = readInt(text.slice("prison-".length));
      return seat == null ? "тюрьма" : `тюрьма ${Seats.names[seat]}`;
    }
    if (text.startsWith("start-")) {
      const seat = readInt(text.slice("start-".length));
      return seat == null ? "старт" : `старт ${Seats.names[seat]}`;
    }
    if (text.startsWith("a-")) {
      const side = readInt(text.slice("a-".length));
      return side == null ? "ракета 0" : `${Seats.names[side]}, ракета 0`;
    }
    const at = Board.cell(text);
    return at ? labelOf(at) : "некуда";
  }

  function hint(state) {
    if (state.phase === "order") {
      if (state.awaiting) return `Жеребьёвка. ${nameOf(state, state.turn)}: ${state.dice[0]}. Нажми Дальше`;
      return `Жеребьёвка. Бросает ${nameOf(state, state.turn)}. Возьми кубик и натяни`;
    }
    const who = nameOf(state, state.turn);
    if (!state.rolled) return `Ход: ${who}. Возьми кубики и натяни бросок`;
    if (state.steps.length) {
      const listed = state.steps.join(" и ");
      return `Ход: ${who}. Кубики ${listed}. Фишку можно поставить куда угодно`;
    }
    return state.doubles ? `Ход: ${who}. Дубль, брось ещё раз` : `Ход: ${who}. Можно передать ход`;
  }

  function rollOff(state, die) {
    if (die == null || die < 1 || die > 6) return step(state, false, "Нет кубика");
    if (state.awaiting) return step(state, false, "Сначала нажми Дальше");
    const index = state.contenders.indexOf(state.turn);
    if (index < 0 || index >= state.rolls.length) return step(state, false, "Сейчас не бросок");
    const rolls = state.rolls.slice();
    rolls[index] = die;
    const log = state.log.concat(`${nameOf(state, state.turn)}: ${die}`);
    const next = copy(state, { rolls, dice: [die], log, awaiting: true });
    return step(next, true, hint(next));
  }

  function canConfirm(state) {
    return Boolean(state && state.phase === "order" && state.awaiting);
  }

  function confirm(state) {
    if (!canConfirm(state)) return step(state, false, "Сначала брось кубик");
    const rolls = state.rolls;
    const pending = state.contenders.findIndex((_, at) => rolls[at] < 0);
    if (pending >= 0) {
      const next = copy(state, { turn: state.contenders[pending], awaiting: false, dice: [] });
      return step(next, true, hint(next));
    }
    const best = Math.max.apply(null, rolls);
    const winners = state.contenders.filter((_, at) => rolls[at] === best);
    if (winners.length === 1) {
      const first = winners[0];
      const next = copy(state, {
        phase: "play",
        turn: first,
        contenders: [],
        rolls: [],
        dice: [],
        rolled: false,
        doubles: false,
        flown: null,
        awaiting: false,
        log: state.log.concat(`Первым ходит ${nameOf(state, first)}`),
      });
      return step(next, true, hint(next));
    }
    const names = winners.map((seat) => nameOf(state, seat)).join(" и ");
    const next = copy(state, {
      turn: winners[0],
      contenders: winners,
      rolls: winners.map(() => -1),
      dice: [],
      awaiting: false,
      log: state.log.concat(`${names} перебрасывают`),
    });
    return step(next, true, hint(next));
  }

  function roll(state, ...dice) {
    if (state.phase === "order") return rollOff(state, dice[0]);
    if (state.rolled || state.steps.length) return step(state, false, "Кубики уже брошены");
    if (dice.length !== 2 || dice.some((face) => face < 1 || face > 6)) return step(state, false, "Нужны два кубика");
    const doubles = dice[0] === dice[1];
    const line = `${nameOf(state, state.turn)} бросил ${dice[0]} и ${dice[1]}${doubles ? ", дубль" : ""}`;
    const next = copy(state, {
      dice: dice.slice(),
      steps: dice.slice(),
      rolled: true,
      doubles,
      flown: null,
      log: state.log.concat(line),
    });
    return step(next, true, hint(next));
  }

  function spend(state, face) {
    if (state.phase !== "play" || !state.rolled) return step(state, false, "Сначала брось кубики");
    const at = state.steps.indexOf(face);
    if (at < 0) return step(state, false, "Такого шага нет");
    const left = state.steps.slice();
    left.splice(at, 1);
    const next = copy(state, {
      steps: left,
      log: state.log.concat(`${nameOf(state, state.turn)} походил ${face}`),
    });
    return step(next, true, hint(next));
  }

  function canAgain(state) {
    return state.phase === "play" && state.rolled && state.doubles;
  }

  function again(state) {
    if (!canAgain(state)) {
      const note = "Ещё бросок только после дубля";
      return step(state, false, note);
    }
    const next = copy(state, {
      dice: [],
      steps: [],
      rolled: false,
      doubles: false,
      flown: null,
      log: state.log.concat(`${nameOf(state, state.turn)} бросает ещё раз`),
    });
    return step(next, true, hint(next));
  }

  function canPass(state) {
    return state.phase === "play" && state.rolled && !state.doubles;
  }

  function pass(state) {
    if (state.phase !== "play") return step(state, false, "Сначала жеребьёвка");
    if (!state.rolled) return step(state, false, "Сначала брось кубики");
    if (state.doubles) return step(state, false, "Дубль: брось ещё раз");
    const nextSeat = (state.turn + 1) % Seats.count;
    const line = `Ход перешёл к ${nameOf(state, nextSeat)}`;
    const next = copy(state, {
      turn: nextSeat,
      dice: [],
      steps: [],
      rolled: false,
      doubles: false,
      flown: null,
      log: state.log.concat(line),
    });
    return step(next, true, hint(next));
  }

  function fly(state, index) {
    if (state.phase !== "play" || !state.rolled) return step(state, false, "Сначала брось кубики");
    if (index < 0 || index >= state.dice.length) return step(state, false, "Нет такого кубика");
    const nextSeat = (state.turn + 1) % Seats.count;
    const next = copy(state, {
      turn: nextSeat,
      steps: [],
      rolled: false,
      doubles: false,
      flown: index,
      log: state.log.concat(`${nameOf(state, state.turn)}: кубик вылетел с поля. Ход перешёл к ${nameOf(state, nextSeat)}`),
    });
    return step(next, true, hint(next));
  }

  function maybeFly(state, random) {
    if (state.phase !== "play" || !state.rolled || state.dice.length < 2) return null;
    if (random() >= 0.012) return null;
    return fly(state, Math.floor(random() * state.dice.length));
  }

  function move(state, pieceId, cell) {
    const piece = state.pieces.find((item) => item.id === pieceId);
    if (!piece) return step(state, false, "Нет такой фишки");
    if (piece.cell === cell) return step(state, true, placeName(cell));
    if (!known(cell)) return step(state, false, "Такой клетки нет");
    if (String(cell).startsWith("prison-")) {
      const inside = state.pieces.filter((item) => item.cell === cell && item.id !== pieceId).length;
      if (inside >= 12) return step(state, false, "В тюрьме уже 12 фишек");
    }
    const index = readInt(piece.id.slice(piece.id.indexOf("-") + 1));
    const who = `${nameOf(state, piece.seat)} ${(index == null ? 0 : index) + 1}`;
    const line = `${who}: ${placeName(piece.cell)} на ${placeName(cell)}`;
    const pieces = state.pieces.map((item) => (item.id === pieceId ? { id: item.id, seat: item.seat, cell } : item));
    const next = copy(state, { pieces, log: state.log.concat(line) });
    return step(next, true, hint(next));
  }

  function hutClosed(pieces, cell) {
    const hut = cell ? Board.cell(cell) : null;
    if (!hut || hut.kind !== "HUT") return false;
    return pieces.some((piece) => {
      const at = piece.cell ? Board.cell(piece.cell) : null;
      return Boolean(at && at.kind === "TRACK" && at.side === hut.side && at.number === 14);
    });
  }

  function cleanName(value, fallback) {
    const name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 16);
    return name || fallback;
  }

  function createGame(options) {
    const state = fresh();
    const given = Array.isArray(options) ? options : options && options.names;
    if (!given) return state;
    const names = [0, 1, 2, 3].map((seat) => cleanName(given[seat], Seats.names[seat]));
    state.names = names;
    state.log = [`Жеребьёвка. Бросает ${names[0]}`];
    return state;
  }

  function spot(owner, x, y, viewer) {
    let cx = x;
    let cy = y;
    for (let turn = 0; turn < mod(owner, 4); turn += 1) {
      const nx = 20 - cy;
      const ny = cx;
      cx = nx;
      cy = ny;
    }
    return viewPoint(cx, cy, viewer);
  }

  function zoneBox(owner, viewer, id, left, top, right, bottom) {
    const a = spot(owner, left, top, viewer);
    const b = spot(owner, right, bottom, viewer);
    return {
      id,
      owner,
      left: Math.min(a.x, b.x),
      top: Math.min(a.y, b.y),
      right: Math.max(a.x, b.x),
      bottom: Math.max(a.y, b.y),
    };
  }

  function zones(viewer) {
    const list = [];
    for (let owner = 0; owner < Seats.count; owner += 1) {
      list.push(zoneBox(owner, viewer, `start-${owner}`, -0.45, 20.77, 3.76, 21.82));
      list.push(zoneBox(owner, viewer, `prison-${owner}`, 4.08, 20.77, 7.36, 23.48));
      list.push(zoneBox(owner, viewer, null, -0.45, 22.1, 3.76, 23.0));
    }
    for (let side = 0; side < Seats.count; side += 1) {
      const at = arrowAt(side, viewer);
      list.push({
        id: `a-${side}`,
        owner: side,
        left: at.x - 0.42,
        top: at.y - 0.42,
        right: at.x + 0.42,
        bottom: at.y + 0.42,
      });
    }
    return list;
  }

  function arrowAt(side, viewer) {
    const six = Board.track(side, 6);
    const seven = Board.track(side, 7);
    const pip = cells.find((cell) => cell.side === side && cell.kind === "ROCKET" && cell.pips === 1);
    const x = six.y === seven.y ? six.x : pip.x;
    const y = six.y === seven.y ? pip.y : six.y;
    return viewPoint(x, y, viewer);
  }

  function layout(pieces, viewer) {
    const marks = [];
    const placed = new Map();
    pieces.forEach((piece) => {
      if (piece.cell == null) return;
      const group = placed.get(piece.cell) || [];
      group.push(piece);
      placed.set(piece.cell, group);
    });
    placed.forEach((group, id) => {
      const ordered = group.slice().sort((a, b) => (a.id < b.id ? -1 : 1));
      if (id.startsWith("prison-")) {
        const owner = readInt(id.slice("prison-".length));
        const columns = Math.min(4, ordered.length);
        const rows = Math.ceil(ordered.length / columns);
        const pitch = 0.82;
        const x0 = 5.72 - ((columns - 1) * pitch) / 2;
        const y0 = 22.125 - ((rows - 1) * pitch) / 2;
        ordered.forEach((piece, index) => {
          const column = index % columns;
          const row = Math.floor(index / columns);
          marks.push({ piece, at: spot(owner, x0 + column * pitch, y0 + row * pitch, viewer) });
        });
        return;
      }
      if (id.startsWith("start-")) {
        const owner = readInt(id.slice("start-".length));
        ordered.forEach((piece, index) => {
          marks.push({ piece, at: spot(owner, 0.08 + (index % 4) * 1.05, 21.3, viewer) });
        });
        return;
      }
      if (id.startsWith("a-")) {
        const side = readInt(id.slice("a-".length));
        const at = arrowAt(side, viewer);
        ordered.forEach((piece, index) => {
          const column = index % 3;
          const row = Math.floor(index / 3);
          marks.push({ piece, at: { x: at.x + (column - 1) * 0.2, y: at.y + row * 0.18 } });
        });
        return;
      }
      const cell = Board.cell(id);
      if (!cell) return;
      if (cell.kind === "BUR") {
        ordered.forEach((piece, index) => {
          const column = index % 4;
          const row = Math.floor(index / 4);
          marks.push({ piece, at: viewPoint(8.3 + column * 1.2, 9.6 + row * 1.15, viewer) });
        });
        return;
      }
      const at = viewPoint(cell.x, cell.y, viewer);
      const many = cell.kind === "GOVNO" || cell.kind === "OCHKO" || (cell.kind === "ROCKET" && cell.pips === 6);
      ordered.forEach((piece, index) => {
        const shift = many
          ? { x: (index % 3 - 1) * 0.22, y: Math.floor(index / 3) * 0.2 }
          : { x: (index - (ordered.length - 1) / 2) * 0.22, y: 0 };
        marks.push({ piece, at: { x: at.x + shift.x, y: at.y + shift.y } });
      });
    });
    const yard = new Map();
    pieces.forEach((piece) => {
      if (piece.cell != null) return;
      const group = yard.get(piece.seat) || [];
      group.push(piece);
      yard.set(piece.seat, group);
    });
    yard.forEach((group, owner) => {
      group.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).forEach((piece, index) => {
        marks.push({ piece, at: spot(owner, 0.08 + index * 1.05, 22.55, viewer) });
      });
    });
    return marks;
  }

  function arrows(viewer) {
    const lines = [];
    for (let side = 0; side < Seats.count; side += 1) {
      const six = Board.track(side, 6);
      const seven = Board.track(side, 7);
      const pip = cells.find((cell) => cell.side === side && cell.kind === "ROCKET" && cell.pips === 1);
      const a = viewPoint(six.x, six.y, viewer);
      const n = viewPoint(seven.x, seven.y, viewer);
      const p = viewPoint(pip.x, pip.y, viewer);
      const ax = n.x - a.x;
      const ay = n.y - a.y;
      const along = Math.hypot(ax, ay) || 0.001;
      const ux = ax / along;
      const uy = ay / along;
      const ix = p.x - n.x;
      const iy = p.y - n.y;
      const inward = Math.hypot(ix, iy) || 0.001;
      const vx = ix / inward;
      const vy = iy / inward;
      const start = { x: a.x + vx * 0.46, y: a.y + vy * 0.46 };
      const corner = { x: a.x + vx * 0.86, y: a.y + vy * 0.86 };
      const reach = (p.x - corner.x) * ux + (p.y - corner.y) * uy - 0.46;
      const end = { x: corner.x + ux * reach, y: corner.y + uy * reach };
      lines.push([start, corner, end]);
    }
    return lines;
  }

  function flight(viewer) {
    return [0, 1, 2, 3].map((side) => {
      const cell = Board.track(side, 10);
      return viewPoint(cell.x, cell.y, viewer);
    });
  }

  const Match = {
    fresh,
    roll,
    confirm,
    canConfirm,
    spend,
    canAgain,
    again,
    canPass,
    pass,
    fly,
    maybeFly,
    move,
    hint,
    placeName,
    hutClosed,
  };

  const api = {
    COLORS,
    Seats,
    Board,
    Match,
    SPAN: 28.4,
    ORIGIN: 4.2,
    createGame,
    roll,
    confirm,
    canConfirm,
    move,
    spend,
    pass,
    fly,
    maybeFly,
    again,
    hint,
    canPass,
    canAgain,
    placeName,
    hutClosed,
    layout,
    zones,
    arrows,
    flight,
    view: viewPoint,
    unview: unviewPoint,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  root.Ludo = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
