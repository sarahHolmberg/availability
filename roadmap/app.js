// The main page is the road: the steps to the dance meet and where everyone is on it.
// The side pane holds the calendar: who is available, and you paint your own days. To SEND, you type your username:
// it must be one of the names in the database (the code), and then "You" on the road becomes that username.
// The people, their days, their step and their answers (call, games, food, agreed) are in the DATABASE (Netlify): the page reads them from
// /api every time it loads, and saves there when somebody sends (netlify/functions/road.mjs). Every send also goes
// out by EMAIL (Web3Forms), as a copy for the organiser. Hold a Sunday for 5 seconds: the admin board.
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
let PEOPLE = []; // everybody on every day: one entry per person per day [{ name, role, event, done, days, agreed, ... }]
const API = "/api"; // the function netlify/functions/road.mjs
let CALL_TIMES = [], TAKEN = []; // the times to book a video call (set on the admin board), and the ones already booked
let DAYS = [];     // the dance days, in date order [{ id, title, date, start, end, location, details }]
let DAY = null;    // the day the page is about right now (the one of the step you tapped; at first: your own day)
let EVENT = null;  // that day (for calendars)
const sameName = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
/** A day as a short date: "12 Dec" (or its name, when it has no date yet). */
const dayShort = (d) => (d ? (d.date ? new Date(d.date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : d.title) : "");
const dayOf = (id) => DAYS.find((d) => d.id === id) || null;

/** Read the road from the database: everybody on every day, the days, the call times, as this username sees it
 *  (none = as a guest: some people are hidden from guests, see HIDDEN in netlify/functions/road.mjs). */
async function readRoad(name = myName) {
  const data = name ? await api({ action: "view", name }) : await api();
  const mine = name ? PEOPLE.filter((p) => sameName(p.name, name)) : []; // your own answers are not in this list: keep them
  PEOPLE = data.people || [];
  for (const old of mine) {
    const fresh = PEOPLE.find((p) => sameName(p.name, name) && p.event === old.event);
    if (!fresh) { PEOPLE.push(old); continue; } // a day you are on but have not started: only you know it
    for (const k of ["call", "games", "food", "songs", "note", "contract"]) if (old[k] !== undefined && fresh[k] === undefined) fresh[k] = old[k];
  }
  CALL_TIMES = data.callTimes || [];
  TAKEN = data.taken || [];
  const bare = (list) => JSON.stringify(list.map(({ kind, icon, title, id }) => ({ kind, icon, title, id })));
  const newDays = Array.isArray(data.events) && data.events.length ? data.events : DAYS.length ? DAYS : [{ id: "e1", title: TITLE, date: "" }];
  const changed = JSON.stringify(newDays) !== JSON.stringify(DAYS) || (Array.isArray(data.steps) && data.steps.length && bare(data.steps) !== bare(STEPS));
  DAYS = newDays;
  if (Array.isArray(data.steps) && data.steps.length) STEPS = data.steps.map(stepWith); // the steps from the database
  if (!dayOf(DAY)) DAY = pickDay();
  EVENT = dayOf(DAY);
  if (changed && R3.items.length) buildRoad(); // days or steps changed: build the road again
}
/** Your own day: the first of your days still to come (else your last); a guest: the first day still to come. */
function pickDay() {
  const today = new Date().toISOString().slice(0, 10);
  const mine = myName ? DAYS.filter((d) => PEOPLE.some((p) => p.event === d.id && sameName(p.name, myName))) : [];
  const list = mine.length ? mine : DAYS;
  return (list.find((d) => !d.date || d.date >= today) || list[list.length - 1] || DAYS[0] || {}).id || null;
}
/** Make this the day the page is about (the calendar, the step windows, the walkthrough). */
function setDay(id) {
  if (!id || id === DAY) return;
  DAY = id; EVENT = dayOf(id);
  gather();
  if (myName) loadPicked();
}
/** My days on the calendar for the day the page is about: painted on this phone (maybe not sent yet), else from the database. */
function loadPicked() {
  const before = load(mine("days"));
  picked = new Set((Array.isArray(before) ? before : me ? me.list : []).filter((d) => d >= TODAY && inMonths(d)));
}
/** My days, in order. */
const myDays = () => (myName ? DAYS.filter((d) => PEOPLE.some((p) => p.event === d.id && sameName(p.name, myName))) : []);
/** What to do next on any of my days: the day the page is about first, then my other days in order. */
function nextAny() {
  const n = nextFor(me);
  if (!n || n.todo) return n && { ...n, day: DAY };
  for (const d of myDays()) {
    if (d.id === DAY) continue;
    const p = folkOn(d.id).find((x) => sameName(x.name, myName)), m = nextFor(p);
    if (m && m.todo) return { ...m, day: d.id };
  }
  return n;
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
/** Put a person's entries from the database in PEOPLE (in place of what was known about them). */
function keep(res) {
  const list = (res && res.entries) || [];
  if (!list.length) return;
  PEOPLE = PEOPLE.filter((p) => !sameName(p.name, list[0].name)).concat(list);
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
const mine = (what) => `availability.${what}.${(myName || "_you").toLowerCase()}${myName && DAY ? "." + DAY : ""}`; // this phone's own notes: "days" = the days painted but maybe not sent yet

let myName = null;  // the username typed on this phone (checked by the database), or null = not typed yet: you are "You"
let me = null;      // you on the day the page is about (in folk), or null
let folk = [];      // everybody on the day the page is about

/** One entry (a person on a day) as the page uses it. */
function person(p) {
  const names = [...new Set(PEOPLE.map((x) => x.name.toLowerCase()))];
  const list = listDays(p.days).filter(inMonths); // only the days on the calendar
  return { name: p.name, event: p.event, list, done: Math.min(STEPS.length, Math.max(Number(p.done) || 0, list.length ? 1 : 0)), agreed: !!p.agreed,
    role: p.role || "dancer", contract: p.contract || null, colour: `var(--p${names.indexOf(p.name.toLowerCase()) % 5})`, // one colour per person, on every day
    answers: { call: p.call || null, food: p.food || null, games: p.games || null, songs: p.songs || null } };
}
/** Everybody on the day the page is about, and you among them. */
function gather() {
  folk = PEOPLE.filter((p) => p.event === DAY).map(person);
  me = (myName && folk.find((p) => sameName(p.name, myName))) || null;
}
/** You on any day (for the Join button): your first entry. */
const meAny = () => (myName ? PEOPLE.find((p) => sameName(p.name, myName)) || null : null);
/** Everybody on a given day (for the road, which shows every day at once). */
const folkOn = (id) => PEOPLE.filter((p) => p.event === id).map(person);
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
const stepName = (i) => (i ? `Step ${i} of ${STEPS.length}${DAYS.length > 1 && EVENT ? " · " + dayShort(EVENT) : ""}` : "Start");

/** A name as shown everywhere, with 🎥 for a videographer. */
const label = (p) => (p.name || "") + (p.role === "videographer" ? " 🎥" : "");

// ------------------------------ The road in 3D ------------------------------
// The road runs from the horizon towards you, through every day: the day's steps stand on it as cards (who is there
// above each), and the day ends at its date, glowing; after it the next day's steps, and so on. Next / Back / Play (or
// pulling the road down) move the camera; tapping a step opens it (for that day), tapping a date shows the day.
const GAP = 12, FIRST = 9, AHEAD = 7, CAM_H = 3.4, ROAD_W = 4.2, FAR = 120;
const roadX = (z) => 3.4 * Math.sin(z * 0.043) + 1.6 * Math.sin(z * 0.011); // the road winds gently
let ROAD = [];   // what stands on the road, in order: { type: "start" } | { type: "step", day, i } | { type: "sign", day }
let Z = [];      // where each one stands
let N = 0;       // the last place on the road (the last day's date)
let END_Z = 0;
const camAt = (g) => (ROAD[g]?.type === "sign" ? Z[g] - 15 : (Z[g] ?? FIRST) - AHEAD);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const R3 = { at: 0, pull: 0, cam: FIRST - AHEAD, camX: 0, W: 0, H: 0, F: 0, HOR: 0, items: [], ctx: null, dragging: false, dragged: false };
/** The place on the road of step i (0 = before step 1) of a day. */
function gStep(day, i) {
  if (i > 0) return Math.max(0, ROAD.findIndex((r) => r.type === "step" && r.day === day && r.i === i));
  const k = DAYS.findIndex((d) => d.id === day);
  return k <= 0 ? 0 : ROAD.findIndex((r) => r.type === "sign" && r.day === DAYS[k - 1].id); // a day starts at the date before it
}
/** Your place on the road (on the day the page is about); a guest: the start. */
const gNow = () => (me ? gStep(DAY, me.done) : 0);

let roadBuilt = false;
function buildRoad() {
  const world = $("world");
  ROAD = [{ type: "start" }];
  for (const d of DAYS) { STEPS.forEach((_, n) => ROAD.push({ type: "step", day: d.id, i: n + 1 })); ROAD.push({ type: "sign", day: d.id }); }
  Z = []; let z = FIRST;
  ROAD.forEach((r, g) => { Z[g] = z; z += r.type === "sign" || ROAD[g + 1]?.type === "sign" ? GAP * 1.9 : GAP; }); // more room around each date
  N = ROAD.length - 1; END_Z = Z[N] + 2;
  world.textContent = ""; $("bar").textContent = "";
  R3.ctx = $("roadCanvas").getContext("2d");
  if (!roadBuilt) { R3.cam = camAt(0); R3.camX = roadX(R3.cam + 12); }
  R3.items = ROAD.map((r, g) => {
    let node;
    if (r.type === "sign") {
      node = el("button", "finale3"); node.type = "button";
      node.addEventListener("click", () => { if (!R3.dragged) openStop(g); });
    } else {
      const s = r.type === "start" ? { icon: "🚩", title: "Start" } : STEPS[r.i - 1];
      node = el("button", "step3"); node.type = "button";
      node.innerHTML = `<span class="icon" aria-hidden="true">${s.icon}</span><span class="eyebrow"></span><h2></h2><span class="mark"></span>`;
      node.querySelector("h2").textContent = s.title;
      node.querySelector(".eyebrow").textContent = r.type === "start" ? "Start" : `Step ${r.i}${DAYS.length > 1 ? " · " + dayShort(dayOf(r.day)) : ""}`;
      node.setAttribute("aria-label", `${s.title}${r.day && DAYS.length > 1 ? ", " + dayShort(dayOf(r.day)) : ""}`);
      node.addEventListener("click", () => { if (!R3.dragged) openStop(g); });
    }
    const tag = el("div", "people3");
    world.append(node, tag);
    $("bar").append(el("i"));
    return { node, tag };
  });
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

/** Tap something on the road: a step opens (for its day: the Days step the calendar, the others their window), the start
 *  opens Join (until you joined), a date shows that day (and adds it to your calendar). */
function openStop(g) {
  const r = ROAD[g];
  view(g);
  stopPlay();
  if (r.day) { setDay(r.day); draw(); }
  setTimeout(() => {
    if (r.type === "sign") return dayInfo(r.day);
    if (r.type === "start") return meAny() ? info(0) : askCode();
    if (r.i === 1) return pane(true);
    info(r.i);
  }, calm.matches ? 0 : 350);
}

/** Move the camera to a place on the road. */
function view(g) {
  R3.at = Math.max(0, Math.min(N, g));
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
  for (let g = 0; g <= N; g++) if (Math.abs(camAt(g) - z) < Math.abs(camAt(best) - z)) best = g;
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
  const ctx = R3.ctx, { W, H, HOR } = R3, now = gNow();
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, HOR, 0, W / 2, HOR, Math.max(W, H) * 0.7);
  g.addColorStop(0, "rgba(255,255,255,0.10)"); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const STEP = 0.5, walkedTo = Z[now] ?? FIRST;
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
  ROAD.forEach((r, i) => { // a ring on the road at every step, filled up to where you are
    if (r.type === "sign") return;
    const z = Z[i], p = project(roadX(z), z);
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
  const gate = ROAD.findIndex((r, g) => r.type === "sign" && Z[g] > R3.cam + 1); // the next date ahead: the day after it shows faintly, without names, until you pass it
  const gateZ = gate < 0 ? Infinity : Z[gate];
  R3.items.forEach(({ node, tag }, g) => {
    const z = Z[g], sign = ROAD[g].type === "sign", p = project(roadX(z), z, sign ? 0 : 0.15);
    if (!p || p.dz > FAR * (sign ? 1 : 0.85)) { node.style.visibility = tag.style.visibility = "hidden"; return; }
    const s = sign ? Math.max(0.12, Math.min(1.6, 5.5 / Math.pow(p.dz, 0.85))) * base : Math.min(1.1, 3 / Math.pow(p.dz, 0.62)) * base;
    const behind = z > gateZ;
    const fade = (sign ? Math.min(1, (p.dz - 1) / 4) : Math.min(1, (FAR * 0.85 - p.dz) / 30) * Math.min(1, (p.dz - 0.8) / 2.5)) * (behind ? 0.25 : 1);
    const zi = 1000 - Math.round(p.dz * 4); // nearer in front (a date hides the next day behind it)
    put(node, p, s, fade, zi);
    node.tabIndex = fade > 0.3 ? 0 : -1;
    put(tag, { x: p.x, y: p.y - node.offsetHeight * s - 8 }, Math.min(1, Math.max(0.62, s * 1.05)), tag.childElementCount && !behind ? fade : 0, zi + 1);
  });
}

let panned = false; // has the camera already gone to your step once?
let ticketsFor = window.TICKETS_FOR || null; // the tickets link: whose tickets (tickets.js)
/** Where a person is on the road (their first day still to come), or null. */
function placeOf(name) {
  const today = new Date().toISOString().slice(0, 10);
  const days = DAYS.filter((d) => PEOPLE.some((p) => p.event === d.id && sameName(p.name, name)));
  const d = days.find((x) => !x.date || x.date >= today) || days[days.length - 1];
  const p = d && folkOn(d.id).find((x) => sameName(x.name, name));
  return p ? { day: d.id, g: gStep(d.id, p.done), entry: p } : null;
}
// Closing the tickets: the road shows where that person is
addEventListener("tickets:closed", (e) => {
  const name = (e.detail && e.detail.name) || ticketsFor;
  ticketsFor = null;
  drawMap();
  const at = name && placeOf(name);
  if (at) view(at.g);
});
/** Bring the road up to date: which step is yours, the next one, who is where (on every day), the dates, Join. */
function drawMap() {
  if (!R3.items.length) buildRoad();
  const now = gNow(), next = nextFor(me), mine = meAny(), firstDay = DAYS[0]?.id;
  $("joinBtn").textContent = mine ? label(mine) : "Join";
  $("joinBtn").classList.toggle("me", !!mine);
  const ticketsAt = ticketsFor && placeOf(ticketsFor);
  ROAD.forEach((r, g) => {
    const { node, tag } = R3.items[g];
    tag.textContent = "";
    const chips = [];
    const chip = (p, pre = "") => chips.push([p, pre]);
    if (r.type === "sign") {
      const d = dayOf(r.day);
      node.innerHTML = "";
      node.append(el("b", "", d && d.date ? dayShort(d) : ":fouR"), ...(d && d.title && DAYS.length > 1 ? [el("span", "", d.title)] : []));
      node.setAttribute("aria-label", `${d ? d.title : ""} ${d && d.date ? dayShort(d) : ""}`.trim());
      const k = DAYS.findIndex((x) => x.id === r.day), nextDay = DAYS[k + 1];
      if (nextDay) folkOn(nextDay.id).filter((p) => p.done === 0 && sameName(p.name, myName)).forEach((p) => chip(p)); // you, before your next day starts
    } else if (r.type === "start") {
      node.classList.toggle("here", now === 0);
      node.querySelector(".mark").textContent = now === 0 ? "📍 You are here" : "";
      if (!mine) chip({ name: "You", you: true });
      if (firstDay) folkOn(firstDay).filter((p) => p.done === 0 && sameName(p.name, myName)).forEach((p) => chip(p));
    } else {
      const st = STEPS[r.i - 1], people = folkOn(r.day), you = people.find((p) => sameName(p.name, myName));
      const here = r.day === DAY && me && me.done === r.i;
      node.classList.toggle("here", here);
      node.classList.toggle("passed", g < now);
      node.classList.toggle("next", !!(r.day === DAY && next && next.todo && next.i === r.i));
      const done = you && (st.agree ? you.agreed : st.contract ? !!you.contract : st.form ? answered(you, st.form.key) : false);
      node.querySelector(".mark").textContent = here ? "📍 You are here" : done ? "✓" : "";
      people.filter((p) => p.done === r.i && !(st.agree && p.agreed)).forEach((p) => chip(p));
      if (st.agree) people.filter((p) => p.agreed).forEach((p) => chip(p, "✓ "));
      if (ticketsAt && st.kind === "tickets" && r.day === ticketsAt.day && !chips.some(([p]) => sameName(p.name, ticketsFor))) chips.unshift([{ ...ticketsAt.entry, you: true }, ""]); // the tickets link
    }
    chips.slice(0, 5).forEach(([p, pre]) => {
      const isMe = p.you || sameName(p.name, myName);
      const c = el("span", "person3" + (isMe ? " me" : ""));
      c.style.setProperty("--c", p.colour || "var(--ink)");
      c.append(el("i"), pre + (isMe && !p.you ? `${label(p)} (you)` : label(p)));
      tag.append(c);
    });
    if (chips.length > 5) tag.append(el("span", "person3 more", `+${chips.length - 5}`));
  });
  if (!panned) { // glide from the start to where you are (the tickets link: to that person's Tickets step)
    panned = true; R3.cam = camAt(0);
    const t = STEPS.findIndex((st) => st.kind === "tickets") + 1;
    view(ticketsAt && t ? gStep(ticketsAt.day, t) : now);
  }
  if (shownStep !== null) info(shownStep); // the step window is open: bring it up to date
}
$("joinBtn").addEventListener("click", () => askCode());

/** Tap a date on the road: that day, and (when it has a date) Add to calendar. */
function dayInfo(id) {
  const d = dayOf(id), box = $("infoCard");
  if (!d) return;
  shownStep = null;
  box.textContent = "";
  box.append(el("div", "bigIcon", "📅"), el("p", "nr", d.date ? new Date(d.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "Date to come"),
    el("h2", "", d.title));
  if (d.start || d.location) box.append(el("p", "soft", [d.start && `${d.start}${d.end ? "–" + d.end : ""}`, d.location].filter(Boolean).join(" · ")));
  if (d.details) box.append(el("p", "", d.details));
  const on = folkOn(id);
  if (on.length) {
    const who = el("div", "here");
    for (const p of on) { const c = el("span", "chip" + (sameName(p.name, myName) ? " me" : "")); c.style.setProperty("--c", p.colour); c.append(el("i"), label(p)); who.append(c); }
    box.append(who);
  }
  if (d.date) box.append(calendarButtons(d, true)); // the date and time are above already
  const close = el("button", "link", "Close"); close.type = "button";
  close.addEventListener("click", closeInfo);
  box.append(close);
  $("info").hidden = false;
}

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
      const res = await api({ action: "answer", form: f.key, name: me.name, event: DAY, answer }); // saved in the database
      if (f.key === "call") await readRoad().catch(() => {}); // the booked times change
      keep(res); // after reading the road: your own answers only come with your own record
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
        keep(await api({ action: "agree", name: me.name, event: DAY }));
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
function calendarButtons(d = EVENT, bare = false) {
  const box = el("div", "calBox"), EVENT = d, q = `?id=${encodeURIComponent(d.id)}`;
  const when = new Date(EVENT.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" }) + (EVENT.start ? ` · ${EVENT.start}${EVENT.end ? "–" + EVENT.end : ""}` : "");
  if (!bare) box.append(el("b", "", `📅 ${EVENT.title}`), el("span", "soft", when + (EVENT.location ? ` · ${EVENT.location}` : "")));
  const ics = el("a", "primary", "Add to calendar"); ics.href = "/api/event.ics" + q;
  const g = el("a", "link", "Google Calendar"); g.target = "_blank"; g.rel = "noopener";
  fetch("/api/event.ics" + q + "&json=1").then((r) => r.json()).then((d) => { if (d.google) g.href = d.google; }).catch(() => {});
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
    if (EVENT && EVENT.date) box.append(calendarButtons());
  } else if (me.done >= i - 1) {
    const a = el("a", "primary", "Sign the contract");
    a.href = `/contract-signer/?for=${encodeURIComponent(me.name)}&day=${encodeURIComponent(DAY)}`;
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
  const n = nextAny(), box = $("nudge");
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
    go.append(el("span", "nudgeLabel", n.day !== DAY ? `Next? · ${dayShort(dayOf(n.day))}` : "Next?"), el("b", "", `${s.icon} ${s.title}`), el("span", "nudgeArrow", "›"));
    go.addEventListener("click", () => goTo(n.i, n.day));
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
/** The contract link /username/contract: whose it is (or null). */
const CONTRACT_FOR = ((m) => (m ? decodeURIComponent(m[1]) : null))(location.pathname.match(/^\/([\w.]+)\/contract\/?$/));
let walking = false;

/** Open the next thing to do; when it is our turn, the "all set" card. */
function walkStep() {
  if (!walking) return;
  if (!me) return askCode(walkStep);
  const n = nextAny();
  $("send").textContent = "Next ›";
  if (n.todo) return goTo(n.i, n.day);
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
  const card = R3.items[gNow()]?.node;
  view(gNow()); // the camera moves along the road to your new place
  if (card) { card.classList.add("arrive"); setTimeout(() => card.classList.remove("arrive"), 1600); }
  setTimeout(walkStep, calm.matches ? 300 : 1700);
}

/** Open a step: the Days pane for the days, otherwise pan the road to the step and open its window. */
function goTo(i, day = DAY) {
  $("nudge").hidden = true;
  closeInfo();
  pane(false);
  if (day !== DAY) { setDay(day); draw(); }
  view(gStep(DAY, i)); // the camera moves to the step first, then it opens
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
  $("hello").textContent = (me ? `Hi ${me.name}` : "") + (DAYS.length > 1 && EVENT ? `${me ? " · " : ""}for ${EVENT.title}${EVENT.date ? " (" + dayShort(EVENT) + ")" : ""}` : "");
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
  // The secret: keep a Sunday pressed for 5 seconds (without moving) and the admin board opens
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
  DAY = pickDay(); EVENT = dayOf(DAY); // your own day
  gather();
  loadPicked(); // your days from earlier
  for (const d of justPainted || []) if (d >= TODAY && inMonths(d)) picked.add(d); // what you just painted is added to them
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
  if (!$("gate").hidden) $("gate").hidden = true; else if (shownStep !== null) closeInfo(); else if ($("done").hidden) pane(false);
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
    await api({ action: "check", name: typed });                    // the database knows who is on the list
    const res = await api({ action: "join", name: typed, role });  // and keeps the role
    const name = res.entries?.[0]?.name || typed;
    await readRoad(name).catch(() => {});                          // the road as this person sees it
    keep(res);
    const then = afterCode; afterCode = null;
    open(name);
    if (then) then();
    else if (shownStep === null && nextAny()?.todo) nudge(false);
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
    keep(await api({ action: "days", name: me.name, event: DAY, days, note })); // saved in the database: everyone sees it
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

// ------------------------------ The organiser (hold a Sunday for 5 seconds): the admin board ------------------------------
function secret() { location.href = "/admin/"; }

// ------------------------------ The contract link (/username/contract) ------------------------------
// The road starts at the beginning and speeds along, step by step, to the Contract step of their day; the step opens,
// then the contract signer opens with their contract. Already signed: the step stays open with ✓ Signed. Coming back
// to the link in the same tab (the Back button) shows the step without opening the signer again.
function toContract() {
  const i = stepOf((st) => st.contract);
  if (!i || !me) return;
  const target = gStep(DAY, i), seenKey = "availability.contractOpened." + me.name.toLowerCase();
  let seen = false; try { seen = !!sessionStorage.getItem(seenKey); } catch {}
  $("nudge").hidden = true;
  stopPlay(); view(0); R3.cam = camAt(0);
  let g = 0;
  const tick = setInterval(() => {
    view(++g);
    if (g < target) return;
    clearInterval(tick);
    setTimeout(() => {
      info(i); // the Contract step
      if (me.contract || seen) return; // signed already, or back from the signer: stay here
      setTimeout(() => {
        try { sessionStorage.setItem(seenKey, "1"); } catch {}
        location.href = `/contract-signer/?for=${encodeURIComponent(me.name)}&day=${encodeURIComponent(DAY)}`;
      }, 1600);
    }, calm.matches ? 0 : 700);
  }, calm.matches ? 60 : 380);
}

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
  if (CONTRACT_FOR) panned = true; // the contract link: the road starts at the beginning (toContract moves it)
  const before = CONTRACT_FOR || store.get("availability.code"); // the contract link: as that person
  if (before) {
    try {
      const res = await api({ action: "check", name: before }); await readRoad(res.entries?.[0]?.name || before); keep(res); myName = null; open(before);
      if (CONTRACT_FOR) setTimeout(toContract, 900);                     // the contract link
      else if (WALK) { walking = true; setTimeout(walkStep, 900); }       // the walkthrough link
      else if (nextAny()?.todo) setTimeout(() => nudge(false), 1300); // something left to do: point to it
      return;
    }
    catch (err) { if (err.status === 403 && !CONTRACT_FOR) store.del("availability.code"); }
  }
  gather();
  picked = new Set((load(mine("days")) || []).filter((d) => d >= TODAY && inMonths(d)));
  draw();
  if (WALK) { walking = true; setTimeout(walkStep, 500); } // the walkthrough link: first the username
})();
