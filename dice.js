(() => {
  const DIE_R = 1.7;
  const PIECE_R = 1.35;
  const MASS = 1;
  const REST = 3.2;
  const SETTLE = 14;
  const FLY = 40;
  const FRICTION = 42;
  const EDGE = DIE_R + 0.9;
  const MIN_PULL = 3.2;
  const MAX_PULL = 28;
  const IMPULSE = 3.5;
  const DIE_RESTITUTION = 0.72;
  const PIECE_RESTITUTION = 0.55;
  const WALL_RESTITUTION = 0.42;
  const DEG = 180 / Math.PI;
  const LAND = {
    1: [720, 0],
    2: [720, -90],
    3: [630, 0],
    4: [810, 0],
    5: [720, 90],
    6: [720, 180],
  };

  const FACE_NORMAL = [
    [1, 0, 0, 1],
    [6, 0, 0, -1],
    [2, 1, 0, 0],
    [5, -1, 0, 0],
    [3, 0, -1, 0],
    [4, 0, 1, 0],
  ];

  function turnX(angle, x, y, z) {
    const rad = angle * Math.PI / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [x, y * c - z * s, y * s + z * c];
  }

  function turnY(angle, x, y, z) {
    const rad = angle * Math.PI / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [x * c + z * s, y, -x * s + z * c];
  }

  function turnZ(angle, x, y, z) {
    const rad = angle * Math.PI / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [x * c - y * s, x * s + y * c, z];
  }

  function faceOf(rx, ry, rz) {
    let best = 1;
    let score = -Infinity;
    FACE_NORMAL.forEach(([value, x, y, z]) => {
      let normal = turnZ(rz || 0, x, y, z);
      normal = turnY(ry, normal[0], normal[1], normal[2]);
      normal = turnX(rx, normal[0], normal[1], normal[2]);
      if (normal[2] > score) {
        score = normal[2];
        best = value;
      }
    });
    return best;
  }

  function poseOf(value) {
    return LAND[value] || LAND[1];
  }

  function blank(x, y, rx, ry) {
    return {
      x, y, vx: 0, vy: 0, rx, ry, rz: 0, wx: 0, wy: 0, wz: 0, value: 0, gone: false,
    };
  }

  function ready(count) {
    if (count <= 1) return [blank(50, 68, 24, 18)];
    return [blank(46, 68, 24, 18), blank(54, 68, 36, -24)];
  }

  function launch(dice, anchor, pull) {
    const dx = pull.x - anchor.x;
    const dy = pull.y - anchor.y;
    const len = Math.hypot(dx, dy);
    if (len < MIN_PULL) return null;
    const speed = Math.min(len, MAX_PULL) * IMPULSE;
    const nx = dx / len;
    const ny = dy / len;
    const px = -ny;
    const py = nx;
    const roll = speed / DIE_R * DEG;
    return dice.map((die, index) => {
      const side = dice.length === 1 ? 0 : (index === 0 ? -1 : 1);
      return {
        x: die.x,
        y: die.y,
        vx: nx * speed + px * side * 3,
        vy: ny * speed + py * side * 3,
        rx: die.rx || 20,
        ry: die.ry || 16,
        rz: die.rz || 0,
        wx: -ny * roll * 0.4 + side * 640,
        wy: -nx * roll * 0.4 - side * 480,
        wz: side * 160,
        hop: 0,
        phase: die.phase || 0,
        value: 0,
        gone: false,
        mass: MASS,
      };
    });
  }

  function copyDie(die) {
    return {
      x: die.x,
      y: die.y,
      vx: die.vx,
      vy: die.vy,
      rx: die.rx,
      ry: die.ry,
      rz: die.rz,
      wx: die.wx,
      wy: die.wy,
      wz: die.wz,
      hop: die.hop || 0,
      phase: die.phase || 0,
      ear: die.ear || 0,
      gap: die.gap || 0,
      value: die.value || 0,
      gone: Boolean(die.gone),
      restingOn: false,
    };
  }

  function knock(list, kind, power, x, y, who) {
    const floor = kind === "roll" ? 0.045 : 0.12;
    if (power < floor) return;
    list.push({
      kind,
      power: Math.min(1, power),
      x,
      y,
      who: who == null ? -1 : who,
    });
  }

  function bouncePair(a, b, knocks) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const min = DIE_R * 2;
    if (dist >= min) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = min - dist;
    a.x -= nx * overlap * 0.5;
    a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5;
    b.y += ny * overlap * 0.5;
    const into = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (into <= 0) return;
    const push = into * (1 + DIE_RESTITUTION) / 2;
    a.vx -= push * nx;
    a.vy -= push * ny;
    b.vx += push * nx;
    b.vy += push * ny;
    const tx = -ny;
    const ty = nx;
    const slip = (a.vx - b.vx) * tx + (a.vy - b.vy) * ty;
    a.wz -= slip * 0.9;
    b.wz += slip * 0.9;
    a.wx += ny * slip * 0.12;
    b.wx -= ny * slip * 0.12;
    const power = Math.min(1, into / 70);
    a.hop = Math.max(a.hop, 3 + power * 7);
    b.hop = Math.max(b.hop, 3 + power * 7);
    a.wz += 28;
    b.wz -= 28;
    knock(knocks, "dice", power, (a.x + b.x) / 2, (a.y + b.y) / 2, -1);
  }

  function bouncePiece(die, piece, knocks) {
    const dx = piece.x - die.x;
    const dy = piece.y - die.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const min = DIE_R + PIECE_R;
    if (dist >= min) return;
    const speed = Math.hypot(die.vx, die.vy);
    if (speed < SETTLE) {
      if (min - dist > 0.45) {
        die.restingOn = true;
        die.vx *= 0.35;
        die.vy *= 0.35;
      }
      return;
    }
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = min - dist;
    die.x -= nx * overlap;
    die.y -= ny * overlap;
    const into = die.vx * nx + die.vy * ny;
    if (into > 0) {
      die.vx -= (1 + PIECE_RESTITUTION) * into * nx;
      die.vy -= (1 + PIECE_RESTITUTION) * into * ny;
      die.wz += (die.vx * ny - die.vy * nx) * 0.85;
      die.wx += ny * into * 0.35;
      die.wy -= nx * into * 0.35;
      const power = Math.min(1, into / 60);
      die.hop = Math.max(die.hop, 4 + power * 8);
      die.wz += 36;
      knock(knocks, "piece", power, die.x, die.y, die.who);
    }
  }

  function offscreen(die) {
    return die.x < -22 || die.x > 122 || die.y < -22 || die.y > 122;
  }

  function step(dice, pieces, dt) {
    const limit = Math.max(0.001, Math.min(dt, 0.05));
    const next = dice.map(copyDie);
    const knocks = [];
    let flown = -1;
    next.forEach((die, index) => {
      if (die.gone) {
        die.x += die.vx * limit;
        die.y += die.vy * limit;
        die.rx += die.wx * limit;
        die.ry += die.wy * limit;
        die.rz += die.wz * limit;
        die.hop = Math.max(0, die.hop - 40 * limit);
        return;
      }
      const speed = Math.hypot(die.vx, die.vy);
      if (speed > 0) {
        const drop = Math.min(speed, FRICTION * limit);
        die.vx -= (die.vx / speed) * drop;
        die.vy -= (die.vy / speed) * drop;
      }
      die.x += die.vx * limit;
      die.y += die.vy * limit;
      const pace = Math.hypot(die.vx, die.vy);
      if (pace > 0.4) {
        const want = pace / DIE_R * DEG;
        die.rx += -(die.vy / pace) * want * limit;
        die.ry += -(die.vx / pace) * want * limit;
        die.phase += want * limit;
      }
      die.rx += die.wx * limit;
      die.ry += die.wy * limit;
      die.rz += die.wz * limit;
      die.phase += Math.hypot(die.wx, die.wy) * limit;
      die.wx *= Math.exp(-2.4 * limit);
      die.wy *= Math.exp(-2.4 * limit);
      die.wz *= Math.exp(-2.4 * limit);
      const taps = Math.floor(die.phase / 90);
      if (taps > 0) {
        die.phase -= taps * 90;
        die.hop = Math.min(9, 2.2 + pace * 0.05);
        die.wz += taps % 2 ? 24 : -24;
      }
      const rollRate = pace > 0.4 ? pace / DIE_R * DEG : 0;
      const spinRate = Math.hypot(die.wx, die.wy);
      const contactRate = Math.max(rollRate * 0.85, spinRate * 0.22);
      die.ear += contactRate * limit;
      if (!die.gap) die.gap = 64 + Math.random() * 48;
      if (die.ear >= die.gap && contactRate > 55) {
        die.ear = 0;
        const slow = contactRate < 170 ? 1.55 : contactRate < 360 ? 1.1 : 0.82;
        die.gap = (46 + Math.random() * 96) * slow;
        const power = Math.min(1, Math.pow(Math.min(pace, 78) / 68, 1.5) * 0.8 + Math.min(spinRate, 520) / 2000);
        knock(knocks, "roll", power, die.x, die.y, index);
      }
      die.hop = Math.max(0, die.hop - 70 * limit);
    });
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < next.length; i += 1) {
        for (let j = i + 1; j < next.length; j += 1) {
          if (next[i].gone || next[j].gone) continue;
          bouncePair(next[i], next[j], knocks);
        }
      }
      next.forEach((die, index) => {
        if (die.gone) return;
        die.who = index;
        pieces.forEach((piece) => bouncePiece(die, piece, knocks));
      });
    }
    next.forEach((die, index) => {
      if (die.gone) return;
      const speed = Math.hypot(die.vx, die.vy);
      const left = die.x < EDGE;
      const right = die.x > 100 - EDGE;
      const top = die.y < EDGE;
      const bottom = die.y > 100 - EDGE;
      if (!left && !right && !top && !bottom) return;
      if (speed > FLY) {
        die.gone = true;
        if (flown < 0) flown = index;
        die.wx = die.vy * 7;
        die.wy = -die.vx * 7;
        die.wz = 220;
        if (left) die.vx = -Math.abs(die.vx) - 10;
        if (right) die.vx = Math.abs(die.vx) + 10;
        if (top) die.vy = -Math.abs(die.vy) - 10;
        if (bottom) die.vy = Math.abs(die.vy) + 10;
        knocks.push({ kind: "wall", power: 1, x: die.x, y: die.y, who: index });
        return;
      }
      if (left) {
        die.x = EDGE;
        die.vx = Math.abs(die.vx) * WALL_RESTITUTION;
      }
      if (right) {
        die.x = 100 - EDGE;
        die.vx = -Math.abs(die.vx) * WALL_RESTITUTION;
      }
      if (top) {
        die.y = EDGE;
        die.vy = Math.abs(die.vy) * WALL_RESTITUTION;
      }
      if (bottom) {
        die.y = 100 - EDGE;
        die.vy = -Math.abs(die.vy) * WALL_RESTITUTION;
      }
      die.hop = Math.max(die.hop, Math.min(9, 3 + speed * 0.05));
      die.wz += 40;
      knock(knocks, "wall", Math.min(1, 0.35 + speed / 80), die.x, die.y, index);
    });
    const moving = next.some((die) => {
      if (die.gone) return !offscreen(die);
      return Math.hypot(die.vx, die.vy) > REST || Math.hypot(die.wx, die.wy) > 70;
    });
    const leftBoard = next.some((die) => die.gone);
    const foul = !moving && !leftBoard && next.some((die) => die.restingOn);
    if (!moving) {
      next.forEach((die) => {
        if (die.gone) return;
        die.vx = 0;
        die.vy = 0;
        die.wx = 0;
        die.wy = 0;
        die.wz = 0;
        die.hop = 0;
        die.value = faceOf(die.rx, die.ry, die.rz);
        const pose = poseOf(die.value);
        die.rx = pose[0];
        die.ry = pose[1];
        die.rz = 0;
      });
    }
    return { dice: next, moving, foul, flown, knocks };
  }

  const api = { DIE_R, ready, launch, step, faceOf, poseOf };
  const root = typeof globalThis !== "undefined" ? globalThis : window;
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Dice = api;
})();
