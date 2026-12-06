(function (root) {
  const FILES = {
    roll: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `/audio/roll-${n}.wav`),
    table: [1, 2, 3].map((n) => `/audio/table-${n}.wav`),
    dice: [1, 2, 3, 4].map((n) => `/audio/dice-${n}.wav`),
    wall: [1, 2, 3, 4].map((n) => `/audio/wall-${n}.wav`),
    piece: [1, 2, 3].map((n) => `/audio/piece-${n}.wav`),
    stop: [1, 2, 3, 4].map((n) => `/audio/stop-${n}.wav`),
  };
  const BODY = { roll: 0.32, table: 0.4, dice: 0.48, wall: 0.44, piece: 0.36, stop: 0.26 };
  const bank = {};
  const recent = {};
  const lastAt = {};
  const energy = [0, 0];
  const held = [false, false];
  const live = new Set();
  let ctx = null;
  let primed = false;
  let voices = 0;

  function prime(context) {
    if (!context) return;
    ctx = context;
    if (primed) return;
    primed = true;
    Object.keys(FILES).forEach((name) => {
      bank[name] = [];
      FILES[name].forEach((url, index) => {
        fetch(url).then((response) => {
          if (!response.ok) throw new Error(url);
          return response.arrayBuffer();
        }).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => {
          bank[name][index] = buffer;
        }).catch(() => {});
      });
    });
  }

  function poolName(hit) {
    if (hit.kind === "roll" && hit.power > 0.62) return "table";
    if (hit.kind === "stop" && hit.power < 0.4) return "roll";
    return FILES[hit.kind] ? hit.kind : "roll";
  }

  function pick(name, who) {
    const pool = (bank[name] || []).filter(Boolean);
    if (!pool.length) return null;
    const key = `${name}:${who}`;
    const ban = new Set([recent[key], recent.last].filter(Boolean));
    const bag = pool.filter((buffer) => !ban.has(buffer));
    const choice = (bag.length ? bag : pool)[Math.floor(Math.random() * (bag.length || pool.length))];
    recent[key] = choice;
    recent.last = choice;
    return choice;
  }

  function loudness(kind, power) {
    const shaped = Math.pow(Math.max(0.02, Math.min(1, power)), 1.55);
    let gain = (BODY[kind] || 0.3) * shaped;
    if (voices >= 2) gain *= 0.72;
    if (voices >= 4) gain *= 0.68;
    return Math.min(0.4, Math.max(0.0002, gain));
  }

  function play(hit) {
    if (!ctx || !hit || !hit.kind) return;
    if (voices >= 7) return;
    if (voices >= 5 && hit.kind === "roll") return;
    const now = performance.now();
    const key = `${hit.kind}:${Math.round(hit.x || 50)}:${Math.round(hit.y || 50)}`;
    const gap = hit.kind === "roll" ? 32 : 55;
    if (now - (lastAt[key] || 0) < gap) return;
    const name = poolName(hit);
    const buffer = pick(name, hit.who == null ? -1 : hit.who);
    if (!buffer) return;
    lastAt[key] = now;
    const kind = name;
    const loud = loudness(kind, hit.power || 0);
    const rate = Math.max(0.94, Math.min(1.12, (kind === "piece" ? 1.06 : kind === "wall" ? 0.97 : 1) * (0.985 + Math.random() * 0.03)));
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    const when = ctx.currentTime + Math.random() * 0.012 + (hit.who === 1 ? 0.006 : 0);
    const dur = buffer.duration / rate;
    src.buffer = buffer;
    src.playbackRate.value = rate;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(loud, when + 0.004);
    const release = when + Math.max(0.02, dur - 0.018);
    if (release > when + 0.008) gain.gain.setValueAtTime(loud, release);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.012);
    src.connect(gain);
    try {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.32, Math.min(0.32, ((hit.x || 50) - 50) / 120));
      gain.connect(pan);
      pan.connect(ctx.destination);
    } catch (error) {
      gain.connect(ctx.destination);
    }
    src.start(when);
    src.stop(when + dur + 0.03);
    voices += 1;
    live.add(src);
    src.onended = () => {
      live.delete(src);
      voices = Math.max(0, voices - 1);
    };
  }

  function hear(result) {
    if (!ctx || !result) return;
    (result.dice || []).forEach((die, index) => {
      const speed = Math.hypot(die.vx || 0, die.vy || 0);
      const spin = Math.hypot(die.wx || 0, die.wy || 0);
      const moving = !die.gone && (speed > 3.2 || spin > 70);
      if (moving) {
        energy[index] = speed + spin * 0.02;
        held[index] = true;
        return;
      }
      if (!held[index] || die.gone) return;
      const left = energy[index] || 0;
      held[index] = false;
      energy[index] = 0;
      if (left > 14) play({ kind: "stop", power: left > 30 ? 0.5 : 0.2, x: die.x, y: die.y, who: index });
    });
    (result.knocks || []).forEach((hit) => play(hit));
  }

  function hush() {
    live.forEach((src) => {
      try { src.stop(); } catch (error) {}
    });
    live.clear();
    voices = 0;
    energy[0] = 0;
    energy[1] = 0;
    held[0] = false;
    held[1] = false;
  }

  root.DiceAudio = { prime, hear, hush };
})(typeof globalThis !== "undefined" ? globalThis : this);
