(() => {
  const PIPS = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 3, 6, 2, 5, 8],
  };

  const screenMenu = document.querySelector("#menu");
  const screenLobby = document.querySelector("#lobby");
  const screenTable = document.querySelector("#table");
  const boardGrid = document.querySelector("#grid");
  const boardEl = document.querySelector("#board");
  const boardWrap = document.querySelector("#board-wrap");
  const boardStage = document.querySelector("#board-stage");
  const dockEl = document.querySelector("#table .dock");
  const boardView = { scale: 1, x: 0, y: 0 };
  const boardPointers = new Map();
  const boardPad = { x: 16, y: 36 };
  let boardGesture = null;
  let boardTap = null;
  const BOARD_MIN = 1;
  const BOARD_MAX = 3.2;
  function readBoardPad() {
    const style = getComputedStyle(boardWrap);
    boardPad.x = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    boardPad.y = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  }
  function boardFit() {
    return Math.max(1, Math.min(boardWrap.clientWidth - boardPad.x, boardWrap.clientHeight - boardPad.y));
  }
  new ResizeObserver(() => {
    readBoardPad();
    const width = boardFit();
    if (width < 2) return;
    const room = boardEl.closest(".felt").getBoundingClientRect().width;
    dockEl.style.width = `${Math.round(Math.min(width + 20, room))}px`;
    clampBoardView();
    applyBoardView();
  }).observe(boardWrap);
  const felt = document.querySelector(".felt");
  const embers = document.createElement("canvas");
  embers.className = "embers";
  embers.setAttribute("aria-hidden", "true");
  felt.prepend(embers);
  let sparks = null;
  const diceBox = document.querySelector("#dice");
  const statusLine = document.querySelector("#status");
  const faces = ["south", "west", "north", "east"];
  const CREST = {
    orc: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 18c1-7 3-10 5-10s4 3 5 10c-2-2-3-3-5-3s-3 1-5 3z"/><path fill="currentColor" d="M5 8l3 5-2 1-2-5zm14 0-3 5 2 1 2-5z"/></svg>',
    undead: '<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 5a6 6 0 1 0 .01 12.01A6 6 0 0 0 12 5zm-2.2 4.2a1.15 1.15 0 1 0 .01 0zm4.4 0a1.15 1.15 0 1 0 .01 0zM9 14h6v1.2H9z"/></svg>',
    human: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3 19 6v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/></svg>',
    elf: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M15 4a8 8 0 1 0 5.2 12.2A6.5 6.5 0 1 1 15 4z"/></svg>',
  };
  let audioOn = true;
  try { audioOn = localStorage.getItem("ludo-sound") !== "0"; } catch (error) { audioOn = true; }
  let audioCtx = null;
  const logLine = document.querySelector("#log");
  const noticeLine = document.querySelector("#notice");
  const passButton = document.querySelector("#pass");
  const extraButton = document.querySelector("#extra");
  const rulesBox = document.querySelector("#rules");

  let mode = "local";
  let leaving = false;
  let game = null;
  let token = "";
  let roomId = "";
  let you = 0;
  let roster = [];
  let vote = null;
  let won = -1;
  const PALETTE = [
    "#2f7a28", "#1d6ea8", "#c9a227", "#8a245c",
    "#d4652f", "#5b3d9e", "#c43b3b", "#148f86",
    "#6b4423", "#3a5fcd", "#7a8f2a", "#d45a8a",
    "#0e6b4f", "#8b3a2f", "#4c6a8a", "#a67c2d",
  ];
  let seenStamp = -1;
  let source = null;
  let busy = false;
  let picked = "";
  let aimed = false;
  let hand = null;
  let landed = null;
  let swallow = false;
  let drag = null;
  let flyFrame = 0;
  let gesture = 1;
  let watch = null;
  let lobbyTick = 0;
  let countUntil = 0;
  let countPulse = 0;
  let paused = false;
  let turnWatch = null;
  let liveQueued = null;
  let liveTimer = 0;
  const sling = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  sling.setAttribute("class", "sling");
  sling.setAttribute("viewBox", "0 0 100 100");
  sling.setAttribute("aria-hidden", "true");
  const slingArrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
  slingArrow.setAttribute("d", "M0-1.7H11V-3.6L19 0 11 3.6V1.7H0Z");
  sling.append(slingArrow);
  sling.style.display = "none";

  function show(name) {
    document.documentElement.classList.remove("resume");
    screenMenu.hidden = name !== "menu";
    screenLobby.hidden = name !== "lobby";
    screenTable.hidden = name !== "table";
    syncChrome(name);
    if (name !== "table") {
      turnWatch = null;
      resetBoardView();
    }
    if (name === "menu") {
      loadLadder();
      paintResume();
    }
  }

  function applyBoardView() {
    const px = boardFit() * boardView.scale;
    boardStage.style.width = `${px}px`;
    boardStage.style.height = `${px}px`;
    boardStage.style.setProperty("--die", `${(px * 0.9 / Ludo.SPAN).toFixed(2)}px`);
    boardStage.style.transform = `translate(calc(-50% + ${boardView.x}px), calc(-50% + ${boardView.y}px))`;
  }

  function resetBoardView() {
    boardView.scale = 1;
    boardView.x = 0;
    boardView.y = 0;
    boardGesture = null;
    boardPointers.clear();
    applyBoardView();
  }

  function clampBoardView() {
    if (boardView.scale <= BOARD_MIN + 0.001) {
      boardView.scale = BOARD_MIN;
      boardView.x = 0;
      boardView.y = 0;
      return;
    }
    const wrap = boardWrap.getBoundingClientRect();
    const size = boardFit() * boardView.scale;
    const maxX = Math.max(0, (size - wrap.width) / 2 + 48);
    const maxY = Math.max(0, (size - wrap.height) / 2 + 48);
    boardView.x = Math.min(maxX, Math.max(-maxX, boardView.x));
    boardView.y = Math.min(maxY, Math.max(-maxY, boardView.y));
  }

  function zoomBoardAt(clientX, clientY, nextScale) {
    const wrap = boardWrap.getBoundingClientRect();
    const cx = clientX - wrap.left - wrap.width / 2;
    const cy = clientY - wrap.top - wrap.height / 2;
    const prev = boardView.scale;
    const scale = Math.min(BOARD_MAX, Math.max(BOARD_MIN, nextScale));
    if (prev < 0.001) return;
    boardView.x = cx - (cx - boardView.x) * (scale / prev);
    boardView.y = cy - (cy - boardView.y) * (scale / prev);
    boardView.scale = scale;
    clampBoardView();
    applyBoardView();
  }

  function stopPlayPointers() {
    if (drag && drag.node) {
      drag.node.classList.remove("dragging", "picked");
      try { drag.node.releasePointerCapture(drag.pointer); } catch (error) {}
    }
    if (drag) {
      drag = null;
      picked = "";
      publishLive({ kind: "clear" }, true);
      beginGesture();
      renderTable();
    }
    if (hand && (hand.phase === "aim" || hand.phase === "held")) {
      hideSling();
      hand.phase = "ready";
      boardEl.classList.remove("carrying");
      paintDice(hand.dice, false);
      publishLive({ kind: "clear" }, true);
      beginGesture();
    }
  }

  function boardPoint(event) {
    return { x: event.clientX, y: event.clientY };
  }

  function boardMid(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function boardDist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function boardInteractive(event) {
    const node = event.target && event.target.closest ? event.target.closest(".piece, .die3d") : null;
    return Boolean(node);
  }

  function onBoardViewDown(event) {
    if (screenTable.hidden) return;
    boardPointers.set(event.pointerId, boardPoint(event));
    if (boardPointers.size >= 2) {
      event.preventDefault();
      event.stopPropagation();
      stopPlayPointers();
      const pts = [...boardPointers.values()];
      boardGesture = {
        mode: "pinch",
        scale: boardView.scale,
        x: boardView.x,
        y: boardView.y,
        dist: Math.max(1, boardDist(pts[0], pts[1])),
        mid: boardMid(pts[0], pts[1]),
      };
      return;
    }
    if (boardView.scale > BOARD_MIN + 0.02 && !boardInteractive(event) && !(hand && (hand.phase === "held" || hand.phase === "aim"))) {
      boardGesture = {
        mode: "pan",
        pointer: event.pointerId,
        x: boardView.x,
        y: boardView.y,
        at: boardPoint(event),
        moved: false,
      };
      try { boardWrap.setPointerCapture(event.pointerId); } catch (error) {}
    }
  }

  function onBoardViewMove(event) {
    if (!boardPointers.has(event.pointerId) && !boardGesture) return;
    if (boardPointers.has(event.pointerId)) boardPointers.set(event.pointerId, boardPoint(event));
    if (boardGesture && boardGesture.mode === "pinch" && boardPointers.size >= 2) {
      event.preventDefault();
      event.stopPropagation();
      const pts = [...boardPointers.values()];
      const mid = boardMid(pts[0], pts[1]);
      const dist = Math.max(1, boardDist(pts[0], pts[1]));
      const scale = Math.min(BOARD_MAX, Math.max(BOARD_MIN, boardGesture.scale * (dist / boardGesture.dist)));
      const wrap = boardWrap.getBoundingClientRect();
      const ox = boardGesture.mid.x - wrap.left - wrap.width / 2;
      const oy = boardGesture.mid.y - wrap.top - wrap.height / 2;
      const cx = mid.x - wrap.left - wrap.width / 2;
      const cy = mid.y - wrap.top - wrap.height / 2;
      boardView.scale = scale;
      boardView.x = cx - (ox - boardGesture.x) * (scale / boardGesture.scale);
      boardView.y = cy - (oy - boardGesture.y) * (scale / boardGesture.scale);
      clampBoardView();
      applyBoardView();
      return;
    }
    if (boardGesture && boardGesture.mode === "pan" && event.pointerId === boardGesture.pointer) {
      const at = boardPoint(event);
      const dx = at.x - boardGesture.at.x;
      const dy = at.y - boardGesture.at.y;
      if (Math.hypot(dx, dy) > 6) boardGesture.moved = true;
      if (!boardGesture.moved) return;
      event.preventDefault();
      event.stopPropagation();
      boardView.x = boardGesture.x + dx;
      boardView.y = boardGesture.y + dy;
      clampBoardView();
      applyBoardView();
    }
  }

  function onBoardViewUp(event) {
    const was = boardGesture;
    boardPointers.delete(event.pointerId);
    if (was && was.mode === "pan" && event.pointerId === was.pointer) {
      boardGesture = null;
      try { boardWrap.releasePointerCapture(event.pointerId); } catch (error) {}
    }
    if (was && was.mode === "pinch") {
      if (boardPointers.size >= 2) {
        const pts = [...boardPointers.values()];
        boardGesture = {
          mode: "pinch",
          scale: boardView.scale,
          x: boardView.x,
          y: boardView.y,
          dist: Math.max(1, boardDist(pts[0], pts[1])),
          mid: boardMid(pts[0], pts[1]),
        };
      } else {
        boardGesture = null;
      }
    }
    if (boardPointers.size === 0 && event.type === "pointerup" && !(was && was.moved) && !boardInteractive(event)) {
      const now = performance.now();
      const at = boardPoint(event);
      if (boardTap && now - boardTap.at < 280 && Math.hypot(at.x - boardTap.x, at.y - boardTap.y) < 28) {
        boardTap = null;
        if (boardView.scale > BOARD_MIN + 0.05) resetBoardView();
        else zoomBoardAt(at.x, at.y, 2);
        return;
      }
      boardTap = { at: now, x: at.x, y: at.y };
    }
  }

  function onBoardWheel(event) {
    if (screenTable.hidden) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomBoardAt(event.clientX, event.clientY, boardView.scale * step);
  }

  function bridge() {
    return window.WebApp || null;
  }

  function haptic(style) {
    const app = bridge();
    if (!app || !app.HapticFeedback) return;
    if (app.platform !== "ios" && app.platform !== "android") return;
    const allowed = ["soft", "light", "medium", "heavy", "rigid"];
    app.HapticFeedback.impactOccurred(allowed.includes(style) ? style : "light");
  }

  function onBack() {
    toMenu();
  }

  function paintResume() {
    const button = document.querySelector("#resume");
    const code = String(roomId || savedRoom() || "").toUpperCase();
    const kept = code && ((roomId === code && token) || savedSeat(code));
    button.hidden = !kept;
    if (kept) button.textContent = `Вернуться в ${code}`;
  }

  async function toMenu() {
    if (mode === "online" && roomId && token) {
      try { await api(`/api/rooms/${roomId}/menu`, { token }); } catch (error) {}
    }
    if (source) source.close();
    show("menu");
  }

  async function releaseOther(nextCode) {
    const code = String(savedRoom() || "").toUpperCase();
    const next = String(nextCode || "").toUpperCase();
    if (!code || code === next) return;
    const kept = savedSeat(code);
    if (!kept) return;
    try { await api(`/api/rooms/${code}/leave`, { token: kept }); } catch (error) {}
    forgetSeat(code);
    if (roomId === code) {
      roomId = "";
      token = "";
    }
  }

  function syncChrome(screen) {
    const app = bridge();
    if (!app) return;
    if (app.BackButton) {
      if (!onBack.bound) {
        app.BackButton.onClick(onBack);
        onBack.bound = true;
      }
      if (screen === "menu") app.BackButton.hide();
      else app.BackButton.show();
    }
    if (screen === "table" && app.enableClosingConfirmation) app.enableClosingConfirmation();
    else if (app.disableClosingConfirmation) app.disableClosingConfirmation();
  }

  function applyBox(width, height) {
    const w = Number(width);
    const h = Number(height);
    if (!(w > 0) || !(h > 0)) return;
    document.documentElement.style.setProperty("--app-w", `${w}px`);
    document.documentElement.style.setProperty("--app-h", `${h}px`);
  }

  function fitViewport() {
    const view = window.visualViewport;
    applyBox(view ? view.width : window.innerWidth, view ? view.height : window.innerHeight);
    drawCosmos();
    const app = bridge();
    if (!app || !app.getViewportSize) return;
    app.getViewportSize().then((size) => {
      applyBox(size && size.width, size && size.height);
      drawCosmos();
    }).catch(() => {});
  }

  function pauseApp() {
    document.documentElement.classList.toggle("app-hidden", document.hidden);
    document.querySelectorAll(".hero-gif").forEach((img) => {
      const next = document.hidden || portraitStill ? img.dataset.poster : img.dataset.play;
      if (next && img.getAttribute("src") !== next) img.src = next;
    });
    if (document.hidden) {
      if (portraitLoop) cancelAnimationFrame(portraitLoop);
      portraitLoop = 0;
      if (flyFrame) cancelAnimationFrame(flyFrame);
      flyFrame = 0;
      if (globalThis.DiceAudio) DiceAudio.hush();
      if (audioCtx && audioCtx.suspend) audioCtx.suspend();
      return;
    }
    if (hand && hand.phase === "fly" && !flyFrame) {
      hand.last = performance.now();
      flyFrame = requestAnimationFrame(tickThrow);
    }
    if (!portraitStill) portraitLoop = requestAnimationFrame(tickPortraits);
  }

  function maxName() {
    const user = window.WebApp && window.WebApp.initDataUnsafe && window.WebApp.initDataUnsafe.user;
    return String((user && (user.first_name || user.username)) || "").slice(0, 16);
  }

  function seatKey(code) {
    return `ludo-${String(code || "").toUpperCase()}`;
  }

  function savedSeat(code) {
    const key = seatKey(code);
    try {
      return localStorage.getItem(key) || sessionStorage.getItem(key) || "";
    } catch (error) {
      return "";
    }
  }

  function savedRoom() {
    try {
      const code = (localStorage.getItem("ludo-last") || sessionStorage.getItem("ludo-last") || "").toUpperCase();
      return /^[A-HJ-NP-Z2-9]{4}$/.test(code) ? code : "";
    } catch (error) {
      return "";
    }
  }

  function rememberSeat(code, value) {
    if (!code || !value) return;
    const key = seatKey(code);
    const room = String(code).toUpperCase();
    try {
      localStorage.setItem(key, value);
      localStorage.setItem("ludo-last", room);
    } catch (error) {}
    try {
      sessionStorage.setItem(key, value);
      sessionStorage.setItem("ludo-last", room);
    } catch (error) {}
  }

  function freshId() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function loadProfile() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem("ludo-profile") || ""); } catch (error) { data = null; }
    const id = data && /^[a-z0-9]{24}$/.test(data.id) ? data.id : freshId();
    const nick = data && data.nick ? String(data.nick).slice(0, 16) : "";
    const avatar = data && typeof data.avatar === "string" && data.avatar.startsWith("data:image/jpeg;base64,") ? data.avatar : "";
    return { id, nick, avatar };
  }

  function saveProfile(patch) {
    const next = Object.assign(loadProfile(), patch || {});
    next.nick = String(next.nick || "").replace(/\s+/g, " ").trim().slice(0, 16);
    if (!String(next.avatar || "").startsWith("data:image/jpeg;base64,")) next.avatar = "";
    try { localStorage.setItem("ludo-profile", JSON.stringify(next)); } catch (error) {}
    return next;
  }

  function profileBody() {
    const field = document.querySelector("#my-name");
    const profile = saveProfile({ nick: field ? field.value : "" });
    return { name: profile.nick, account: profile.id, avatar: profile.avatar };
  }

  function paintProfile() {
    const profile = loadProfile();
    const face = document.querySelector("#profile-face");
    const empty = document.querySelector("#profile-empty");
    if (!face) return;
    if (profile.avatar) {
      face.src = profile.avatar;
      face.hidden = false;
      if (empty) empty.hidden = true;
    } else {
      face.removeAttribute("src");
      face.hidden = true;
      if (empty) empty.hidden = false;
    }
  }

  function fitAvatar(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const size = 96;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.62));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("bad"));
      };
      img.src = url;
    });
  }

  function glowOf(hex) {
    const n = Number.parseInt(String(hex).slice(1), 16);
    if (!Number.isFinite(n)) return "rgba(255, 209, 0, 0.7)";
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.72)`;
  }

  function paintHues() {
    for (let index = 0; index < 4; index += 1) {
      const hue = roster[index] && roster[index].hue;
      if (!hue) continue;
      boardEl.style.setProperty(`--c${index}`, hue);
      boardEl.style.setProperty(`--e${index}`, glowOf(hue));
    }
  }

  async function loadLadder() {
    const list = document.querySelector("#ladder");
    if (!list) return;
    let data = { list: [] };
    try {
      const response = await fetch("/api/board");
      data = await response.json();
    } catch (error) {
      data = { list: [] };
    }
    list.replaceChildren();
    const rows = Array.isArray(data.list) ? data.list : [];
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "Пока пусто. Победа - все четыре фишки в своём доме.";
      list.append(empty);
      return;
    }
    rows.forEach((item, index) => {
      const place = index + 1;
      const wins = Number(item.wins) || 0;
      const row = document.createElement("li");
      row.append(rankMark(place));
      const name = document.createElement("b");
      if (item.avatar) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = item.avatar;
        name.append(img);
      }
      name.append(document.createTextNode(item.nick || ""));
      const score = document.createElement("span");
      score.textContent = winsWord(wins);
      row.append(name, score);
      list.append(row);
    });
  }

  function winsWord(count) {
    const n = Math.abs(count);
    const tail = n % 100;
    const last = n % 10;
    const word = tail > 10 && tail < 20 ? "побед" : last === 1 ? "победа" : last > 1 && last < 5 ? "победы" : "побед";
    return `${count} ${word}`;
  }

  function rankMark(place) {
    if (place > 3) {
      const text = document.createElement("span");
      text.className = "place";
      text.textContent = String(place);
      return text;
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("cup", ["gold", "silver", "bronze"][place - 1]);
    svg.innerHTML = '<path d="M8.5 3.5L15.5 3.5L17 5L17 9.457L16.652 10.417L14.95 12.46L13.797 13L10.203 13L9.05 12.46L7.348 10.417L7 9.457L7 5L8.5 3.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.75" stroke-linejoin="miter"/><path d="M9.05 17.5L14.95 17.5L16 18.55L16 19.95L14.95 21L9.05 21L8 19.95L8 18.55L9.05 17.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.75" stroke-linejoin="miter"/><path d="M7 5.5L4.55 5.5L3.5 6.55L3.5 7.891L4.029 8.802L7 10.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="miter"/><path d="M17 5.5L19.45 5.5L20.5 6.55L20.5 7.891L19.971 8.802L17 10.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="miter"/><path d="M12 13L12 17.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="miter"/>';
    return svg;
  }

  function pushProfile() {
    if (mode !== "online" || !roomId || !token || game) return Promise.resolve();
    return api(`/api/rooms/${roomId}/profile`, Object.assign({ token }, profileBody())).catch((error) => {
      document.querySelector("#menu-error").textContent = error.message;
      const lead = document.querySelector("#lobby .lead");
      if (lead && !screenLobby.hidden) lead.textContent = error.message;
      throw error;
    });
  }

  function forgetSeat(code) {
    const key = seatKey(code);
    const room = String(code || "").toUpperCase();
    try {
      localStorage.removeItem(key);
      if (localStorage.getItem("ludo-last") === room) localStorage.removeItem("ludo-last");
    } catch (error) {}
    try {
      sessionStorage.removeItem(key);
      if (sessionStorage.getItem("ludo-last") === room) sessionStorage.removeItem("ludo-last");
    } catch (error) {}
  }

  function showRoom(code) {
    const next = `?room=${encodeURIComponent(code)}`;
    if (location.search !== next) history.replaceState(null, "", next);
  }

  function buzz(kind) {
    haptic(kind);
  }

  function crest(id) {
    const mark = document.createElement("span");
    mark.className = "crest";
    mark.innerHTML = CREST[id] || "";
    return mark;
  }

  const tableBank = { place: [], deny: [] };
  let tablePrimed = false;
  let lastTable = null;

  function primeTableSound() {
    const ctx = openAudio();
    if (!ctx || tablePrimed) return;
    tablePrimed = true;
    const files = {
      place: [1, 2, 3, 4, 5, 6].map((n) => `/audio/place-${n}.wav`),
      deny: [1, 2, 3].map((n) => `/audio/deny-${n}.wav`),
    };
    Object.keys(files).forEach((kind) => {
      files[kind].forEach((url, index) => {
        fetch(url).then((response) => {
          if (!response.ok) throw new Error(url);
          return response.arrayBuffer();
        }).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => {
          tableBank[kind][index] = buffer;
        }).catch(() => {});
      });
    });
  }

  function turnFlash() {
    const end = (event) => {
      if (event && event.animationName && event.animationName !== "turn-flash") return;
      screenTable.classList.remove("turn-flash");
      screenTable.removeEventListener("animationend", end);
    };
    const fallback = { orc: "#3c8f2e", undead: "#7eb6d4", human: "#e0b03a", elf: "#9a3070" };
    const id = game && Ludo.COLORS[game.turn] ? Ludo.COLORS[game.turn].id : "";
    const color = (roster[game.turn] && roster[game.turn].hue) || fallback[id] || "#ffd100";
    screenTable.style.setProperty("--flash", color);
    screenTable.style.setProperty("--flash-soft", glowOf(color));
    screenTable.classList.remove("turn-flash");
    void screenTable.offsetWidth;
    screenTable.addEventListener("animationend", end);
    screenTable.classList.add("turn-flash");
  }

  function turnDrop() {
    const ctx = openAudio();
    if (!ctx) return;
    const when = ctx.currentTime + 0.01;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = "sine";
    osc.frequency.setValueAtTime(920, when);
    osc.frequency.exponentialRampToValueAtTime(180, when + 0.12);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2400, when);
    filter.frequency.exponentialRampToValueAtTime(600, when + 0.14);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.28, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.2);
  }

  function turnChime() {
    turnFlash();
    turnDrop();
  }

  function turnReady(state) {
    return state && !state.awaiting && !state.rolled && (state.phase === "order" || state.phase === "play");
  }

  function turnCue() {
    if (!game || screenTable.hidden) {
      turnWatch = null;
      return;
    }
    const now = {
      phase: game.phase,
      turn: game.turn,
      awaiting: Boolean(game.awaiting),
      rolled: Boolean(game.rolled),
    };
    if (paused) return;
    const prev = turnWatch;
    turnWatch = now;
    if (mode === "online" && now.turn !== you) return;
    if (!turnReady(now)) return;
    if (!prev) {
      turnChime();
      return;
    }
    const again = prev.phase === "play" && now.phase === "play" && prev.turn === now.turn && prev.rolled && !now.rolled;
    if (again) return;
    if (prev.turn !== now.turn || prev.phase !== now.phase || !turnReady(prev)) turnChime();
  }

  function tableSound(kind) {
    primeTableSound();
    const ctx = openAudio();
    if (!ctx) return;
    const pool = (tableBank[kind] || []).filter(Boolean);
    if (!pool.length) return;
    const bag = pool.filter((buffer) => buffer !== lastTable);
    const buffer = (bag.length ? bag : pool)[Math.floor(Math.random() * (bag.length || pool.length))];
    lastTable = buffer;
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      const when = ctx.currentTime + Math.random() * 0.008;
      const rate = 0.98 + Math.random() * 0.04;
      const loud = kind === "deny" ? 0.5 : 0.42;
      const dur = buffer.duration / rate;
      src.buffer = buffer;
      src.playbackRate.value = rate;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(loud, when + 0.004);
      const release = when + Math.max(0.02, dur - 0.016);
      if (release > when + 0.008) gain.gain.setValueAtTime(loud, release);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.01);
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(when);
      src.stop(when + dur + 0.02);
    } catch (error) {}
  }

  function pieceShifted(prev, next) {
    if (!prev || !next || !prev.pieces || !next.pieces) return false;
    const before = {};
    prev.pieces.forEach((piece) => { before[piece.id] = piece.cell; });
    return next.pieces.some((piece) => Object.prototype.hasOwnProperty.call(before, piece.id) && before[piece.id] !== piece.cell);
  }

  function openAudio() {
    if (!audioOn) return null;
    try {
      audioCtx = audioCtx || new AudioContext();
      if (audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    } catch (error) {
      audioOn = false;
      return null;
    }
  }

  function primeDiceSound() {
    const ctx = openAudio();
    if (ctx && globalThis.DiceAudio) DiceAudio.prime(ctx);
    primeTableSound();
  }

  function hearRoll(result) {
    primeDiceSound();
    if (globalThis.DiceAudio) DiceAudio.hear(result);
  }
  function viewer() {
    return mode === "online" && you >= 0 ? you : 0;
  }

  function myTurn() {
    if (!game) return false;
    if (mode === "local") return true;
    return you === game.turn;
  }

  function percent(x, y) {
    return {
      left: ((x + Ludo.ORIGIN) / Ludo.SPAN) * 100,
      top: ((y + Ludo.ORIGIN) / Ludo.SPAN) * 100,
    };
  }

  function pin(el, x, y, w, h, center) {
    const at = percent(x, y);
    el.style.left = `${at.left}%`;
    el.style.top = `${at.top}%`;
    el.style.width = `${(w / Ludo.SPAN) * 100}%`;
    el.style.height = `${(h / Ludo.SPAN) * 100}%`;
    if (center) el.style.transform = "translate(-50%, -50%)";
  }

  function placeMark(button, text, face, side) {
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = text;
    const turn = (face % 2 === 0 ? 0 : 90) + (side === 2 || side === 3 ? 180 : 0);
    mark.style.transform = `translate(-50%, -50%) rotate(${turn}deg)`;
    button.append(mark);
  }

  function turned(button, text, side, seat) {
    placeMark(button, text, (side - seat + 4) % 4, side);
  }

  function addPips(button, count) {
    const box = document.createElement("span");
    box.className = "pips";
    PIPS[count > 0 ? count : 1].forEach((pip) => {
      const mark = document.createElement("i");
      mark.style.gridColumn = `${(pip % 3) + 1}`;
      mark.style.gridRow = `${Math.floor(pip / 3) + 1}`;
      box.append(mark);
    });
    button.append(box);
  }

  function drawPlate() {
    const plate = document.createElement("div");
    plate.className = "plate";
    pin(plate, -2.6, -2.6, 25.2, 25.2, false);
    boardGrid.append(plate);
  }

  function drawInk(seat) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink");
    svg.setAttribute("viewBox", `0 0 ${Ludo.SPAN} ${Ludo.SPAN}`);
    const flight = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    flight.setAttribute("class", "flight-line");
    flight.setAttribute("fill", "none");
    flight.setAttribute("stroke", "#c6a15a");
    flight.setAttribute("stroke-width", "0.07");
    flight.setAttribute("stroke-dasharray", "0.16 0.22");
    flight.setAttribute("points", Ludo.flight(seat).map((at) => `${at.x + Ludo.ORIGIN},${at.y + Ludo.ORIGIN}`).join(" "));
    svg.append(flight);
    const ornament = document.createElementNS("http://www.w3.org/2000/svg", "g");
    ornament.setAttribute("fill", "none");
    ornament.setAttribute("stroke", "#c6a15a");
    ornament.setAttribute("stroke-width", "0.09");
    ornament.setAttribute("stroke-linejoin", "miter");
    const edge = Ludo.SPAN;
    const mid = edge / 2;
    [[1.2, 2.15], [1.75, 1.2]].forEach(([inset, arm]) => {
      [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([hx, vy]) => {
        const x = hx > 0 ? inset : edge - inset;
        const y = vy > 0 ? inset : edge - inset;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", `M ${x} ${y + vy * arm} V ${y} H ${x + hx * arm}`);
        ornament.append(path);
      });
    });
    const margin = 1.875;
    [[mid, margin], [mid, edge - margin], [margin, mid], [edge - margin, mid]].forEach(([x, y]) => {
      const gem = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      gem.setAttribute("points", `${x},${y - 0.26} ${x + 0.26},${y} ${x},${y + 0.26} ${x - 0.26},${y}`);
      gem.setAttribute("fill", "#c6a15a");
      gem.setAttribute("stroke", "none");
      ornament.append(gem);
    });
    [0.5, 0.22].forEach((pad) => {
      const box = [7 - pad, 8.2 - pad, 13 + pad, 12.2 + pad];
      const ring = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      ring.setAttribute("points", [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => {
        const at = Ludo.view(x, y, seat);
        return `${at.x + Ludo.ORIGIN},${at.y + Ludo.ORIGIN}`;
      }).join(" "));
      ring.setAttribute("stroke-width", "0.06");
      ornament.append(ring);
    });
    svg.append(ornament);
    Ludo.arrows(seat).forEach((line) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "#a6843a");
      path.setAttribute("stroke-width", "0.05");
      path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("points", line.map((at) => `${at.x + Ludo.ORIGIN},${at.y + Ludo.ORIGIN}`).join(" "));
      svg.append(path);
    });
    boardGrid.append(svg);
  }

  function drawBur(seat) {
    const a = Ludo.view(7, 8.2, seat);
    const b = Ludo.view(13, 12.2, seat);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell bur";
    placeMark(button, "Бур", 0);
    button.title = "Бур";
    button.dataset.cell = "bur";
    const left = Math.min(a.x, b.x);
    const top = Math.min(a.y, b.y);
    pin(button, left, top, Math.abs(b.x - a.x), Math.abs(b.y - a.y), false);
    button.addEventListener("click", () => actMove("bur"));
    boardGrid.append(button);
  }

  function drawBoard(seat) {
    boardGrid.replaceChildren();
    drawPlate();
    Ludo.zones(seat).forEach((zone) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `zone s${zone.owner}`;
      button.dataset.face = String((zone.owner - seat + 4) % 4);
      if (zone.id == null) {
        button.classList.add("yard");
        button.dataset.off = "1";
      } else if (zone.id.startsWith("start-")) {
        placeMark(button, "старт", Number(button.dataset.face), zone.owner);
        button.dataset.cell = zone.id;
      } else if (zone.id.startsWith("prison-")) {
        placeMark(button, "тюрьма", Number(button.dataset.face), zone.owner);
        button.dataset.cell = zone.id;
      } else {
        button.classList.add("arrow");
        button.dataset.cell = zone.id;
      }
      button.title = Ludo.placeName(zone.id);
      pin(button, zone.left, zone.top, zone.right - zone.left, zone.bottom - zone.top, false);
      button.addEventListener("click", () => actMove(button.dataset.off === "1" ? null : button.dataset.cell));
      boardGrid.append(button);
    });
    Ludo.Board.cells.forEach((cell) => {
      if (cell.kind === "BUR") return;
      const at = Ludo.Board.view(cell.x, cell.y, seat);
      const button = document.createElement("button");
      button.type = "button";
      const side = cell.side >= 0 ? ` s${cell.side}` : "";
      button.className = `cell ${cell.kind.toLowerCase()}${side}`;
      if (cell.kind === "TRACK" && cell.number === 10) button.classList.add("flight");
      if (Ludo.hutClosed(game.pieces, cell.id)) button.classList.add("shut");
      if (cell.kind === "TRACK" || cell.kind === "HOME") turned(button, String(cell.number), cell.side, seat);
      else if (cell.kind === "ROCKET" || cell.kind === "GOVNO" || cell.kind === "OCHKO") {
        addPips(button, cell.pips);
        if (cell.side === 2 || cell.side === 3) button.querySelector(".pips").style.transform = "rotate(180deg)";
      }
      button.title = Ludo.Board.label(cell) + (button.classList.contains("shut") ? ". Домик закрыт" : "");
      button.dataset.cell = cell.id;
      pin(button, at.x, at.y, 0.9, 0.9, true);
      button.addEventListener("click", () => actMove(cell.id));
      boardGrid.append(button);
    });
    drawInk(seat);
    drawBur(seat);
  }

  function drawPieces(seat) {
    Ludo.layout(game.pieces, seat).forEach((mark) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `piece ${Ludo.COLORS[mark.piece.seat].id}`;
      const hue = roster[mark.piece.seat] && roster[mark.piece.seat].hue;
      if (hue) button.style.setProperty("--piece", hue);
      if (mark.piece.seat === game.turn) button.classList.add("turn");
      if (mark.piece.id === picked) button.classList.add("picked");
      button.dataset.piece = mark.piece.id;
      button.title = `${game.names[mark.piece.seat]}, фишка ${Number(mark.piece.id.slice(2)) + 1}`;
      button.setAttribute("aria-pressed", mark.piece.id === picked ? "true" : "false");
      button.append(crest(Ludo.COLORS[mark.piece.seat].id));
      pin(button, mark.at.x, mark.at.y, 0.76, 0.76, true);
      boardGrid.append(button);
    });
  }

  const LAND = {
    1: [720, 0],
    2: [720, -90],
    3: [630, 0],
    4: [810, 0],
    5: [720, 90],
    6: [720, 180],
  };

  function faceDots(face, value) {
    PIPS[value].forEach((pip) => {
      const dot = document.createElement("i");
      dot.style.gridColumn = `${(pip % 3) + 1}`;
      dot.style.gridRow = `${Math.floor(pip / 3) + 1}`;
      face.append(dot);
    });
  }

  function buildCube(value) {
    const cube = document.createElement("span");
    cube.className = "cube";
    for (let n = 1; n <= 6; n += 1) {
      const face = document.createElement("span");
      face.className = `face n${n}`;
      faceDots(face, n);
      cube.append(face);
    }
    const land = LAND[value];
    cube.style.transform = `rotateX(${land[0]}deg) rotateY(${land[1]}deg)`;
    return cube;
  }

  function throwCount() {
    return game && game.phase === "order" ? 1 : 2;
  }

  function canThrow() {
    return Boolean(game && !paused && myTurn() && !game.rolled && !game.awaiting && !busy && (game.phase === "order" || game.phase === "play"));
  }

  function boardPercent(event) {
    const box = boardEl.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * 100,
      y: ((event.clientY - box.top) / box.height) * 100,
    };
  }

  function pieceBodies() {
    return [...boardEl.querySelectorAll(".piece")].map((node) => ({
      x: parseFloat(node.style.left),
      y: parseFloat(node.style.top),
    })).filter((piece) => Number.isFinite(piece.x) && Number.isFinite(piece.y));
  }

  function hideSling() {
    sling.style.display = "none";
  }

  function slingColor(amount) {
    const stops = [[122, 168, 188], [231, 197, 106], [214, 84, 42]];
    const scaled = Math.max(0, Math.min(1, amount)) * (stops.length - 1);
    const index = Math.min(stops.length - 2, Math.floor(scaled));
    const blend = scaled - index;
    const from = stops[index];
    const to = stops[index + 1];
    const channel = from.map((value, at) => Math.round(value + (to[at] - value) * blend));
    return `rgb(${channel[0]}, ${channel[1]}, ${channel[2]})`;
  }

  function showSling(anchor, pull) {
    const dx = pull.x - anchor.x;
    const dy = pull.y - anchor.y;
    const reach = Math.hypot(dx, dy);
    if (reach < 1.4) {
      hideSling();
      return;
    }
    const turn = Math.atan2(dy, dx) * 180 / Math.PI;
    const scale = 0.72 + Math.min(reach, 28) / 28 * 0.85;
    const color = slingColor(reach / 28);
    sling.style.display = "block";
    slingArrow.setAttribute("fill", color);
    slingArrow.style.filter = `drop-shadow(0 0 1.4px ${color})`;
    slingArrow.setAttribute("transform", `translate(${anchor.x} ${anchor.y}) rotate(${turn}) scale(${scale})`);
  }

  function paintDice(dice, lifted) {
    diceBox.hidden = false;
    if (!sling.isConnected) diceBox.prepend(sling);
    const shells = [...diceBox.querySelectorAll(".die3d")];
    while (shells.length < dice.length) {
      const shell = document.createElement("button");
      shell.type = "button";
      shell.className = "die3d live";
      shell.append(buildCube(1));
      diceBox.append(shell);
      shells.push(shell);
    }
    while (shells.length > dice.length) shells.pop().remove();
    dice.forEach((die, index) => {
      const shell = shells[index];
      shell.style.left = `${die.x}%`;
      shell.style.top = `${die.y}%`;
      shell.classList.toggle("held", lifted);
      shell.disabled = !canThrow();
      shell.setAttribute("aria-label", die.value ? `Кубик ${die.value}` : "Кубик");
      const pose = die.value ? Dice.poseOf(die.value) : [die.rx, die.ry];
      const spin = die.value ? 0 : (die.rz || 0);
      const dieScale = (boardFit() * boardView.scale * 0.9 / Ludo.SPAN) / 22;
      const hop = (lifted ? 16 : (die.hop || 0)) * dieScale;
      shell.style.filter = lifted ? "" : `drop-shadow(${(hop * 0.22).toFixed(2)}px ${(2 * dieScale + hop * 0.4).toFixed(2)}px ${dieScale.toFixed(2)}px rgba(0,0,0,0.5))`;
      shell.firstChild.style.transform = `translateZ(${hop}px) rotateX(${pose[0]}deg) rotateY(${pose[1]}deg) rotateZ(${spin}deg)`;
    });
  }

  function chase(from, to) {
    return {
      x: from.x + (to.x - from.x) * 0.42,
      y: from.y + (to.y - from.y) * 0.42,
    };
  }

  function carryAt(dice, at) {
    return dice.map((die, index) => {
      const side = dice.length === 1 ? 0 : (index === 0 ? -1.7 : 1.7);
      return Object.assign({}, die, { x: at.x + side, y: at.y });
    });
  }

  function carryDice(at) {
    return carryAt(hand.dice, at);
  }

  function aimDice(dice, anchor, pull) {
    const dx = pull.x - anchor.x;
    const dy = pull.y - anchor.y;
    const len = Math.hypot(dx, dy) || 1;
    const px = -dy / len;
    const py = dx / len;
    return dice.map((die, index) => {
      const side = dice.length === 1 ? 0 : (index === 0 ? -1.8 : 1.8);
      return Object.assign({}, die, { x: pull.x + px * side, y: pull.y + py * side });
    });
  }

  function packDice(dice) {
    return dice.map((die) => ({
      x: die.x,
      y: die.y,
      rx: die.rx || 0,
      ry: die.ry || 0,
      rz: die.rz || 0,
      hop: die.hop || 0,
      vx: die.vx || 0,
      vy: die.vy || 0,
      wx: die.wx || 0,
      wy: die.wy || 0,
      gone: Boolean(die.gone),
    }));
  }

  function beginGesture() {
    gesture += 1;
  }

  function flushLive() {
    liveTimer = 0;
    const payload = liveQueued;
    liveQueued = null;
    if (!payload || mode !== "online" || !roomId || !token) return;
    fetch(`/api/rooms/${roomId}/live`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ token, g: gesture }, payload)),
    }).catch(() => {});
  }

  function publishLive(payload, now) {
    if (mode !== "online" || !roomId || !token) return;
    liveQueued = payload;
    if (!now) {
      if (liveTimer) return;
      liveTimer = setTimeout(flushLive, 45);
      return;
    }
    if (liveTimer) clearTimeout(liveTimer);
    flushLive();
  }

  function mapPoint(point, fromSeat) {
    const viewed = {
      x: (point.x / 100) * Ludo.SPAN - Ludo.ORIGIN,
      y: (point.y / 100) * Ludo.SPAN - Ludo.ORIGIN,
    };
    const world = Ludo.unview(viewed.x, viewed.y, fromSeat);
    const here = Ludo.view(world.x, world.y, viewer());
    const at = percent(here.x, here.y);
    return { x: at.left, y: at.top };
  }

  function showWatch(fromSeat, live, quiet) {
    if (!live) {
      watch = null;
      if (hand || drag) return;
      hideSling();
      if (!quiet && game && !screenTable.hidden) renderTable();
      return;
    }
    if (!game || screenTable.hidden) return;
    watch = { seat: fromSeat, live };
    if (live.kind === "drag") {
      hideSling();
      const at = mapPoint(live, fromSeat);
      const node = boardGrid.querySelector(`.piece[data-piece="${live.piece}"]`);
      if (!node) return;
      node.classList.add("dragging");
      node.style.left = `${at.x}%`;
      node.style.top = `${at.y}%`;
      node.style.transform = "translate(-50%, -70%)";
      return;
    }
    boardGrid.querySelectorAll(".piece.dragging").forEach((node) => node.classList.remove("dragging"));
    if (live.kind === "held" || live.kind === "ready") {
      hideSling();
      paintDice(live.dice.map((die) => Object.assign({}, die, mapPoint(die, fromSeat))), live.kind === "held");
      return;
    }
    if (live.kind === "aim") {
      const anchor = mapPoint(live.anchor, fromSeat);
      const pull = mapPoint(live.pull, fromSeat);
      showSling(anchor, pull);
      paintDice(live.dice.map((die) => Object.assign({}, die, mapPoint(die, fromSeat))), true);
      return;
    }
    if (live.kind === "fly") {
      hideSling();
      const dice = live.dice.map((die) => Object.assign({}, die, mapPoint(die, fromSeat)));
      paintDice(dice.filter((die) => !die.gone), false);
      if (!quiet) {
        const knocks = (live.knocks || []).map((hit) => Object.assign({}, hit, mapPoint(hit, fromSeat)));
        hearRoll({ dice, knocks });
      }
    }
  }

  function stopThrow() {
    if (flyFrame) cancelAnimationFrame(flyFrame);
    flyFrame = 0;
  }

  function finishThrow(result) {
    stopThrow();
    hideSling();
    const flown = hand && hand.flown >= 0 ? hand.flown : -1;
    const count = hand ? hand.dice.length : throwCount();
    if (result.foul && flown < 0) {
      noticeLine.textContent = "Кубик встал на фишку. Перекинь";
      tableSound("deny");
      hand = { phase: "held", dice: Dice.ready(count), flown: -1 };
      boardEl.classList.add("carrying");
      paintDice(hand.dice, true);
      publishLive({ kind: "ready", dice: packDice(hand.dice) }, true);
      return;
    }
    const values = result.dice.map((die) => die.value || Dice.faceOf(die.rx, die.ry, die.rz));
    if (game.phase === "order" && flown >= 0) {
      noticeLine.textContent = "Кубик улетел. Брось ещё раз";
      tableSound("deny");
      hand = { phase: "held", dice: Dice.ready(1), flown: -1 };
      boardEl.classList.add("carrying");
      paintDice(hand.dice, true);
      publishLive({ kind: "ready", dice: packDice(hand.dice) }, true);
      return;
    }
    landed = result.dice;
    hand = null;
    if (mode === "local") {
      let step = Ludo.roll(game, ...values);
      if (step.ok && flown >= 0) {
        const skipped = Ludo.fly(step.state, flown);
        if (skipped.ok) step = skipped;
      }
      applyStep(step);
      buzz("light");
      return;
    }
    const thrown = gesture;
    publishLive({ kind: "clear" }, true);
    beginGesture();
    online("roll", { faces: values, flown: flown >= 0 ? flown : null, poses: packDice(result.dice), g: thrown });
    buzz("light");
  }

  function tickThrow(now) {
    if (!hand || hand.phase !== "fly" || screenTable.hidden || document.hidden) {
      stopThrow();
      return;
    }
    const frame = Math.min(0.05, (now - hand.last) / 1000 || 0.016);
    hand.last = now;
    hand.acc = (hand.acc || 0) + frame;
    const step = 1 / 60;
    let result = null;
    let knocks = [];
    let guard = 0;
    while (hand.acc >= step && guard < 4) {
      result = Dice.step(hand.dice, pieceBodies(), step);
      hand.dice = result.dice;
      if (result.knocks && result.knocks.length) knocks = knocks.concat(result.knocks);
      if (result.flown >= 0 && hand.flown < 0) hand.flown = result.flown;
      hearRoll(result);
      hand.acc -= step;
      guard += 1;
      if (!result.moving) {
        hand.acc = 0;
        break;
      }
    }
    if (!result) {
      flyFrame = requestAnimationFrame(tickThrow);
      return;
    }
    paintDice(hand.dice, false);
    publishLive({ kind: "fly", dice: packDice(hand.dice), knocks: knocks.slice(0, 8) });
    if (result.moving) {
      flyFrame = requestAnimationFrame(tickThrow);
      return;
    }
    finishThrow(result);
  }

  function renderDice() {
    if (watch && !hand) return;
    if (hand && (hand.phase === "aim" || hand.phase === "fly")) return;
    if (hand && hand.phase === "held") {
      boardEl.classList.add("carrying");
      paintDice(hand.dice, true);
      return;
    }
    if (!drag) boardEl.classList.remove("carrying");
    if (canThrow()) {
      const count = throwCount();
      if (!hand || hand.dice.length !== count) hand = { phase: "ready", dice: Dice.ready(count), flown: -1 };
      hideSling();
      paintDice(hand.dice, false);
      return;
    }
    hand = null;
    hideSling();
    const values = game.dice.slice();
    const flown = Number.isInteger(game.flown) ? game.flown : -1;
    if (!values.length) {
      diceBox.hidden = true;
      return;
    }
    const dice = values.map((value, index) => {
      const kept = landed && landed[index] && !landed[index].gone ? landed[index] : null;
      const pose = Dice.poseOf(value);
      return {
        x: kept ? kept.x : 46 + index * 8,
        y: kept ? kept.y : 68,
        rx: pose[0],
        ry: pose[1],
        rz: 0,
        value,
        gone: flown === index,
      };
    }).filter((die) => !die.gone);
    if (!dice.length) {
      diceBox.hidden = true;
      return;
    }
    paintDice(dice, false);
  }

  function pieceAt(event) {
    const nodes = document.elementsFromPoint(event.clientX, event.clientY);
    const pieces = [];
    for (const node of nodes) {
      if (!node.closest) continue;
      if (node.closest(".die3d")) break;
      const piece = node.closest(".piece");
      if (piece && !pieces.includes(piece)) pieces.push(piece);
    }
    let best = null;
    let bestDist = Infinity;
    for (const node of pieces) {
      const box = node.getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        best = node;
        bestDist = dist;
      }
    }
    return best;
  }

  function cellUnder(event) {
    const nodes = document.elementsFromPoint(event.clientX, event.clientY);
    for (const node of nodes) {
      if (!node.closest) continue;
      if (drag && node.closest(".piece") === drag.node) continue;
      const spot = node.closest(".cell, .zone");
      if (!spot) continue;
      if (spot.dataset.off === "1") return null;
      return spot.dataset.cell || undefined;
    }
    return undefined;
  }

  function endDrag(event, commit) {
    if (!drag || event.pointerId !== drag.pointer) return false;
    const node = drag.node;
    const cell = commit && drag.moved ? cellUnder(event) : undefined;
    drag = null;
    boardEl.classList.remove("carrying");
    try { node.releasePointerCapture(event.pointerId); } catch (error) {}
    if (cell === undefined) {
      picked = "";
      publishLive({ kind: "clear" }, true);
      beginGesture();
      renderTable();
      return true;
    }
    beginGesture();
    actMove(cell);
    if (node.isConnected) renderTable();
    return true;
  }

  function onThrowDown(event) {
    if (!game || screenTable.hidden) return;
    if (boardGesture && boardGesture.mode === "pinch") return;
    if (boardPointers.size >= 2) return;
    if (boardGesture && boardGesture.mode === "pan") return;
    primeDiceSound();
    const pieceNode = pieceAt(event);
    if (pieceNode && !paused && myTurn() && !busy && (!hand || hand.phase === "ready" || hand.phase === "held")) {
      event.preventDefault();
      event.stopPropagation();
      if (hand && hand.phase === "held") {
        hand.phase = "ready";
        hideSling();
      }
      swallow = true;
      beginGesture();
      picked = pieceNode.dataset.piece;
      const at = boardPercent(event);
      drag = { pointer: event.pointerId, node: pieceNode, ox: at.x, oy: at.y, x: at.x, y: at.y, moved: false };
      pieceNode.style.left = `${at.x}%`;
      pieceNode.style.top = `${at.y}%`;
      pieceNode.classList.add("picked", "dragging");
      boardEl.classList.add("carrying");
      noticeLine.textContent = "";
      try { pieceNode.setPointerCapture(event.pointerId); } catch (error) {}
      publishLive({ kind: "drag", piece: picked, x: at.x, y: at.y }, true);
      return;
    }
    const die = event.target.closest(".die3d");
    if (die && canThrow() && (!hand || hand.phase === "ready")) {
      event.preventDefault();
      event.stopPropagation();
      if (!hand) hand = { phase: "ready", dice: Dice.ready(throwCount()), flown: -1 };
      beginGesture();
      hand.phase = "held";
      hand.flown = -1;
      hand.follow = boardPercent(event);
      hand.dice = carryDice(hand.follow);
      boardEl.classList.add("carrying");
      noticeLine.textContent = "";
      paintDice(hand.dice, true);
      publishLive({ kind: "held", dice: packDice(hand.dice) }, true);
      return;
    }
    if (!hand || hand.phase !== "held") return;
    event.preventDefault();
    swallow = true;
    hand.phase = "aim";
    boardEl.classList.add("carrying");
    hand.anchor = boardPercent(event);
    hand.pull = hand.anchor;
    hand.pointer = event.pointerId;
    try { boardEl.setPointerCapture(event.pointerId); } catch (error) {}
    showSling(hand.anchor, hand.pull);
    publishLive({ kind: "aim", anchor: hand.anchor, pull: hand.pull, dice: packDice(hand.dice) }, true);
  }

  function onThrowMove(event) {
    if (drag && event.pointerId === drag.pointer) {
      const at = boardPercent(event);
      drag.x += (at.x - drag.x) * 0.45;
      drag.y += (at.y - drag.y) * 0.45;
      if (Math.hypot(at.x - drag.ox, at.y - drag.oy) > 1.6) drag.moved = true;
      drag.node.style.left = `${drag.x}%`;
      drag.node.style.top = `${drag.y}%`;
      drag.node.style.transform = "translate(-50%, -70%)";
      publishLive({ kind: "drag", piece: picked, x: drag.x, y: drag.y });
      return;
    }
    if (hand && hand.phase === "held") {
      const at = boardPercent(event);
      hand.follow = chase(hand.follow || at, at);
      hand.dice = carryDice(hand.follow);
      paintDice(hand.dice, true);
      publishLive({ kind: "held", dice: packDice(hand.dice) });
      return;
    }
    if (!hand || hand.phase !== "aim" || event.pointerId !== hand.pointer) return;
    hand.pull = boardPercent(event);
    showSling(hand.anchor, hand.pull);
    const shown = aimDice(hand.dice, hand.anchor, hand.pull);
    paintDice(shown, true);
    publishLive({ kind: "aim", anchor: hand.anchor, pull: hand.pull, dice: packDice(shown) });
  }

  function onThrowUp(event) {
    if (endDrag(event, event.type !== "pointercancel")) return;
    if (!hand || hand.phase !== "aim" || event.pointerId !== hand.pointer) return;
    const pull = boardPercent(event);
    const shot = Dice.launch(aimDice(hand.dice, hand.anchor, pull), hand.anchor, pull);
    hideSling();
    if (!shot) {
      hand.phase = "held";
      hand.follow = pull;
      hand.dice = carryDice(pull);
      boardEl.classList.add("carrying");
      paintDice(hand.dice, true);
      publishLive({ kind: "held", dice: packDice(hand.dice) }, true);
      return;
    }
    hand.phase = "fly";
    boardEl.classList.remove("carrying");
    hand.dice = shot;
    hand.flown = -1;
    hand.acc = 0;
    hand.last = performance.now();
    noticeLine.textContent = "";
    publishLive({ kind: "fly", dice: packDice(hand.dice), knocks: [] }, true);
    openAudio();
    if (portraitStill) {
      let guard = 0;
      let result = null;
      do {
        result = Dice.step(hand.dice, pieceBodies(), 0.032);
        hand.dice = result.dice;
        if (result.flown >= 0 && hand.flown < 0) hand.flown = result.flown;
        guard += 1;
      } while (result.moving && guard < 240);
      paintDice(hand.dice, false);
      hearRoll(result);
      finishThrow(result);
      return;
    }
    flyFrame = requestAnimationFrame(tickThrow);
  }

  document.addEventListener("pointerdown", () => primeDiceSound());
  boardEl.addEventListener("pointerdown", onThrowDown);
  boardEl.addEventListener("pointermove", onThrowMove);
  boardEl.addEventListener("pointerup", onThrowUp);
  boardEl.addEventListener("pointercancel", onThrowUp);
  boardEl.addEventListener("click", (event) => {
    if (!swallow) return;
    swallow = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  boardWrap.addEventListener("pointerdown", onBoardViewDown, true);
  boardWrap.addEventListener("pointermove", onBoardViewMove, true);
  boardWrap.addEventListener("pointerup", onBoardViewUp, true);
  boardWrap.addEventListener("pointercancel", onBoardViewUp, true);
  boardWrap.addEventListener("wheel", onBoardWheel, { passive: false });
  applyBoardView();

  const portraitStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || (navigator.hardwareConcurrency || 8) <= 2
    || Boolean(navigator.connection && navigator.connection.saveData);
  const stages = new Map();
  const images = new Map();
  const loads = new Map();
  let portraitLoop = 0;

  function loadClip(clip) {
    if (images.has(clip.src)) return Promise.resolve(images.get(clip.src));
    if (loads.has(clip.src)) return loads.get(clip.src);
    const task = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        images.set(clip.src, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = clip.src;
    });
    loads.set(clip.src, task);
    return task;
  }

  function showFrame(sprite, img, frame, frames) {
    sprite.style.backgroundImage = `url("${img.src}")`;
    sprite.style.backgroundRepeat = "no-repeat";
    sprite.style.backgroundSize = frames > 1 ? `${frames * 100}% auto` : "cover";
    const x = frames > 1 ? (frame / (frames - 1)) * 100 : 50;
    sprite.style.backgroundPosition = `${x}% 8%`;
  }

  function arm(node, clipName) {
    const clip = node.hero[clipName];
    if (!clip) return;
    node.clip = clipName;
    node.step = 0;
    node.until = performance.now() + clip.hold[0];
    if (clipName === "idle") node.back = 0;
    const img = images.get(clip.src);
    if (img) showFrame(node.sprite, img, clip.reel[0], clip.frames);
  }

  function playClip() {}

  function cueHeroes(prev, next) {
    if (!prev || !next || prev === next) return;
    const line = next.log[next.log.length - 1] || "";
    const fresh = next.log.length !== prev.log.length;
    if (!fresh && next.turn === prev.turn) return;
    if (fresh && /вылетел/.test(line)) {
      playClip(prev.turn, "lose");
      if (next.turn !== prev.turn) playClip(next.turn, "react");
      return;
    }
    if (fresh && / на .+, домик$/.test(line)) {
      playClip(next.turn, "win");
      return;
    }
    if (fresh && (/бросил/.test(line) || /:\s\d/.test(line))) {
      playClip(prev.turn, "react");
      if (next.turn !== prev.turn) playClip(next.turn, "react");
      return;
    }
    if (fresh && /Первым ходит/.test(line)) {
      playClip(next.turn, "react");
      return;
    }
    if (next.turn !== prev.turn) playClip(next.turn, "react");
  }

  function clearMotes(node) {
    const canvas = node.motes;
    if (!canvas.width) return;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawMotes(node, now) {
    const canvas = node.motes;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      node.bits = null;
    }
    if (!node.bits) {
      node.bits = Array.from({ length: 10 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        v: 8 + Math.random() * 16,
        s: 1 + Math.random() * 1.4,
        p: Math.random() * 6,
      }));
    }
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = node.hero.mote;
    const t = now / 1000;
    for (const bit of node.bits) {
      let y = (bit.y - t * bit.v) % h;
      if (y < 0) y += h;
      const x = bit.x + Math.sin(t * 2 + bit.p) * 3;
      ctx.globalAlpha = 0.3 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3 + bit.p));
      ctx.beginPath();
      ctx.arc(x, y, bit.s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawEmbers(now) {
    const w = embers.clientWidth;
    const h = embers.clientHeight;
    if (w < 2 || h < 2) return;
    if (embers.width !== w || embers.height !== h) {
      embers.width = w;
      embers.height = h;
      sparks = null;
    }
    if (!sparks) {
      sparks = Array.from({ length: 26 }, () => ({
        x: Math.random(),
        y: Math.random(),
        v: 0.04 + Math.random() * 0.07,
        s: 0.7 + Math.random() * 1.3,
        p: Math.random() * 6,
      }));
    }
    const host = felt.getBoundingClientRect();
    const board = boardWrap.getBoundingClientRect();
    const left = board.left - host.left;
    const top = board.top - host.top;
    const right = left + board.width;
    const bottom = top + board.height;
    const ctx = embers.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const t = now / 1000;
    for (const bit of sparks) {
      let y = (bit.y - t * bit.v) % 1;
      if (y < 0) y += 1;
      const x = bit.x * w + Math.sin(t * 1.3 + bit.p) * 5;
      const py = y * h;
      if (x > left && x < right && py > top && py < bottom) continue;
      ctx.globalAlpha = 0.28 + 0.4 * (0.5 + 0.5 * Math.sin(t * 3 + bit.p));
      ctx.fillStyle = bit.p > 3 ? "#ffb15a" : "#e7c56a";
      ctx.beginPath();
      ctx.arc(x, py, bit.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const cosmos = document.createElement("canvas");
  cosmos.className = "cosmos";
  cosmos.setAttribute("aria-hidden", "true");
  document.body.prepend(cosmos);
  let skySize = "";

  function paintSky(ctx, pw, ph) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, pw, ph);
    const angle = -0.58;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.save();
    ctx.translate(pw / 2, ph / 2);
    ctx.rotate(angle);
    const band = ctx.createLinearGradient(0, -ph * 0.18, 0, ph * 0.18);
    band.addColorStop(0, "rgba(0,0,0,0)");
    band.addColorStop(0.4, "rgba(36, 32, 28, 0.55)");
    band.addColorStop(0.5, "rgba(78, 72, 64, 0.22)");
    band.addColorStop(0.6, "rgba(18, 22, 32, 0.4)");
    band.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = band;
    ctx.fillRect(-pw, -ph * 0.2, pw * 2, ph * 0.4);
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    for (let lane = 0; lane < 4; lane += 1) {
      ctx.beginPath();
      ctx.ellipse((Math.random() - 0.5) * pw * 0.65, (lane - 1.5) * ph * 0.016, pw * (0.16 + Math.random() * 0.14), ph * 0.01, (Math.random() - 0.5) * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const dust = ctx.createRadialGradient(pw * 0.74, ph * 0.28, 0, pw * 0.74, ph * 0.28, ph * 0.2);
    dust.addColorStop(0, "rgba(96, 58, 48, 0.14)");
    dust.addColorStop(0.6, "rgba(32, 28, 40, 0.05)");
    dust.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = dust;
    ctx.fillRect(0, 0, pw, ph);
    const colors = ["#f6f4f1", "#eef2ff", "#ffe4c2", "#ffc89a", "#d7e4ff"];
    const count = Math.min(4200, Math.round((pw * ph) / 420));
    for (let i = 0; i < count; i += 1) {
      const mag = Math.pow(Math.random(), 5);
      let x;
      let y;
      if (Math.random() < 0.64) {
        const along = (Math.random() - 0.5) * pw * 1.35;
        const across = (Math.random() + Math.random() + Math.random() - 1.5) * ph * 0.065;
        x = pw / 2 + along * cos - across * sin;
        y = ph / 2 + along * sin + across * cos;
      } else {
        x = Math.random() * pw;
        y = Math.random() * ph;
      }
      ctx.globalAlpha = 0.15 + mag * 0.85;
      ctx.fillStyle = colors[Math.floor(Math.random() * (mag > 0.72 ? colors.length : 2))];
      const size = mag > 0.84 ? 2 : 1;
      ctx.fillRect(x, y, size, size);
      if (mag > 0.97) {
        ctx.globalAlpha = 0.4;
        ctx.fillRect(x - 3, y, 8, 1);
        ctx.fillRect(x + 1, y - 3, 1, 8);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawCosmos() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = cosmos.clientWidth;
    const h = cosmos.clientHeight;
    if (w < 2 || h < 2) return;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    const key = `${pw}x${ph}`;
    if (skySize === key) return;
    cosmos.width = pw;
    cosmos.height = ph;
    paintSky(cosmos.getContext("2d"), pw, ph);
    skySize = key;
  }

  function tickPortraits(now) {
    portraitLoop = requestAnimationFrame(tickPortraits);
    if (document.hidden) return;
    if (portraitStill) return;
    if (!screenTable.hidden) drawEmbers(now);
    stages.forEach((node) => {
      const plate = node.stage.parentElement;
      if (plate && plate.classList.contains("active")) drawMotes(node, now);
      else clearMotes(node);
    });
  }

  function mountHero(plate, hero, avatar) {
    const key = avatar ? `face:${avatar.length}:${avatar.slice(-32)}` : hero.id;
    const ready = plate.querySelector(".portrait");
    if (ready && ready.dataset.hero === key) return;
    plate.replaceChildren();
    const stage = document.createElement("div");
    stage.className = "portrait";
    stage.dataset.hero = key;
    const face = document.createElement("img");
    face.className = "hero-gif";
    face.alt = "";
    if (avatar) {
      face.src = avatar;
      face.dataset.play = avatar;
      face.dataset.poster = avatar;
      face.style.objectPosition = "center";
      face.alt = "Аватар";
    } else {
      face.dataset.play = hero.idle.src;
      face.dataset.poster = hero.idle.poster;
      face.src = portraitStill ? hero.idle.poster : hero.idle.src;
      face.setAttribute("aria-label", `${hero.name}, ${hero.factionName}`);
    }
    const motes = document.createElement("canvas");
    motes.className = "motes";
    motes.setAttribute("aria-hidden", "true");
    if (avatar) stage.append(face);
    else stage.append(face, motes);
    plate.append(stage);
    if (!avatar) {
      const node = { stage, motes, hero, bits: null };
      stages.set(hero.id, node);
    }
    if (!portraitLoop && !portraitStill) portraitLoop = requestAnimationFrame(tickPortraits);
  }

  function renderSeats() {
    const seat = viewer();
    game.names.forEach((name, index) => {
      const faceName = faces[(index - seat + 4) % 4];
      const plate = document.querySelector(`.felt .nameplate.${faceName}`);
      const hero = Heroes.bySeat(index);
      if (!plate || !hero) return;
      plate.className = `nameplate ${faceName} ${Ludo.COLORS[index].id}`;
      if (index === game.turn) plate.classList.add("active");
      const hue = roster[index] && roster[index].hue;
      if (hue) {
        plate.style.setProperty("--frame", hue);
        plate.style.setProperty("--glow", glowOf(hue));
      }
      const avatar = roster[index] && roster[index].avatar;
      mountHero(plate, hero, avatar || "");
      markPresence(plate, mode === "online" ? presenceKind(roster[index]) : "");
      plate.querySelectorAll(".seat-name").forEach((node) => node.remove());
      const caption = document.createElement("b");
      caption.className = "seat-name";
      caption.textContent = name;
      plate.append(caption);
    });
  }

  function presenceKind(seat) {
    if (!seat || !seat.filled) return "";
    if (seat.presence === "online" || seat.presence === "away") return seat.presence;
    return "offline";
  }

  function presenceWord(kind, until) {
    const word = kind === "online" ? "в сети" : kind === "away" ? "отошёл" : "не в сети";
    if (kind !== "offline" || !until) return word;
    const sec = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    const min = Math.floor(sec / 60);
    return `${word} ${min}:${String(sec % 60).padStart(2, "0")}`;
  }

  function takeSeats(seats) {
    const now = Date.now();
    roster = seats.map((seat) => Object.assign({}, seat, { until: seat.left ? now + seat.left : 0 }));
    const ticking = roster.some((seat) => seat.until);
    if (ticking && !lobbyTick) lobbyTick = setInterval(paintClocks, 1000);
    if (!ticking && lobbyTick) {
      clearInterval(lobbyTick);
      lobbyTick = 0;
    }
  }

  function paintClocks() {
    document.querySelectorAll("[data-kind]").forEach((node) => {
      node.textContent = presenceWord(node.dataset.kind, Number(node.dataset.until || 0));
    });
  }

  function markPresence(plate, kind) {
    let note = plate.querySelector(".presence");
    if (!kind) {
      if (note) note.remove();
      return;
    }
    if (!note) {
      note = document.createElement("small");
      note.className = "presence";
      plate.append(note);
    }
    note.className = `presence ${kind}`;
    note.dataset.kind = kind;
    note.dataset.until = "0";
    note.textContent = presenceWord(kind, 0);
  }

  function renderTable() {
    const seat = viewer();
    paintHues();
    const line = game.log[game.log.length - 1] || "";
    const hint = paused ? "Пауза" : Ludo.hint(game);
    const changed = statusLine.textContent !== hint;
    statusLine.className = Ludo.COLORS[game.turn].id;
    const turnHue = roster[game.turn] && roster[game.turn].hue;
    statusLine.style.color = turnHue || "";
    statusLine.textContent = hint;
    if (changed) {
      void statusLine.offsetWidth;
      statusLine.classList.add("speak");
    }
    logLine.hidden = false;
    logLine.textContent = line === hint ? "" : line;
    renderSeats();
    drawBoard(seat);
    drawPieces(seat);
    renderDice();
    if (watch) showWatch(watch.seat, watch.live, true);
    const drawWait = !paused && myTurn() && Ludo.canConfirm(game);
    passButton.hidden = paused || !(drawWait || (myTurn() && Ludo.canPass(game)));
    passButton.textContent = drawWait ? "Дальше" : "Передать ход";
    extraButton.hidden = paused || !(myTurn() && Ludo.canAgain(game));
    const pauseButton = document.querySelector("#table-pause");
    pauseButton.hidden = mode !== "online";
    pauseButton.classList.toggle("on", paused);
    pauseButton.setAttribute("aria-pressed", paused ? "true" : "false");
    pauseButton.textContent = paused ? "Снять" : "Пауза";
    if (paused) noticeLine.textContent = "Фишки не двигаются";
    else if (noticeLine.textContent === "Фишки не двигаются") noticeLine.textContent = "";
    if (!aimed) {
      aimed = true;
      requestAnimationFrame(() => {
        boardWrap.scrollTop = boardWrap.scrollHeight;
        boardWrap.scrollLeft = Math.max(0, (boardWrap.scrollWidth - boardWrap.clientWidth) / 2);
      });
    }
    turnCue();
  }

  function applyStep(result, sound) {
    if (!result.ok) {
      noticeLine.textContent = result.note;
      tableSound("deny");
      return;
    }
    noticeLine.textContent = "";
    if (sound) tableSound(sound);
    const prev = game;
    game = result.state;
    if (picked && !game.pieces.some((item) => item.id === picked)) picked = "";
    renderTable();
    cueHeroes(prev, game);
  }

  function renderLobby(data) {
    const lead = document.querySelector("#lobby .lead");
    const filled = data.seats.filter((seat) => seat.filled).length;
    const armed = data.seats.filter((seat) => seat.ready).length;
    if (lead) {
      lead.textContent = filled < 4
        ? "Нужны четыре игрока. Каждый открывает ссылку у себя."
        : armed < 4
          ? "Игра начнётся, когда все нажмут Готов."
          : "Все готовы.";
    }
    document.querySelector("#room-code").textContent = data.roomId;
    const link = `${location.origin}${location.pathname}?room=${data.roomId}`;
    document.querySelector("#room-link").value = link;
    const list = document.querySelector("#lobby-seats");
    list.replaceChildren();
    data.seats.forEach((seat, index) => {
      const item = document.createElement("li");
      item.className = `seat ${seat.color}${seat.filled ? "" : " empty"}${seat.ready ? " ready" : ""}`;
      if (seat.hue) item.style.setProperty("--piece", seat.hue);
      const name = document.createElement("b");
      const mark = document.createElement("i");
      mark.className = "swatch";
      const label = seat.filled ? seat.name : "Ждём";
      if (seat.avatar) {
        const face = document.createElement("img");
        face.className = "seat-face";
        face.alt = "";
        face.src = seat.avatar;
        name.append(face, document.createTextNode(` ${label}`));
      } else name.append(mark, document.createTextNode(` ${label}`));
      item.append(name);
      const kind = presenceKind(seat);
      const state = document.createElement("span");
      state.className = kind ? `presence ${kind}` : "presence";
      if (kind) {
        state.dataset.kind = kind;
        state.dataset.until = String(seat.until || 0);
        state.textContent = presenceWord(kind, seat.until || 0);
      }
      item.append(state);
      if (seat.filled && you >= 0 && index !== you) {
        const row = document.createElement("span");
        row.className = "kick";
        if (vote && vote.seat === index && vote.cast === "") {
          const agree = document.createElement("button");
          agree.type = "button";
          agree.className = "ghost";
          agree.textContent = "За";
          agree.addEventListener("click", () => roomPost("vote", { seat: index, yes: true }));
          const deny = document.createElement("button");
          deny.type = "button";
          deny.className = "ghost";
          deny.textContent = "Против";
          deny.addEventListener("click", () => roomPost("vote", { seat: index, yes: false }));
          row.append(agree, deny);
          item.append(row);
        } else if (!vote) {
          const kick = document.createElement("button");
          kick.type = "button";
          kick.className = "ghost";
          kick.textContent = "Выгнать";
          kick.addEventListener("click", () => roomPost("vote", { seat: index, yes: true }));
          row.append(kick);
          item.append(row);
        }
      }
      list.append(item);
    });
    const banner = document.querySelector("#lobby-vote");
    if (banner) {
      if (!vote || !roster[vote.seat] || !roster[vote.seat].filled) {
        banner.hidden = true;
        banner.textContent = "";
      } else {
        banner.hidden = false;
        banner.textContent = `Выгнать ${roster[vote.seat].name}: ${vote.yes} из ${vote.need}`;
      }
    }
    renderPalette();
  }

  function renderPalette() {
    const box = document.querySelector("#palette");
    if (!box) return;
    box.replaceChildren();
    const mine = you >= 0 ? roster[you] : null;
    if (!mine || !mine.filled) return;
    PALETTE.forEach((hue, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.style.background = hue;
      button.setAttribute("aria-label", `Цвет ${index + 1}`);
      const taken = roster.some((seat, at) => seat && seat.filled && seat.hue === hue && at !== you);
      const mineHue = mine.hue === hue;
      button.disabled = taken;
      button.className = mineHue ? "on" : taken ? "taken" : "";
      button.setAttribute("aria-pressed", mineHue ? "true" : "false");
      if (taken) button.setAttribute("aria-label", `Цвет ${index + 1}, занят`);
      else if (mineHue) button.setAttribute("aria-label", `Цвет ${index + 1}, ваш`);
      button.addEventListener("click", () => roomPost("color", { color: hue }));
      box.append(button);
    });
  }

  function finishLeave(code) {
    if (source) source.close();
    source = null;
    stopThrow();
    hideSling();
    if (code) forgetSeat(code);
    token = "";
    roomId = "";
    you = -1;
    seenStamp = -1;
    game = null;
    hand = null;
    drag = null;
    watch = null;
    landed = null;
    paused = false;
    won = -1;
    takeCount(0);
    leaving = true;
    if (code) document.querySelector("#code").value = code;
    show("menu");
    setTimeout(() => { leaving = false; }, 400);
  }

  function applyOnline(data) {
    if (leaving) return;
    if (!data || typeof data.stamp !== "number") return;
    if (typeof data.you === "number" && data.you < 0) {
      finishLeave(data.roomId || roomId);
      return;
    }
    if (data.roomId === roomId && data.stamp === seenStamp) return;
    roomId = data.roomId;
    you = data.you;
    seenStamp = data.stamp;
    if (data.token) {
      token = data.token;
      rememberSeat(roomId, token);
    }
    if (Array.isArray(data.seats)) takeSeats(data.seats);
    vote = data.vote || null;
    paused = Boolean(data.paused);
    takeCount(Number(data.count) || 0);
    paintReady();
    if (!data.game) {
      watch = null;
      show("lobby");
      renderLobby({ roomId, seats: roster });
      return;
    }
    const prev = game;
    watch = null;
    game = data.game;
    landed = null;
    if (data.rest && Array.isArray(data.rest.dice) && data.rest.dice.length === game.dice.length) {
      landed = data.rest.dice.map((die) => (
        data.rest.seat === you ? die : Object.assign({}, die, mapPoint(die, data.rest.seat))
      ));
    }
    show("table");
    renderTable();
    cueHeroes(prev, game);
    if (pieceShifted(prev, data.game)) tableSound("place");
    const nextWon = Number.isInteger(data.won) ? data.won : -1;
    if (nextWon >= 0 && nextWon !== won) {
      const who = roster[nextWon] && roster[nextWon].name;
      if (who) noticeLine.textContent = `Победа: ${who}`;
      loadLadder();
    }
    won = nextWon;
  }

  async function api(url, body) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Не вышло");
    return data;
  }

  function reportPresence(gone) {
    if (mode !== "online" || leaving || !roomId || !token) return;
    fetch(`/api/rooms/${roomId}/presence`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, away: gone ? true : document.hidden }),
      keepalive: Boolean(gone),
    }).catch(() => {});
  }

  function roomPost(action, body) {
    if (mode !== "online" || !roomId || !token) return Promise.resolve();
    return fetch(`/api/rooms/${roomId}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ token }, body || {})),
    }).catch(() => {});
  }

  function takeCount(ms) {
    countUntil = ms > 0 ? Date.now() + ms : 0;
    paintCount();
    if (countUntil && !countPulse) countPulse = setInterval(paintCount, 80);
    if (!countUntil && countPulse) {
      clearInterval(countPulse);
      countPulse = 0;
    }
  }

  function paintCount() {
    const box = document.querySelector("#countdown");
    const num = document.querySelector("#countdown-num");
    if (!box || !num) return;
    const left = countUntil - Date.now();
    if (!countUntil || left <= 0 || screenLobby.hidden) {
      box.hidden = true;
      if (left <= 0 && countPulse) {
        clearInterval(countPulse);
        countPulse = 0;
        countUntil = 0;
      }
      return;
    }
    box.hidden = false;
    const sec = String(Math.ceil(left / 1000));
    if (num.textContent !== sec) {
      num.textContent = sec;
      num.classList.remove("pop");
      void num.offsetWidth;
      num.classList.add("pop");
    }
  }

  function paintReady() {
    const button = document.querySelector("#lobby-ready");
    if (!button) return;
    const mine = roster[you];
    const on = Boolean(mine && mine.ready);
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function lostRoom(message) {
    const code = roomId;
    leaving = true;
    if (source) source.close();
    source = null;
    stopThrow();
    hideSling();
    forgetSeat(code);
    token = "";
    roomId = "";
    you = -1;
    seenStamp = -1;
    game = null;
    hand = null;
    drag = null;
    watch = null;
    landed = null;
    paused = false;
    won = -1;
    leaving = false;
    show("menu");
    document.querySelector("#menu-error").textContent = message;
  }

  function openStream() {
    if (source) source.close();
    source = new EventSource(`/api/rooms/${roomId}/stream?token=${encodeURIComponent(token)}`);
    source.onmessage = (event) => applyOnline(JSON.parse(event.data));
    source.onopen = () => reportPresence();
    source.addEventListener("presence", (event) => {
      let data = null;
      try { data = JSON.parse(event.data); } catch (error) { return; }
      if (!data || !Array.isArray(data.seats)) return;
      takeSeats(data.seats);
      vote = data.vote || null;
      takeCount(Number(data.count) || 0);
      paintReady();
      if (!screenLobby.hidden) renderLobby({ roomId, seats: roster });
      if (!screenTable.hidden && game) renderSeats();
    });
    source.addEventListener("moved", () => lostRoom("Партия открыта на другом устройстве"));
    source.addEventListener("closed", () => lostRoom("Комната не найдена"));
    source.addEventListener("kicked", () => lostRoom("Вас выгнали из комнаты"));
    source.addEventListener("live", (event) => {
      let data = null;
      try { data = JSON.parse(event.data); } catch (error) { return; }
      if (!data || ((data.seat === you || data.seat < 0) && (hand || drag))) return;
      showWatch(data.seat, data.live);
    });
  }

  async function online(action, body) {
    if (busy) return;
    busy = true;
    noticeLine.textContent = "";
    try {
      applyOnline(await api(`/api/rooms/${roomId}/${action}`, Object.assign({ token }, body || {})));
    } catch (error) {
      publishLive({ kind: "clear" }, true);
      beginGesture();
      noticeLine.textContent = error.message;
      tableSound("deny");
      if (game) renderTable();
    } finally {
      busy = false;
    }
  }

  function actMove(cell) {
    if (busy || !game || !myTurn()) return;
    if (!picked) return;
    noticeLine.textContent = "";
    if (mode === "local") {
      const result = Ludo.move(game, picked, cell);
      if (result.ok) picked = "";
      else renderTable();
      applyStep(result, result.ok ? "place" : "");
      return;
    }
    const piece = picked;
    picked = "";
    online("move", { piece, cell });
  }

  document.querySelector("#local-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const names = [...event.currentTarget.querySelectorAll("input")].map((input) => input.value);
    mode = "local";
    if (source) source.close();
    game = Ludo.createGame({ names });
    picked = "";
    drag = null;
    hand = null;
    landed = null;
    aimed = false;
    noticeLine.textContent = "";
    show("table");
    renderTable();
  });

  document.querySelector("#online-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    openAudio();
    const error = document.querySelector("#menu-error");
    error.textContent = "";
    try {
      seenStamp = -1;
      await releaseOther("");
      const data = await api("/api/rooms", Object.assign(profileBody(), {
        password: document.querySelector("#make-pass").value,
      }));
      token = data.token;
      roomId = data.roomId;
      mode = "online";
      rememberSeat(roomId, token);
      showRoom(roomId);
      openStream();
      applyOnline(data);
    } catch (err) {
      error.textContent = err.message;
    }
  });

  document.querySelector("#join").addEventListener("click", () => {
    openAudio();
    const code = document.querySelector("#code").value.trim().toUpperCase();
    joinRoom(code, document.querySelector("#my-name").value, savedSeat(code));
  });

  document.querySelector("#copy").addEventListener("click", async () => {
    const link = document.querySelector("#room-link");
    link.focus();
    link.select();
    try {
      await navigator.clipboard.writeText(link.value);
      document.querySelector("#copy").textContent = "Скопировано";
    } catch (error) {
      document.querySelector("#copy").textContent = "Выделите ссылку";
    }
  });

  document.querySelector("#lobby-menu").addEventListener("click", () => toMenu());

  document.querySelector("#table-menu").addEventListener("click", () => toMenu());

  async function leaveRoom() {
    const code = roomId;
    if (mode !== "online" || !code || !token) {
      if (source) source.close();
      show("menu");
      return;
    }
    leaving = true;
    try {
      await api(`/api/rooms/${code}/leave`, { token });
    } catch (error) {
      finishLeave(code);
      document.querySelector("#menu-error").textContent = error.message;
      return;
    }
    finishLeave(code);
  }

  document.querySelector("#lobby-leave").addEventListener("click", leaveRoom);
  document.querySelector("#lobby-ready").addEventListener("click", () => roomPost("ready"));
  document.querySelector("#lobby-hold").addEventListener("click", () => roomPost("hold"));
  document.querySelector("#table-leave").addEventListener("click", leaveRoom);
  document.querySelector("#table-pause").addEventListener("click", () => online("pause"));

  passButton.addEventListener("click", () => {
    if (mode === "local") applyStep(game.phase === "order" ? Ludo.confirm(game) : Ludo.pass(game));
    else online("pass");
  });

  extraButton.addEventListener("click", () => {
    if (mode === "local") applyStep(Ludo.again(game));
    else online("again");
  });

  document.querySelector("#menu-rules").addEventListener("click", () => rulesBox.showModal());
  document.querySelector("#table-rules").addEventListener("click", () => rulesBox.showModal());
  document.querySelector("#close-rules").addEventListener("click", () => rulesBox.close());
  document.querySelector("#open-rooms").addEventListener("click", () => openRooms());
  document.querySelector("#close-rooms").addEventListener("click", () => document.querySelector("#rooms").close());
  function seatsWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod100 >= 11 && mod100 <= 14) return `${count} свободных мест`;
    if (mod10 === 1) return `${count} свободное место`;
    if (mod10 >= 2 && mod10 <= 4) return `${count} свободных места`;
    return `${count} свободных мест`;
  }

  function ageWord(ms) {
    const minutes = Math.max(0, Math.floor(Number(ms) / 60000));
    if (minutes < 1) return "только что";
    if (minutes < 60) return `${minutes} мин`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
  }

  async function openRooms() {
    openAudio();
    const box = document.querySelector("#rooms");
    const list = document.querySelector("#room-list");
    const empty = document.querySelector("#rooms-empty");
    list.replaceChildren();
    empty.hidden = true;
    box.showModal();
    let payload = {};
    try {
      const response = await fetch("/api/rooms");
      payload = await response.json();
    } catch (error) {
      empty.hidden = false;
      empty.textContent = "Не вышло загрузить комнаты";
      return;
    }
    const rooms = Array.isArray(payload.rooms) ? payload.rooms : [];
    empty.hidden = rooms.length > 0;
    empty.textContent = "Сейчас никого нет.";
    rooms.forEach((room) => {
      const code = String(room.id || "");
      const row = document.createElement("li");
      row.className = "room-row";
      const title = document.createElement("b");
      title.textContent = code;
      const meta = document.createElement("span");
      meta.className = "room-meta";
      const bits = [ageWord(room.age)];
      if (room.locked) bits.push("с паролем");
      bits.push(room.free > 0 ? seatsWord(room.free) : "мест нет");
      meta.textContent = bits.join(", ");
      row.append(title, meta);
      if (room.free > 0) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ghost";
        button.textContent = "Войти";
        let pass = null;
        button.addEventListener("click", () => {
          if (room.locked && !pass) {
            const ask = document.createElement("div");
            ask.className = "ask";
            pass = document.createElement("input");
            pass.type = "password";
            pass.maxLength = 32;
            pass.placeholder = "Пароль";
            pass.setAttribute("aria-label", `Пароль комнаты ${code}`);
            pass.autocomplete = "off";
            ask.append(pass, button);
            row.append(ask);
            pass.focus();
            return;
          }
          if (room.locked && !String(pass.value || "").trim()) {
            pass.focus();
            return;
          }
          const secret = pass ? pass.value : "";
          document.querySelector("#code").value = code;
          document.querySelector("#join-pass").value = secret;
          box.close();
          joinRoom(code, document.querySelector("#my-name").value, savedSeat(code), false, secret);
        });
        row.append(button);
      }
      list.append(row);
    });
  }

  document.querySelector("#resume").addEventListener("click", () => {
    openAudio();
    const code = String(roomId || savedRoom() || "").toUpperCase();
    const saved = roomId === code && token ? token : savedSeat(code);
    joinRoom(code, document.querySelector("#my-name").value, saved, false, "");
  });

  async function joinRoom(code, name, saved, hold, password) {
    const error = document.querySelector("#menu-error");
    error.textContent = "";
    if (!code) {
      error.textContent = "Введите код комнаты";
      return;
    }
    if (hold) {
      document.querySelector("#room-code").textContent = code;
      const lead = document.querySelector("#lobby .lead");
      if (lead) lead.textContent = "Возвращаемся в комнату";
      show("lobby");
    }
    try {
      seenStamp = -1;
      await releaseOther(code);
      const body = profileBody();
      if (!body.name && name) body.name = String(name).slice(0, 16);
      const data = await api(`/api/rooms/${code}/join`, Object.assign({
        token: saved,
        password: password === undefined ? document.querySelector("#join-pass").value : password,
      }, body));
      token = data.token;
      roomId = data.roomId;
      mode = "online";
      rememberSeat(roomId, token);
      showRoom(roomId);
      openStream();
      applyOnline(data);
    } catch (err) {
      if (err.message === "Комната не найдена") forgetSeat(code);
      if (!hold) {
        error.textContent = err.message;
        show("menu");
        return;
      }
      show("lobby");
      document.querySelector("#room-code").textContent = code;
      const lead = document.querySelector("#lobby .lead");
      if (lead) lead.textContent = err.message;
      if (err.message === "Комната не найдена") paintResume();
    }
  }

  drawCosmos();
  if (!portraitStill && !portraitLoop) portraitLoop = requestAnimationFrame(tickPortraits);
  fitViewport();
  window.addEventListener("resize", fitViewport);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fitViewport);
  setInterval(reportPresence, 15000);
  document.addEventListener("visibilitychange", () => {
    pauseApp();
    reportPresence();
  });
  window.addEventListener("pagehide", () => reportPresence(true));
  window.addEventListener("load", fitViewport);
  const fromUrl = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
  const preset = /^[A-HJ-NP-Z2-9]{4}$/.test(fromUrl) ? fromUrl : savedRoom();
  const known = maxName();
  const kept = loadProfile();
  const nameField = document.querySelector("#my-name");
  if (kept.nick) nameField.value = kept.nick;
  else if (known) nameField.value = known;
  paintProfile();
  loadLadder();
  nameField.addEventListener("change", () => {
    const previous = loadProfile().nick;
    saveProfile({ nick: nameField.value });
    pushProfile().catch(() => {
      saveProfile({ nick: previous });
      nameField.value = previous;
    });
  });
  document.querySelector("#profile-file").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      const avatar = await fitAvatar(file);
      saveProfile({ avatar, nick: nameField.value });
      paintProfile();
      pushProfile();
    } catch (error) {
      document.querySelector("#menu-error").textContent = "Не вышло прочитать картинку";
    }
  });
  if (preset) {
    document.querySelector("#code").value = preset;
    const saved = savedSeat(preset);
    if (saved) joinRoom(preset, known, saved, true);
  }
})();
