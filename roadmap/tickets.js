// The tickets viewer: a carousel of a person's tickets over the blurred roadmap.
// Opened by the link /username/tickets (straight away, before the road is ready, so the tickets show as fast as
// possible), or from the Tickets step. Pictures show at once; PDFs are drawn with the PDF tool of the contract signer,
// loaded only when a ticket is a PDF. ✕ closes it, and the page tells the road ("tickets:closed") to show where the
// person is.
// The first time someone's tickets are opened on a phone, they are blurred behind a "View tickets" button; after that
// first look, a card offers to add the event (set on the admin board) to their calendar.
(() => {
  const $ = (id) => document.getElementById(id);
  const box = $("tix"), track = $("tixTrack");
  let shown = 0, count = 0, who = "", days = [];

  /** Whose tickets the link is for: /username/tickets (or ?tickets=username). */
  const m = location.pathname.match(/^\/([\w.]+)\/tickets\/?$/);
  const LINK_FOR = m ? decodeURIComponent(m[1]) : new URLSearchParams(location.search).get("tickets");
  window.TICKETS_FOR = LINK_FOR || null;

  function go(n) {
    shown = Math.max(0, Math.min(count - 1, n));
    track.children[shown]?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    paintNav();
  }
  function paintNav() {
    $("tixCount").textContent = count > 1 ? `${shown + 1} / ${count}` : "";
    $("tixPrev").disabled = shown <= 0; $("tixNext").disabled = shown >= count - 1;
    $("tixPrev").hidden = $("tixNext").hidden = count < 2;
  }
  // which slide is in the middle after a swipe
  track.addEventListener("scroll", () => {
    const mid = track.scrollLeft + track.clientWidth / 2;
    const n = [...track.children].findIndex((c) => c.offsetLeft <= mid && c.offsetLeft + c.offsetWidth > mid);
    if (n >= 0 && n !== shown) { shown = n; paintNav(); }
  }, { passive: true });
  $("tixPrev").addEventListener("click", () => go(shown - 1));
  $("tixNext").addEventListener("click", () => go(shown + 1));

  let pdfjs = null;
  function loadPdfTool() {
    if (!pdfjs) pdfjs = new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "/contract-signer/lib/pdf.min.js";
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/contract-signer/lib/pdf.worker.min.js"; ok(window.pdfjsLib); };
      s.onerror = fail;
      document.head.append(s);
    });
    return pdfjs;
  }
  /** A PDF ticket: every page as a picture, the first one first. */
  async function drawPdf(slide, url) {
    try {
      const lib = await loadPdfTool();
      const pdf = await lib.getDocument(url).promise;
      slide.querySelector(".tixWait")?.remove();
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n), w = Math.min(slide.clientWidth || 360, 900) * Math.min(devicePixelRatio || 1, 2);
        const vp = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
        const c = document.createElement("canvas");
        c.width = vp.width; c.height = vp.height;
        slide.querySelector(".tixPaper").append(c);
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      }
    } catch (err) {
      console.error("[TICKETS] a PDF could not be drawn:", err);
      const w = slide.querySelector(".tixWait"); if (w) w.textContent = "Open it below";
    }
  }

  /** Open the tickets of this person. */
  async function open(name) {
    who = name;
    box.hidden = false;
    document.documentElement.classList.add("tixOn");
    $("tixWho").textContent = `🎫 ${name}`;
    track.textContent = ""; count = 0; shown = 0; paintNav();
    const wait = document.createElement("p"); wait.className = "tixEmpty"; wait.textContent = "…"; track.append(wait);
    let tickets = [];
    try {
      const res = await fetch(`/api/tickets?for=${encodeURIComponent(name)}`, { cache: "no-store" });
      tickets = (await res.json()).tickets || [];
    } catch (err) { console.error("[TICKETS] could not be read:", err); wait.textContent = "The tickets could not be loaded. Check your connection."; return; }
    track.textContent = "";
    count = tickets.length;
    days = tickets.map((t) => t.event);
    const many = new Set(days).size > 1; // tickets for several days: each says its day
    if (!count) { const e = document.createElement("p"); e.className = "tixEmpty"; e.textContent = "No tickets yet"; track.append(e); }
    tickets.forEach((t, i) => {
      const slide = document.createElement("figure"); slide.className = "tixSlide";
      const paper = document.createElement("div"); paper.className = "tixPaper";
      if (t.type === "pdf") {
        const w = document.createElement("p"); w.className = "tixWait"; w.textContent = "…"; paper.append(w);
      } else {
        const img = new Image(); img.src = t.url; img.alt = `Ticket ${i + 1}`; img.decoding = "async"; if (i > 1) img.loading = "lazy";
        paper.append(img);
      }
      paper.addEventListener("click", () => { if (!box.classList.contains("covered")) full(i); }); // tap: full screen
      paper.setAttribute("role", "button"); paper.setAttribute("aria-label", `Ticket ${i + 1}, full screen`); paper.tabIndex = 0;
      paper.addEventListener("keydown", (e) => { if (e.key === "Enter") full(i); });
      const cap = document.createElement("figcaption"), a = document.createElement("a");
      a.href = t.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open ↗";
      cap.append(document.createTextNode((many && t.dayLabel ? `${t.dayLabel} · ` : "") + t.file + " "), a);
      slide.append(paper, cap);
      track.append(slide);
      if (t.type === "pdf") drawPdf(slide, t.url);
    });
    paintNav();
    const first = count > 0 && !seen(name);
    box.classList.toggle("covered", first);
    $("tixCover").hidden = !first;
    $("tixCal").hidden = true;
    (first ? $("tixReveal") : $("tixClose")).focus({ preventScroll: true });
  }

  // ---- the first look ----
  const key = (name) => "availability.tixSeen." + String(name).toLowerCase();
  const seen = (name) => { try { return !!localStorage.getItem(key(name)); } catch { return false; } };
  $("tixReveal").addEventListener("click", () => {
    try { localStorage.setItem(key(who), "1"); } catch {}
    box.classList.remove("covered");
    $("tixCover").hidden = true;
    setTimeout(askCalendar, 1100); // a moment to see the tickets, then the event
  });
  /** The day of the ticket on screen (set on the admin board), to add to their calendar in one tap (nothing when there is no event). */
  async function askCalendar() {
    if (box.hidden) return;
    try {
      const d = await (await fetch(`/api/event.ics?json=1${days[shown] ? "&id=" + encodeURIComponent(days[shown]) : ""}`, { cache: "no-store" })).json();
      if (!d.event || box.hidden) return;
      const e = d.event;
      $("tixCalTitle").textContent = `📅 ${e.title}`;
      $("tixCalWhen").textContent = new Date(e.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
        + (e.start ? ` · ${e.start}${e.end ? "–" + e.end : ""}` : "") + (e.location ? ` · ${e.location}` : "");
      $("tixCalGoogle").href = d.google;
      $("tixCal").hidden = false;
    } catch (err) { console.error("[TICKETS] the event could not be read:", err); }
  }
  $("tixCalNo").addEventListener("click", () => { $("tixCal").hidden = true; });
  // ---- one ticket, full screen ----
  let fullAt = -1;
  /** Show ticket n full screen: the same picture (a PDF's pages, copied), as big as the screen; double-tap zooms in. */
  function full(n) {
    const slide = track.children[n];
    if (!slide || !slide.classList.contains("tixSlide")) return;
    fullAt = n;
    const body = $("tixFullBody");
    body.textContent = ""; body.classList.remove("zoom");
    for (const src of slide.querySelectorAll(".tixPaper img, .tixPaper canvas")) {
      if (src.tagName === "IMG") { const img = new Image(); img.src = src.src; img.alt = src.alt; body.append(img); }
      else { const c = document.createElement("canvas"); c.width = src.width; c.height = src.height; c.getContext("2d").drawImage(src, 0, 0); body.append(c); }
    }
    if (!body.childElementCount) body.append(Object.assign(document.createElement("p"), { className: "tixWait", textContent: "…" }));
    $("tixFullPrev").hidden = n <= 0; $("tixFullNext").hidden = n >= count - 1;
    const f = $("tixFull");
    if (f.hidden) {
      f.hidden = false;
      if (f.requestFullscreen) f.requestFullscreen().catch(() => {}); // a true full screen where the phone allows it (Android, computers)
    }
    body.scrollTo(0, 0);
    $("tixFullClose").focus({ preventScroll: true });
  }
  function closeFull() {
    $("tixFull").hidden = true; fullAt = -1;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  $("tixFullClose").addEventListener("click", closeFull);
  $("tixFullPrev").addEventListener("click", () => { go(fullAt - 1); full(fullAt - 1); });
  $("tixFullNext").addEventListener("click", () => { go(fullAt + 1); full(fullAt + 1); });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && fullAt >= 0 && !$("tixFull").hidden) { /* the phone's own back gesture left full screen: keep the view */ } });
  // double-tap (or double-click): zoom in where you tapped, and out again
  let lastTap = 0;
  $("tixFullBody").addEventListener("click", (e) => {
    const now = Date.now(), body = $("tixFullBody");
    if (now - lastTap < 320) {
      const r = body.getBoundingClientRect(), fx = (e.clientX - r.left + body.scrollLeft) / body.scrollWidth, fy = (e.clientY - r.top + body.scrollTop) / body.scrollHeight;
      body.classList.toggle("zoom");
      if (body.classList.contains("zoom")) body.scrollTo(fx * body.scrollWidth - r.width / 2, fy * body.scrollHeight - r.height / 2);
      lastTap = 0;
    } else lastTap = now;
  });

  function close() {
    closeFull();
    box.hidden = true;
    $("tixCal").hidden = true;
    document.documentElement.classList.remove("tixOn");
    window.dispatchEvent(new CustomEvent("tickets:closed", { detail: { name: who } }));
  }
  $("tixClose").addEventListener("click", close);
  addEventListener("keydown", (e) => {
    if (box.hidden) return;
    const inFull = !$("tixFull").hidden;
    if (e.key === "Escape") return inFull ? closeFull() : close();
    if (e.key === "ArrowRight") { go(shown + 1); if (inFull) full(shown); }
    if (e.key === "ArrowLeft") { go(shown - 1); if (inFull) full(shown); }
  });

  window.Tickets = { open, close };
  if (LINK_FOR) open(LINK_FOR); // the link: the tickets first, the road comes up behind them
})();
