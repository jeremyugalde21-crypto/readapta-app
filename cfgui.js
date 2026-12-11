// ReadAPP: pantalla de configuración visual.
// Convierte el formulario en controles táctiles (chips, niveles, contadores, interruptores)
// y dibuja en la cabecera una animación de lo que hará el atleta, que cambia con los ajustes.
// Los <select> e <input> originales siguen siendo la fuente de verdad: app.js los lee igual que antes.

const SVGNS = "http://www.w3.org/2000/svg";

// ---------- Identidad de cada juego ----------
const LOOK = {
  lateral:    { g: ["#ff7a18", "#ff3d77"], ic: "⚡", tag: "Reacciona al estímulo y desplázate al lado correcto lo más rápido posible.", chips: ["Reacción", "Tren inferior", "Cambio de dirección"] },
  dianas:     { g: ["#00c6ff", "#0062ff"], ic: "🎯", tag: "Toca las dianas que aparecen alrededor con la mano o el pie.", chips: ["Alcance", "Coordinación", "Manos o pies"] },
  equilibrio: { g: ["#10b981", "#0891b2"], ic: "🧘", tag: "Mantén el centro del cuerpo dentro de la zona o imita la silueta.", chips: ["Control postural", "Propiocepción", "Espejo"] },
  saltos:     { g: ["#8b5cf6", "#ec4899"], ic: "🦘", tag: "Salta y aterriza suave y estable. La app mide la simetría.", chips: ["Pliometría", "Aterrizaje", "Simetría"] },
  esquiva:    { g: ["#f43f5e", "#f59e0b"], ic: "🏃", tag: "Agáchate o apártate de los objetos que llegan por la pantalla.", chips: ["Agilidad", "Reacción", "Cuerpo entero"] },
  conos:      { g: ["#2b6cb0", "#c53030"], ic: "🚦", tag: "Sal hacia el cono del color que aparece en la pantalla.", chips: ["Multidireccional", "Reacción", "Campo"] },
  tempo:      { g: ["#7c3aed", "#ff3d8b"], ic: "🏋️", tag: "Sigue el ritmo de bajada, pausa y subida en cada repetición.", chips: ["Fuerza", "Control", "Ritmo"] },
  ybalance:   { g: ["#00c6ff", "#7c3aed"], ic: "🧭", tag: "Alcance máximo sobre una pierna en tres direcciones.", chips: ["Test", "Equilibrio dinámico", "Asimetría"] },
};

const LEVEL_IC = { "": "✏️", inicial: "🌱", intermedia: "🔥", avanzada: "🚀", vuelta: "🏆", tendon: "💪", dinamico: "🌀", espejo: "🪞" };
const CHIP_IC = {
  injured: { "": "✅", izq: "⬅️", der: "➡️" },
  stimulus: { arrow: "➡️", color: "🎨", inverse: "🔄" },
  sides: { both: "↔️", izq: "⬅️", der: "➡️" }, dSide: { both: "↔️", izq: "⬅️", der: "➡️" }, ybLegs: { both: "↔️", izq: "⬅️", der: "➡️" },
  dParts: { hand: "✋", foot: "🦶", mix: "✋🦶" },
  camera: { user: "🤳", environment: "📷" },
  cMode: { camera: "📷", screen: "📺" },
  xTypes: { mix: "🔀", side: "↔️", duck: "⬇️" },
  dSeq: { 1: "1️⃣", 3: "🔢" },
};

// ---------- Utilidades ----------
const ease = (k) => (k < 0 ? 0 : k > 1 ? 1 : k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const lerp = (a, b, k) => a + (b - a) * k;
function splitLabel(t) {
  let m = t.match(/^([^(]+?)\s*\((.+)\)\s*$/);
  if (m) return [m[1], m[2]];
  m = t.match(/^([^:]+):\s*(.+)$/);
  if (m) return [m[1], m[2]];
  return [t, ""];
}
const fire = (el) => { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };

// ---------- Monigote ----------
// Postura de pie (vista frontal), coordenadas relativas al centro de la cadera en x.
const STAND = { hd: [0, 36], nk: [0, 50], pv: [0, 94], le: [-15, 70], re: [15, 70], lh: [-19, 92], rh: [19, 92], lk: [-8, 128], rk: [8, 128], lf: [-10, 162], rf: [10, 162] };
function pose(mods = {}) { const p = {}; for (const k in STAND) p[k] = (mods[k] || STAND[k]).slice(); return p; }
function mix(a, b, k) { const p = {}; for (const j in a) p[j] = [lerp(a[j][0], b[j][0], k), lerp(a[j][1], b[j][1], k)]; return p; }
function move(p, dx, dy = 0) { const q = {}; for (const j in p) q[j] = [p[j][0] + dx, p[j][1] + dy]; return q; }
function figure(p, cx = 160, col = "#fff") {
  const P = (j) => `${(cx + p[j][0]).toFixed(1)},${p[j][1].toFixed(1)}`;
  const line = (...js) => `<polyline points="${js.map(P).join(" ")}"/>`;
  return `<g class="fig" stroke="${col}">${line("nk", "pv")}${line("nk", "le", "lh")}${line("nk", "re", "rh")}${line("pv", "lk", "lf")}${line("pv", "rk", "rf")}
    <circle cx="${cx + p.hd[0]}" cy="${p.hd[1]}" r="11" fill="${col}" stroke="none"/></g>`;
}
const shadow = (x, w = 30) => `<ellipse cx="${x}" cy="166" rx="${w}" ry="5" fill="#000" opacity=".25"/>`;
const floor = () => `<line x1="10" y1="166" x2="310" y2="166" stroke="#ffffff55" stroke-width="2" stroke-dasharray="2 8" stroke-linecap="round"/>`;

// Posturas reutilizables
const SQUAT = (d, mono = 0) => {
  const y = 30 * d;
  return pose({ hd: [0, 36 + y], nk: [0, 50 + y], pv: [0, 94 + y], le: [-16, 66 + y], re: [16, 66 + y], lh: [-9, 64 + y * .7], rh: [9, 64 + y * .7],
    lk: [-10 - 9 * d, 128 + 6 * d], rk: mono ? [12 + 6 * d, 108 + y * .5] : [10 + 9 * d, 128 + 6 * d], lf: [-10, 162], rf: mono ? [22, 130 + y * .3] : [10, 162] });
};
const WIDE = pose({ hd: [0, 42], nk: [0, 56], pv: [0, 100], le: [-17, 76], re: [17, 76], lh: [-24, 94], rh: [24, 94], lk: [-18, 132], rk: [18, 132], lf: [-24, 162], rf: [24, 162] });

// ---------- Animaciones por juego ----------
// Cada una recibe el tiempo (s) y una función v(name) que lee el valor actual del formulario.
const HERO = {
  lateral(t, v) {
    const amp = { "1.0": 55, "1.8": 85, "2.6": 112 }[v("distance")] ?? 85;
    const stimulus = v("stimulus"), falses = +v("falsePct") > 0, sides = v("sides");
    const C = 2.6, n = Math.floor(t / C), k = (t % C) / C;
    const isFalse = falses && n % 4 === 3;
    let side = sides === "izq" ? -1 : sides === "der" ? 1 : n % 2 ? 1 : -1;
    const on = k > 0.12 && k < 0.62;
    const go = isFalse ? 0 : k < 0.2 ? 0 : k < 0.42 ? ease((k - 0.2) / 0.22) : k < 0.62 ? 1 : k < 0.86 ? 1 - ease((k - 0.62) / 0.24) : 0;
    const x = 160 + side * amp * go;
    const bob = Math.sin(go * Math.PI) * 4;
    let p = mix(STAND, WIDE, Math.min(1, go * 1.6 + (on ? 0.3 : 0)));
    p = move(p, 0, bob);
    // pantalla con el estímulo
    const arrowDir = stimulus === "inverse" ? -side : side;
    let scr = `<rect x="128" y="6" width="64" height="40" rx="7" fill="#0b0820" stroke="#ffffff66" stroke-width="2"/>`;
    if (on) {
      if (isFalse) scr += `<rect x="132" y="10" width="56" height="32" rx="4" fill="#e53e3e"/><text x="160" y="32" class="ht">✋</text>`;
      else if (stimulus === "color") scr += `<rect x="132" y="10" width="56" height="32" rx="4" fill="${side < 0 ? "#3182ce" : "#ecc94b"}"/>`;
      else scr += `<path d="M ${160 - 16 * arrowDir} 26 l ${14 * arrowDir} -11 v 7 h ${18 * arrowDir} v 8 h ${-18 * arrowDir} v 7 z" fill="${stimulus === "inverse" ? "#f6e05e" : "#c6ff3d"}"/>`;
    }
    const marks = (sides !== "der" ? `<rect x="${160 - amp - 3}" y="152" width="6" height="16" rx="3" fill="#3182ce"/>` : "") +
                  (sides !== "izq" ? `<rect x="${160 + amp - 3}" y="152" width="6" height="16" rx="3" fill="#ecc94b"/>` : "");
    const trail = go > 0.05 && go < 0.95 ? `<line x1="160" y1="150" x2="${x}" y2="150" stroke="#ffffff55" stroke-width="5" stroke-linecap="round"/>` : "";
    const label = stimulus === "inverse" && on && !isFalse ? `<text x="160" y="60" class="hs">¡al contrario!</text>` : isFalse && on ? `<text x="160" y="60" class="hs">quieto</text>` : "";
    return floor() + marks + trail + shadow(x) + scr + label + figure(p, x);
  },

  tempo(t, v) {
    const ecc = Math.max(0.3, +v("sqEcc") || 3), pa = Math.max(0, +v("sqPause") || 0), con = Math.max(0.3, +v("sqCon") || 1), top = Math.max(0.3, +v("sqTop") || 1);
    const depth = (+v("sqDepth") || 70) / 100, posture = v("sqPosture");
    const cyc = ecc + pa + con + top, n = Math.floor(t / cyc), e = t % cyc;
    const mono = posture === "bi" ? 0 : posture === "mono-alt" ? (n % 2 ? -1 : 1) : posture === "mono-izq" ? 1 : -1;
    let d, ph, rem;
    if (e < ecc) { d = ease(e / ecc); ph = "BAJA"; rem = ecc - e; }
    else if (e < ecc + pa) { d = 1; ph = "PAUSA"; rem = ecc + pa - e; }
    else if (e < ecc + pa + con) { d = 1 - ease((e - ecc - pa) / con); ph = "SUBE"; rem = ecc + pa + con - e; }
    else { d = 0; ph = "ARRIBA"; rem = cyc - e; }
    let p = SQUAT(d * depth, mono ? 1 : 0);
    if (mono === -1) { const q = {}; for (const j in p) q[j] = [-p[j][0], p[j][1]]; p = { ...q, le: q.re, re: q.le, lh: q.rh, rh: q.lh, lk: q.rk, rk: q.lk, lf: q.rf, rf: q.lf }; }
    const x = 118;
    // marca de profundidad objetivo
    const ty = 94 + 30 * depth;
    const target = `<line x1="${x - 46}" y1="${ty}" x2="${x + 46}" y2="${ty}" stroke="#c6ff3d" stroke-width="2" stroke-dasharray="6 5"/><text x="${x - 50}" y="${ty + 4}" class="hs" text-anchor="end">objetivo</text>`;
    // barra de tempo
    const segs = [["BAJA", ecc, "#22d3ee"], ["PAUSA", pa, "#f6e05e"], ["SUBE", con, "#c6ff3d"], ["ARRIBA", top, "#ffffff88"]];
    let bx = 214, bar = "";
    const W = 92;
    for (const [nm, dur, col] of segs) {
      if (!dur) continue;
      const w = (W * dur) / cyc;
      bar += `<rect x="${bx}" y="120" width="${Math.max(1, w - 2)}" height="10" rx="3" fill="${col}" opacity="${nm === ph ? 1 : 0.35}"/>`;
      bx += w;
    }
    bar += `<rect x="${214 + (W * e) / cyc - 1.5}" y="114" width="3" height="22" rx="1.5" fill="#fff"/>`;
    const tempoTxt = `${fmt(ecc)}-${fmt(pa)}-${fmt(con)}`;
    const big = `<text x="260" y="62" class="hb">${ph}</text><text x="260" y="96" class="hn">${Math.ceil(rem)}</text><text x="260" y="152" class="hs">tempo ${tempoTxt}</text>`;
    return floor() + shadow(x) + target + figure(p, x) + bar + big;
  },
};
const fmt = (s) => String(Math.round(s * 10) / 10).replace(".", ",");

// Animación genérica mientras un juego no tiene la suya: icono que flota sobre un pulso
function genericHero(t, key) {
  const L = LOOK[key] || LOOK.lateral, y = 90 + Math.sin(t * 2) * 6, r = 46 + Math.sin(t * 2) * 4;
  return `<circle cx="160" cy="90" r="${r + 16}" fill="#ffffff14"/><circle cx="160" cy="90" r="${r}" fill="#ffffff22"/>
    <text x="160" y="${y + 22}" font-size="64" text-anchor="middle">${L.ic}</text>`;
}

// ---------- Interfaz ----------
export function initCfgUI(form, { onPlayers } = {}) {
  let game = null, raf = 0, t0 = 0, lastDraw = 0;
  const hero = document.getElementById("cfg-hero"), svg = document.getElementById("hero-svg");
  const screen = document.getElementById("s-config");

  // 1. Envolver el texto suelto de cada label para darle estilo de título
  for (const lab of form.querySelectorAll("label")) {
    const tn = [...lab.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (tn && !lab.classList.contains("check")) { const s = document.createElement("span"); s.className = "lbl"; s.textContent = tn.textContent.trim(); tn.replaceWith(s); }
    const span = lab.querySelector(":scope > span:not(.lbl)");
    if (span && !lab.classList.contains("check") && span.id) span.classList.add("lbl");
  }

  // 2. Selects → chips
  const chipSets = [];
  for (const sel of form.querySelectorAll("select")) {
    if (sel.name === "preset") continue;
    const box = document.createElement("div");
    box.className = "chipset";
    sel.classList.add("sr");
    sel.after(box);
    const build = () => {
      const ics = CHIP_IC[sel.name] || {};
      box.innerHTML = [...sel.options].map((o) => {
        const [a, b] = splitLabel(o.textContent);
        const ic = ics[o.value] ? `<i>${ics[o.value]}</i>` : "";
        return `<button type="button" class="chip" data-v="${o.value}">${ic}<b>${a}</b>${b ? `<small>${b}</small>` : ""}</button>`;
      }).join("");
      box.classList.toggle("wide", [...sel.options].some((o) => o.textContent.length > 26));
    };
    build();
    box.addEventListener("click", (e) => {
      const b = e.target.closest(".chip"); if (!b) return;
      sel.value = b.dataset.v; fire(sel); refresh();
      b.animate([{ transform: "scale(.94)" }, { transform: "scale(1)" }], { duration: 180, easing: "ease-out" });
    });
    chipSets.push({ sel, box });
  }

  // 3. Presets → tarjetas de nivel
  const pre = form.preset, preBox = document.createElement("div");
  preBox.className = "levels"; pre.classList.add("sr"); pre.closest("label").after(preBox);
  const buildPresets = () => {
    const opts = [...pre.options].filter((o) => o.value).concat([...pre.options].filter((o) => !o.value));
    preBox.innerHTML = opts.map((o) => {
      const [a, b] = o.value ? splitLabel(o.textContent) : ["Personalizado", "Ajusta tú cada opción"];
      return `<button type="button" class="level" data-v="${o.value}"><i>${LEVEL_IC[o.value] ?? "⭐"}</i><b>${a}</b><small>${b}</small></button>`;
    }).join("");
  };
  preBox.addEventListener("click", (e) => {
    const b = e.target.closest(".level"); if (!b) return;
    pre.value = b.dataset.v; pre.dispatchEvent(new Event("change", { bubbles: true })); refresh();
    b.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  });

  // 4. Números → contadores con − y +
  for (const inp of form.querySelectorAll('input[type="number"]')) {
    const wrap = document.createElement("div");
    wrap.className = "stepper";
    inp.before(wrap);
    const minus = Object.assign(document.createElement("button"), { type: "button", className: "st-b", textContent: "−" });
    const plus = Object.assign(document.createElement("button"), { type: "button", className: "st-b", textContent: "+" });
    wrap.append(minus, inp, plus);
    inp.inputMode = "decimal";
    const bump = (dir) => {
      const st = +inp.step || 1, mn = inp.min === "" ? -Infinity : +inp.min, mx = inp.max === "" ? Infinity : +inp.max;
      let val = inp.value === "" ? (dir > 0 ? mn : mx) : +inp.value;
      if (!isFinite(val)) val = 0;
      val = Math.round((val + dir * st) / st) * st;
      val = Math.min(mx, Math.max(mn, val));
      inp.value = +val.toFixed(2); fire(inp); refresh();
      inp.animate([{ transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 200, easing: "ease-out" });
    };
    minus.onclick = () => bump(-1); plus.onclick = () => bump(1);
  }

  // 5. Interruptores
  for (const cb of form.querySelectorAll('input[type="checkbox"]')) cb.classList.add("switch");

  // ---------- Resumen y animación ----------
  const sum = document.getElementById("cfg-sum");
  function summary() {
    if (!game) return "";
    const L = LOOK[game] || {};
    if (form.duration.disabled) return `<b>${L.ic || ""} Listo para empezar</b><span>Sigue las indicaciones en pantalla</span>`;
    const sets = +form.sets.value || 1, rest = +form.rest.value || 0;
    let work, unit;
    if (game === "tempo") {
      const cyc = (+form.sqEcc.value || 0) + (+form.sqPause.value || 0) + (+form.sqCon.value || 0) + (+form.sqTop.value || 0);
      work = (+form.duration.value || 0) * cyc; unit = `${sets} × ${form.duration.value} reps`;
    } else { work = +form.duration.value || 0; unit = `${sets} × ${work} s`; }
    const total = sets * work + (sets - 1) * rest;
    const mm = Math.floor(total / 60), ss = Math.round(total % 60);
    return `<b>${unit}</b><span>Descanso ${rest} s · ≈ ${mm ? `${mm} min ` : ""}${ss ? `${ss} s` : ""}</span>`;
  }
  function refresh() {
    for (const { sel, box } of chipSets) for (const b of box.children) b.classList.toggle("on", b.dataset.v === sel.value);
    for (const b of preBox.children) b.classList.toggle("on", b.dataset.v === pre.value);
    sum.innerHTML = summary();
  }
  form.addEventListener("input", () => requestAnimationFrame(refresh));
  form.addEventListener("change", () => requestAnimationFrame(refresh));

  const val = (name) => { const el = form.elements[name]; return el ? el.value : ""; };
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    if (screen.hidden) { cancelAnimationFrame(raf); raf = 0; return; }
    if (ts - lastDraw < 33) return; // ~30 fps es suficiente y ahorra batería
    lastDraw = ts;
    const t = (ts - t0) / 1000;
    svg.innerHTML = (HERO[game] ? HERO[game](t, val) : genericHero(t, game));
  }

  function renderPlayers() {
    const box = document.getElementById("player-chips");
    const names = [...document.querySelectorAll("#players option")].map((o) => o.value).slice(0, 8);
    box.innerHTML = names.map((n) => `<button type="button" class="pchip" data-n="${n.replace(/"/g, "&quot;")}">${n.replace(/</g, "&lt;")}</button>`).join("");
    box.onclick = (e) => { const b = e.target.closest(".pchip"); if (!b) return; form.player.value = b.dataset.n; fire(form.player); markPlayer(); };
    markPlayer();
  }
  function markPlayer() { for (const b of document.querySelectorAll("#player-chips .pchip")) b.classList.toggle("on", b.dataset.n === form.player.value); }
  form.player.addEventListener("input", markPlayer);

  return {
    // Se llama cada vez que se abre la configuración de un juego
    open(key) {
      game = key;
      const L = LOOK[key] || LOOK.lateral;
      hero.style.setProperty("--g1", L.g[0]); hero.style.setProperty("--g2", L.g[1]);
      screen.style.setProperty("--g1", L.g[0]); screen.style.setProperty("--g2", L.g[1]);
      document.getElementById("cfg-tag").textContent = L.tag;
      document.getElementById("cfg-chips").innerHTML = L.chips.map((c) => `<span>${c}</span>`).join("");
      document.getElementById("cfg-badge").textContent = key === "ybalance" ? "TEST" : "JUEGO";
      buildPresets();
      refresh();
      setTimeout(renderPlayers, 0);
      t0 = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    refresh,
  };
}
