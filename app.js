(function () {
  "use strict";

  const state = {
    board: "pi4",
    quant: "Q4_0",
    threads: 4,
    freqIndex: 0,
    sdot: false,
    dram: false,
    sweep: "clock"
  };

  let data = null;
  // Numbers quoted from manuscript/numbers.tex, exported with data.json.
  let P = null;

  const $ = (id) => document.getElementById(id);

  function paint(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function ghz(mhz) {
    return (mhz / 1000).toFixed(1) + " GHz";
  }

  function tok(value) {
    return value.toFixed(2);
  }

  function pct(value) {
    return value.toFixed(1) + "%";
  }

  function onPi5() {
    return state.board === "pi5";
  }

  function freqs() {
    const rows = onPi5() ? data.pi5.h1 : data.h1;
    const seen = [];
    rows.forEach((row) => {
      if (row.quant === "Q4_0") seen.push(row.f_mhz);
    });
    return seen;
  }

  function threadClock() {
    return onPi5() ? 2400 : 1800;
  }

  function freq() {
    return freqs()[state.freqIndex];
  }

  function h1Rows() {
    return onPi5() ? data.pi5.h1 : data.h1;
  }

  function threadRows() {
    return onPi5() ? data.pi5.threads : data.threads;
  }

  function h1Cell(quant, mhz) {
    return h1Rows().find((row) => row.quant === quant && row.f_mhz === mhz);
  }

  function threadCell(quant, threads) {
    return threadRows().find((row) => row.quant === quant && row.threads === threads);
  }

  function activeCell() {
    if (state.sweep === "clock") return h1Cell(state.quant, freq());
    return threadCell(state.quant, state.threads);
  }

  function activeMhz() {
    return state.sweep === "clock" ? freq() : threadClock();
  }

  function q4OverQ8(mhz) {
    return h1Cell("Q4_0", mhz).median / h1Cell("Q8_0", mhz).median;
  }

  function snapThreads() {
    state.sweep = "threads";
    state.freqIndex = freqs().indexOf(threadClock());
  }

  // One to three threads exist only in the thread sweep, at one clock. Four threads were run at every clock, so
  // choosing four when four is already on keeps the clock where it is.
  function pickThreads(n) {
    if (n === 4 && state.threads === 4) return;
    state.threads = n;
    snapThreads();
  }

  function ns(tag) {
    return document.createElementNS("http://www.w3.org/2000/svg", tag);
  }

  const SDOT_LABEL = "SDOT x1.64";
  const DRAM_LABEL = "DRAM x2";
  const RAM_COLS = 16;
  const RAM_ROWS = 19;
  const PACKETS = 220;
  const PKT_W = 10;
  const PIPE_Y = 140;
  const FAST = 5;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let tokenText = [];
  let rig = null;
  let current = null;
  const anim = { phase: 0, flow: 0, last: 0, tokens: 0, gb: 0, next: 0, visible: true, onScreen: true, inView: true, raf: 0 };

  function sdotFactor() {
    return Number(SDOT_LABEL.split("x")[1]);
  }

  function dramFactor() {
    return Number(DRAM_LABEL.split("x")[1]);
  }

  function omega() {
    return data.meta.model_params.omega;
  }

  function combine(compute, memory) {
    const tc = 1 / compute;
    const tm = 1 / memory;
    return 1 / (Math.max(tc, tm) + (1 - omega()) * Math.min(tc, tm));
  }

  function whatifOn() {
    return !onPi5() && (state.sdot || state.dram);
  }

  function boardInfo() {
    return data.meta.boards[state.board];
  }

  function machine() {
    const cell = activeCell();
    const size = data.meta.weight_gb[state.quant];
    const whatif = whatifOn();
    const compute = cell.compute_tok_s * (whatif && state.sdot ? sdotFactor() : 1);
    const memory = cell.memory_tok_s * (whatif && state.dram ? dramFactor() : 1);
    const tc = 1 / compute;
    const tm = 1 / memory;
    const total = Math.max(tc, tm) + (1 - omega()) * Math.min(tc, tm);
    const rate = whatif ? 1 / total : cell.median;
    return {
      cell: cell,
      size: size,
      whatif: whatif,
      compute: compute,
      memory: memory,
      tc: tc,
      tm: tm,
      total: total,
      rate: rate,
      bound: tc > tm ? "compute" : "memory",
      busy: Math.min(1, tc / total),
      streamed: rate * size,
      capacity: memory * size,
      util: Math.min(1, rate / memory),
      share: rate / memory,
      mhz: activeMhz()
    };
  }

  function el(tag, attrs, parent) {
    const node = ns(tag);
    Object.keys(attrs || {}).forEach((key) => node.setAttribute(key, attrs[key]));
    if (parent) parent.appendChild(node);
    return node;
  }

  function label(parent, x, y, cls, text, anchor) {
    const node = el("text", { x: x, y: y, class: cls, "text-anchor": anchor || "start" }, parent);
    node.textContent = text;
    return node;
  }

  function buildRig() {
    const svg = $("rig");
    svg.replaceChildren();
    const defs = el("defs", {}, svg);
    const hatch = el("pattern", {
      id: "wait-hatch",
      width: "6",
      height: "6",
      patternUnits: "userSpaceOnUse",
      patternTransform: "rotate(45)"
    }, defs);
    el("rect", { width: "6", height: "6", fill: paint("--track") }, hatch);
    el("line", { x1: "0", y1: "0", x2: "0", y2: "6", stroke: paint("--idle"), "stroke-width": "3" }, hatch);
    const clip = el("clipPath", { id: "pipe-clip" }, defs);
    const clipRect = el("rect", {}, clip);

    const r = { svg: svg, clipRect: clipRect, cells: [], packets: [], cores: [], lastPackets: 0, lit: -1, ramKey: "" };

    // RAM
    el("rect", { x: 8, y: 8, width: 220, height: 314, rx: 16, class: "rig-box" }, svg);
    label(svg, 24, 38, "rig-h", "RAM");
    r.ramSpec = label(svg, 24, 57, "rig-s", "");
    r.ramWhat = label(svg, 212, 57, "rig-what memory", "", "end");
    const cells = el("g", {}, svg);
    for (let row = 0; row < RAM_ROWS; row += 1) {
      for (let col = 0; col < RAM_COLS; col += 1) {
        r.cells.push(el("rect", { x: 24 + col * 11.6, y: 70 + row * 11, width: 10, height: 9.4, rx: 2, class: "cell" }, cells));
      }
    }
    r.ramFoot = label(svg, 24, 299, "rig-v", "");
    r.ramFoot2 = label(svg, 24, 315, "rig-s", "");

    // Bus
    r.busTitle = label(svg, 348, 92, "rig-v", "", "middle");
    r.busUse = label(svg, 348, 109, "rig-s", "", "middle");
    r.pipe = el("rect", { class: "pipe", rx: 10 }, svg);
    const packets = el("g", { "clip-path": "url(#pipe-clip)" }, svg);
    for (let i = 0; i < PACKETS; i += 1) {
      r.packets.push(el("rect", { width: PKT_W, height: 5, rx: 2, class: "packet", visibility: "hidden" }, packets));
    }
    r.busNote = label(svg, 348, 250, "rig-s", "", "middle");
    r.busNote2 = label(svg, 348, 266, "rig-s", "", "middle");

    // Time per token, small
    r.miniTitle = label(svg, 244, 238, "rig-v", "");
    label(svg, 244, 253, "rig-s", "The longer bar sets the pace.");
    r.mini = ["cpu", "mem"].map((kind, i) => {
      const y = 262 + i * 30;
      label(svg, 244, y + 11, "rig-s", kind === "cpu" ? "Cores" : "RAM");
      el("rect", { x: 282, y: y, width: 160, height: 14, rx: 4, class: "clock-track" }, svg);
      const bar = el("rect", { x: 282, y: y, height: 14, rx: 4, class: "mini-bar " + kind }, svg);
      const value = label(svg, 448, y + 11, "rig-v", "");
      return { bar: bar, value: value };
    });

    // Cache
    r.neck = el("rect", { class: "neck" }, svg);
    el("rect", { x: 470, y: PIPE_Y - 26, width: 52, height: 52, rx: 8, class: "cache" }, svg);
    label(svg, 496, PIPE_Y - 4, "rig-v", "cache", "middle");
    r.cacheSize = label(svg, 496, PIPE_Y + 14, "rig-s", "", "middle");

    // CPU
    el("rect", { x: 532, y: 8, width: 220, height: 314, rx: 16, class: "rig-box" }, svg);
    label(svg, 548, 38, "rig-h", "CPU");
    r.cpuSpec = label(svg, 548, 57, "rig-s", "");
    r.cpuWhat = label(svg, 736, 57, "rig-what compute", "", "end");
    r.clock = label(svg, 736, 38, "rig-clock", "", "end");
    el("rect", { x: 548, y: 66, width: 188, height: 6, rx: 3, class: "clock-track" }, svg);
    r.clockBar = el("rect", { x: 548, y: 66, height: 6, rx: 3, class: "clock-bar" }, svg);
    for (let i = 0; i < 4; i += 1) {
      const x = 548 + (i % 2) * 98;
      const y = 84 + Math.floor(i / 2) * 110;
      const g = el("g", {}, svg);
      const box = el("rect", { x: x, y: y, width: 90, height: 100, rx: 10, class: "core" }, g);
      label(g, x + 10, y + 20, "rig-v", "Core " + (i + 1));
      const status = label(g, x + 10, y + 36, "rig-s", "");
      el("rect", { x: x + 10, y: y + 46, width: 70, height: 16, rx: 4, fill: "url(#wait-hatch)" }, g);
      const busy = el("rect", { x: x + 10, y: y + 46, height: 16, rx: 4, class: "duty-busy" }, g);
      const head = el("line", { y1: y + 42, y2: y + 66, class: "playhead" }, g);
      const busyText = label(g, x + 10, y + 79, "rig-s", "");
      const waitText = label(g, x + 10, y + 93, "rig-s", "");
      r.cores.push({ g: g, box: box, status: status, busy: busy, head: head, busyText: busyText, waitText: waitText, x: x + 10 });
    }
    r.coreNote = label(svg, 548, 316, "rig-s", "");
    rig = r;
  }

  function updateRig(m) {
    const b = boardInfo();
    const totalCells = RAM_COLS * RAM_ROWS;
    const modelCells = Math.max(1, Math.round((m.size / b.ram_gb) * totalCells));
    rig.modelCells = modelCells;
    const ramKey = state.board + state.quant;
    if (rig.ramKey !== ramKey) {
      rig.cells.forEach((cell, i) => cell.setAttribute("class", i < modelCells ? "cell model" : "cell"));
      rig.ramKey = ramKey;
      rig.lit = -1;
    }
    rig.ramSpec.textContent = b.ram_gb + " GB · " + b.dram;
    rig.ramWhat.textContent = m.whatif && state.dram ? "×" + dramFactor() + " (model)" : "";
    const modelWord = onPi5() ? "post hoc model" : "model";
    rig.miniTitle.textContent = "Time for one token (" + modelWord + ")";
    rig.coreNote.textContent = "Busy and waiting: " + modelWord;
    rig.ramFoot.textContent = "Model weights: " + m.size.toFixed(2) + " GB";
    rig.ramFoot2.textContent = "They fill " + Math.round((m.size / b.ram_gb) * 100) + "% of the " + b.ram_gb + " GB";

    const h = Math.max(22, Math.min(84, 16 + m.capacity * 5.2));
    const top = PIPE_Y - h / 2;
    rig.busTitle.setAttribute("y", top - 24);
    rig.busUse.setAttribute("y", top - 8);
    rig.busNote.setAttribute("y", top + h + 18);
    rig.busNote2.setAttribute("y", top + h + 33);
    const x0 = 228;
    const x1 = 470;
    rig.pipe.setAttribute("x", x0 - 6);
    rig.pipe.setAttribute("y", top);
    rig.pipe.setAttribute("width", x1 - x0 + 12);
    rig.pipe.setAttribute("height", h);
    rig.pipe.setAttribute("class", "pipe" + (m.bound === "memory" ? " full" : ""));
    rig.clipRect.setAttribute("x", x0);
    rig.clipRect.setAttribute("y", top);
    rig.clipRect.setAttribute("width", x1 - x0);
    rig.clipRect.setAttribute("height", h);
    const neckH = Math.min(h, 30);
    rig.neck.setAttribute("x", 521);
    rig.neck.setAttribute("y", PIPE_Y - neckH / 2);
    rig.neck.setAttribute("width", 12);
    rig.neck.setAttribute("height", neckH);
    const lanes = Math.max(1, Math.floor((h - 4) / 9));
    const laneH = (h - 4) / lanes;
    const spacing = PKT_W + 3 + (1 - m.util) * 44;
    rig.geom = {
      x0: x0,
      len: x1 - x0,
      top: top,
      lanes: lanes,
      laneH: laneH,
      pktH: Math.max(3, Math.min(6, laneH - 3)),
      spacing: spacing,
      speed: (m.streamed * 10 * spacing) / lanes
    };
    rig.busTitle.textContent = "Weights to the cores: " + m.streamed.toFixed(2) + " GB/s";
    rig.busUse.textContent = (onPi5() ? "post hoc limit " : "memory limit ") + m.capacity.toFixed(2) + " GB/s · " +
      Math.round(m.share * 100) + "% of it";
    if (m.bound === "memory") {
      rig.busNote.textContent = (m.share >= 0.995 ? "At" : "Near") + " the limit: weights cannot";
      rig.busNote2.textContent = "arrive faster, so the cores wait.";
    } else {
      rig.busNote.textContent = "Below the limit: the cores,";
      rig.busNote2.textContent = "not the memory, are the slower part.";
    }
    rig.cacheSize.textContent = b.cache_label;
    const scale = boardTimeScale();
    [[m.tc, "compute"], [m.tm, "memory"]].forEach(([time, kind], i) => {
      const mini = rig.mini[i];
      mini.bar.setAttribute("width", Math.min(160, (160 * time) / scale).toFixed(1));
      mini.bar.setAttribute("opacity", m.bound === kind ? "1" : "0.45");
      mini.value.textContent = ms(time);
      mini.value.setAttribute("class", m.bound === kind ? "rig-v" : "rig-s");
    });

    rig.cpuSpec.textContent = b.cpu;
    rig.cpuWhat.textContent = m.whatif && state.sdot ? "×" + sdotFactor() + " (model)" : "";
    rig.clock.textContent = ghz(m.mhz);
    rig.clockBar.setAttribute("width", (188 * m.mhz) / 2400);
    rig.cores.forEach((core, i) => {
      const on = i < state.threads;
      core.g.setAttribute("class", on ? "" : "core-off");
      core.box.setAttribute("class", "core" + (on ? " on" : ""));
      core.busy.setAttribute("width", on ? 70 * m.busy : 0);
      core.status.textContent = on ? (m.bound === "compute" ? "sets the pace" : "waits for RAM") : "not used";
      core.busyText.textContent = on ? "busy " + Math.round(m.busy * 100) + "%" : "";
      core.waitText.textContent = on ? "waits " + (100 - Math.round(m.busy * 100)) + "%" : "";
    });
    rig.lit = -1;
    $("rig-read").textContent = barsInWords(m);
  }

  // The two time bars in plain words. The bar times are the model's; the time per token is the model's T (Eq. 1:
  // the longer time plus the (1 - omega) share of the shorter that does not overlap), then the measured median.
  // main.tex 172 and 392-393 (Pi 4: one memory channel shared by the cores; STREAM falls with more threads) and
  // 535-536 (Pi 5 read-only bandwidth also falls from one to four threads).
  function barsInWords(m) {
    let text = (onPi5() ? "In the post hoc model" : "In the model") + ", one token needs " + ms(m.tc) +
      " of arithmetic from the cores and " + ms(m.tm) + " for the RAM to send all " + m.size.toFixed(2) +
      " GB of weights. The two mostly overlap, so the longer bar, here " +
      (m.bound === "compute" ? "the cores" : "the RAM") + ", sets the pace. Adding the " +
      Math.round((1 - omega()) * 100) + "% of the shorter bar that does not overlap gives " + ms(m.total) + " per token" +
      (m.whatif
        ? ", or " + m.rate.toFixed(2) + " tokens per second."
        : ". Measured: " + ms(1 / m.rate) + ", or " + m.rate.toFixed(2) + " tokens per second.");
    if (state.sweep === "threads") {
      text += " More threads put more cores on the arithmetic, so the cores' bar shrinks. The cores share the " +
        "memory, so with more of them reading at once the most the RAM can deliver falls, and its bar grows.";
    }
    return text;
  }

  function drawMotion() {
    if (!rig || !rig.geom || !current) return;
    const g = rig.geom;
    const still = reduceMotion.matches;
    let used = 0;
    const count = Math.ceil(g.len / g.spacing) + 2;
    const loop = count * g.spacing;
    for (let lane = 0; lane < g.lanes; lane += 1) {
      const y = g.top + 2 + lane * g.laneH + (g.laneH - g.pktH) / 2;
      const shift = (still ? 0 : anim.flow) + (lane * g.spacing) / g.lanes;
      for (let i = 0; i < count && used < PACKETS; i += 1) {
        const x = g.x0 - PKT_W + (((shift + i * g.spacing) % loop) + loop) % loop;
        const p = rig.packets[used];
        p.setAttribute("x", x.toFixed(1));
        p.setAttribute("y", y.toFixed(1));
        p.setAttribute("height", g.pktH.toFixed(1));
        if (used >= rig.lastPackets) p.setAttribute("visibility", "visible");
        used += 1;
      }
    }
    for (let i = used; i < rig.lastPackets; i += 1) rig.packets[i].setAttribute("visibility", "hidden");
    rig.lastPackets = used;

    const scan = !still && current.rate <= FAST;
    const lit = scan ? Math.floor(anim.phase * rig.modelCells) : -2;
    if (lit !== rig.lit) {
      for (let i = 0; i < rig.modelCells; i += 1) {
        rig.cells[i].setAttribute("class", lit === -2 ? "cell model hot" : i < lit ? "cell read" : "cell model");
      }
      rig.lit = lit;
    }
    rig.cores.forEach((core, i) => {
      const show = scan && i < state.threads;
      core.head.setAttribute("visibility", show ? "visible" : "hidden");
      if (show) {
        const x = core.x + 70 * anim.phase;
        core.head.setAttribute("x1", x.toFixed(1));
        core.head.setAttribute("x2", x.toFixed(1));
      }
    });
  }

  function emitToken() {
    if (!tokenText.length) return;
    const piece = tokenText[anim.next % tokenText.length];
    anim.next += 1;
    anim.tokens += 1;
    anim.gb += current.size;
    const chip = document.createElement("span");
    const joined = !/^\s/.test(piece);
    chip.className = "chip" + (joined ? " join" : "");
    chip.textContent = piece.trim() || "·";
    const ticker = $("ticker");
    ticker.appendChild(chip);
    if (anim.next % tokenText.length === 0) {
      const end = document.createElement("span");
      end.className = "chip end";
      end.textContent = "↵";
      ticker.appendChild(end);
    }
    while (ticker.childElementCount > 40) ticker.firstElementChild.remove();
    renderCounters();
  }

  function renderCounters() {
    $("c-tokens").textContent = String(anim.tokens);
    $("c-gb").textContent = anim.gb.toFixed(1) + " GB";
  }

  function frame(now) {
    anim.raf = 0;
    if (!current || !anim.visible) {
      anim.last = 0;
      return;
    }
    const dt = anim.last ? Math.min(0.1, (now - anim.last) / 1000) : 0;
    anim.last = now;
    anim.phase += dt * current.rate;
    let guard = 0;
    while (anim.phase >= 1 && guard < 4) {
      anim.phase -= 1;
      emitToken();
      guard += 1;
    }
    if (anim.phase >= 1) anim.phase = 0;
    anim.flow += dt * rig.geom.speed;
    drawMotion();
    anim.raf = requestAnimationFrame(frame);
  }

  function startMotion() {
    if (!anim.raf && anim.visible) anim.raf = requestAnimationFrame(frame);
  }

  function ms(seconds) {
    return Math.round(seconds * 1000) + " ms";
  }

  function boardTimeScale() {
    // One scale for both boards, so a shorter bar on the Pi 5 means a faster token.
    let top = 0;
    data.h1.concat(data.threads, data.pi5.h1, data.pi5.threads).forEach((row) => {
      top = Math.max(top, 1 / row.compute_tok_s, 1 / row.memory_tok_s);
    });
    return top;
  }

  // ------------------------------------------------------------- the two walls

  // The paper's model (Eq. 1) at any clock f and thread count t. The CPU wall is eps * r_q * f * t * e_q(t) over the
  // model size: the exported one-thread ceiling at the thread-sweep clock, scaled by f and by t * e(t), with
  // e(t) = 1 + (e4 - 1)(t - 1) / 3. The memory wall is eta * S(f, t) over the size, with S linear in f between the
  // measured clocks: STREAM Triad on the Pi 4, read-only bandwidth on the Pi 5 (the post hoc rule). checkWalls()
  // confirms at load that both reproduce every exported cell.
  function lerpAt(points, x) {
    const pts = points.slice().sort((a, b) => a[0] - b[0]);
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (let i = 1; i < pts.length; i += 1) {
      if (x <= pts[i][0]) {
        const a = pts[i - 1];
        const b = pts[i];
        return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
      }
    }
    return pts[pts.length - 1][1];
  }

  function wallModel(board, quant) {
    const pi5 = board === "pi5";
    const rows = (pi5 ? data.pi5.threads : data.threads).filter((row) => row.quant === quant);
    const one = rows.find((row) => row.threads === 1);
    const four = rows.find((row) => row.threads === 4);
    const perGhz = one.compute_tok_s / ((pi5 ? 2400 : 1800) / 1000);
    const e4 = four.compute_tok_s / (4 * one.compute_tok_s);
    const bandwidth = {};
    (pi5
      ? data.pi5.read.map((row) => [row.threads, row.f_mhz, row.GBps])
      : data.stream.map((row) => [row.threads, row.f_mhz, row.triad])
    ).forEach((item) => {
      (bandwidth[item[0]] = bandwidth[item[0]] || []).push([item[1], item[2]]);
    });
    const eta = data.meta.model_params.eta;
    const size = data.meta.weight_gb[quant];
    return {
      cpu: (f, t) => perGhz * (f / 1000) * t * (1 + ((e4 - 1) * (t - 1)) / 3),
      mem: (f, t) => (eta * lerpAt(bandwidth[t], f)) / size
    };
  }

  function checkWalls() {
    let worst = 0;
    const gap = (a, b) => Math.abs(a / b - 1);
    [["pi4", data.h1, data.threads, 1800], ["pi5", data.pi5.h1, data.pi5.threads, 2400]].forEach((board) => {
      ["Q4_0", "Q8_0"].forEach((quant) => {
        const walls = wallModel(board[0], quant);
        board[1].filter((row) => row.quant === quant).forEach((row) => {
          worst = Math.max(worst, gap(walls.cpu(row.f_mhz, 4), row.compute_tok_s), gap(walls.mem(row.f_mhz, 4), row.memory_tok_s));
        });
        board[2].filter((row) => row.quant === quant).forEach((row) => {
          worst = Math.max(worst, gap(walls.cpu(board[3], row.threads), row.compute_tok_s), gap(walls.mem(board[3], row.threads), row.memory_tok_s));
        });
      });
    });
    if (worst > 1e-9) console.error("The walls differ from the exported cells by " + worst);
  }

  function renderFormula(m) {
    const p = data.meta.model_params;
    const bandwidth = onPi5()
      ? "the read-only benchmark (post hoc)"
      : "STREAM Triad" + (m.whatif && state.dram ? " × " + dramFactor() + " (model)" : "");
    // Eq. 1 of the paper, with its names for the parameters (main.tex 260-272).
    $("w-formula").textContent =
      "CPU wall = ε × kernel rate × clock × threads × e(threads) ÷ weights = " + tok(m.compute) + " tokens/s. " +
      "ε = " + p.epsilon.toFixed(2) + " is the compute efficiency; the kernel rate and e(threads), its scaling with " +
      "threads, come from the cache-resident benchmark" +
      (onPi5() ? " (the kernels the build runs, post hoc)" : "") +
      (m.whatif && state.sdot ? ", × " + sdotFactor().toFixed(2) + " (model)" : "") + ". " +
      "Memory wall = η × bandwidth ÷ weights = " + p.eta.toFixed(2) + " × " + (m.capacity / p.eta).toFixed(2) + " GB/s ÷ " +
      m.size.toFixed(2) + " GB = " + tok(m.memory) + " tokens/s. η is the share of the bandwidth decode reaches; the " +
      "bandwidth comes from " + bandwidth + ". " +
      "Speed = 1 ÷ (longer time + " + Math.round((1 - p.omega) * 100) + "% of the shorter) = " + tok(1 / m.total) +
      " tokens/s in the model" + (m.whatif ? "" : "; measured " + tok(m.rate)) + ". The two times overlap by ω = " +
      p.omega.toFixed(2) + ", so " + Math.round((1 - p.omega) * 100) + "% of the shorter one is added.";
  }

  function renderWalls(m) {
    const svg = $("roof-chart");
    const W = 1200;
    const H = 330;
    const pad = { l: 58, r: 190, t: 34, b: 50 };
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.replaceChildren();
    const walls = wallModel(state.board, state.quant);
    const t = state.threads;
    const cx = m.whatif && state.sdot ? sdotFactor() : 1;
    const mx = m.whatif && state.dram ? dramFactor() : 1;
    const clocks = freqs();
    const fMin = clocks[0];
    const fMax = clocks[clocks.length - 1];
    const pts = [];
    for (let f = fMin; f <= fMax; f += 10) {
      const c0 = walls.cpu(f, t);
      const m0 = walls.mem(f, t);
      const c = c0 * cx;
      const mem = m0 * mx;
      pts.push({ f: f, c0: c0, m0: m0, c: c, mem: mem, low: Math.min(c, mem), cpuLow: c < mem, speed: combine(c, mem) });
    }
    // One scale per board, format and what-if, tall enough for both walls at every thread count and clock. Adding a
    // core then raises the CPU wall on a fixed axis while the memory wall stays where it is, and neither leaves the chart.
    let top = 0;
    [1, 2, 3, 4].forEach((n) => {
      clocks.forEach((f) => {
        top = Math.max(top, walls.cpu(f, n) * cx, walls.mem(f, n) * mx);
      });
    });
    const yStep = [1, 2, 4, 5, 10, 20, 50].find((step) => (top * 1.05) / step <= 6) || 50;
    const yMax = Math.ceil((top * 1.05) / yStep) * yStep;
    const plotR = W - pad.r;
    const plotB = H - pad.b;
    const xOf = (f) => pad.l + ((f - fMin) / (fMax - fMin)) * (plotR - pad.l);
    const yOf = (v) => pad.t + (1 - v / yMax) * (plotB - pad.t);

    let knee = null;
    for (let i = 1; i < pts.length && knee == null; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a.cpuLow !== b.cpuLow) {
        const da = a.c - a.mem;
        const db = b.c - b.mem;
        knee = a.f + ((b.f - a.f) * da) / (da - db);
      }
    }
    // The paper reports the knee for Q4_0 at four threads on the Pi 4; other crossings are drawn without a number.
    const paperKnee = !onPi5() && !m.whatif && state.quant === "Q4_0" && t === 4;
    if (paperKnee) knee = data.meta.knee_mhz.Q4_0;

    const zones = knee == null
      ? [{ from: fMin, to: fMax, cpu: pts[0].cpuLow }]
      : [{ from: fMin, to: knee, cpu: pts[0].cpuLow }, { from: knee, to: fMax, cpu: !pts[0].cpuLow }];
    // The paper states the bound for the Pi 4 at four threads (Q4_0 either side of the knee, Q8_0 throughout); any
    // other zone is the model's reading, and the label says so.
    const zoneSource = onPi5() ? " (post hoc model)" : m.whatif || t !== 4 ? " (model)" : "";
    zones.forEach((zone) => {
      const x0 = xOf(zone.from);
      const x1 = xOf(zone.to);
      const cls = zone.cpu ? "compute" : "memory";
      el("rect", { x: x0, y: pad.t, width: x1 - x0, height: plotB - pad.t, class: "wall-zone " + cls }, svg);
      const text = (zone.cpu ? "CPU-bound" : "Memory-bound") + (knee == null ? " at every clock" : "") + zoneSource;
      if (x1 - x0 > text.length * 9 + 10) label(svg, (x0 + x1) / 2, pad.t - 12, "wall-zone-label " + cls, text, "middle");
    });

    for (let v = 0; v <= yMax; v += yStep) {
      el("line", { x1: pad.l, x2: plotR, y1: yOf(v), y2: yOf(v), class: "gridline" }, svg);
      label(svg, pad.l - 10, yOf(v) + 4, "axis", String(v), "end");
    }
    label(svg, pad.l - 10, pad.t - 12, "axis", "tok/s", "end");
    clocks.forEach((f, i) => {
      if (clocks.length > 10 && i % 2) return;
      label(svg, xOf(f), plotB + 20, "axis", (f / 1000).toFixed(1), "middle");
    });
    label(svg, (pad.l + plotR) / 2, H - 6, "axis", "core clock (GHz)", "middle");

    const clipId = "walls-clip";
    const clip = el("clipPath", { id: clipId }, el("defs", {}, svg));
    el("rect", { x: pad.l, y: pad.t, width: plotR - pad.l, height: plotB - pad.t }, clip);
    const plot = el("g", { "clip-path": "url(#" + clipId + ")" }, svg);
    const path = (list, value) => list.map((p, i) => (i ? "L" : "M") + xOf(p.f).toFixed(1) + " " + yOf(value(p)).toFixed(1)).join(" ");

    el("path", { d: path(pts, (p) => p.low) + " L" + xOf(fMax) + " " + plotB + " L" + xOf(fMin) + " " + plotB + " Z", class: "roof-area" }, plot);
    if (m.whatif) {
      el("path", { d: path(pts, (p) => p.c0), class: "roof-today" }, plot);
      el("path", { d: path(pts, (p) => p.m0), class: "roof-today" }, plot);
    }
    el("path", { d: path(pts, (p) => p.c), class: "wall-line compute" }, plot);
    el("path", { d: path(pts, (p) => p.mem), class: "wall-line memory" }, plot);
    // The wall that binds, drawn thick in its colour.
    let run = null;
    pts.forEach((p) => {
      if (!run || run.cpu !== p.cpuLow) {
        if (run) run.list.push(p);
        run = { cpu: p.cpuLow, list: [] };
        el("path", { class: "wall-hit " + (p.cpuLow ? "compute" : "memory") }, plot).__run = run;
      }
      run.list.push(p);
    });
    plot.querySelectorAll(".wall-hit").forEach((node) => node.setAttribute("d", path(node.__run.list, (p) => p.low)));
    el("path", { d: path(pts, (p) => p.speed), class: "roof-line model" + (m.whatif ? " whatif" : "") }, plot);

    const measured = t === 4
      ? h1Rows().filter((row) => row.quant === state.quant).map((row) => ({ f: row.f_mhz, v: row.median, q1: row.q1, q3: row.q3 }))
      : [threadCell(state.quant, t)].map((row) => ({ f: threadClock(), v: row.median, q1: row.q1, q3: row.q3 }));
    measured.forEach((p) => {
      if (p.q1 != null && p.q3 != null) {
        el("line", { x1: xOf(p.f), x2: xOf(p.f), y1: yOf(p.q1), y2: yOf(p.q3), class: "roof-whisker" + (m.whatif ? " faint" : "") }, plot);
      }
      el("circle", { cx: xOf(p.f), cy: yOf(p.v), r: 3.6, class: "roof-dot" + (m.whatif ? " faint" : "") }, plot);
    });

    // Labels in the plot are placed clear of every line, dot and label already drawn. A box is [x0, x1, y0, y1].
    // The faint lines of today's walls under a what-if are not obstacles: a label's halo may cover them.
    const series = [(p) => p.c, (p) => p.mem, (p) => p.speed];
    const boxes = measured.map((p) => [xOf(p.f) - 5, xOf(p.f) + 5, yOf(Math.max(p.v, p.q3 || p.v)) - 5, yOf(Math.min(p.v, p.q1 || p.v)) + 5]);
    const stepX = xOf(pts[1].f) - xOf(pts[0].f);
    const hits = (b) => {
      if (b[2] < pad.t + 2 || b[3] > plotB) return true;
      if (boxes.some((o) => b[0] < o[1] && o[0] < b[1] && b[2] < o[3] && o[2] < b[3])) return true;
      return series.some((value) => {
        let lo = Infinity;
        let hi = -Infinity;
        pts.forEach((p) => {
          const x = xOf(p.f);
          if (x < b[0] - stepX || x > b[1] + stepX) return;
          const y = yOf(Math.min(yMax, value(p)));
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        });
        return lo - 4 < b[3] && b[2] < hi + 4;
      });
    };
    const place = (node, x, anchor, ys) => {
      const w = node.getComputedTextLength();
      const x0 = anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x;
      const box = (y) => [x0 - 3, x0 + w + 3, y - 13, y + 4];
      const y = ys.find((cand) => !hits(box(cand))) || ys[0];
      node.setAttribute("y", y);
      boxes.push(box(y));
    };

    if (knee != null) {
      el("line", { x1: xOf(knee), x2: xOf(knee), y1: pad.t, y2: plotB, class: "roof-knee" }, svg);
      const kneeText = label(svg, xOf(knee) + 6, plotB - 10, "roof-label", paperKnee ? "knee " + (knee / 1000).toFixed(2) + " GHz: the walls cross" : "knee: the walls cross");
      boxes.push([xOf(knee) + 6, xOf(knee) + 10 + kneeText.getComputedTextLength(), plotB - 24, plotB]);
    }

    const hereX = xOf(m.mhz);
    const hereY = yOf(Math.min(m.rate, yMax));
    el("line", { x1: hereX, x2: hereX, y1: pad.t, y2: plotB, class: "roof-cursor" }, svg);
    el("circle", { cx: hereX, cy: hereY, r: 8, class: "roof-here " + m.bound }, svg);
    boxes.push([hereX - 10, hereX + 10, hereY - 10, hereY + 10]);
    // The Pi 5 prediction written before the runs, for the one cell the paper quotes it for (main.tex 488-489).
    const predicted = onPi5() && state.quant === "Q4_0" && t === 4 ? Number(P.fvBasePred) : null;
    if (predicted != null) {
      const px = xOf(2400);
      const py = yOf(predicted);
      el("path", { d: "M" + (px - 6) + " " + (py - 6) + " L" + (px + 6) + " " + (py + 6) + " M" + (px - 6) + " " + (py + 6) +
        " L" + (px + 6) + " " + (py - 6), class: "roof-predicted" }, svg);
      boxes.push([px - 8, px + 8, py - 8, py + 8]);
      const text = label(svg, px - 12, py + 4, "roof-predicted-label", "predicted before the runs: " + P.fvBasePred, "end");
      place(text, px - 12, "end", [py + 5, py + 22, py - 12]);
    }

    const anchor = hereX > plotR - 140 ? "end" : hereX < pad.l + 140 ? "start" : "middle";
    const nudge = anchor === "end" ? -4 : anchor === "start" ? 4 : 0;
    // The callout names the wall decode is on. It goes under the marker if that is clear, else above the wall.
    const wallAt = yOf(Math.min(yMax, m.bound === "compute" ? walls.cpu(m.mhz, t) * cx : walls.mem(m.mhz, t) * mx));
    const callout = label(svg, hereX + nudge, hereY + 28, "wall-callout " + m.bound,
      m.bound === "compute" ? "on the CPU wall" : "on the memory wall", anchor);
    const over = Math.min(wallAt, hereY);
    place(callout, hereX + nudge, anchor, [hereY + 28, over - 14, hereY + 24].concat(
      [1, 2, 3, 4, 5].reduce((list, k) => list.concat([hereY + 28 + 18 * k, over - 14 - 18 * k]), [])));

    // With no crossing between the lowest and the highest clock there is no knee; say so where the eye looks for one.
    if (knee == null) {
      const mid = pts[Math.floor(pts.length / 2)];
      const gapY = (yOf(Math.min(yMax, mid.c)) + yOf(Math.min(yMax, mid.mem))) / 2 + 5;
      const note = label(svg, xOf(mid.f), gapY, "no-knee",
        "No knee: the walls do not cross between " + (fMin / 1000).toFixed(1) + " and " + ghz(fMax), "middle");
      place(note, xOf(mid.f), "middle", [gapY, gapY - 22, gapY + 22, plotB - 10, pad.t + 20]);
    }

    const last = pts[pts.length - 1];
    const tags = [
      { y: last.c > yMax ? pad.t + 4 : yOf(last.c), text: last.c > yMax ? "CPU wall ↑ (above)" : "CPU wall", cls: "compute" },
      { y: last.mem > yMax ? pad.t + 4 : yOf(last.mem), text: last.mem > yMax ? "Memory wall ↑ (above)" : "Memory wall", cls: "memory" },
      { y: yOf(last.speed), text: m.whatif ? "Model only" : onPi5() ? "Model (post hoc)" : "Model", cls: "model" },
      { y: yOf(measured[measured.length - 1].v), text: t === 4 ? (m.whatif ? "Measured today" : "Measured") : "Measured, " + ghz(threadClock()), cls: "ink" }
    ].sort((a, b) => a.y - b.y);
    let prev = -Infinity;
    tags.forEach((tag) => {
      const y = Math.max(tag.y, prev + 17);
      prev = y;
      label(svg, plotR + 14, y + 4, "roof-tag " + tag.cls, tag.text);
    });

    const roofTag = $("roof-tag");
    roofTag.textContent = m.whatif ? "modelled" : onPi5() ? "measured + post hoc" : "measured + modelled";
    roofTag.className = "tag " + (m.whatif ? "tag-model" : onPi5() ? "post" : "");
    const threadWord = t === 1 ? "one thread" : t + " threads";
    let summary = (state.quant === "Q8_0" ? "8-bit (Q8_0)" : "4-bit (Q4_0)") + ", " + threadWord + ". Copper: the CPU " +
      "wall, how fast the cores could go; it rises with the clock and with each thread. Teal: the memory wall, how fast " +
      "the RAM can deliver the weights. Decode runs into the lower wall (thick line); the model's speed (dashed) stays " +
      "just under it, and the dots are measured medians" + (t === 4 ? "" : ", here only at " + ghz(threadClock())) + ". ";
    if (paperKnee) {
      summary += "The walls cross at the knee, " + (knee / 1000).toFixed(2) + " GHz: below it decode is compute-bound, " +
        "above it memory-bound.";
    } else if (knee != null) {
      summary += "In the model the walls cross within the clocks shown: below the crossing the cores are the slower " +
        "part, above it the RAM.";
    } else {
      summary += "The walls do not cross between " + (fMin / 1000).toFixed(1) + " and " + ghz(fMax) + ", so there is " +
        "no knee: " + (pts[0].cpuLow
          ? "the CPU wall is the lower one at every clock shown, and each clock step speeds decode up."
          : "the memory wall is the lower one at every clock shown, and a faster clock helps only as much as the RAM " +
            "speeds up with it.");
    }
    if (m.whatif) summary += " Faint dashes are today's walls.";
    // main.tex 536-539: read bandwidth drops from 1.9 to 2.0 GHz at every thread count, four-thread decode with it,
    // cause not known.
    if (onPi5()) {
      summary += " On the Pi 5 the walls use the post hoc rule, chosen after the runs: read-only bandwidth and the " +
        "kernels llama.cpp runs there. The dip from 1.9 to 2.0 GHz is measured: read bandwidth drops there" +
        (t === 4 ? ", and decode with it" : "") + "; its cause is not known.";
      if (predicted != null) {
        summary += " The red cross is the prediction written before the runs: " + P.fvBasePred + " tokens per second " +
          "at 2.4 GHz, against " + P.fvBaseMeas + " measured in the baseline.";
      }
    }
    $("roof-summary").textContent = summary;
  }

  function renderMachine() {
    const m = machine();
    current = m;
    const b = boardInfo();
    $("hero-kicker").textContent = "The machine · " + b.name + " · " + data.meta.model_name + " · " + data.meta.runtime;
    const lamp = $("lamp");
    lamp.className = "lamp " + m.bound;
    // The paper states the bound on the Pi 4 for four threads (either side of the knee) and for one thread at
    // 1.8 GHz; anything else is the model's reading.
    const paperBound = !onPi5() && !m.whatif && (state.threads === 4 || state.threads === 1);
    lamp.textContent = onPi5()
      ? (m.bound === "compute" ? "Compute-bound" : "Memory-bound") + " · post hoc model"
      : (m.bound === "compute" ? "Compute-bound · the cores set the pace" : "Memory-bound · the cores wait for the RAM") +
        (paperBound ? "" : " · model");
    $("rate").textContent = tok(m.rate);
    $("rate").classList.toggle("modelled", m.whatif);
    const tag = $("rate-tag");
    tag.textContent = m.whatif ? "modelled" : "measured";
    tag.className = "tag" + (m.whatif ? " tag-model" : "");
    const threadWord = state.threads === 1 ? " thread · " : " threads · ";
    $("cell-meta").textContent = m.whatif
      ? "Model only, not measured · " + state.quant + " · " + state.threads + threadWord + ghz(m.mhz) +
        " · measured today: " + tok(m.cell.median) + " tok/s"
      : data.meta.model_name + " · " + state.quant + " · " + state.threads + threadWord + ghz(m.mhz) +
        " · median of " + m.cell.n + " valid runs in the " + (state.sweep === "clock" ? "clock" : "thread") +
        " sweep · " + m.streamed.toFixed(2) + " GB/s of weights";
    if (!rig) buildRig();
    updateRig(m);
    drawMotion();
    renderWalls(m);
    renderFormula(m);
    $("m-sdot-x").textContent = sdotFactor().toFixed(2);
    ["m-sdot", "m-dram"].forEach((id) => {
      const button = $(id);
      button.disabled = onPi5();
      button.setAttribute("aria-pressed", (id === "m-sdot" ? state.sdot : state.dram) && !onPi5() ? "true" : "false");
    });
    const today = combine(m.cell.compute_tok_s, m.cell.memory_tok_s);
    $("levers-note").textContent = onPi5()
      ? "The what-ifs use the Pi 4 model, so they are off here: the Pi 5 is a real board with faster RAM and newer cores."
      : m.whatif
        ? "In the model: " + (m.rate / today).toFixed(2) + "× today's " + tok(today) + " tok/s (measured today: " +
          tok(m.cell.median) + ")."
        : "";
    $("ticker-note").textContent =
      "Each chip is one token of a sample sentence, split with the " + data.meta.model_name +
      " tokenizer. The sentence is ours, not model output; the chips appear at the " +
      (m.whatif ? "modelled" : "measured") + " rate. Each token reads the " + m.size.toFixed(2) + " GB of weights.";
    $("rig-summary").textContent =
      "RAM holds " + m.size.toFixed(2) + " GB of weights in " + b.ram_gb + " GB. Weights stream to the cores at " +
      m.streamed.toFixed(2) + " GB/s against a memory limit of " + m.capacity.toFixed(2) + " GB/s. " + state.threads +
      " of 4 cores work; in the model each is busy " + Math.round(m.busy * 100) + "% of every token. " + tok(m.rate) +
      " tokens per second, " + m.bound + "-bound.";
    startMotion();
  }

  // ---------------------------------------------------------------- the tour

  const tour = { index: 0, timers: [], off: false };

  function pi4Cell(quant, mhz) {
    return data.h1.find((row) => row.quant === quant && row.f_mhz === mhz);
  }

  function pi4Threads(quant, threads) {
    return data.threads.find((row) => row.quant === quant && row.threads === threads);
  }

  function triad(mhz, threads) {
    return data.stream.find((row) => row.f_mhz === mhz && row.threads === threads).triad;
  }

  function gainPct(from, to) {
    return (to / from - 1) * 100;
  }

  // Every sentence here is checked against the paper as submitted (the Overleaf PDF of 2026-12-09); the line of
  // manuscript/main.tex holding the same sentence is noted beside it. Numbers the paper does not state are not quoted.
  const STEPS = [
    {
      title: "One token, one full read",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 600, sdot: false, dram: false },
      // main.tex 206 (one pass over all weights per token) and 410-411 (L2 refills = 1.02 x model size).
      text: () => {
        const b = data.meta.boards.pi4;
        return "An LLM writes its answer one token at a time, a word or a piece of one; this is called decode. For " +
          "every token the Pi reads every weight of the model out of RAM: " + data.meta.weight_gb.Q4_0.toFixed(2) +
          " GB for 4-bit " + data.meta.model_name + ". The " + b.cache_label + " cache is far too small to keep them, " +
          "so the next token reads them all again. The board's counters agree: per token, " +
          data.meta.l2_reads_per_token.Q4_0.toFixed(2) + "× the model's size passes through the cache.";
      }
    },
    {
      title: "Turn up the clock",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 600, sdot: false, dram: false },
      sweep: [{ mhz: 700 }, { mhz: 800 }, { mhz: 900 }],
      // main.tex 375 (+51% for 50% more clock, compute-bound).
      text: () => {
        const a = pi4Cell("Q4_0", 600);
        const b = pi4Cell("Q4_0", 900);
        return "Four threads keep all four cores working. From 0.6 to 0.9 GHz, " + gainPct(600, 900).toFixed(0) +
          "% more clock gives " + gainPct(a.median, b.median).toFixed(0) + "% more tokens. Decode is on the CPU wall: " +
          "the cores are the slower part, and the memory wall is still above. Each clock step raises the CPU wall, " +
          "and the speed rises with it.";
      }
    },
    {
      title: "The knee: the walls cross",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 900, sdot: false, dram: false },
      sweep: [{ mhz: 1000 }],
      // main.tex 54 and 387 (knee given by the model, about 0.97 GHz).
      text: () =>
        "In the model the two walls cross near " + (data.meta.knee_mhz.Q4_0 / 1000).toFixed(2) + " GHz. This is " +
        "the knee. Below it the cores are the slower part: decode is compute-bound. Above it the RAM is: decode is " +
        "memory-bound. On the walls chart below, the copper and teal lines cross here."
    },
    {
      title: "The memory wall",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 1200, sdot: false, dram: false },
      sweep: [{ mhz: 1300 }, { mhz: 1400 }, { mhz: 1500 }, { mhz: 1600 }, { mhz: 1700 }, { mhz: 1800 }],
      // main.tex 375-376 (+2.4% for 50% more clock, memory-bound).
      text: () => {
        const a = pi4Cell("Q4_0", 1200);
        const b = pi4Cell("Q4_0", 1800);
        return "From 1.2 to 1.8 GHz, " + gainPct(1200, 1800).toFixed(0) + "% more clock buys only " +
          gainPct(a.median, b.median).toFixed(1) + "% more tokens. Decode has hit the memory wall: the cores wait for weights. " +
          "The CPU wall keeps rising with the clock, but it no longer sets the speed.";
      }
    },
    {
      title: "More threads help, until the RAM is the limit",
      setup: { board: "pi4", quant: "Q4_0", threads: 1, mhz: 1800, sdot: false, dram: false, sweep: "threads" },
      sweep: [{ threads: 2 }, { threads: 3 }, { threads: 4 }, { threads: 3 }],
      pace: 1200,
      // main.tex 172 and 187 (four cores, one LPDDR4 interface), 392-393 (STREAM 4.87 -> 3.87 GB/s, threads contend
      // for one channel), 397-398 (best 3, +7%), 415-416 (one thread compute-bound, four threads memory-bound) and
      // 433-435 (involuntary context switches rise from three to four threads, consistent with preemption when no core
      // is left idle; not separated from DRAM contention).
      text: () => {
        const best = data.threads
          .filter((row) => row.quant === "Q4_0")
          .reduce((a, b) => (b.median > a.median ? b : a));
        const four = pi4Threads("Q4_0", 4);
        return "So far decode used four threads, one per core. Now the threads go from one to four, at 1.8 GHz. " +
          "Each thread puts one more core to work, so the CPU wall rises. But the cores share one " +
          "memory channel and together get less from it (STREAM, a bandwidth test: " + triad(1800, 1).toFixed(2) +
          " GB/s with one thread, " + triad(1800, 4).toFixed(2) + " with four), so the memory wall sinks. One " +
          "thread is on the CPU wall; four are on the memory wall. 4-bit is fastest with " + best.threads +
          " threads, " + gainPct(four.median, best.median).toFixed(0) + "% faster than with four. With four, no " +
          "core is left idle and the threads are interrupted more often; the runs do not separate this from the " +
          "shared channel.";
      }
    },
    {
      title: "Bigger weights, fewer tokens",
      setup: { board: "pi4", quant: "Q8_0", threads: 4, mhz: 1800, sdot: false, dram: false },
      // main.tex 200 (968 MB, 1.83 GB), 372 (speed follows the bytes read), 377 (1.81x at 1.8 GHz), 54 (Q8_0 memory-bound throughout).
      text: () =>
        "8-bit weights are " + data.meta.weight_gb.Q8_0.toFixed(2) + " GB, " + data.meta.bytes_ratio.toFixed(2) +
        "× the bytes of 4-bit. At 1.8 GHz, 4-bit writes " + q4OverQ8(1800).toFixed(2) + "× as many tokens per " +
        "second: the speed follows the bytes read. 8-bit is memory-bound at every clock from 0.6 to 1.8 GHz: its " +
        "memory wall is the lower one throughout, so the walls do not cross."
    },
    {
      title: "A faster CPU kernel barely helps",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 1800, sdot: true, dram: false },
      // main.tex 172-173 (no SDOT on the A72) and 470-471 (1.64x faster int8 kernel adds 3%).
      text: () =>
        "The Pi 4's cores lack SDOT, an instruction for 8-bit dot products, so each one takes several instructions. " +
        "In the model, making that arithmetic code (the kernel) " + sdotFactor().toFixed(2) + "× faster lifts the " +
        "CPU wall, but at 1.8 GHz decode is on the memory wall, so 4-bit decode gains only " + P.pfSdotGain + "%."
    },
    {
      title: "Faster RAM lifts the memory wall",
      setup: { board: "pi4", quant: "Q4_0", threads: 4, mhz: 600, sdot: false, dram: true },
      sweep: [700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800].map((mhz) => ({ mhz: mhz })),
      pace: 420,
      // main.tex 471 (doubling DRAM bandwidth adds 70%), 194 (8 GB) and 614-616, 691 (native Qwen3-4B Q8_0 on the
      // 8 GB Pi 5 keeps a repacked copy besides the mapped file, about twice the weights; every attempt swapped pages
      // out, inferred from the memory counters).
      text: () => {
        const b = data.meta.boards.pi4;
        const w = data.meta.weight_gb.Q4_0;
        return "In the model, twice the RAM bandwidth lifts the memory wall, and 4-bit decode at 1.8 GHz gains " +
          P.pfDramGain + "%. What counts is how fast the RAM delivers, not how much it holds: the " + w.toFixed(2) +
          " GB of weights fill " + Math.round((w / b.ram_gb) * 100) + "% of the " + b.ram_gb + " GB. Size did " +
          "matter once: on the 8 GB Pi 5, llama.cpp's native 8-bit build of the larger Qwen3-4B kept about two " +
          "copies of its 4.27 GB of weights in memory, and the memory counters show every attempt swapping pages out.";
      }
    },
    {
      title: "The Pi 5 beat the prediction",
      setup: { board: "pi5", quant: "Q4_0", threads: 4, mhz: 2400, sdot: false, dram: false },
      // main.tex 173-174 and 191 (A76, faster memory system, LPDDR4X-4267) and 488-490 (6.81 predicted, 11.75
      // measured; all 32 cells of the clock sweep, thread sweep and baseline too low, 39.4% on average).
      text: () => {
        const pi5 = data.pi5.h1.find((row) => row.quant === "Q4_0" && row.f_mhz === 2400);
        return "The Pi 5 has faster RAM and newer cores. Before the decode runs, the model fitted on the Pi 4 " +
          "predicted " + P.fvBasePred + " tokens per second for 4-bit at 2.4 GHz and four threads. The board measured " +
          P.fvBaseMeas + " (" + tok(pi5.median) + " in the clock sweep shown here). All " + P.fvMainCells +
          " predictions in the clock sweep, thread sweep and baseline were too low, by " + P.fvMainBias +
          "% on average.";
      }
    },
    {
      title: "Why the prediction missed",
      setup: { board: "pi5", quant: "Q4_0", threads: 4, mhz: 1500, sdot: false, dram: false },
      sweep: [1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400].map((mhz) => ({ mhz: mhz })),
      pace: 450,
      // main.tex 532-543 (STREAM writes while decode reads; the native build repacks most weight tensors and runs other
      // kernels) and 561-566 (post hoc: nothing refitted, mean error 2.6% over 56 cells, largest 10.3%). The walls
      // not crossing is the post hoc model's reading, and the step says so.
      text: () =>
        "The two benchmarks behind the walls did not match decode on the Pi 5. STREAM also writes, while decode only " +
        "reads. The kernel test timed code that llama.cpp mostly does not use there. After the runs, with both " +
        "replaced by benchmarks that match decode and nothing refitted, the same model is off by " + P.fvPhBothAll +
        "% on average over all 56 decode cells. In this post hoc model the walls do not meet: with four threads " +
        "the RAM is the slower part at every clock."
    }
  ];

  function applySetup(patch) {
    if (patch.board) state.board = patch.board;
    if (patch.sweep) state.sweep = patch.sweep;
    if (patch.quant) state.quant = patch.quant;
    if (patch.threads) state.threads = patch.threads;
    if (patch.sdot != null) state.sdot = patch.sdot;
    if (patch.dram != null) state.dram = patch.dram;
    if (patch.mhz != null) {
      const index = freqs().indexOf(patch.mhz);
      if (index >= 0) state.freqIndex = index;
    }
  }

  function stopSweep() {
    tour.timers.forEach((timer) => clearTimeout(timer));
    tour.timers = [];
  }

  function leaveTour() {
    stopSweep();
    if (!tour.off) {
      tour.off = true;
      renderTour();
    }
  }

  // The settings a step runs on, and what it changes: "Pi 4 · 4-bit (Q4_0) · 4 threads · 0.6 → 0.9 GHz".
  function stepSetup(step) {
    const s = step.setup;
    const all = [s].concat(step.sweep || []);
    const threads = all.map((p) => p.threads).filter(Boolean);
    const clocks = all.map((p) => p.mhz).filter((v) => v != null);
    const lo = Math.min.apply(null, threads);
    const hi = Math.max.apply(null, threads);
    const end = threads[threads.length - 1];
    const parts = [
      s.board === "pi5" ? "Pi 5" : "Pi 4",
      s.quant === "Q8_0" ? "8-bit (Q8_0)" : "4-bit (Q4_0)",
      lo === hi
        ? (hi === 1 ? "1 thread" : hi + " threads")
        : lo + " → " + hi + " threads" + (end !== hi ? ", then " + end : ""),
      clocks.length > 1 ? (clocks[0] / 1000).toFixed(1) + " → " + ghz(clocks[clocks.length - 1]) : ghz(clocks[0])
    ];
    if (s.sdot) parts.push("faster kernel (model)");
    if (s.dram) parts.push("twice the RAM bandwidth (model)");
    return parts.join(" · ");
  }

  function renderTour() {
    const step = STEPS[tour.index];
    $("tour-count").textContent = "Step " + (tour.index + 1) + " of " + STEPS.length;
    $("tour-title").textContent = step.title;
    $("tour-setup").textContent = stepSetup(step);
    $("walls-step").textContent = "Step " + (tour.index + 1) + " of " + STEPS.length + " \u00b7 " + step.title;
    $("walls-step").hidden = tour.off;
    $("tour-text").textContent = step.text();
    const dots = $("tour-dots");
    dots.replaceChildren();
    STEPS.forEach((_, i) => {
      const dot = document.createElement("i");
      if (i === tour.index) dot.className = "on";
      dots.appendChild(dot);
    });
    $("tour-prev").disabled = tour.index === 0;
    $("tour-next").textContent = tour.index === STEPS.length - 1 ? "Start again" : "Next";
    $("tour").classList.toggle("off", tour.off);
    $("tour-off").hidden = !tour.off;
  }

  function runStep(index) {
    stopSweep();
    tour.off = false;
    tour.index = Math.max(0, Math.min(STEPS.length - 1, index));
    const step = STEPS[tour.index];
    applySetup(Object.assign({ sweep: "clock" }, step.setup));
    const sweep = step.sweep || [];
    if (reduceMotion.matches) sweep.forEach(applySetup);
    render();
    renderTour();
    if (reduceMotion.matches) return;
    sweep.forEach((patch, i) => {
      tour.timers.push(setTimeout(() => {
        applySetup(patch);
        render();
      }, (i + 1) * (step.pace || 650)));
    });
  }

  function nextStep() {
    runStep(tour.index === STEPS.length - 1 ? 0 : tour.index + 1);
  }

  function prevStep() {
    runStep(tour.index - 1);
  }

  function watchMachine() {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        anim.onScreen = entry.isIntersecting;
        anim.visible = anim.onScreen && !document.hidden;
        anim.inView = entry.intersectionRatio > 0.25;
        if (anim.visible) startMotion();
      });
    }, { threshold: [0, 0.25, 0.5] });
    observer.observe($("machine"));
    document.addEventListener("visibilitychange", () => {
      anim.visible = anim.onScreen && !document.hidden;
      if (anim.visible) startMotion();
    });
  }

  function render() {
    if (state.freqIndex < 0 || state.freqIndex >= freqs().length) state.freqIndex = 0;
    document.querySelectorAll("[data-board]").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.board === state.board ? "true" : "false");
    });
    document.querySelectorAll("[data-quant]").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.quant === state.quant ? "true" : "false");
    });
    document.querySelectorAll("[data-threads]").forEach((button) => {
      button.setAttribute("aria-pressed", Number(button.dataset.threads) === state.threads ? "true" : "false");
    });
    const clock = $("clock");
    clock.max = String(freqs().length - 1);
    clock.value = String(state.freqIndex);
    const shown = ghz(activeMhz());
    clock.setAttribute("aria-valuetext", state.sweep === "clock" ? shown : shown + ", the thread sweep");
    $("clock-readout").textContent = shown;
    // The thread sweep was run at one clock per board; the label says so while it is shown.
    $("clock-label").textContent = state.sweep === "threads"
      ? "Threads tested at " + (threadClock() / 1000).toFixed(1) + "\u00a0GHz only"
      : onPi5() ? "Pi 5 core clock" : "Pi 4 core clock";
    renderMachine();
  }

  function bind() {
    // A control the user sets leaves the tour only if it changes something: pressing the button that is already
    // on keeps the step and its sweep running.
    const user = (change) => () => {
      const before = JSON.stringify(state);
      change();
      if (JSON.stringify(state) === before) return;
      leaveTour();
      render();
    };
    document.querySelectorAll("[data-board]").forEach((button) => {
      button.addEventListener("click", user(() => {
        if (state.board === button.dataset.board) return;
        // A new board opens at its top clock, where the paper compares the two boards (four threads).
        state.board = button.dataset.board;
        state.threads = 4;
        state.sweep = "clock";
        state.freqIndex = freqs().length - 1;
      }));
    });
    document.querySelectorAll("[data-quant]").forEach((button) => {
      button.addEventListener("click", user(() => {
        state.quant = button.dataset.quant;
      }));
    });
    document.querySelectorAll("[data-threads]").forEach((button) => {
      button.addEventListener("click", user(() => pickThreads(Number(button.dataset.threads))));
    });
    $("clock").addEventListener("input", (event) => {
      leaveTour();
      state.freqIndex = Number(event.target.value);
      state.threads = 4;
      state.sweep = "clock";
      render();
    });
    $("m-sdot").addEventListener("click", user(() => {
      state.sdot = !state.sdot;
      if (state.sdot) state.dram = false;
    }));
    $("m-dram").addEventListener("click", user(() => {
      state.dram = !state.dram;
      if (state.dram) state.sdot = false;
    }));
    $("c-reset").addEventListener("click", () => {
      anim.tokens = 0;
      anim.gb = 0;
      anim.next = 0;
      anim.phase = 0;
      $("ticker").replaceChildren();
      renderCounters();
    });
    $("tour-next").addEventListener("click", nextStep);
    $("tour-prev").addEventListener("click", prevStep);
    $("tour-replay").addEventListener("click", () => runStep(tour.index));
    document.addEventListener("keydown", (event) => {
      if (event.target instanceof Element && event.target.matches("input, textarea, select")) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key;
      if (anim.inView && (key === "PageDown" || key === "n" || key === "N")) {
        event.preventDefault();
        nextStep();
        return;
      }
      if (anim.inView && (key === "PageUp" || key === "p" || key === "P")) {
        event.preventDefault();
        prevStep();
        return;
      }
      const before = JSON.stringify(state);
      if (key === "ArrowRight") {
        state.freqIndex = Math.min(freqs().length - 1, state.freqIndex + 1);
        state.threads = 4;
        state.sweep = "clock";
      } else if (key === "ArrowLeft") {
        state.freqIndex = Math.max(0, state.freqIndex - 1);
        state.threads = 4;
        state.sweep = "clock";
      } else if (key === "q" || key === "Q") {
        state.quant = state.quant === "Q4_0" ? "Q8_0" : "Q4_0";
      } else if (["1", "2", "3", "4"].includes(key)) {
        pickThreads(Number(key));
      } else {
        return;
      }
      event.preventDefault();
      if (JSON.stringify(state) === before) return;
      leaveTour();
      render();
    });
  }

  function load(name) {
    return fetch(name).then((response) => {
      if (!response.ok) throw new Error(name + " " + response.status);
      return response.json();
    });
  }

  Promise.all([load("data.json"), load("tokens.json")])
    .then(([payload, tokens]) => {
      data = payload;
      P = payload.paper;
      tokenText = tokens.tokens;
      checkWalls();
      bind();
      watchMachine();
      runStep(0);
      // Chart labels are placed by their measured width, so draw once more when the web fonts are in.
      if (document.fonts) document.fonts.ready.then(render);
    })
    .catch((error) => {
      $("tour-text").textContent = "The page could not read its data files. Serve this folder over HTTP, for example: python3 -m http.server";
      console.error(error);
    });
})();
