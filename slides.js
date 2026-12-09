"use strict";
// The slides after step 10 of the tour: the team's slide deck from "Two tests measured the wrong thing" to the end,
// laid out on this page in its own style. The charts, the race, the SDOT / FP16 animation and the table view are the
// deck's code (its app.js) unchanged; only the slide engine is new: each slide is drawn at the deck's size and scaled
// to the page, and the keys act on the slide on screen. The chart data is slides-data.json, the deck's DATA.
(function () {
  let DATA = null;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const params = new URLSearchParams(location.search);
  const pad2 = (n) => String(n).padStart(2, "0");
  const lin = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
  const signedPct = (x) => (x >= 1 ? "+" : "−") + Math.abs((x - 1) * 100).toFixed(0) + "%";

  function svgEl(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(parent, x, y, str, cls, anchor) {
    const t = svgEl("text", { x, y, class: cls, "text-anchor": anchor || "start" }, parent);
    t.textContent = str;
    return t;
  }
  // value first (strong), series name after it
  function valueLabel(parent, x, y, value, name, anchor) {
    const t = svgEl("text", { x, y, "text-anchor": anchor || "start" }, parent);
    const a = svgEl("tspan", { class: "end-label strong" }, t);
    a.textContent = value;
    if (name) {
      const b = svgEl("tspan", { class: "series-label", dx: 8 }, t);
      b.textContent = name;
    }
    return t;
  }
  function el(tag, cls, str) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (str !== undefined) e.textContent = str;
    return e;
  }

  // ---- tooltip ---------------------------------------------------------------------------------------------------
  const tip = $("#tooltip");
  function showTip(evt, head, rows) {
    tip.replaceChildren();
    if (head) tip.append(el("div", "tt-head", head));
    for (const r of rows) {
      const row = el("div", "tt-row");
      const key = el("i");
      key.style.background = r.cls ? `var(--${r.cls})` : "transparent";
      row.append(key, el("b", "", r.value), el("span", "", r.name));
      tip.append(row);
    }
    tip.hidden = false;
    const gap = 18;
    let x = evt.clientX + gap, y = evt.clientY + gap;
    if (x + tip.offsetWidth > innerWidth - 8) x = evt.clientX - gap - tip.offsetWidth;
    if (y + tip.offsetHeight > innerHeight - 8) y = evt.clientY - gap - tip.offsetHeight;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  // ---- chart helpers ---------------------------------------------------------------------------------------------
  function frame(plot, m) {
    const W = plot.clientWidth, H = plot.clientHeight;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, plot);
    return { svg, W, H, x0: m.l, x1: W - m.r, y0: H - m.b, y1: m.t };
  }
  function yGrid(f, Y, ticks, fmt) {
    for (const t of ticks) {
      const y = Y(t);
      svgEl("line", { class: "gridline", x1: f.x0, x2: f.x1, y1: y, y2: y }, f.svg);
      text(f.svg, f.x0 - 12, y + 6, fmt(t), "tick", "end");
    }
  }
  function xAxis(f, items, title) {
    svgEl("line", { class: "axisline", x1: f.x0, x2: f.x1, y1: f.y0, y2: f.y0 }, f.svg);
    for (const it of items) text(f.svg, it.x, f.y0 + 28, it.label, "tick", "middle");
    if (title) text(f.svg, f.x1, f.y0 + 56, title, "axis-title", "end");
  }
  function yTitle(f, str) { text(f.svg, 0, f.y1 - 26, str, "axis-title"); }
  function path(f, pts, cls) {
    svgEl("path", { class: "line " + cls, d: "M" + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L") }, f.svg);
  }
  function dots(f, pts, cls, r) {
    for (const p of pts) svgEl("circle", { class: "dot " + cls, cx: p[0], cy: p[1], r: r || 5.5 }, f.svg);
  }
  // legend drawn right-aligned in the top margin: a line key (or dot key) per series
  function legend(f, items, kind, y) {
    let x = f.x1;
    for (const it of [...items].reverse()) {
      const t = text(f.svg, x, y, it.name, "series-label", "end");
      const w = t.getComputedTextLength();
      if (kind === "dot") svgEl("circle", { class: "dot " + it.cls, cx: x - w - 14, cy: y - 6, r: 6 }, f.svg);
      else svgEl("line", { class: "line " + it.cls, x1: x - w - 38, x2: x - w - 10, y1: y - 6, y2: y - 6 }, f.svg);
      x -= w + (kind === "dot" ? 24 : 48) + 26;
    }
  }
  function toSvg(svg, e) {
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  }
  // crosshair that snaps to the nearest x position; onIndex(i, event) shows the readout
  function crosshair(f, xs, onIndex) {
    const cross = svgEl("line", { class: "crosshair", y1: f.y1, y2: f.y0, visibility: "hidden" }, f.svg);
    const hit = svgEl("rect", { class: "hit", x: f.x0 - 24, y: f.y1 - 10, width: f.x1 - f.x0 + 48, height: f.y0 - f.y1 + 20 }, f.svg);
    hit.addEventListener("pointermove", (e) => {
      const px = toSvg(f.svg, e).x;
      let best = 0;
      xs.forEach((x, i) => { if (Math.abs(x - px) < Math.abs(xs[best] - px)) best = i; });
      cross.setAttribute("x1", xs[best]);
      cross.setAttribute("x2", xs[best]);
      cross.setAttribute("visibility", "visible");
      onIndex(best, e);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
  }
  function table(head, rows) {
    const wrap = el("div", "table-wrap");
    const t = el("table", "datatable");
    const tr = el("tr");
    for (const h of head) tr.append(el("th", "", h));
    const thead = el("thead");
    thead.append(tr);
    const tbody = el("tbody");
    for (const r of rows) {
      const row = el("tr");
      for (const c of r) row.append(el("td", "", c));
      tbody.append(row);
    }
    t.append(thead, tbody);
    wrap.append(t);
    return wrap;
  }

  // ---- Figure 1: writing speed against CPU clock -----------------------------------------------------------------
  function drawDecode(plot) {
    const q = FIGS.decode.state.quant, pts = DATA.decode[q];
    const f = frame(plot, { l: 64, r: 24, t: 60, b: 62 });
    const X = lin(380, 1860, f.x0, f.x1), Y = lin(0, 4, f.y0, f.y1);
    yTitle(f, "tokens per second");
    yGrid(f, Y, [0, 1, 2, 3, 4], String);
    xAxis(f, pts.map((p) => ({ x: X(p.f), label: String(p.f) })), "CPU clock, MHz");
    if (q === "Q4_0") {
      const xv = X(1000);
      svgEl("line", { class: "ref-line", x1: xv, x2: xv, y1: f.y1, y2: f.y0 }, f.svg);
      text(f.svg, xv - 12, f.y1 + 22, "← waiting on math", "region-label", "end");
      text(f.svg, xv + 12, f.y1 + 22, "waiting on memory →", "region-label");
    } else {
      text(f.svg, (f.x0 + f.x1) / 2, f.y1 + 22, "waiting on memory at every clock", "region-label", "middle");
    }
    const ref = pts.map((p) => [X(p.f), Y(p.ref)]), neu = pts.map((p) => [X(p.f), Y(p.new)]);
    path(f, ref, "orig");
    path(f, neu, "new");
    dots(f, ref, "orig");
    dots(f, neu, "new");
    const p0 = pts[0];
    if (Math.abs(Y(p0.new) - Y(p0.ref)) > 28) {  // bracket the gain at the lowest clock, where it is visible
      const xb = X(p0.f) - 16;
      svgEl("path", { class: "ref-line", d: `M${xb + 6},${Y(p0.new)}H${xb}V${Y(p0.ref)}H${xb + 6}` }, f.svg);
      valueLabel(f.svg, xb - 10, (Y(p0.new) + Y(p0.ref)) / 2 + 7, signedPct(p0.x), "", "end");
    }
    legend(f, [{ cls: "orig", name: "original" }, { cls: "new", name: "patched" }], "line", 22);
    crosshair(f, pts.map((p) => X(p.f)), (i, e) => {
      const p = pts[i];
      showTip(e, `${p.f} MHz`, [
        { cls: "new", value: p.new.toFixed(2), name: "tok/s patched" },
        { cls: "orig", value: p.ref.toFixed(2), name: "tok/s original" },
        { value: signedPct(p.x), name: "change" },
      ]);
    });
  }
  function tableDecode() {
    const q = FIGS.decode.state.quant;
    return table(["CPU clock, MHz", "original, tok/s", "patched, tok/s", "change"],
      DATA.decode[q].map((p) => [String(p.f), p.ref.toFixed(2), p.new.toFixed(2), signedPct(p.x)]));
  }

  // ---- Figure 2: speed-up by tokens per pass, and reading a prompt -----------------------------------------------
  function drawBatch(plot) {
    const q = FIGS.batch.state.quant, pts = DATA.batch[q], pp = DATA.pp512[q], k4 = DATA.kernel[q].t4;
    const f = frame(plot, { l: 64, r: 200, t: 60, b: 62 });
    const slots = 8, X = (i) => f.x0 + ((i + 0.5) * (f.x1 - f.x0)) / slots, Y = lin(0.95, 1.35, f.y0, f.y1);
    yTitle(f, "speed-up, patched ÷ original");
    yGrid(f, Y, [1.0, 1.1, 1.2, 1.3], (v) => v.toFixed(1) + "×");
    const xs = [...pts.map((_, i) => X(i)), X(7)];
    xAxis(f, [...pts.map((p, i) => ({ x: X(i), label: String(p.k) })), { x: X(7), label: "prompt" }]);
    text(f.svg, (X(0) + X(pts.length - 1)) / 2, f.y0 + 56, "tokens handled in one pass", "axis-title", "middle");
    for (const [y, label] of [[1.0, "no gain"], [k4, `kernel alone, ${k4.toFixed(2)}×`]]) {
      svgEl("line", { class: "ref-line", x1: f.x0, x2: f.x1, y1: Y(y), y2: Y(y) }, f.svg);
      text(f.svg, f.x1 + 12, Y(y) + 6, label, "ref-label");
    }
    const line = pts.map((p, i) => [X(i), Y(p.x)]);
    path(f, line, "new");
    dots(f, line, "new");
    dots(f, [[X(7), Y(pp.x)]], "new", 7);
    valueLabel(f.svg, X(7), Y(pp.x) + 34, pp.x.toFixed(2) + "×", "", "middle");
    valueLabel(f.svg, X(0), Y(1.0) + 30, pts[0].x.toFixed(2) + "×", "", "middle");
    text(f.svg, X(7), f.y0 + 50, "512 tokens", "tick", "middle");
    crosshair(f, xs, (i, e) => {
      const p = i < pts.length ? pts[i] : pp;
      showTip(e, i < pts.length ? `${p.k} token${p.k > 1 ? "s" : ""} per pass` : "reading a 512-token prompt", [
        { cls: "new", value: p.new.toFixed(2), name: "tok/s patched" },
        { cls: "orig", value: p.ref.toFixed(2), name: "tok/s original" },
        { value: p.x.toFixed(2) + "×", name: "speed-up" },
      ]);
    });
  }
  function tableBatch() {
    const q = FIGS.batch.state.quant, pp = DATA.pp512[q];
    return table(["tokens per pass", "original, tok/s", "patched, tok/s", "speed-up"],
      [...DATA.batch[q].map((p) => [String(p.k), p.ref.toFixed(2), p.new.toFixed(2), p.x.toFixed(2) + "×"]),
        ["512-token prompt", pp.ref.toFixed(2), pp.new.toFixed(2), pp.x.toFixed(2) + "×"]]);
  }

  // ---- Figure 3: speculative decoding, original vs patched per prompt --------------------------------------------
  const PROMPTS = [["code", "code"], ["planets", "planet list"], ["cache", "CPU caches"], ["history", "printing press"], ["story", "story"]];
  function specRows() {
    const m = FIGS.spec.state.method;
    return PROMPTS.map(([p, name]) => ({ name, ref: DATA.spec.Q4_0[m][p].ref, neu: DATA.spec.Q4_0[m][p].nosdot }));
  }
  function drawSpec(plot) {
    const rows = specRows();
    const f = frame(plot, { l: 170, r: 40, t: 84, b: 62 });
    const X = lin(0.5, 1.2, f.x0, f.x1), band = (f.y0 - f.y1) / rows.length;
    for (const t of [0.5, 0.6, 0.7, 0.8, 0.9, 1.1, 1.2]) svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
    xAxis(f, [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2].map((t) => ({ x: X(t), label: t.toFixed(1) + "×" })), "speed-up over plain writing");
    svgEl("line", { class: "ref-line", x1: X(1), x2: X(1), y1: f.y1 - 8, y2: f.y0, style: "stroke: var(--ink); opacity: .55" }, f.svg);
    text(f.svg, X(1) - 12, f.y1 - 16, "← guessing costs time", "region-label", "end");
    text(f.svg, X(1) + 12, f.y1 - 16, "guessing pays →", "region-label");
    legend(f, [{ cls: "orig", name: "original" }, { cls: "new", name: "patched" }], "dot", 22);
    rows.forEach((r, i) => {
      const y = f.y1 + (i + 0.5) * band;
      text(f.svg, f.x0 - 18, y + 7, r.name, "row-label", "end");
      svgEl("line", { class: "connector", x1: X(r.ref.x), x2: X(r.neu.x), y1: y, y2: y }, f.svg);
      svgEl("circle", { class: "dot orig", cx: X(r.ref.x), cy: y, r: 8 }, f.svg);
      svgEl("circle", { class: "dot new", cx: X(r.neu.x), cy: y, r: 8 }, f.svg);
      if (i === 0) {  // the row the story is about
        valueLabel(f.svg, X(Math.max(r.ref.x, r.neu.x)) + 16, y + 7, r.neu.x.toFixed(2) + "×", "");
        valueLabel(f.svg, X(Math.min(r.ref.x, r.neu.x)) - 16, y + 7, r.ref.x.toFixed(2) + "×", "", "end");
      }
      const hit = svgEl("rect", { class: "hit", x: 0, y: y - band / 2, width: f.x1, height: band }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, r.name, [
        { cls: "new", value: r.neu.x.toFixed(2) + "×", name: "patched" },
        { cls: "orig", value: r.ref.x.toFixed(2) + "×", name: "original" },
        { value: Math.round(r.neu.accept * 100) + "%", name: "guesses accepted" },
      ]));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  function tableSpec() {
    return table(["prompt", "original", "patched", "guesses accepted"],
      specRows().map((r) => [r.name, r.ref.x.toFixed(2) + "×", r.neu.x.toFixed(2) + "×", Math.round(r.neu.accept * 100) + "%"]));
  }

  // ---- Figure 4: memory read rate of 16-bit-cache attention ------------------------------------------------------
  function barPath(x0, x1, y, h) {
    const r = Math.min(4, (x1 - x0) / 2);
    return `M${x0},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - r},${y + h}H${x0}Z`;
  }
  function drawBandwidth(plot) {
    const b = DATA.bandwidth;
    const f = frame(plot, { l: 180, r: 40, t: 70, b: 62 });
    const X = lin(0, 4.2, f.x0, f.x1), h = 24;
    for (const t of [1, 2, 3, 4]) svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
    xAxis(f, [0, 1, 2, 3, 4].map((t) => ({ x: X(t), label: String(t) })), "GB/s read from memory");
    const rows = [
      { name: "Original", cls: "orig", v: b.ref, y: f.y1 + (f.y0 - f.y1) * 0.3 },
      { name: "Patched", cls: "new", v: b.new, y: f.y1 + (f.y0 - f.y1) * 0.66 },
    ];
    for (const r of rows) {
      svgEl("rect", { class: "track", x: X(0), y: r.y - h / 2, width: X(b.stream) - X(0), height: h }, f.svg);
      svgEl("path", { class: "bar " + r.cls, d: barPath(X(0), X(r.v), r.y - h / 2, h) }, f.svg);
      valueLabel(f.svg, X(r.v) + 14, r.y + 7, r.v.toFixed(2) + " GB/s", "");
      text(f.svg, f.x0 - 18, r.y - 4, r.name, "row-label", "end");
      text(f.svg, f.x0 - 18, r.y + 20, Math.round((100 * r.v) / b.stream) + "% of the limit", "series-label", "end");
      const hit = svgEl("rect", { class: "hit", x: 0, y: r.y - 40, width: f.x1, height: 80 }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, r.name, [
        { cls: r.cls, value: r.v.toFixed(2) + " GB/s", name: "read rate" },
        { value: Math.round((100 * r.v) / b.stream) + "%", name: "of the board's limit" },
      ]));
      hit.addEventListener("pointerleave", hideTip);
    }
    const xs = X(b.stream);
    svgEl("line", { class: "axisline", x1: xs, x2: xs, y1: f.y1 - 12, y2: f.y0, style: "stroke: var(--ink)" }, f.svg);
    valueLabel(f.svg, xs, f.y1 - 24, b.stream.toFixed(2) + " GB/s", "the most the board can deliver", "end");
  }
  function tableBandwidth() {
    const b = DATA.bandwidth;
    return table(["", "GB/s", "share of the limit"], [
      ["Original", b.ref.toFixed(2), Math.round((100 * b.ref) / b.stream) + "%"],
      ["Patched", b.new.toFixed(2), Math.round((100 * b.new) / b.stream) + "%"],
      ["Board's limit (STREAM triad)", b.stream.toFixed(2), "100%"],
    ]);
  }

  // ---- Figure 5: attention time against conversation length ------------------------------------------------------
  function drawAttention(plot) {
    const pts = DATA.attention[FIGS.attention.state.type];
    const f = frame(plot, { l: 70, r: 190, t: 60, b: 62 });
    const X = lin(0, 8192, f.x0, f.x1), Y = lin(0, 1000, f.y0, f.y1);
    yTitle(f, "ms per new token, attention only");
    yGrid(f, Y, [0, 250, 500, 750, 1000], (v) => v.toLocaleString("en-US"));
    xAxis(f, [0, 2048, 4096, 6144, 8192].map((t) => ({ x: X(t), label: t ? t / 1024 + "k" : "0" })), "tokens already in the conversation");
    const ref = pts.map((p) => [X(p.n), Y(p.ref)]), neu = pts.map((p) => [X(p.n), Y(p.new)]);
    path(f, ref, "orig");
    path(f, neu, "new");
    dots(f, ref, "orig");
    dots(f, neu, "new");
    const last = pts[pts.length - 1];
    let ya = Y(last.ref) + 7, yb = Y(last.new) + 7;
    if (yb - ya < 30) { const mid = (ya + yb) / 2; ya = mid - 15; yb = mid + 15; }
    valueLabel(f.svg, X(last.n) + 16, ya, Math.round(last.ref) + " ms", "original");
    valueLabel(f.svg, X(last.n) + 16, yb, Math.round(last.new) + " ms", "patched");
    crosshair(f, pts.map((p) => X(p.n)), (i, e) => {
      const p = pts[i];
      showTip(e, `${p.n.toLocaleString("en-US")} tokens`, [
        { cls: "new", value: p.new.toFixed(1), name: "ms patched" },
        { cls: "orig", value: p.ref.toFixed(1), name: "ms original" },
        { value: (p.ref / p.new).toFixed(2) + "×", name: "speed-up" },
      ]);
    });
  }
  function tableAttention() {
    return table(["tokens in the cache", "original, ms", "patched, ms", "speed-up"],
      DATA.attention[FIGS.attention.state.type].map((p) => [p.n.toLocaleString("en-US"), p.ref.toFixed(1), p.new.toFixed(1), (p.ref / p.new).toFixed(2) + "×"]));
  }

  // ---- Figure 6: v2 4xN GEMM batch & prefill throughput ----------------------------------------------------------
  function drawV2Batch(plot) {
    const q = FIGS.v2_batch.state.quant, pts = DATA.v2.batch[q], pp = DATA.v2.pp512[q];
    const all = [...pts.map((p) => ({ label: String(p.k), title: `${p.k} token${p.k > 1 ? "s" : ""} per pass`, ...p })),
      { label: "512", title: "512-token prompt (cooled)", ...pp, isPP: true }];
    const f = frame(plot, { l: 64, r: 120, t: 60, b: 62 });
    const X = (i) => f.x0 + ((i + 0.5) * (f.x1 - f.x0)) / all.length;
    const Y = lin(0, 18, f.y0, f.y1);
    yTitle(f, "tokens per second (4 threads)");
    yGrid(f, Y, [0, 4, 8, 12, 16], String);
    const xs = all.map((_, i) => X(i));
    xAxis(f, all.map((p, i) => ({ x: X(i), label: p.label })), "tokens handled in one pass");
    // subtle vertical divider before pp512
    const xsep = (X(pts.length - 1) + X(pts.length)) / 2;
    svgEl("line", { class: "ref-line", x1: xsep, x2: xsep, y1: f.y1, y2: f.y0, "stroke-dasharray": "4,4" }, f.svg);
    const series = [
      { key: "ref", cls: "orig", name: "original" },
      { key: "v1",  cls: "new",  name: "v1 int16" },
      { key: "v2",  cls: "v2",   name: "v2 4×N GEMM" },
    ];
    for (const s of series) {
      const bpts = pts.map((p, i) => [X(i), Y(p[s.key])]);
      path(f, bpts, s.cls);
      dots(f, bpts, s.cls, s.key === "v2" ? 6 : 5);
      dots(f, [[X(all.length - 1), Y(pp[s.key])]], s.cls, s.key === "v2" ? 7 : 5.5);
    }
    const lastX = X(all.length - 1) + 14;
    valueLabel(f.svg, lastX, Y(pp.v2) + 6, pp.v2.toFixed(1), `${(pp.v2 / pp.ref).toFixed(2)}×`);
    valueLabel(f.svg, lastX, Y(pp.v1) + 6, pp.v1.toFixed(1), "");
    valueLabel(f.svg, lastX, Y(pp.ref) + 6, pp.ref.toFixed(1), "");
    legend(f, series, "line", 22);
    crosshair(f, xs, (i, e) => {
      const p = all[i];
      showTip(e, p.title, [
        { cls: "v2",   value: p.v2.toFixed(2),  name: `tok/s v2 (${(p.v2 / p.ref).toFixed(2)}×)` },
        { cls: "new",  value: p.v1.toFixed(2),  name: `tok/s v1 (${(p.v1 / p.ref).toFixed(2)}×)` },
        { cls: "orig", value: p.ref.toFixed(2), name: "tok/s original" },
      ]);
    });
  }
  function tableV2Batch() {
    const q = FIGS.v2_batch.state.quant, pp = DATA.v2.pp512[q];
    return table(["tokens", "orig, tok/s", "v1, tok/s", "v2, tok/s", "v2 / orig", "v2 / v1"],
      [...DATA.v2.batch[q].map((p) => [String(p.k), p.ref.toFixed(2), p.v1.toFixed(2), p.v2.toFixed(2),
          (p.v2 / p.ref).toFixed(2) + "×", (p.v2 / p.v1).toFixed(2) + "×"]),
        ["512 (pp512)", pp.ref.toFixed(2), pp.v1.toFixed(2), pp.v2.toFixed(2),
          (pp.v2 / pp.ref).toFixed(2) + "×", (pp.v2 / pp.v1).toFixed(2) + "×"]]);
  }

  // ---- Figure 7: v2 attention latency at 4k across n_q = 1, 3, 5 -------------------------------------------------
  function drawV2Attn(plot) {
    const nq = FIGS.v2_attn.state.nq, rows = DATA.v2.attn_4k[nq];
    const maxMs = nq === "1" ? 550 : nq === "3" ? 1200 : 2000;
    const ticks = nq === "1" ? [0, 100, 200, 300, 400, 500] : nq === "3" ? [0, 300, 600, 900, 1200] : [0, 500, 1000, 1500, 2000];
    const f = frame(plot, { l: 145, r: 140, t: 62, b: 62 });
    const X = lin(0, maxMs, f.x0, f.x1), band = (f.y0 - f.y1) / rows.length, bh = 22, gap = 6;
    for (const t of ticks.slice(1)) svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
    xAxis(f, ticks.map((t) => ({ x: X(t), label: t.toLocaleString("en-US") })), "ms per pass, 28 layers at 4,096 cells (lower is better)");
    legend(f, [{ cls: "orig", name: "original" }, { cls: "new", name: "v1 kvfa" }, { cls: "v2", name: "v2" }], "line", 22);
    rows.forEach((r, i) => {
      const yc = f.y1 + (i + 0.5) * band;
      text(f.svg, f.x0 - 16, yc + 6, r.label, "row-label", "end");
      const bars = [
        { cls: "orig", v: r.ref, y: yc - bh - gap - bh / 2 },
        { cls: "new",  v: r.v1,  y: yc - bh / 2 },
        { cls: "v2",   v: r.v2,  y: yc + bh / 2 + gap },
      ];
      for (const b of bars) {
        svgEl("path", { class: "bar " + b.cls, d: barPath(X(0), X(b.v), b.y, bh) }, f.svg);
        const lbl = b.cls === "v2" ? `${Math.round(b.v)} ms` : `${Math.round(b.v)}`;
        const extra = b.cls === "v2" ? `${(r.ref / r.v2).toFixed(2)}×` : "";
        valueLabel(f.svg, X(b.v) + 10, b.y + bh - 4, lbl, extra);
      }
      const hit = svgEl("rect", { class: "hit", x: 0, y: yc - band / 2, width: f.x1 + 120, height: band }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, `${r.label} · n_q = ${nq}`, [
        { cls: "v2",   value: r.v2.toFixed(1) + " ms",  name: `v2 (${(r.ref / r.v2).toFixed(2)}× vs orig, ${(r.v1 / r.v2).toFixed(2)}× vs v1)` },
        { cls: "new",  value: r.v1.toFixed(1) + " ms",  name: `v1 kvfa (${(r.ref / r.v1).toFixed(2)}×)` },
        { cls: "orig", value: r.ref.toFixed(1) + " ms", name: "original" },
      ]));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  function tableV2Attn() {
    const nq = FIGS.v2_attn.state.nq;
    return table(["cache", "orig, ms", "v1, ms", "v2, ms", "v2 / orig", "v2 / v1"],
      DATA.v2.attn_4k[nq].map((r) => [r.label, r.ref.toFixed(1), r.v1.toFixed(1), r.v2.toFixed(1),
        (r.ref / r.v2).toFixed(2) + "×", (r.v1 / r.v2).toFixed(2) + "×"]));
  }

  // ---- Figure 8: v2 speculative decoding (empty context vs 2k depth) ---------------------------------------------
  function drawV2Spec(plot) {
    const view = FIGS.v2_spec.state.view;
    if (view === "short") {
      const rows = DATA.v2.spec_short;
      const f = frame(plot, { l: 215, r: 105, t: 66, b: 62 });
      const X = lin(1.0, 4.3, f.x0, f.x1), band = (f.y0 - f.y1) / rows.length;
      for (const t of [1.5, 2.0, 2.5, 3.0, 3.5, 4.0]) svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
      xAxis(f, [1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0].map((t) => ({ x: X(t), label: t.toFixed(1) })), "tokens per second (higher is better)");
      legend(f, [{ cls: "orig", name: "orig plain" }, { cls: "new", name: "v1 spec" }, { cls: "v2", name: "v2 spec (-td 2)" }], "dot", 22);
      rows.forEach((r, i) => {
        const y = f.y1 + (i + 0.5) * band;
        text(f.svg, f.x0 - 16, y + 6, r.label, "row-label", "end");
        const xmin = Math.min(r.plain_ref, r.v1, r.v2), xmax = Math.max(r.plain_ref, r.v1, r.v2);
        svgEl("line", { class: "connector", x1: X(xmin), x2: X(xmax), y1: y, y2: y }, f.svg);
        svgEl("circle", { class: "dot orig", cx: X(r.plain_ref), cy: y, r: 7.5 }, f.svg);
        svgEl("circle", { class: "dot new",  cx: X(r.v1), cy: y, r: 7.5 }, f.svg);
        svgEl("circle", { class: "dot v2",   cx: X(r.v2), cy: y, r: 8.5 }, f.svg);
        valueLabel(f.svg, X(xmax) + 14, y + 6, r.v2.toFixed(2), `${(r.v2 / r.plain_ref).toFixed(2)}×`);
        const hit = svgEl("rect", { class: "hit", x: 0, y: y - band / 2, width: f.x1 + 90, height: band }, f.svg);
        hit.addEventListener("pointermove", (e) => showTip(e, `${r.label} (${r.accept.toFixed(0)}% acc)`, [
          { cls: "v2",   value: r.v2.toFixed(2),        name: `tok/s v2 -td 2 (${(r.v2 / r.plain_ref).toFixed(2)}× vs orig)` },
          { cls: "new",  value: r.v1.toFixed(2),        name: `tok/s v1 nosdot (${(r.v1 / r.plain_ref).toFixed(2)}×)` },
          { cls: "orig", value: r.plain_ref.toFixed(2), name: "tok/s original plain" },
        ]));
        hit.addEventListener("pointerleave", hideTip);
      });
    } else {
      const rows = DATA.v2.spec_depth_2k;
      const f = frame(plot, { l: 155, r: 120, t: 62, b: 62 });
      const X = lin(0, 11, f.x0, f.x1);
      const midY = (f.y1 + f.y0) / 2;
      for (const t of [2, 4, 6, 8, 10]) svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
      xAxis(f, [0, 2, 4, 6, 8, 10].map((t) => ({ x: X(t), label: String(t) })), "tokens per second at ~2,055-token prompt depth (higher is better)");
      legend(f, [{ cls: "new", name: "v1 kvfa (4t)" }, { cls: "v2", name: "v2 (-t 2 -tb 4 -td 2)" }], "line", 22);
      svgEl("line", { class: "ref-line", x1: f.x0, x2: f.x1, y1: midY, y2: midY, "stroke-dasharray": "4,4" }, f.svg);
      text(f.svg, f.x0 + 6, f.y1 + 16, "2k PROMPT PREFILL", "region-label");
      text(f.svg, f.x0 + 6, midY + 20, "2k SPECULATIVE DECODE (n=4)", "region-label");
      const bh = 18, gap = 4;
      const drawPanel = (yTop, yBot, k1, k2, title) => {
        const band = (yBot - yTop) / rows.length;
        rows.forEach((r, i) => {
          const yc = yTop + (i + 0.5) * band;
          text(f.svg, f.x0 - 16, yc + 6, r.label, "row-label", "end");
          const v1 = r[k1], v2 = r[k2];
          svgEl("path", { class: "bar new", d: barPath(X(0), X(v1), yc - bh - gap / 2, bh) }, f.svg);
          svgEl("path", { class: "bar v2",  d: barPath(X(0), X(v2), yc + gap / 2, bh) }, f.svg);
          valueLabel(f.svg, X(v1) + 8, yc - gap / 2 - 3, v1.toFixed(2), "");
          valueLabel(f.svg, X(v2) + 8, yc + gap / 2 + bh - 3, v2.toFixed(2), `${(v2 / v1).toFixed(2)}×`);
          const hit = svgEl("rect", { class: "hit", x: 0, y: yc - band / 2, width: f.x1 + 100, height: band }, f.svg);
          hit.addEventListener("pointermove", (e) => showTip(e, `${r.label} · ${title}`, [
            { cls: "v2",  value: v2.toFixed(2) + " tok/s", name: `v2 (${(v2 / v1).toFixed(2)}× vs v1)` },
            { cls: "new", value: v1.toFixed(2) + " tok/s", name: "v1 kvfa" },
            ...(k1 === "v1_dec" ? [{ value: `${r.acc_v1}% → ${r.acc_v2}%`, name: "acceptance" }] : []),
          ]));
          hit.addEventListener("pointerleave", hideTip);
        });
      };
      drawPanel(f.y1 + 24, midY - 6, "v1_pp", "v2_pp", "2k prefill");
      drawPanel(midY + 26, f.y0 - 4, "v1_dec", "v2_dec", "2k spec4 decode");
    }
  }
  function tableV2Spec() {
    if (FIGS.v2_spec.state.view === "short") {
      return table(["setup", "orig plain", "v1 spec", "v2 spec (-td 2)", "v2 / orig", "accept"],
        DATA.v2.spec_short.map((r) => [r.label, r.plain_ref.toFixed(2), r.v1.toFixed(2), r.v2.toFixed(2),
          (r.v2 / r.plain_ref).toFixed(2) + "×", r.accept.toFixed(1) + "%"]));
    }
    return table(["2k cache", "v1 pp", "v2 pp", "pp gain", "v1 spec", "v2 spec", "spec gain"],
      DATA.v2.spec_depth_2k.map((r) => [r.label, r.v1_pp.toFixed(2), r.v2_pp.toFixed(2), (r.v2_pp / r.v1_pp).toFixed(2) + "×",
        r.v1_dec.toFixed(2), r.v2_dec.toFixed(2), (r.v2_dec / r.v1_dec).toFixed(2) + "×"]));
  }

  // ---- Figure 9: the race (plain KV depth OR speculative burst replay) -------------------------------------------
  const SPEED = Math.max(1, Number(params.get("fast")) || 1);  // ?fast=N plays N times faster (for testing only)
  const KV_LANE_NAMES = {
    ref: "Original llama.cpp (4 threads)",
    kvfa: "v1 Patched (both fixes, 4 threads)",
    v2: "v2 Prototypes (KV-v2, 3 threads)",
  };
  const SPEC_KEY_MAP = { ref: "orig", kvfa: "v1", v2: "v2" };
  const race = { status: "idle", timers: [], ticker: 0, t0: 0, lanes: [] };
  function raceStop() {
    race.timers.forEach(clearTimeout);
    race.timers = [];
    clearInterval(race.ticker);
  }
  function raceSetup() {
    raceStop();
    const st = FIGS.race.state, isSpec = st.mode === "spec";
    const sc = isSpec ? DATA.spec_race[st.scen] : null;
    race.status = "idle";
    race.lanes = $$(".lane").map((laneEl) => {
      const lib = laneEl.dataset.lib;
      const nameEl = $(".lane-name", laneEl);
      const textEl = $(".lane-text", laneEl);
      const caret = el("span", "caret");
      laneEl.classList.remove("done");
      textEl.classList.toggle("code", isSpec);
      if (!isSpec) {
        nameEl.textContent = KV_LANE_NAMES[lib];
        const gaps = DATA.race.gaps[`${lib}|${st.type}|${st.depth}`];
        let c = 0;
        const events = gaps.map((g, idx) => ({ t_ms: (c += g), text: DATA.race.answer[idx], n: 1 }));
        const out = document.createTextNode("");
        textEl.replaceChildren(el("span", "prompt", DATA.race.prompt.join("")), out, caret);
        return { laneEl, lib, isSpec: false, events, totalToks: events.length, endMs: events[events.length - 1].t_ms,
          textEl, out, caret, n: 0, stepsDone: 0, lastMs: 0, fill: $(".lane-fill", laneEl), stats: $(".lane-stats", laneEl) };
      } else {
        const sk = SPEC_KEY_MAP[lib], laneData = sc.lanes[sk];
        nameEl.textContent = sc.names[sk];
        const events = laneData.bursts;
        const promptStr = sc.prompt + (laneData.first_tok || "");
        textEl.replaceChildren(el("span", "prompt", promptStr), caret);
        textEl.scrollTop = textEl.scrollHeight;
        return { laneEl, lib, isSpec: true, isSpecMethod: sk !== "orig", acceptPct: laneData.accept_pct,
          events, totalToks: laneData.tokens, endMs: laneData.dur_ms,
          textEl, out: null, caret, n: 0, stepsDone: 0, lastMs: 0, fill: $(".lane-fill", laneEl), stats: $(".lane-stats", laneEl) };
      }
    });
    $("#race-result").textContent = "";
    $("#race-go").firstChild.textContent = "Start ";
    raceStats();
    delete document.body.dataset.raceCheck;
  }
  function raceStart() {
    if (race.status === "running") return;
    if (race.status === "done") raceSetup();
    race.status = "running";
    race.t0 = performance.now();
    for (const L of race.lanes) {
      L.events.forEach((ev, i) => race.timers.push(setTimeout(() => raceStep(L, i), ev.t_ms / SPEED)));
    }
    race.ticker = setInterval(raceStats, 100);
  }
  function raceStep(L, i) {
    const ev = L.events[i];
    if (!L.isSpec) {
      L.out.appendData(ev.text);
    } else {
      const span = el("span", ev.n > 1 ? "burst multi" : "burst", ev.text);
      L.textEl.insertBefore(span, L.caret);
      L.textEl.scrollTop = L.textEl.scrollHeight;
    }
    L.n += ev.n;
    L.stepsDone = i + 1;
    L.lastMs = ev.t_ms;
    if (L.stepsDone === L.events.length) L.laneEl.classList.add("done");
    raceStats();
    if (race.lanes.every((l) => l.stepsDone === l.events.length)) raceFinish();
  }
  function raceStats() {
    for (const L of race.lanes) {
      const done = L.stepsDone === L.events.length;
      const ms = race.status === "idle" ? 0 : done ? L.endMs : Math.min((performance.now() - race.t0) * SPEED, L.endMs);
      const rate = L.n && L.lastMs > 0 ? (L.n / L.lastMs) * 1000 : 0;
      const stepStr = L.isSpec ? (L.isSpecMethod ? `  ${String(L.stepsDone).padStart(2)}/${L.events.length} bursts` : `  ${String(L.stepsDone).padStart(2)}/${L.events.length} steps `) : "";
      L.stats.textContent = `${String(L.n).padStart(2)} / ${L.totalToks} tok${stepStr}   ${(ms / 1000).toFixed(1).padStart(5)} s   ${rate ? rate.toFixed(2) : "–.––"} tok/s`;
      L.fill.style.width = Math.min(100, (100 * L.n) / L.totalToks) + "%";
    }
  }
  function raceFinish() {
    clearInterval(race.ticker);
    race.status = "done";
    raceStats();
    const a = race.lanes.find((l) => l.lib === "ref");
    const b = race.lanes.find((l) => l.lib === "kvfa");
    const c = race.lanes.find((l) => l.lib === "v2");
    const ta = a.endMs / 1000, tb = b.endMs / 1000, tc = c.endMs / 1000;
    const ra = a.totalToks / ta, rb = b.totalToks / tb, rc = c.totalToks / tc;
    const st = FIGS.race.state;
    if (st.mode === "kv") {
      const x1 = ta / tb, x2 = ta / tc;
      const row = DATA.kvdecode[st.type].find((p) => p.depth === Number(st.depth));
      const msg = `v2 finished ${(ta - tc).toFixed(1)} s sooner than original (${x2.toFixed(2)}×), and ${(tb - tc).toFixed(1)} s ahead of v1 (v1 was ${x1.toFixed(2)}×).`;
      $("#race-result").replaceChildren(msg, el("span", "muted", `  3-run medians vs orig: v1 ${row.x.toFixed(2)}×, v2 ${row.v2_x.toFixed(2)}×.`));
    } else if (st.scen === "depth2k_q8") {
      const msg = `At 2k depth, v1 speculative fell behind plain decode (${rb.toFixed(2)} vs ${ra.toFixed(2)} tok/s), while v2 spec reached ${rc.toFixed(2)} tok/s — ${(rc / rb).toFixed(2)}× faster than v1 (${(tb - tc).toFixed(1)} s sooner) and faster per token than plain.`;
      $("#race-result").replaceChildren(msg, el("span", "muted", `  Acceptance: ${c.acceptPct.toFixed(1)}% (${c.events.length} verify bursts).`));
    } else {
      const msg = `v2 finished ${(ta - tc).toFixed(1)} s sooner than original plain (${(rc / ra).toFixed(2)}×) in ${c.events.length} verify bursts, and ${(tb - tc).toFixed(1)} s ahead of v1 (${(rb / ra).toFixed(2)}×).`;
      $("#race-result").replaceChildren(msg, el("span", "muted", `  Acceptance: ${c.acceptPct.toFixed(1)}%, identical output across all 3 lanes.`));
    }
    $("#race-go").firstChild.textContent = "Again ";
    document.body.dataset.raceCheck = JSON.stringify({
      mode: st.mode,
      setting: st.mode === "kv" ? `${st.type}|${st.depth}` : st.scen,
      lanes: race.lanes.map((L) => ({ lib: L.lib, n: L.n, steps: L.stepsDone, last_ms: L.endMs })),
    });
  }
  $("#race-go").addEventListener("click", (e) => { raceStart(); e.currentTarget.blur(); });
  $("#race-reset").addEventListener("click", (e) => { raceSetup(); e.currentTarget.blur(); });

  // ---- Ceiling figures (v2 prototype vs Pi 4 hardware limits; numbers from the v2 analysis) ---------------------------
  function hatch(f, id, color) {
    const defs = svgEl("defs", {}, f.svg);
    const p = svgEl("pattern", { id, width: 9, height: 9, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
    svgEl("rect", { width: 9, height: 9, style: `fill:${color};fill-opacity:.12` }, p);
    svgEl("line", { x1: 0, y1: 0, x2: 0, y2: 9, style: `stroke:${color};stroke-width:2.4;stroke-opacity:.7` }, p);
    return `url(#${id})`;
  }
  const CEIL = [
    { g: "Plain decode", n: "Q4_0, 2 threads", pct: 95, got: "3.78 tok/s", cap: "3.98 tok/s", room: "0–5%", kind: "maxed", why: "968 MB ÷ 3.85 GB/s" },
    { g: "", n: "Q8_0, 2 threads", pct: 98, got: "2.07 tok/s", cap: "2.11 tok/s", room: "0–2%", kind: "maxed", why: "1828 MB ÷ 3.85 GB/s" },
    { g: "Prefill, 512 tokens", n: "Q4_0 · 4×N GEMM", pct: 73, got: "15.4 tok/s", cap: "~20–21 tok/s", room: "+15–25%", kind: "kernel", why: "~6.5 cycles/block (F0-pipe floor)" },
    { g: "", n: "Q8_0 · 4×N GEMM", pct: 70, got: "13.4 tok/s", cap: "~16–17 tok/s", room: "+15–20%", kind: "kernel", why: "~7.5 cycles/block (F0-pipe floor)" },
    { g: "4k attention, 1 query", n: "F16 cache", pct: 69, got: "178 ms", cap: "122 ms", room: "+10–25%", kind: "kernel", why: "pure DRAM floor" },
    { g: "", n: "Q8 cache", pct: 63, got: "103 ms", cap: "65 ms", room: "+10–25%", kind: "kernel", why: "pure DRAM floor" },
    { g: "", n: "Q4 cache", pct: 52, got: "67 ms", cap: "34 ms", room: "+10–25%", kind: "kernel", why: "pure DRAM floor" },
    { g: "4k attention, 5 queries", n: "F16 / Q8 / Q4", pct: 60, got: "473 / 314 / 237 ms", cap: "~280 / 180 / 130 ms", room: "+30–40%", kind: "kernel", why: "register-tiled" },
    { g: "Speculative decode", n: "code, 4-bit / 8-bit", pct: 57, got: "3.96 / 3.87 tok/s", cap: "~6–8 tok/s", room: "+25–80%", kind: "algo", why: "if draft cost → ~0 (share is approximate)" },
  ];
  const KIND = { maxed: { c: "var(--ink)", name: "at the wall" }, kernel: { c: "var(--red)", name: "kernel headroom" }, algo: { c: "var(--v2)", name: "algorithmic headroom" } };
  function drawCeiling(plot) {
    const f = frame(plot, { l: 400, r: 330, t: 74, b: 56 });
    const X = lin(0, 100, f.x0, f.x1);
    const hz = { kernel: hatch(f, "hz-k", "var(--red)"), algo: hatch(f, "hz-a", "var(--v2)"), maxed: "none" };
    for (const t of [0, 25, 50, 75, 100]) {
      svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
      text(f.svg, X(t), f.y0 + 28, t + "%", "tick", "middle");
    }
    text(f.svg, f.x1, f.y0 + 54, "share of the hardware ceiling reached", "axis-title", "end");
    // legend
    let lx = f.x0;
    for (const [k, lab] of [["now", "Measured today"], ["kernel", "Kernel headroom"], ["algo", "Algorithmic headroom"]]) {
      if (k === "now") svgEl("rect", { x: lx, y: 14, width: 22, height: 14, rx: 3, fill: "var(--ink)", "fill-opacity": 0.85 }, f.svg);
      else svgEl("rect", { x: lx, y: 14, width: 22, height: 14, rx: 3, fill: hz[k], stroke: k === "kernel" ? "var(--red)" : "var(--v2)", "stroke-dasharray": "3 2" }, f.svg);
      text(f.svg, lx + 32, 27, lab, "series-label");
      lx += 32 + lab.length * 9.6 + 34;
    }
    const n = CEIL.length, step = (f.y0 - f.y1) / n, h = Math.min(30, step * 0.52);
    CEIL.forEach((r, i) => {
      const yc = f.y1 + step * (i + 0.5), y = yc - h / 2;
      if (r.g) {
        if (i) svgEl("line", { class: "gridline", x1: 0, x2: f.W, y1: yc - step / 2, y2: yc - step / 2, style: "stroke: var(--hair)" }, f.svg);
        text(f.svg, 0, yc - 6, r.g, "row-label", "start").setAttribute("style", "font-weight:600");
      }
      text(f.svg, 0, yc + (r.g ? 18 : 6), r.n, "series-label", "start").setAttribute("dx", r.g ? 0 : 0);
      const K = KIND[r.kind];
      svgEl("rect", { x: X(0), y, width: X(100) - X(0), height: h, rx: 4, fill: "var(--track-bg)" }, f.svg);
      if (r.kind !== "maxed") svgEl("rect", { x: X(r.pct), y, width: X(100) - X(r.pct), height: h, rx: 4, fill: hz[r.kind], stroke: K.c, "stroke-dasharray": "4 3", "stroke-opacity": 0.8 }, f.svg);
      svgEl("rect", { x: X(0), y, width: X(r.pct) - X(0), height: h, rx: 4, fill: r.kind === "algo" ? "var(--v2)" : "var(--ink)", "fill-opacity": r.kind === "algo" ? 0.9 : 0.85 }, f.svg);
      text(f.svg, X(r.pct) - 10, yc + 7, (r.kind === "algo" ? "~" : "") + r.pct + "%", "end-label strong", "end").setAttribute("style", "fill:var(--on-ink)");
      const t = text(f.svg, X(100) + 22, yc + 7, r.room, "end-label strong", "start");
      t.setAttribute("style", `fill:${K.c}`);
      text(f.svg, X(100) + 120, yc + 6, r.kind === "maxed" ? "maxed out" : r.kind === "algo" ? "algorithmic" : "kernel work", "series-label", "start");
      const hit = svgEl("rect", { class: "hit", x: 0, y: yc - step / 2, width: f.W, height: step }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, (r.g || "") + " · " + r.n, [
        { cls: "orig", value: r.got, name: "measured (v2)" },
        { value: r.cap, name: "hardware ceiling · " + r.why },
        { cls: r.kind === "maxed" ? "" : r.kind === "algo" ? "v2" : "red", value: r.room, name: "realistic further gain" },
      ]));
      hit.addEventListener("pointerleave", hideTip);
    });
    svgEl("line", { x1: X(100), x2: X(100), y1: f.y1 - 8, y2: f.y0, stroke: "var(--ink)", "stroke-width": 1.5 }, f.svg);
    text(f.svg, X(100), f.y1 - 16, "ceiling", "series-label", "middle");
  }
  function tableCeiling() {
    return table(["Workload", "Measured", "Ceiling", "% of ceiling", "Further gain"], CEIL.map((r) => [(r.g ? r.g + " · " : "") + r.n, r.got, r.cap, r.pct + "%", r.room]));
  }

  const GAINS = [
    { n: "Plain decode", s: "reads every weight once per token", lo: 0, hi: 5, kind: "maxed" },
    { n: "Prefill, Q8_0 repack", s: "Q8_0_4_4 repack, 10.64 cycles/block today", lo: 15, hi: 20, kind: "kernel" },
    { n: "Prefill, Q4_0 repack", s: "Q4_0_4_4: 8.95 → ~6.8 cycles/block", lo: 15, hi: 25, kind: "kernel" },
    { n: "4k attention, 1 query", s: "kernel time · end-to-end only +4–10%", lo: 10, hi: 25, kind: "kernel", inner: [4, 10] },
    { n: "4k attention, 5 queries", s: "4-query register tiling", lo: 30, hi: 40, kind: "kernel" },
    { n: "Speculative decode", s: "cheaper drafting, no kernel work", lo: 25, hi: 80, kind: "algo" },
  ];
  function drawGains(plot) {
    const f = frame(plot, { l: 400, r: 120, t: 70, b: 62 });
    const X = lin(0, 85, f.x0, f.x1);
    for (const t of [0, 20, 40, 60, 80]) {
      svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
      text(f.svg, X(t), f.y0 + 28, "+" + t + "%", "tick", "middle");
    }
    text(f.svg, f.x1, f.y0 + 54, "realistic further end-to-end or kernel gain", "axis-title", "end");
    const step = (f.y0 - f.y1) / GAINS.length, h = 30;
    // the >1.3x line
    svgEl("line", { x1: X(30), x2: X(30), y1: f.y1 - 6, y2: f.y0, stroke: "var(--ink)", "stroke-dasharray": "5 5", "stroke-opacity": 0.5 }, f.svg);
    text(f.svg, X(30), f.y1 - 16, "1.3×", "series-label", "middle");
    GAINS.forEach((r, i) => {
      const yc = f.y1 + step * (i + 0.5), K = KIND[r.kind];
      text(f.svg, 0, yc - 4, r.n, "row-label", "start");
      text(f.svg, 0, yc + 20, r.s, "series-label", "start");
      svgEl("rect", { x: X(0), y: yc - h / 2, width: X(85) - X(0), height: h, rx: 4, fill: "var(--track-bg)" }, f.svg);
      const w = Math.max(X(r.hi) - X(r.lo), 6);
      svgEl("rect", { x: X(r.lo), y: yc - h / 2, width: w, height: h, rx: 5, fill: K.c, "fill-opacity": r.kind === "maxed" ? 0.5 : 0.88 }, f.svg);
      if (r.inner) {
        svgEl("rect", { x: X(r.inner[0]), y: yc + h / 2 + 6, width: X(r.inner[1]) - X(r.inner[0]), height: 7, rx: 3, fill: "var(--ink)", "fill-opacity": 0.85 }, f.svg);
        // a halo keeps the label readable where it crosses the dashed 1.3x line
        text(f.svg, X(r.inner[1]) + 10, yc + h / 2 + 17, "end-to-end +" + r.inner[0] + "–" + r.inner[1] + "%", "series-label halo", "start");
      }
      const lab = r.kind === "maxed" ? "0–5%" : "+" + r.lo + "–" + r.hi + "%";
      text(f.svg, X(r.hi) + 14, yc + 7, lab, "end-label strong halo", "start").setAttribute("style", `fill:${K.c}`);
      const hit = svgEl("rect", { class: "hit", x: 0, y: yc - step / 2, width: f.W, height: step }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, r.n, [{ cls: r.kind === "kernel" ? "red" : r.kind === "algo" ? "v2" : "orig", value: lab, name: r.s }]));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  function tableGains() { return table(["Workload", "Further gain", "How"], GAINS.map((r) => [r.n, r.lo + "–" + r.hi + "%", r.s])); }

  const LADDER = [
    { n: "Plain decode", s: "Q8_0, 2 threads", lo: 2.07, hi: 2.07, cls: "orig" },
    { n: "Speculative today", s: "0.6B-Q4_0 draft, n=4", lo: 3.87, hi: 3.87, cls: "new" },
    { n: "+ smaller draft (projected)", s: "Q2_K / IQ3_XXS, ~200 MB", lo: 4.5, hi: 4.8, cls: "red", proj: true },
    { n: "+ prompt lookup (projected)", s: "n-gram, ~0 ms draft cost", lo: 5, hi: 8, cls: "v2", proj: true },
  ];
  function drawLadder(plot) {
    const f = frame(plot, { l: 270, r: 110, t: 40, b: 62 });
    const X = lin(0, 8.5, f.x0, f.x1);
    for (const t of [0, 2, 4, 6, 8]) {
      svgEl("line", { class: "gridline", x1: X(t), x2: X(t), y1: f.y1, y2: f.y0 }, f.svg);
      text(f.svg, X(t), f.y0 + 28, String(t), "tick", "middle");
    }
    text(f.svg, f.x1, f.y0 + 54, "tokens per second", "axis-title", "end");
    const step = (f.y0 - f.y1) / LADDER.length, h = 40;
    LADDER.forEach((r, i) => {
      const yc = f.y1 + step * (i + 0.5);
      const col = r.cls === "red" ? "var(--red)" : `var(--${r.cls})`;
      text(f.svg, 0, yc - 4, r.n, "row-label", "start");
      text(f.svg, 0, yc + 20, r.s, "series-label", "start");
      if (r.proj) {  // not measured: hatched with a dashed outline, so it never reads as a measured bar
        const hz = hatch(f, "ladder-" + i, col);
        svgEl("rect", { x: X(0), y: yc - h / 2, width: X(r.hi) - X(0), height: h, rx: 5, fill: hz, stroke: col, "stroke-dasharray": "5 4", "stroke-width": 1.5 }, f.svg);
        svgEl("line", { x1: X(r.lo), x2: X(r.lo), y1: yc - h / 2, y2: yc + h / 2, stroke: col, "stroke-width": 2 }, f.svg);
      } else {
        svgEl("rect", { x: X(0), y: yc - h / 2, width: X(r.lo) - X(0), height: h, rx: 5, fill: col, "fill-opacity": 0.9 }, f.svg);
      }
      const lab = r.hi > r.lo ? r.lo + "–" + r.hi : r.lo.toFixed(2);
      text(f.svg, X(r.hi) + 14, yc + 8, lab, "end-label strong", "start");
      const hit = svgEl("rect", { class: "hit", x: 0, y: yc - step / 2, width: f.W, height: step }, f.svg);
      hit.addEventListener("pointermove", (e) => showTip(e, r.n, [{ cls: r.cls === "red" ? "red" : r.cls, value: lab + " tok/s", name: r.s }]));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  function tableLadder() { return table(["Setup", "tok/s", "Note"], LADDER.map((r) => [r.n, r.hi > r.lo ? r.lo + "–" + r.hi : r.lo.toFixed(2), r.s])); }

  // ---- animated examples on the "problem" screen: SDOT and FP16, Pi 5 vs Pi 4, in lock-step ----------------------
  const ANIM = {
    sdot5: ["a = [3, −2, 5, 1]   b = [4, 6, −1, 2]", "(3×4) + (−2×6) + (5×−1) + (1×2): all four at once", "sum = −3"],
    sdot4: ["a = [3, −2, 5, 1]   b = [4, 6, −1, 2]", "multiply each pair → 12, −12, −5, 2", "widen to 32-bit so sums fit → 12, −12, −5, 2", "add in pairs → 12 + −12 = 0,  −5 + 2 = −3", "add again → 0 + −3 = −3", "sum = −3"],
    fp5: ["x = 1.5   y = 2.0   (16-bit each)", "1.5 × 2.0 = 3.0, computed directly in 16-bit", "result = 3.0 (16-bit)"],
    fp4: ["x = 1.5   y = 2.0   (16-bit each)", "convert both up → 1.5, 2.0 (32-bit)", "1.5 × 2.0 = 3.0 (32-bit)", "convert the answer back down → 3.0 (16-bit)", "result = 3.0 (16-bit)"],
  };
  // Plays once from the start each time the slide is entered; A (or the Replay button) plays it again. The rows run
  // in lock-step, one step per beat, so the Pi 5 rows finish first and wait while the Pi 4 rows are still working.
  const animRows = $$(".lane-row[data-anim]");
  const ANIM_BEAT = 1100;
  let animTimer = 0;
  function animShow(t) {
    for (const row of animRows) {
      const st = ANIM[row.dataset.anim], i = Math.min(t, st.length - 1);
      $$(".chip", row).forEach((c, k) => { c.classList.toggle("lit", k <= i); c.classList.toggle("now", k === i && i < st.length - 1); });
      if (row._step !== i) {
        const v = $(".vals", row);
        v.textContent = st[i];
        v.classList.remove("pop"); void v.offsetWidth; v.classList.add("pop");
        row._step = i;
      }
      row.classList.toggle("done", i === st.length - 1);
    }
  }
  function animStop() { clearTimeout(animTimer); animTimer = 0; }
  function animPlay() {
    animStop();
    const last = Math.max(...animRows.map((row) => ANIM[row.dataset.anim].length - 1));
    for (const row of animRows) row._step = -1;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { animShow(last); return; }
    let t = 0;
    const beat = () => {
      animShow(t);
      if (t < last) { t += 1; animTimer = setTimeout(beat, ANIM_BEAT); } else animTimer = 0;
    };
    beat();
  }
  const replayBtn = $("#anim-replay");
  if (replayBtn) replayBtn.addEventListener("click", () => { animPlay(); replayBtn.blur(); });

  // ---- figures registry, toggles and table view ------------------------------------------------------------------
  const FIGS = {
    decode: { state: { quant: "Q4_0" }, draw: drawDecode, table: tableDecode },
    batch: { state: { quant: "Q4_0" }, draw: drawBatch, table: tableBatch },
    spec: { state: { method: "spec1" }, draw: drawSpec, table: tableSpec },
    bandwidth: { state: {}, draw: drawBandwidth, table: tableBandwidth },
    ceiling: { state: {}, draw: drawCeiling, table: tableCeiling },
    gains: { state: {}, draw: drawGains, table: tableGains },
    ladder: { state: {}, draw: drawLadder, table: tableLadder },
    attention: { state: { type: "f16" }, draw: drawAttention, table: tableAttention },
    v2_batch: { state: { quant: "Q4_0" }, draw: drawV2Batch, table: tableV2Batch },
    v2_attn: { state: { nq: "1" }, draw: drawV2Attn, table: tableV2Attn },
    v2_spec: { state: { view: "short" }, draw: drawV2Spec, table: tableV2Spec },
    race: { state: { mode: "kv", type: "f16", depth: "4096", scen: "q8_code" }, draw: null, table: null },
  };
  function render(name) {
    const F = FIGS[name], fig = $(`figure[data-fig="${name}"]`);
    for (const b of $$("button[data-param]", fig)) b.setAttribute("aria-pressed", String(F.state[b.dataset.param] === b.dataset.value));
    for (const node of $$("[data-show]", fig.closest(".screen"))) {
      const [figName, cond] = node.dataset.show.split(".");
      const [p, v] = cond.split("=");
      if (figName === name) node.hidden = F.state[p] !== v;
    }
    if (name === "race") { raceSetup(); return; }
    const plot = $(".plot", fig);
    plot.replaceChildren();
    hideTip();
    if (!plot.clientWidth || !plot.clientHeight) return;  // on a hidden screen: drawn when the screen is shown
    if (F.showTable) plot.append(F.table());
    else F.draw(plot);
  }
  for (const b of $$("button[data-param]")) {
    b.addEventListener("click", () => {
      const name = b.closest("figure[data-fig]").dataset.fig;
      FIGS[name].state[b.dataset.param] = b.dataset.value;
      render(name);
      b.blur();
    });
  }
  function toggleTable(slide) {
    for (const fig of $$("figure[data-fig]", slide)) {
      const F = FIGS[fig.dataset.fig];
      if (!F.table) continue;
      F.showTable = !F.showTable;
      render(fig.dataset.fig);
    }
  }
  for (const F of Object.values(FIGS)) {
    for (const key of Object.keys(F.state)) {
      if (params.has(key)) F.state[key] = params.get(key);
    }
  }

  // ---- on this page ----------------------------------------------------------------------------------------------
  // Each slide is laid out at the deck's slide size, 1520 x 788 (its 1600 x 900 stage less the top bar and margins),
  // and scaled to fit the page's width and the screen's height, so one slide is one screen, like the tour above it.
  // On a phone it keeps at least half size and scrolls sideways.
  const SLIDE_W = 1520, SLIDE_H = 788;
  const slides = $$(".slide");

  // Slide numbers: the two opening slides, then the tour as one slide (it is one page; its steps are "Step N of 10"),
  // then the team's slides, so the tour is 03 and the first slide after it 04. A slide's number sits in its top
  // margin, clear of its content; the tour's sits at the right of the line above its title.
  const machine = $("#machine");
  const total = pad2(slides.length + 1);
  slides.forEach((s, i) => {
    const after = machine.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING;
    const num = document.createElement("span");
    num.className = "slide-num";
    num.textContent = pad2(i + 1 + (after ? 1 : 0)) + " / " + total;
    $(".slide-canvas", s).appendChild(num);
  });
  const tourNum = $("#tour-num");
  if (tourNum) tourNum.textContent = pad2($$(".opening .slide").length + 1) + " / " + total;
  function fitSlides() {
    for (const s of slides) {
      const fitBox = $(".slide-fit", s), canvas = $(".slide-canvas", s);
      let k = Math.min(s.clientWidth / SLIDE_W, (innerHeight - 28) / SLIDE_H);
      if (innerWidth <= 700) k = Math.max(s.clientWidth / SLIDE_W, 0.5);
      fitBox.style.width = SLIDE_W * k + "px";
      fitBox.style.height = SLIDE_H * k + "px";
      canvas.style.transform = `scale(${k})`;
    }
  }
  addEventListener("resize", fitSlides);
  fitSlides();

  // The slide on screen: of the slides and the machine, the last one whose top has passed a third of the way down
  // the window (as app.js decides which section the clicker is on); -1 while the machine is on screen.
  function current() {
    const line = innerHeight / 3;
    let at = null;
    for (const node of $$(".slide, #machine")) if (node.getBoundingClientRect().top <= line) at = node;
    return at ? slides.indexOf(at) : -1;
  }

  // The outline's buttons go to the first slide of each part on this page; "The machine and its two walls" goes to the
  // tour, shown from the header as the page used to open, and "The Pi 5 transfer test" to why its prediction missed.
  const OUTLINE = {
    machine: ".top", pi5: "#miss", idle: "#idle", findings: "#findings", problem: "#problem", fix1: "#fix1", fix2: "#fix2",
    v2: "#v2-gemm", ceiling: "#ceiling", checks: "#checks", upstream: "#upstream", takeaways: "#takeaways",
  };
  for (const b of $$(".outline button[data-goto]")) {
    b.addEventListener("click", () => {
      const target = $(OUTLINE[b.dataset.goto]);
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (target && target.matches(TEAM)) showSlide(target);
      else if (target) target.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
      b.blur();
    });
  }
  // The team's slides (those after the tour) change as the deck's screens do: the next slide is shown in place at once,
  // with no scroll through the page between, and fades up over 260 ms (the deck's "enter"). app.js calls this when
  // the clicker or the arrow keys go to one of them, and the outline's buttons do; a mouse or trackpad still scrolls.
  const TEAM = "main .slide";
  function showSlide(slide) {
    const root = document.documentElement;
    root.style.scrollBehavior = "auto";
    slide.scrollIntoView({ block: "start" });
    root.style.scrollBehavior = "";
    const fit = $(".slide-fit", slide);
    fit.classList.remove("entering");
    void fit.offsetWidth;
    fit.classList.add("entering");
    track();
  }
  window.showSlide = showSlide;
  // Entering a slide draws its figures again (as the deck does when it shows a slide, which also resets the race) and
  // plays the SDOT / FP16 animation on "problem"; leaving the race stops it.
  let shown = -1;
  function track() {
    const i = current();
    if (i === shown) return;
    if (shown >= 0 && slides[shown].id === "race") raceStop();
    if (shown >= 0 && slides[shown].id === "problem") animStop();
    shown = i;
    hideTip();
    if (i < 0) return;
    for (const fig of $$("figure[data-fig]", slides[i])) render(fig.dataset.fig);
    if (slides[i].id === "problem") animPlay();
  }
  let tracking = 0;
  addEventListener("scroll", () => {
    if (!tracking) tracking = requestAnimationFrame(() => { tracking = 0; track(); });
  }, { passive: true });

  // The deck's keys, on the slide on screen: T table or chart, S and R start and reset the race, and each button's
  // own key (4 / 8, 1 / 2 / 3 / 5, 6, 0, P / G, A). A forward press on the race starts it first, as in the deck. A key
  // a slide uses is not passed on to the page's clicker keys (on the race, P is "plain", not "back").
  addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.matches("input, textarea, select")) return;
    const i = current();
    if (i < 0) return;
    const slide = slides[i], k = e.key, onRace = slide.id === "race";
    const forward = k === "PageDown" || k === "ArrowRight" || k === "n" || k === "N";
    let handled = true;
    if (onRace && forward && race.status === "idle") raceStart();
    else if (k === "t" || k === "T") toggleTable(slide);
    else if (onRace && (k === "s" || k === "S")) raceStart();
    else if (onRace && (k === "r" || k === "R")) raceSetup();
    else {
      const b = k.length === 1 && $$(`button[data-key="${CSS.escape(k.toLowerCase())}"]`, slide).find((el) => !el.closest("[hidden]"));
      if (b) b.click();
      else handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  fetch("slides-data.json")
    .then((response) => {
      if (!response.ok) throw new Error("slides-data.json " + response.status);
      return response.json();
    })
    .then((data) => {
      DATA = data;
      for (const name of Object.keys(FIGS)) render(name);
      track();
      // Chart labels are placed by their measured width, so draw once more when the web fonts are in.
      if (document.fonts) document.fonts.ready.then(() => { for (const name of Object.keys(FIGS)) if (name !== "race") render(name); });
    })
    .catch((error) => console.error(error));
})();
