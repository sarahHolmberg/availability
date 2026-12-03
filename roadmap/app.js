// The main page is the road: the steps to the dance meet and where everyone is on it.
// The side pane holds the calendar: who is available, and you paint your own days. To SEND, you type your username:
// it must be one of the names in the database (the code), and then "You" on the road becomes that username.
// The people, their days, their step and their answers (call, games, food, agreed) are in the DATABASE (Netlify): the page reads them from
// /api every time it loads, and saves there when somebody sends (netlify/functions/road.mjs). Every send also goes
// out by EMAIL (Web3Forms), as a copy for the organiser. The organiser's window: hold a Sunday for 5 seconds.
const $ = (id) => document.getElementById(id);
const WEB3FORMS_URL = "https://api.web3forms.com/submit";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Small helpers. A day is kept as text "2026-12-10", so it sorts and saves easily.
const pad = (n) => String(n).padStart(2, "0");
const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const now = new Date();
const TODAY = key(now.getFullYear(), now.getMonth(), now.getDate());
const inMonths = (k) => MONTHS_SHOWN.includes(k.slice(0, 7));
let PEOPLE = []; // the people from the database (read when the page loads): [{ name, done, days, food }]
const API = "/api"; // the function netlify/functions/road.mjs
let CALL_TIMES = [], TAKEN = [], EVENT = null; // EVENT = the event set on the admin board (for calendars) // the times to book a video call (set by the organiser), and the ones already booked

/** Read the road from the database: the people and the call times, as this username sees it (none = as a guest:
 *  some people are hidden from guests, see HIDDEN in netlify/functions/road.mjs). */
async function readRoad(name = myName) {
  const data = name ? await api({ action: "view", name }) : await api();
  const old = name && PEOPLE.find((p) => p.name.toLowerCase() === name.toLowerCase()); // your own answers are not in this list:
  PEOPLE = data.people || [];
  const fresh = old && PEOPLE.find((p) => p.name.toLowerCase() === name.toLowerCase());  // keep them
  if (fresh) for (const k of ["call", "games", "food", "songs", "note", "contract"]) if (old[k] !== undefined && fresh[k] === undefined) fresh[k] = old[k];
  CALL_TIMES = data.callTimes || [];
  EVENT = data.event || null;
  const bare = (list) => JSON.stringify(list.map(({ kind, icon, title, id }) => ({ kind, icon, title, id })));
  if (Array.isArray(data.steps) && data.steps.length && bare(data.steps) !== bare(STEPS)) {
    STEPS = data.steps.map(stepWith); // the steps from the database
    if (R3.cards.length) buildRoad(); // they changed: build the road again
  }
  TAKEN = data.taken || [];
}
/** A call time as words: "Wed 25 Nov · 18:00". */
const timeWords = (t) => {
  const d = new Date(t);
  return isNaN(d) ? t : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " · " + t.slice(11, 16);
};

/** Ask the database: no body = read the people; a body = { action, ... }. Throws (with the reason and .status) when refused. */
async function api(body) {
  const res = await fetch(API, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  console.log(`[DB] ${body ? body.action : "read"} -> ${res.status}`, body && body.key ? "(organiser)" : data);
  if (!res.ok) throw Object.assign(new Error(data.error || `The server answered ${res.status}.`), { status: res.status });
  return data;
}
/** Put a person from the database in PEOPLE (new, or in place of what was known). */
function keep(person) {
  const i = PEOPLE.findIndex((p) => p.name.toLowerCase() === person.name.toLowerCase());
  if (i < 0) PEOPLE.push(person); else PEOPLE[i] = person;
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

/** The days of a person in config.js ("2026-12-10" or "2026-12-10 to 2026-12-13") as a list of single days. */
function listDays(days) {
  const out = [];
  for (const item of days || []) {
    const [from, to = from] = String(item).split(/\s*to\s*/).map((s) => s.trim());
    const d = new Date(from + "T12:00:00"), end = new Date(to + "T12:00:00");
    if (isNaN(d) || isNaN(end)) { console.warn("[CONFIG] not a date:", item); continue; }
    for (let n = 0; d <= end && n < 400; d.setDate(d.getDate() + 1), n++) out.push(key(d.getFullYear(), d.getMonth(), d.getDate()));
  }
  return out;
}
const load = (k) => { try { return JSON.parse(store.get(k)); } catch { return null; } };
const save = (k, v) => store.set(k, JSON.stringify(v));
const mine = (what) => `availability.${what}.${(myName || "_you").toLowerCase()}`; // this phone's own notes: "days" = the days painted but maybe not sent yet

let myName = null;  // the username typed on this phone (checked by the database), or null = not typed yet: you are "You"
let me = null;      // that person in folk, or null
let folk = [];      // everybody on the road, from the database

/** Put everybody together from PEOPLE (the database), and find you among them. */
function gather() {
  folk = PEOPLE.map((p) => ({ name: p.name, list: listDays(p.days), done: Number(p.done) || 0, agreed: !!p.agreed, role: p.role || "dancer", contract: p.contract || null,
    answers: { call: p.call || null, food: p.food || null, games: p.games || null, songs: p.songs || null } }));
  me = (myName && folk.find((p) => p.name.toLowerCase() === myName.toLowerCase())) || null;
  folk.forEach((p, i) => {
    p.list = p.list.filter(inMonths); // only the days on the calendar
    p.colour = `var(--p${i % 5})`;
    p.done = Math.min(STEPS.length, Math.max(p.done, p.list.length ? 1 : 0)); // days shown = step 1 finished
  });
}
/** Answers in one line: "Bowling, Darts · table tennis". */
const answerWords = (x) => Object.values(x || {}).map((v) => (Array.isArray(v) ? v.join(", ") : v)).filter(Boolean).join(" · ");

/** Days as words: "10-13 Dec, 14-16 Jan" (short), or one line per month for the email. */
function inWords(days, forEmail) {
  const months = new Map();
  for (const k of [...days].sort()) {
    const [y, m, d] = k.split("-").map(Number);
    const name = forEmail ? `${MONTHS[m - 1]} ${y}` : SHORT[m - 1];
    if (!months.has(name)) months.set(name, []);
    const runs = months.get(name), last = runs[runs.length - 1];
    if (last && last[1] === d - 1) last[1] = d; else runs.push([d, d]);
  }
  const text = (runs) => runs.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(", ");
  return [...months].map(([name, runs]) => (forEmail ? `${name}: ${text(runs)}` : `${text(runs)} ${name}`)).join(forEmail ? "\n" : " · ");
}

let picked = new Set();   // my days

// ------------------------------ The road (main page) ------------------------------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Where are you on the road? The step you finished last. Before you typed your username: the very first stop. */
const nowAt = () => (me ? me.done : 0);
const allStops = () => [{ icon: "🚩", title: "Start" }, ...STEPS];
const stepName = (i) => (i ? `Step ${i} of ${STEPS.length}` : "Start");

/** A name as shown everywhere, with 🎥 for a videographer. */
const label = (p) => (p.name || "") + (p.role === "videographer" ? " 🎥" : "");

// ------------------------------ The road in 3D ------------------------------
// The road runs from the horizon towards you; every step stands on it as a card, with who is there above it, and
// :fouR at the far end. Next / Back / Play (or pulling the road down) move the camera; tapping a step opens it.
const GAP = 12, FIRST = 9, AHEAD = 7, CAM_H = 3.4, ROAD_W = 4.2, FAR = 120;
const roadX = (z) => 3.4 * Math.sin(z * 0.043) + 1.6 * Math.sin(z * 0.011); // the road winds gently
const stepZ = (i) => FIRST + i * GAP;
let STOPS = allStops(), N = STOPS.length;                                   // N = the end of the road (:fouR)
let END_Z = stepZ(N - 1) + GAP * 2.2;
const camAt = (i) => (i >= N ? END_Z - 16 : stepZ(i) - AHEAD);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const R3 = { at: 0, pull: 0, cam: camAt(0), camX: 0, W: 0, H: 0, F: 0, HOR: 0, cards: [], tags: [], finale: null, ctx: null, dragging: false, dragged: false };

let roadBuilt = false;
function buildRoad() {
  const world = $("world");
  STOPS = allStops(); N = STOPS.length; END_Z = stepZ(N - 1) + GAP * 2.2;
  world.textContent = ""; $("bar").textContent = "";
  R3.ctx = $("roadCanvas").getContext("2d");
  if (!roadBuilt) R3.camX = roadX(R3.cam + 12);
  R3.cards = STOPS.map((s, i) => {
    const b = el("button", "step3"); b.type = "button";
    b.innerHTML = `<span class="icon" aria-hidden="true">${s.icon}</span><span class="eyebrow">${i ? `Step ${i}` : "Start"}</span><h2></h2><span class="mark"></span>`;
    b.querySelector("h2").textContent = s.title;
    b.setAttribute("aria-label", s.title);
    b.addEventListener("click", () => { if (!R3.dragged) openStop(i); });
    world.append(b);
    return b;
  });
  R3.tags = STOPS.map(() => { const t = el("div", "people3"); world.append(t); return t; });
  R3.finale = el("div", "finale3", ":fouR"); R3.finale.setAttribute("aria-hidden", "true"); world.append(R3.finale);
  for (let i = 0; i <= N; i++) $("bar").append(el("i"));
  view(Math.min(R3.at, N));
  if (roadBuilt) return;
  roadBuilt = true;
  sizeRoad();
  addEventListener("resize", sizeRoad);
  requestAnimationFrame(frame3);
}
function sizeRoad() {
  const c = $("roadCanvas"), dpr = Math.min(devicePixelRatio || 1, 2);
  R3.W = c.clientWidth; R3.H = c.clientHeight;
  c.width = Math.round(R3.W * dpr); c.height = Math.round(R3.H * dpr);
  R3.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  R3.F = Math.min(R3.W, R3.H * 1.1) * 0.95; R3.HOR = R3.H * 0.16;
}
function project(x, z, y = 0) {
  const dz = z - R3.cam;
  if (dz < 0.35) return null;
  return { x: R3.W / 2 + ((x - R3.camX) * R3.F) / dz, y: R3.HOR + ((CAM_H - y) * R3.F) / dz, k: R3.F / dz, dz };
}

/** Tap a step: the Days step opens the calendar, the start opens Join (until you joined), every other step its window. */
function openStop(i) {
  view(i);
  stopPlay();
  setTimeout(() => {
    if (i === 1) return pane(true);
    if (i === 0 && !me) return askCode();
    info(i);
  }, calm.matches ? 0 : 350);
}

/** Move the camera to a step (N = the end of the road). */
function view(i) {
  R3.at = Math.max(0, Math.min(N, i));
  [...$("bar").children].forEach((b, n) => b.classList.toggle("on", n <= R3.at));
  $("back").disabled = R3.at === 0;
  $("fwd").disabled = R3.at === N;
}
$("fwd").addEventListener("click", () => { stopPlay(); view(R3.at + 1); });
$("back").addEventListener("click", () => { stopPlay(); view(R3.at - 1); });
let playTimer = 0;
function stopPlay() { clearInterval(playTimer); playTimer = 0; $("play").textContent = "Play"; }
$("play").addEventListener("click", () => {
  if (playTimer) return stopPlay();
  if (R3.at === N) view(0);
  $("play").textContent = "Pause";
  playTimer = setInterval(() => { view(R3.at + 1); if (R3.at === N) stopPlay(); }, 2200);
});
// Pull: catch the road and drag it down towards you to go forward, up to go back.
let pullFrom = 0;
$("stage").addEventListener("pointerdown", (e) => {
  if (e.target.closest(".controls, .topbar")) return;
  R3.dragging = true; R3.dragged = false; pullFrom = e.clientY;
  $("stage").classList.add("dragging");
});
addEventListener("pointermove", (e) => {
  if (!R3.dragging) return;
  const dy = e.clientY - pullFrom;
  if (Math.abs(dy) > 6) { R3.dragged = true; stopPlay(); }
  R3.pull = Math.max(camAt(0) - camAt(R3.at) - 4, Math.min(camAt(N) - camAt(R3.at) + 4, dy * (GAP / 170)));
});
const letGo = () => {
  if (!R3.dragging) return;
  R3.dragging = false; $("stage").classList.remove("dragging");
  const z = camAt(R3.at) + R3.pull;
  let best = 0;
  for (let i = 0; i <= N; i++) if (Math.abs(camAt(i) - z) < Math.abs(camAt(best) - z)) best = i;
  R3.cam = z; R3.pull = 0; view(best);
  setTimeout(() => { R3.dragged = false; }, 0);
};
addEventListener("pointerup", letGo);
addEventListener("pointercancel", letGo);
let wheelLock = 0;
$("stage").addEventListener("wheel", (e) => {
  e.preventDefault();
  if (Date.now() < wheelLock || Math.abs(e.deltaY) < 8) return;
  wheelLock = Date.now() + 550;
  stopPlay(); view(R3.at + (e.deltaY < 0 ? 1 : -1)); // pulling down = forward
}, { passive: false });
addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea") || document.body.classList.contains("paneOpen") || !$("info").hidden || !$("gate").hidden || !$("tix").hidden) return;
  if (["ArrowUp", "ArrowRight", "PageDown"].includes(e.key)) { e.preventDefault(); stopPlay(); view(R3.at + 1); }
  if (["ArrowDown", "ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); stopPlay(); view(R3.at - 1); }
});

function frame3() {
  const target = camAt(R3.at) + R3.pull;
  R3.cam += calm.matches || R3.dragging ? target - R3.cam : (target - R3.cam) * 0.07;
  const lookX = roadX(R3.cam + 12);
  R3.camX += calm.matches ? lookX - R3.camX : (lookX - R3.camX) * 0.08;
  paintRoad();
  placeOnRoad();
  requestAnimationFrame(frame3);
}
function paintRoad() {
  const ctx = R3.ctx, { W, H, HOR } = R3, now = nowAt();
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, HOR, 0, W / 2, HOR, Math.max(W, H) * 0.7);
  g.addColorStop(0, "rgba(255,255,255,0.10)"); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const STEP = 0.5, walkedTo = stepZ(now);
  let prev = null;
  for (let z = Math.max(R3.cam + 0.4, 0); z < Math.min(R3.cam + FAR, END_Z + 2); z += STEP) {
    const cx = roadX(z), L = project(cx - ROAD_W / 2, z), R = project(cx + ROAD_W / 2, z);
    if (!L || !R) continue;
    const fog = Math.max(0, 1 - (z - R3.cam) / FAR);
    if (prev) {
      ctx.fillStyle = `rgba(30,30,30,${0.35 + 0.65 * fog})`;
      ctx.beginPath(); ctx.moveTo(prev.L.x, prev.L.y); ctx.lineTo(prev.R.x, prev.R.y); ctx.lineTo(R.x, R.y); ctx.lineTo(L.x, L.y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.15 + 0.75 * fog})`;
      ctx.lineWidth = Math.max(1, 0.06 * L.k);
      ctx.beginPath(); ctx.moveTo(prev.L.x, prev.L.y); ctx.lineTo(L.x, L.y); ctx.moveTo(prev.R.x, prev.R.y); ctx.lineTo(R.x, R.y); ctx.stroke();
      const C = project(cx, z), PC = project(roadX(z - STEP), z - STEP), walked = z < walkedTo; // solid where you have walked
      if (C && PC && (walked || Math.floor(z / 1.5) % 2 === 0)) {
        ctx.strokeStyle = `rgba(255,255,255,${(walked ? 0.95 : 0.5) * fog})`;
        ctx.lineWidth = Math.max(1, (walked ? 0.12 : 0.07) * C.k);
        ctx.beginPath(); ctx.moveTo(PC.x, PC.y); ctx.lineTo(C.x, C.y); ctx.stroke();
      }
    }
    prev = { L, R };
  }
  STOPS.forEach((_, i) => { // a ring on the road at every step, filled up to where you are
    const z = stepZ(i), p = project(roadX(z), z);
    if (!p || p.dz > FAR) return;
    const fog = Math.max(0, 1 - p.dz / FAR), rx = 0.9 * p.k, ry = rx * (CAM_H / p.dz) * 0.9 + rx * 0.08;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.fillStyle = i <= now ? `rgba(255,255,255,${0.9 * fog})` : "rgba(0,0,0,0.6)";
    ctx.fill();
    ctx.lineWidth = Math.max(1, 0.08 * p.k); ctx.strokeStyle = `rgba(255,255,255,${0.8 * fog})`; ctx.stroke();
  });
}
function put(node, p, s, fade, z) {
  node.style.visibility = fade > 0.02 ? "visible" : "hidden";
  node.style.opacity = Math.max(0, fade).toFixed(3);
  node.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%) scale(${s.toFixed(3)})`;
  node.style.zIndex = String(z);
}
function placeOnRoad() {
  const base = Math.min(1, R3.W / 520);
  R3.cards.forEach((card, i) => {
    const z = stepZ(i), p = project(roadX(z), z, 0.15), tag = R3.tags[i];
    if (!p || p.dz > FAR * 0.85) { card.style.visibility = tag.style.visibility = "hidden"; return; }
    const s = Math.min(1.1, 3 / Math.pow(p.dz, 0.62)) * base;
    const fade = Math.min(1, (FAR * 0.85 - p.dz) / 30) * Math.min(1, (p.dz - 0.8) / 2.5);
    const zi = 1000 - Math.round(p.dz * 4);
    put(card, p, s, fade, zi);
    card.tabIndex = fade > 0.3 ? 0 : -1;
    put(tag, { x: p.x, y: p.y - card.offsetHeight * s - 8 }, Math.min(1, Math.max(0.62, s * 1.05)), tag.childElementCount ? fade : 0, zi + 1);
  });
  const p = project(roadX(END_Z), END_Z, 0);
  if (p) put(R3.finale, p, Math.max(0.12, Math.min(1.6, 5.5 / Math.pow(p.dz, 0.85))) * base, Math.min(1, (p.dz - 1) / 4), 900 - Math.round(p.dz));
  else R3.finale.style.visibility = "hidden";
}

let panned = false; // has the camera already gone to your step once?
let ticketsFor = window.TICKETS_FOR || null; // the tickets link: whose tickets (tickets.js)
// Closing the tickets: the road shows where that person is
addEventListener("tickets:closed", (e) => {
  const name = (e.detail && e.detail.name) || ticketsFor;
  ticketsFor = null;
  const p = name && folk.find((x) => x.name.toLowerCase() === name.toLowerCase());
  drawMap();
  if (p) view(p.done);
});
/** Bring the road up to date: which step is yours, the next one, who is where, the Join button. */
function drawMap() {
  if (!R3.cards.length) buildRoad();
  const now = nowAt(), next = nextFor(me);
  // the end of the road: the day of the event (set on the admin board), or :fouR when there is none
  R3.finale.textContent = EVENT && EVENT.date ? new Date(EVENT.date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ":fouR";
  $("joinBtn").textContent = me ? label(me) : "Join";
  $("joinBtn").classList.toggle("me", !!me);
  STOPS.forEach((s, i) => {
    const card = R3.cards[i];
    card.classList.toggle("here", i === now);
    card.classList.toggle("passed", i < now);
    card.classList.toggle("next", !!(next && next.todo && next.i === i));
    const done = me && (s.agree ? me.agreed : s.contract ? !!me.contract : s.form ? answered(me, s.form.key) : false);
    card.querySelector(".mark").textContent = i === now ? "📍 You are here" : done ? "✓" : "";
    // who is there, above the step
    const tag = R3.tags[i];
    tag.textContent = "";
    const here = folk.filter((p) => p.done === i && (i > 0 || p === me) && !(s.agree && p.agreed));
    if (!me && i === 0) here.unshift({ name: "You", you: true });
    if (ticketsFor && s.kind === "tickets" && !here.some((p) => p.name.toLowerCase() === ticketsFor.toLowerCase())) { // the tickets link: that person above the step
      const p = folk.find((x) => x.name.toLowerCase() === ticketsFor.toLowerCase());
      here.unshift({ ...(p || { name: ticketsFor }), you: true });
    }
    const ok = s.agree ? folk.filter((p) => p.agreed) : [];
    const chips = [...here.map((p) => [p, ""]), ...ok.map((p) => [p, "✓ "])];
    chips.slice(0, 5).forEach(([p, pre]) => {
      const c = el("span", "person3" + (p === me || p.you ? " me" : ""));
      c.style.setProperty("--c", p.colour || "var(--ink)");
      c.append(el("i"), pre + (p === me ? `${label(p)} (you)` : label(p)));
      tag.append(c);
    });
    if (chips.length > 5) { const m = el("span", "person3 more", `+${chips.length - 5}`); tag.append(m); }
  });
  if (!panned) { // glide from the start to where you are (the tickets link: to the Tickets step)
    panned = true; R3.cam = camAt(0);
    const t = STEPS.findIndex((s) => s.kind === "tickets") + 1;
    view(ticketsFor && t ? t : now);
  }
  if (shownStep !== null) info(shownStep); // the step window is open: bring it up to date
}
$("joinBtn").addEventListener("click", () => askCode());

// ------------------------------ More about a step (tap a step) ------------------------------
let shownStep = null; // the step whose window is open, or null
function info(i) {
  shownStep = i;
  const s = allStops()[i], now = nowAt(), box = $("infoCard");
  box.textContent = "";
  const here = folk.filter((p) => p.done === i && (i > 0 || p === me) && !(s.agree && p.agreed));
  box.append(el("div", "bigIcon", s.icon), el("p", "nr", stepName(i)), el("h2", "", s.title));
  if (i <= now) box.append(el("p", "state " + (i < now ? "passed" : "now"), i < now ? "✓" : "📍 You are here"));
  if (here.length) {
    const who = el("div", "here");
    for (const p of here) {
      const chip = el("span", "chip" + (p === me ? " me" : ""));
      chip.style.setProperty("--c", p.colour);
      chip.append(el("i"), label(p));
      who.append(chip);
    }
    box.append(who);
  }
  if (s.form) box.append(answerForm(s.form));
  if (s.agree) box.append(agreeBox(i));
  if (s.contract) box.append(contractBox(i));
  if (s.kind === "tickets" && me) { // your tickets, in the viewer
    const b = el("button", "primary", "🎫 Your tickets"); b.type = "button";
    b.addEventListener("click", () => { closeInfo(); window.Tickets.open(me.name); });
    box.append(b);
  }
  const close = el("button", "link", "Close"); close.type = "button";
  close.addEventListener("click", () => { closeInfo(); stopWalk(); });
  box.append(close);
  $("info").hidden = false;
}
function closeInfo() { shownStep = null; $("info").hidden = true; }
$("info").addEventListener("click", (e) => { if (e.target === $("info")) closeInfo(); });

/** Has this person answered these questions? */
const answered = (p, key) => { const a = p.answers[key]; return !!a && Object.values(a).some((v) => (Array.isArray(v) ? v.length : v)); };

let justSaved = null; // the questions that were saved a moment ago (the window is drawn again, with "✓ Saved")
/** The questions of a step (call, games, food): tick the choices, write in the boxes, Save. Needs your username. */
function answerForm(f) {
  const form = el("form", "answer");
  if (!me) {
    const b = el("button", "primary", "Your username"); b.type = "button";
    b.addEventListener("click", () => askCode());
    form.append(b);
    return form;
  }
  const saved = (me.answers && me.answers[f.key]) || {};
  const ticked = new Set((f.pickKey && saved[f.pickKey]) || []);
  const mine = new Set(ticked);
  // The choices: fixed ones, or (for the call) the organiser's times still to come; a time someone else booked is greyed
  const choices = !f.picks ? [] : f.picks === "callTimes"
    ? CALL_TIMES.filter((t) => new Date(t) > new Date() || mine.has(t)).map((t) => ({ value: t, label: timeWords(t), off: TAKEN.includes(t) && !mine.has(t) }))
    : f.picks.map((p) => ({ value: p, label: p }));
  const picks = el("div", "places");
  const buttons = choices.map((c) => {
    const b = el("button", "", c.label); b.type = "button"; b.disabled = c.off;
    b.setAttribute("aria-pressed", ticked.has(c.value));
    b.addEventListener("click", () => {
      if (ticked.has(c.value)) ticked.delete(c.value);
      else { if (f.one) ticked.clear(); ticked.add(c.value); }
      buttons.forEach((x, n) => x.setAttribute("aria-pressed", ticked.has(choices[n].value)));
    });
    picks.append(b);
    return b;
  });
  if (choices.length) form.append(picks);
  const inputs = f.fields.map((x) => {
    const l = el("label"), input = el("input");
    input.value = saved[x.id] || ""; input.placeholder = x.hint; input.maxLength = 200;
    l.append(el("span", "", x.label), input);
    form.append(l);
    return input;
  });
  const label = walking ? "Next ›" : "Save"; // in the walkthrough every step ends with Next
  const msg = el("p", "error"), send = el("button", "primary", label);
  if (justSaved === f.key) { msg.className = "ok"; msg.textContent = "✓ Saved"; justSaved = null; }
  send.type = "submit";
  form.append(msg, send);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.className = "error";
    const answer = f.pickKey ? { [f.pickKey]: [...ticked] } : {};
    f.fields.forEach((x, i) => { answer[x.id] = inputs[i].value.trim(); });
    if (!ticked.size && f.fields.every((x) => !answer[x.id])) { msg.textContent = "Tick or write something first."; return; }
    if (f.all && f.fields.some((x) => !answer[x.id])) { msg.textContent = `All ${f.fields.length}, please.`; inputs.find((x) => !x.value.trim())?.focus(); return; }
    send.disabled = true; send.textContent = "Saving…"; msg.textContent = "";
    try {
      const { person } = await api({ action: "answer", form: f.key, name: me.name, answer }); // saved in the database
      if (f.key === "call") await readRoad().catch(() => {}); // the booked times change
      keep(person); // after reading the road: your own answers only come with your own record
      const lines = {};
      if (f.pickKey) lines[{ call: "Time", food: "Picked", games: "Games" }[f.key]] = answer[f.pickKey].map((v) => (f.key === "call" ? timeWords(v) : v)).join(", ") || "(nothing ticked)";
      f.fields.forEach((x) => { lines[x.label] = answer[x.id] || "(not written)"; });
      mail(`${TITLE}: ${f.key === "call" ? "video call booked by" : f.key + " of"} ${me.name}`, lines, { [f.key]: answer }).catch(() => {}); // and a copy by email
      gather(); closeInfo(); draw();
      walking ? walkOn() : nudge(true); // on to the next step
    } catch (err) {
      msg.textContent = `Not saved: ${err.message || "no connection"}. Try again.`;
      if (err.status === 409) { await readRoad().catch(() => {}); gather(); }
    } finally {
      send.disabled = false; send.textContent = label;
    }
  });
  return form;
}

/** The agree step: everybody who agreed (with a tick), and the "I agree" button for you, once you have had the video call. */
function agreeBox(i) {
  const box = el("div", "answer agree");
  const ok = folk.filter((p) => p.agreed);
  if (ok.length) {
    const row = el("div", "here");
    for (const p of ok) { const chip = el("span", "chip ok" + (p === me ? " me" : "")); chip.style.setProperty("--c", p.colour); chip.append("✓ ", label(p)); row.append(chip); }
    box.append(row);
  }
  if (!me) {
    const b = el("button", "primary", "Your username"); b.type = "button";
    b.addEventListener("click", () => askCode());
    box.append(b);
  } else if (me.agreed) {
    box.append(el("p", "ok", "✓ You agreed"));
  } else if (me.done >= i - 1) {
    const msg = el("p", "error"), b = el("button", "primary", "I agree"); b.type = "button";
    b.addEventListener("click", async () => {
      b.disabled = true; msg.textContent = "";
      try {
        keep((await api({ action: "agree", name: me.name })).person);
        mail(`${TITLE}: ${me.name} agreed`, { Agreed: "Yes" }, { agreed: true }).catch(() => {});
        gather(); closeInfo(); draw();
        walking ? walkOn() : nudge(true);
      } catch (err) { msg.textContent = `Not saved: ${err.message || "no connection"}. Try again.`; b.disabled = false; }
    });
    box.append(msg, b);
  }
  return box;
}

/** "Add to calendar": the .ics file (iPhone: Add to Calendar; Android: the calendar app) and Google Calendar. */
function calendarButtons() {
  const box = el("div", "calBox");
  const when = new Date(EVENT.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" }) + (EVENT.start ? ` · ${EVENT.start}${EVENT.end ? "–" + EVENT.end : ""}` : "");
  box.append(el("b", "", `📅 ${EVENT.title}`), el("span", "soft", when + (EVENT.location ? ` · ${EVENT.location}` : "")));
  const ics = el("a", "primary", "Add to calendar"); ics.href = "/api/event.ics";
  const g = el("a", "link", "Google Calendar"); g.target = "_blank"; g.rel = "noopener";
  fetch("/api/event.ics?json=1").then((r) => r.json()).then((d) => { if (d.google) g.href = d.google; }).catch(() => {});
  box.append(ics, g);
  return box;
}

/** The contract step: once you reach it, "Sign the contract" opens the contract signer with our contract and your name. */
function contractBox(i) {
  const box = el("div", "answer agree");
  if (!me) {
    const b = el("button", "primary", "Join"); b.type = "button";
    b.addEventListener("click", () => askCode());
    box.append(b);
  } else if (me.contract) {
    box.append(el("p", "ok", "✓ Signed"));
    if (EVENT) box.append(calendarButtons());
  } else if (me.done >= i - 1) {
    const a = el("a", "primary", "Sign the contract");
    a.href = `/contract-signer/?for=${encodeURIComponent(me.name)}`;
    box.append(a);
  }
  return box;
}

// ------------------------------ The nudge: after each step, on to the next ------------------------------
// The dancer's own steps, in order. When the next one is ours (the call itself, tickets, videographer), they are done
// for now and the card says so.
const stepOf = (test) => STEPS.findIndex(test) + 1; // the stop number on the road (0 = Start)


/** Has this person done one of their own steps? */
function doneOwn(p, st) {
  if (st.kind === "days") return p.list.length > 0;
  if (st.form) return answered(p, st.form.key);
  if (st.agree) return p.agreed;
  if (st.contract) return !!p.contract;
  return null; // not theirs: ours
}
/** What this person should do next: { todo: true, i: stop number }, or { wait: true } when it is our turn. Their
 *  questions can be answered any time; agreeing and the contract once they have reached the step before. */
function nextFor(p) {
  if (!p) return null;
  for (let i = 1; i <= STEPS.length; i++) {
    const st = STEPS[i - 1], ok = doneOwn(p, st);
    if (ok === null || ok) continue;
    if (st.agree || st.contract) return p.done >= i - 1 ? { todo: true, i } : { wait: true };
    return { todo: true, i };
  }
  return { wait: true, end: true }; // all of theirs is done
}

/** The dancer's own steps, done or not (for the dots on the card). */
const ownSteps = (p) => STEPS.map((st) => doneOwn(p, st)).filter((v) => v !== null);

/** The card at the bottom, as few words as possible and never pushy: "✓ Saved", a row of dots (one per step of
 *  theirs, filled when done), and the next step as a suggestion ("Next?"), or that they are all set for now. */
function nudge(saved) {
  const n = nextFor(me), box = $("nudge");
  if (!n) return;
  box.textContent = "";
  const top = el("p", "nudgeOk");
  if (saved) top.append("✓ Saved");
  const dots = el("span", "nudgeDots");
  dots.setAttribute("aria-label", `${ownSteps(me).filter(Boolean).length} of ${ownSteps(me).length}`);
  for (const ok of ownSteps(me)) dots.append(el("i", ok ? "on" : ""));
  top.append(dots);
  box.append(top);
  const close = el("button", "nudgeX", "✕"); close.type = "button"; close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => { box.hidden = true; });
  if (n.todo) {
    const s = allStops()[n.i];
    const go = el("button", "nudgeGo"); go.type = "button";
    go.append(el("span", "nudgeLabel", "Next?"), el("b", "", `${s.icon} ${s.title}`), el("span", "nudgeArrow", "›"));
    go.addEventListener("click", () => goTo(n.i));
    box.append(go, close);
  } else {
    box.append(el("b", "nudgeDone", n.end ? "✓ All set" : "✓ All set for now"), el("span", "nudgeLabel", n.end ? "Thank you" : "We'll be in touch"), close);
  }
  box.hidden = false;
  box.classList.remove("show"); void box.offsetWidth; box.classList.add("show");
}

// ------------------------------ The walkthrough (the link /go, which opens /roadmap/?walk) ------------------------------
// Username first (unless this phone remembers it), then each step that is still to do opens by itself, ending with
// "Next ›". After each one the road pans to where you are now, then the next step opens. Done ones are skipped.
const WALK = new URLSearchParams(location.search).has("walk");
let walking = false;

/** Open the next thing to do; when it is our turn, the "all set" card. */
function walkStep() {
  if (!walking) return;
  if (!me) return askCode(walkStep);
  const n = nextFor(me);
  $("send").textContent = "Next ›";
  if (n.todo) return goTo(n.i);
  walking = false;
  $("send").textContent = "Send";
  nudge(false);
}

/** Closing a step during the walkthrough stops it; the small "Next?" card stays, so the way on is never lost. */
function stopWalk() {
  if (!walking) return;
  walking = false;
  $("send").textContent = "Send";
  if (me) nudge(false);
}

/** After a step in the walkthrough: pan to your new place on the road (you can see yourself move), then the next. */
function walkOn() {
  const card = R3.cards[nowAt()];
  view(nowAt()); // the camera moves along the road to your new place
  if (card) { card.classList.add("arrive"); setTimeout(() => card.classList.remove("arrive"), 1600); }
  setTimeout(walkStep, calm.matches ? 300 : 1700);
}

/** Open a step: the Days pane for the days, otherwise pan the road to the step and open its window. */
function goTo(i) {
  $("nudge").hidden = true;
  closeInfo();
  pane(false);
  view(i); // the camera moves to the step first, then it opens
  setTimeout(() => (i === 1 ? pane(true) : info(i)), calm.matches ? 0 : 900);
}

// ------------------------------ The side pane ------------------------------
function pane(open) {
  document.body.classList.toggle("paneOpen", open);
  $("pane").inert = !open;
  $("tab").setAttribute("aria-expanded", open);
  if (open) $("paneClose").focus({ preventScroll: true });
}
$("tab").addEventListener("click", () => pane(!document.body.classList.contains("paneOpen")));
$("paneClose").addEventListener("click", () => { pane(false); stopWalk(); });
$("shade").addEventListener("click", () => pane(false));

// ------------------------------ The calendar (in the side pane) ------------------------------
function draw() {
  drawMap();
  const others = folk.filter((p) => p !== me);
  $("hello").textContent = me ? `Hi ${me.name}` : "";
  $("leave").hidden = !me;

  // Who is on the calendar
  const legend = $("legend");
  legend.textContent = "";
  const row = (colour, name, text, mine) => {
    const li = document.createElement("li"), i = document.createElement("i"), b = document.createElement("b"), s = document.createElement("span");
    li.style.setProperty("--c", colour); if (mine) li.className = "me";
    b.textContent = name; s.textContent = text;
    li.append(i, b, s); legend.append(li);
    return s;
  };
  row("var(--go)", me ? `You (${me.name})` : "You", "", true).id = "myDays";
  for (const p of others) if (p.list.length) row(p.colour, label(p), inWords(p.list));
  if (!legend.children.length) row("var(--line)", "Nobody yet", "Be the first");

  // The months. Under a day: one dot per person who is free, in that person's colour
  const box = $("months");
  box.textContent = "";
  for (const ym of MONTHS_SHOWN) {
    const [y, m] = ym.split("-").map(Number), month = m - 1;
    const first = new Date(y, month, 1), days = new Date(y, month + 1, 0).getDate();
    const sec = document.createElement("section"); sec.className = "month";
    const h = document.createElement("h3"); h.textContent = `${MONTHS[month]} ${y}`;
    const wd = document.createElement("div"); wd.className = "weekdays";
    const grid = document.createElement("div"); grid.className = "grid"; grid.setAttribute("role", "grid");

    // A weekday name takes its whole column in that month: all on, or (if they are all on already) all off.
    WEEKDAYS.forEach((name, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = name;
      b.setAttribute("aria-label", `All ${name} days in ${MONTHS[month]}`);
      b.addEventListener("click", () => {
        const cells = [...grid.children].filter((c, n) => n % 7 === i && c.dataset.day && c.dataset.day >= TODAY);
        const on = !cells.every((c) => picked.has(c.dataset.day));
        cells.forEach((c) => set(c, on));
      });
      wd.append(b);
    });

    for (let i = (first.getDay() + 6) % 7; i > 0; i--) grid.append(document.createElement("span")); // the week starts on Monday
    for (let d = 1; d <= days; d++) {
      const k = key(y, month, d), who = others.filter((p) => p.list.includes(k));
      const cell = document.createElement("div");
      cell.className = "day" + (k < TODAY ? " past" : "") + (k === TODAY ? " today" : "") + (who.length ? " busy" : "") + (picked.has(k) ? " on" : "");
      cell.dataset.day = k;
      if (new Date(y, month, d).getDay() === 0) cell.dataset.sunday = "1";
      cell.setAttribute("role", "gridcell");
      cell.append(String(d));
      let label = `${d} ${MONTHS[month]}`;
      if (who.length) {
        const dots = document.createElement("div"); dots.className = "dots";
        for (const p of who) { const dot = document.createElement("i"); dot.style.setProperty("--c", p.colour); dots.append(dot); }
        cell.append(dots);
        label += `: ${who.map((p) => p.name).join(", ")}`;
      }
      cell.setAttribute("aria-label", label);
      if (k >= TODAY) { cell.tabIndex = 0; cell.setAttribute("aria-selected", picked.has(k)); }
      grid.append(cell);
    }
    sec.append(h, wd, grid); box.append(sec);
  }
  count();
}

function count() {
  $("sendError").textContent = "";
  $("count").textContent = picked.size;
  $("countLabel").textContent = picked.size === 1 ? "day" : "days";
  $("clear").hidden = picked.size === 0;
  $("myDays").textContent = picked.size ? inWords(picked) : "No days yet";
  save(mine("days"), [...picked].sort());
}

/** Switch one of my days on or off (on = true/false). Days that have passed cannot be chosen. */
function set(cell, on) {
  const k = cell?.dataset?.day;
  if (!k || k < TODAY || picked.has(k) === on) return;
  on ? picked.add(k) : picked.delete(k);
  cell.classList.toggle("on", on);
  cell.setAttribute("aria-selected", on);
  if (navigator.vibrate) navigator.vibrate(8);
  count();
}

// Painting: the first day you touch decides (was it off? then you paint days ON; was it on? then you wipe them OFF),
// and every day your finger passes gets the same. Sideways paints; up and down still scrolls the page, and when the
// phone takes a touch as scrolling, the day that touch started on goes back to what it was.
let painting = null;  // null = not painting, true = switching on, false = switching off
let startCell = null; // the day the touch started on
let moved = false;    // did the touch reach a second day?
let holding = 0;      // the timer of the secret long press
const SECRET_HOLD = 5000; // CHANGE HERE: how long (ms) a Sunday must be held
const dayAt = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".day");
$("months").addEventListener("pointerdown", (e) => {
  const cell = dayAt(e);
  if (!cell || cell.classList.contains("past")) return;
  painting = !picked.has(cell.dataset.day);
  startCell = cell; moved = false;
  set(cell, painting);
  // The secret: keep a Sunday pressed for 5 seconds (without moving) and the organiser's window opens
  clearTimeout(holding);
  if (cell.dataset.sunday) holding = setTimeout(() => {
    if (painting === null || moved) return;
    set(startCell, !painting); // the press was not meant as a tap: the day goes back to what it was
    painting = null;
    secret();
  }, SECRET_HOLD);
});
$("months").addEventListener("contextmenu", (e) => e.preventDefault()); // a long press must not open the phone's own menu
addEventListener("pointermove", (e) => {
  if (painting === null) return;
  const cell = dayAt(e);
  if (cell && cell !== startCell) { moved = true; clearTimeout(holding); }
  set(cell, painting);
});
addEventListener("pointerup", () => { painting = null; clearTimeout(holding); });
addEventListener("pointercancel", () => {
  if (painting !== null && !moved) set(startCell, !painting); // it was a scroll, not a tap
  painting = null; clearTimeout(holding);
});
$("months").addEventListener("keydown", (e) => {
  if ((e.key === " " || e.key === "Enter") && e.target.dataset.day) { e.preventDefault(); set(e.target, !picked.has(e.target.dataset.day)); }
});
$("clear").addEventListener("click", () => { picked.clear(); draw(); });

// ------------------------------ The code ------------------------------
/** Continue as this username (the database said yes): the days known for them (painted before on this phone, or else
 *  from the database), plus the days painted just now as "You". */
function open(name) {
  const justPainted = !myName && picked.size ? [...picked] : null;
  myName = (PEOPLE.find((p) => p.name.toLowerCase() === String(name).trim().replace(/^@/, "").toLowerCase()) || { name }).name;
  store.set("availability.code", myName);
  store.del("availability.days._you");
  gather();
  const before = load(mine("days")), known = Array.isArray(before) ? before : me.list; // your days from earlier
  picked = new Set([...known, ...(justPainted || [])].filter((d) => d >= TODAY && inMonths(d))); // what you just painted is added to them
  $("gate").hidden = true; $("done").hidden = true;
  draw();
}

let afterCode = null; // what to do once the username is accepted (send the days), or null
let role = "dancer";
function setRole(r) {
  role = r;
  document.querySelectorAll(".role").forEach((b) => b.setAttribute("aria-checked", b.dataset.role === r));
}
document.querySelectorAll(".role").forEach((b) => b.addEventListener("click", () => setRole(b.dataset.role)));
function askCode(then) {
  afterCode = then || null;
  setRole("dancer"); // always Dancer to begin with
  $("gate").hidden = false; $("gateError").textContent = ""; $("code").value = ""; $("code").focus();
}
$("gateClose").addEventListener("click", () => { $("gate").hidden = true; if (walking && !me) walking = false; });
$("gate").addEventListener("click", (e) => { if (e.target === $("gate")) $("gate").hidden = true; });
addEventListener("keydown", (e) => { // Escape closes the window on top: first the code window, then the side pane
  if (e.key !== "Escape") return;
  if (!$("gate").hidden) $("gate").hidden = true; else if (!$("read").hidden) $("read").hidden = true; else if (shownStep !== null) closeInfo(); else if ($("done").hidden) pane(false);
});

$("gateForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const typed = $("code").value.trim(), btn = $("gateForm").querySelector(".primary");
  const wrong = (text) => {
    $("gateError").textContent = text;
    $("code").classList.remove("shake"); void $("code").offsetWidth; $("code").classList.add("shake");
    $("code").select();
  };
  if (!typed) return wrong("Type your username first.");
  btn.disabled = true; $("gateError").textContent = "";
  try {
    await api({ action: "check", name: typed });                         // the database knows who is on the list
    const { person } = await api({ action: "join", name: typed, role });  // and keeps the role
    await readRoad(person.name).catch(() => {});                   // the road as this person sees it
    keep(person);
    const then = afterCode; afterCode = null;
    open(person.name);
    if (then) then();
    else if (shownStep === null && nextFor(me)?.todo) nudge(false);
  } catch (err) {
    console.warn("[CODE] REFUSED:", typed, err.message);
    wrong(err.status === 403 ? "That username is not on the list. Check the spelling, or ask to be added." : `Could not check: ${err.message || "no connection"}. Try again.`);
  } finally {
    btn.disabled = false;
  }
});

$("leave").addEventListener("click", async () => {
  store.del("availability.code"); myName = null; picked = new Set(); $("note").value = "";
  await readRoad().catch(() => {}); // back to what a guest sees
  gather(); draw();
});

// ------------------------------ The email ------------------------------
/** Send one email through Web3Forms: a subject, the lines { label: text } and the facts for the JSON line (what
 *  "Read progress" takes in). Throws (with the reason) when it is not sent.
 *  Debug prints (browser console, F12): every step of the sending, tagged [MAIL]. The key is shown shortened. */
async function mail(subject, lines, facts) {
  if (!WEB3FORMS_KEY) { console.warn("[MAIL] NOT SENT: the Web3Forms key is missing (config.js)."); throw new Error("sending is not set up yet (the Web3Forms key is missing in config.js)"); }
  const form = new FormData();
  form.append("access_key", WEB3FORMS_KEY);
  form.append("subject", subject);
  form.append("from_name", TITLE);
  form.append("Name", me.name);
  for (const [label, text] of Object.entries(lines)) form.append(label, text);
  form.append("JSON", JSON.stringify({ name: me.name, ...facts }));
  const shown = Object.fromEntries(form);
  shown.access_key = WEB3FORMS_KEY.slice(0, 8) + "…";
  console.log("[MAIL] 1. Sending to", WEB3FORMS_URL, "at", new Date().toLocaleTimeString());
  console.log("[MAIL] 2. What is sent:", shown);
  const started = performance.now();
  try {
    const res = await fetch(WEB3FORMS_URL, { method: "POST", headers: { Accept: "application/json" }, body: form });
    console.log(`[MAIL] 3. The mail service answered: ${res.status} ${res.statusText} after ${Math.round(performance.now() - started)} ms`);
    const raw = await res.text();
    let data = {};
    try { data = JSON.parse(raw); } catch { console.warn("[MAIL] The answer is not JSON:", raw.slice(0, 300)); }
    console.log("[MAIL] 4. Its answer:", data);
    if (!res.ok || !data.success) throw new Error(data.message || `The mail service answered ${res.status}.`);
    console.log("[MAIL] 5. SENT ✓ The mail service accepted it. Check the inbox (and the spam folder).");
  } catch (err) {
    console.error("[MAIL] NOT SENT ✗", err.message || err, navigator.onLine ? "" : "(this device is offline)");
    throw err;
  }
}

$("send").addEventListener("click", sendDays);
async function sendDays() {
  if (!me) return askCode(sendDays); // first your username (the database checks it), then it saves
  const btn = $("send"), n = picked.size;
  btn.disabled = true; btn.textContent = "Saving…"; $("sendError").textContent = "";
  const note = $("note").value.trim();
  const lines = { Available: n ? inWords(picked, true) : "No days (everything removed)" };
  if (note) lines.Note = note;
  if (n) lines["All days"] = [...picked].sort().join(", ");
  try {
    const days = [...picked].sort();
    keep((await api({ action: "days", name: me.name, days, note })).person); // saved in the database: everyone sees it
    mail(`${TITLE}: ${me.name} (${n} ${n === 1 ? "day" : "days"})`, lines, { days }).catch(() => {}); // and a copy by email
    gather(); draw();
    pane(false);
    walking ? walkOn() : nudge(true); // on to the next step
  } catch (err) {
    $("sendError").textContent = `Not saved: ${err.message || "no connection"}. Your days are kept; try again.`;
  } finally {
    btn.textContent = walking ? "Next ›" : "Send"; btn.disabled = false;
  }
}
$("again").addEventListener("click", () => { $("done").hidden = true; });

// ------------------------------ The organiser's window (hold a Sunday for 5 seconds) ------------------------------
let adminKey = "";
try { adminKey = sessionStorage.getItem("availability.key") || ""; } catch {}

function secret() {
  console.log("[SECRET] the organiser's window opens");
  $("read").hidden = false; $("readMsg").textContent = "";
  if (adminKey) admin({ action: "admin-list" }); else { $("adminList").textContent = ""; $("adminAdd").hidden = true; $("adminTimes").hidden = true; $("adminContract").hidden = true; $("adminForm").hidden = false; $("adminKey").focus(); }
}

/** One organiser action on the database; then the list is drawn again and the road follows. */
async function admin(body) {
  const msg = $("readMsg");
  msg.className = "error"; msg.textContent = "";
  try {
    const { people, callTimes } = await api({ ...body, key: adminKey });
    if (callTimes) drawTimes(callTimes);
    showContract();
    try { sessionStorage.setItem("availability.key", adminKey); } catch {}
    $("adminForm").hidden = true; $("adminAdd").hidden = false;
    drawAdmin(people);
    await readRoad();                         // the road: read fresh
    if (myName) { const self = people.find((p) => p.name.toLowerCase() === myName.toLowerCase()); if (self) keep(self); }
    gather(); draw();
  } catch (err) {
    msg.textContent = err.message || "No connection.";
    if (err.status === 403 || err.status === 503) { adminKey = ""; $("adminForm").hidden = false; $("adminAdd").hidden = true; $("adminTimes").hidden = true; $("adminList").textContent = ""; }
  }
}

/** Everybody in the database: their step (− and + move them along the road), their days, answers and note. */
function drawAdmin(people) {
  const list = $("adminList"), stops = allStops();
  list.textContent = "";
  if (!people.length) list.append(el("p", "soft", "Nobody yet. Add a username below."));
  for (const p of people) {
    const row = el("div", "adminRow"), step = el("div", "stepper");
    const move = (by) => admin({ action: "admin-save", name: p.name, by });
    const minus = el("button", "", "−"), plus = el("button", "", "+"), del = el("button", "link", "Remove");
    minus.type = plus.type = del.type = "button";
    minus.disabled = p.done <= (p.days.length ? 1 : 0); plus.disabled = p.done >= STEPS.length;
    minus.setAttribute("aria-label", `${p.name}: one step back`); plus.setAttribute("aria-label", `${p.name}: one step forward`);
    minus.addEventListener("click", () => move(-1)); plus.addEventListener("click", () => move(1));
    del.addEventListener("click", () => { if (confirm(`Remove ${p.name}? Their username stops working and their days are deleted.`)) admin({ action: "admin-remove", name: p.name }); });
    step.append(minus, el("b", "", String(p.done)), plus);
    row.append(el("b", "who", label(p)), step,
      el("p", "soft", p.done ? `${stepName(p.done)}: ${(stops[p.done] || stops[stops.length - 1]).title}` : "Not started"),
      el("p", "", p.days.length ? `📅 ${inWords(p.days)}` : "📅 no days yet"));
    if (p.role === "videographer") row.append(el("p", "", "🎥 videographer"));
    if (p.contract) { const a = el("a", "", "📄 signed contract"); a.href = p.contract; a.target = "_blank"; const line = el("p"); line.append(a); row.append(line); }
    if (p.call) row.append(el("p", "", `🗓️ ${[...(p.call.times || []).map(timeWords), p.call.other].filter(Boolean).join(" · ")}`));
    if (p.games) row.append(el("p", "", `🎳 ${answerWords(p.games)}`));
    if (p.food) row.append(el("p", "", `🍔 ${answerWords(p.food)}`));
    if (p.songs) row.append(el("p", "", `🎵 ${answerWords(p.songs)}`));
    if (p.note) row.append(el("p", "", `✏️ ${p.note}`));
    if (p.agreed) row.append(el("p", "", "🤝 agreed"));
    row.append(del);
    list.append(row);
  }
}
/** The times to book a video call: each with × to take it away, and a box to add one. */
let adminTimes = [];
function drawTimes(times) {
  adminTimes = times;
  $("adminTimes").hidden = false;
  const list = $("timeList");
  list.textContent = "";
  for (const t of times) {
    const chip = el("span", "timeChip", timeWords(t)), x = el("button", "", "×");
    x.type = "button"; x.setAttribute("aria-label", `Remove ${timeWords(t)}`);
    x.addEventListener("click", () => admin({ action: "admin-times", times: adminTimes.filter((v) => v !== t) }));
    chip.append(x);
    list.append(chip);
  }
}
/** The contract the dancers sign: which one is uploaded, and uploading a new one. */
async function showContract() {
  $("adminContract").hidden = false;
  try {
    const r = await fetch("/api/contract?template=1&info=1", { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    $("contractNow").textContent = r.ok ? `✓ ${d.file}${d.at ? " · " + new Date(d.at).toLocaleDateString("en-GB") : ""}` : "None yet";
  } catch { $("contractNow").textContent = ""; }
}
$("contractUp").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = $("contractFile").files[0];
  if (!f) return;
  $("contractNow").textContent = "Uploading…";
  const r = await fetch("/api/contract?template=1", { method: "POST", headers: { "Content-Type": "application/pdf", "X-Key": adminKey, "X-File": encodeURIComponent(f.name) }, body: f });
  const d = await r.json().catch(() => ({}));
  $("contractFile").value = "";
  if (!r.ok) { $("contractNow").textContent = d.error || "Not uploaded."; return; }
  showContract();
});
$("timeAdd").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("timeNew").value; // "2026-11-25T18:00"
  if (!t) return;
  $("timeNew").value = "";
  admin({ action: "admin-times", times: [...adminTimes, t.slice(0, 16)] });
});
$("adminForm").addEventListener("submit", (e) => { e.preventDefault(); adminKey = $("adminKey").value; $("adminKey").value = ""; admin({ action: "admin-list" }); });
$("adminAdd").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("adminName").value.trim();
  if (!name) return;
  $("adminName").value = "";
  admin({ action: "admin-save", name, done: 0 });
});
$("readClose").addEventListener("click", () => { $("read").hidden = true; });
$("read").addEventListener("click", (e) => { if (e.target === $("read")) $("read").hidden = true; });

// ------------------------------ Start ------------------------------
document.title = TITLE;
$("title").textContent = TITLE;
pane(false);
(async () => {
  if (window.AWAY) return; // the old address: redirect.js is sending the visitor to the new one
  // The people: read from the database, fresh every time the page loads
  try {
    await readRoad();
  } catch (err) {
    console.error("[DB] the people could not be read:", err.message || err);
    $("dataError").textContent = "The people could not be loaded. Check your connection and reload the page.";
  }
  // Been here before on this phone: continue as you (if the database still knows the username)
  const before = store.get("availability.code");
  if (before) {
    try {
      const { person } = await api({ action: "check", name: before }); await readRoad(person.name); keep(person); myName = null; open(before);
      if (WALK) { walking = true; setTimeout(walkStep, 900); }                 // the walkthrough link
      else if (nextFor(me)?.todo) setTimeout(() => nudge(false), 1300); // something left to do: point to it
      return;
    }
    catch (err) { if (err.status === 403) store.del("availability.code"); }
  }
  gather();
  picked = new Set((load(mine("days")) || []).filter((d) => d >= TODAY && inMonths(d)));
  draw();
  if (WALK) { walking = true; setTimeout(walkStep, 500); } // the walkthrough link: first the username
})();
