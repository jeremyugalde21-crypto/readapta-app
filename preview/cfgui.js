// ReadAPP: pantalla de configuración visual.
// Convierte el formulario en controles táctiles (chips, niveles, contadores, interruptores)
// y dibuja en la cabecera una animación de lo que hará el atleta, que cambia con los ajustes.
// Los <select> e <input> originales siguen siendo la fuente de verdad: app.js los lee igual que antes.

const SVGNS = "http://www.w3.org/2000/svg";

// ---------- Identidad de cada juego ----------
export const LOOK = {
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
    let scr = `<rect x="128" y="-30" width="64" height="40" rx="7" fill="#0b0820" stroke="#ffffff66" stroke-width="2"/>`;
    if (on) {
      if (isFalse) scr += `<rect x="132" y="-26" width="56" height="32" rx="4" fill="#e53e3e"/><text x="160" y="-4" class="ht">✋</text>`;
      else if (stimulus === "color") scr += `<rect x="132" y="-26" width="56" height="32" rx="4" fill="${side < 0 ? "#3182ce" : "#ecc94b"}"/>`;
      else scr += `<path d="M ${160 - 16 * arrowDir} -10 l ${14 * arrowDir} -11 v 7 h ${18 * arrowDir} v 8 h ${-18 * arrowDir} v 7 z" fill="${stimulus === "inverse" ? "#f6e05e" : "#c6ff3d"}"/>`;
    }
    const marks = (sides !== "der" ? `<rect x="${160 - amp - 3}" y="152" width="6" height="16" rx="3" fill="#3182ce"/>` : "") +
                  (sides !== "izq" ? `<rect x="${160 + amp - 3}" y="152" width="6" height="16" rx="3" fill="#ecc94b"/>` : "");
    const trail = go > 0.05 && go < 0.95 ? `<line x1="160" y1="150" x2="${x}" y2="150" stroke="#ffffff55" stroke-width="5" stroke-linecap="round"/>` : "";
    const label = stimulus === "inverse" && on && !isFalse ? `<text x="160" y="22" class="hs">¡al contrario!</text>` : isFalse && on ? `<text x="160" y="22" class="hs">quieto</text>` : "";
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
    if (mono === -1) p = flip(p);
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

// ---------- Ayudas para las demás animaciones ----------
const flip = (p) => { const q = {}; for (const j in p) q[j] = [-p[j][0], p[j][1]]; return { ...q, le: q.re, re: q.le, lh: q.rh, rh: q.lh, lk: q.rk, rk: q.lk, lf: q.rf, rf: q.lf }; };
const MONO = (p, side = 1) => { const q = { ...p }; if (side > 0) { q.rk = [14, 112]; q.rf = [20, 138]; } else { q.lk = [-14, 112]; q.lf = [-20, 138]; } return q; };
// lleva la mano del lado s (-1 izq. en pantalla, 1 der.) hacia T con progreso k
function armTo(p, s, T, k) {
  const S = [p.nk[0] + s * 4, p.nk[1] + 2], dx = T[0] - S[0], dy = T[1] - S[1], L = Math.hypot(dx, dy) || 1, r = Math.min(L, 48);
  const H = [S[0] + (dx / L) * r, S[1] + (dy / L) * r], E = [S[0] + (dx / L) * r * 0.5 + s * 3, S[1] + (dy / L) * r * 0.5 + 3];
  const [ek, hk] = s < 0 ? ["le", "lh"] : ["re", "rh"];
  return { ...p, [ek]: [lerp(p[ek][0], E[0], k), lerp(p[ek][1], E[1], k)], [hk]: [lerp(p[hk][0], H[0], k), lerp(p[hk][1], H[1], k)] };
}
function legTo(p, s, T, k) {
  const P = p.pv, dx = T[0] - P[0], dy = T[1] - P[1], L = Math.hypot(dx, dy) || 1, r = Math.min(L, 72);
  const F = [P[0] + (dx / L) * r, P[1] + (dy / L) * r], K = [P[0] + (dx / L) * r * 0.5 + s * 8, P[1] + (dy / L) * r * 0.5 - 4];
  const [kk, fk] = s < 0 ? ["lk", "lf"] : ["rk", "rf"];
  return { ...p, [kk]: [lerp(p[kk][0], K[0], k), lerp(p[kk][1], K[1], k)], [fk]: [lerp(p[fk][0], F[0], k), lerp(p[fk][1], F[1], k)] };
}
const scaled = (svg, cx, s, dy = 0) => `<g transform="translate(${cx} ${162 + dy}) scale(${s}) translate(${-cx} -162)">${svg}</g>`;
const screen = (inner, x = 128, y = -30) => `<rect x="${x}" y="${y}" width="64" height="40" rx="7" fill="#0b0820" stroke="#ffffff66" stroke-width="2"/>${inner}`;
const burst = (x, y, k, col = "#fff") => k <= 0 || k >= 1 ? "" : `<circle cx="${x}" cy="${y}" r="${8 + 22 * k}" fill="none" stroke="${col}" stroke-width="${4 * (1 - k)}" opacity="${1 - k}"/>`;
const ring = (x, y, r, k, col) => { const a = 2 * Math.PI * Math.min(0.999, k), ex = x + r * Math.sin(a), ey = y - r * Math.cos(a);
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#ffffff33" stroke-width="5"/><path d="M ${x} ${y - r} A ${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"/>`; };

// Posturas del Espejo
const ARMS = { Y: { le: [-17, 36], lh: [-30, 16], re: [17, 36], rh: [30, 16] }, T: { le: [-24, 52], lh: [-47, 52], re: [24, 52], rh: [47, 52] },
  W: { le: [-24, 62], lh: [-30, 38], re: [24, 62], rh: [30, 38] } };
const MIRROR = {
  upper: [["Y", pose(ARMS.Y)], ["T", pose(ARMS.T)], ["W", pose(ARMS.W)]],
  lower: [["Sentadilla", SQUAT(0.8)], ["Zancada lateral", pose({ hd: [-12, 48], nk: [-12, 62], pv: [-10, 106], le: [-26, 80], re: [4, 80], lh: [-24, 100], rh: [6, 100], lk: [-34, 130], lf: [-42, 162], rk: [12, 136], rf: [34, 162] })]],
  mono: [["Rodilla arriba", pose({ ...ARMS.T, rk: [16, 102], rf: [12, 132] })], ["Pierna al lado", pose({ ...ARMS.Y, rk: [28, 122], rf: [48, 144] })]],
};
const MIRROR_SETS = { all: ["upper", "lower", "mono"], upper: ["upper"], lower: ["lower", "mono"], mono: ["mono"] };

Object.assign(HERO, {
  dianas(t, v) {
    const parts = v("dParts"), side = v("dSide"), height = v("dHeight"), far = v("dReach") === "far", seq = +v("dSeq") || 1;
    const size = (+v("dSize") || 0.42) * 36;
    const each = Math.max(0.9, Math.min(1.8, (+v("dTime") || 3) / 2));
    const C = each * seq, n = Math.floor(t / C), e = t % C, idx = Math.floor(e / each), k = (e % each) / each;
    // genera las dianas de esta ronda (siempre iguales para la misma ronda)
    const targets = [];
    for (let i = 0; i < seq; i++) {
      const h = (n * 7 + i * 3) % 6;
      let s = side === "izq" ? -1 : side === "der" ? 1 : (n + i) % 2 ? 1 : -1;
      const foot = parts === "foot" || (parts === "mix" && (n + i) % 3 === 1);
      let T;
      if (foot) T = [s * (far ? 74 : 48), 154];
      else {
        const hs = height === "all" ? ["high", "mid", "low"][(h + i) % 3] : height;
        T = hs === "high" ? [s * 38, 10] : hs === "low" ? [s * 52, 122] : [s * 58, 56];
        if (far) T[0] *= 1.55;
      }
      targets.push({ s, foot, T });
    }
    const cur = targets[idx], reach = k < 0.2 ? 0 : k < 0.5 ? ease((k - 0.2) / 0.3) : k < 0.62 ? 1 : 1 - ease((k - 0.62) / 0.3);
    const step = far ? cur.s * 30 * reach : 0, x = 160 + step;
    let p = STAND;
    if (!cur.foot && cur.T[1] > 100) p = SQUAT(0.55 * reach);
    const Trel = [cur.T[0] - step, cur.T[1]];
    p = cur.foot ? legTo(p, cur.s, Trel, reach) : armTo(p, cur.s, Trel, reach);
    let tg = "";
    targets.forEach((g, i) => {
      if (i < idx || (i === idx && k > 0.6)) return;
      const appear = i === idx ? Math.min(1, k / 0.15) : 1, col = g.foot ? "#f6ad55" : "#22d3ee", R = size * (0.6 + 0.4 * appear);
      tg += `<g opacity="${i === idx ? 1 : 0.6}"><circle cx="${160 + g.T[0]}" cy="${g.T[1]}" r="${R}" fill="${col}"/><circle cx="${160 + g.T[0]}" cy="${g.T[1]}" r="${R * 0.62}" fill="#fff"/><circle cx="${160 + g.T[0]}" cy="${g.T[1]}" r="${R * 0.3}" fill="${col}"/>` +
        (seq > 1 ? `<text x="${160 + g.T[0]}" y="${g.T[1] + 4}" class="hs" fill="#0b0820" style="fill:#0b0820;font-size:11px">${i + 1}</text>` : "") + `</g>`;
    });
    const pop = burst(160 + cur.T[0], cur.T[1], (k - 0.5) / 0.3, cur.foot ? "#f6ad55" : "#c6ff3d");
    return floor() + shadow(x) + tg + pop + figure(p, x);
  },

  equilibrio(t, v) {
    const dual = v("eDual"), posture = v("ePosture");
    if (dual === "mirror") return mirrorHero(t, v);
    const x = dual === "none" ? 118 : 160;
    let p = posture === "squat" ? SQUAT(0.6) : STAND, monoSide = 0;
    if (posture.startsWith("mono") || dual === "reach") monoSide = posture === "mono-izq" ? 1 : posture === "mono-der" ? -1 : posture === "mono-alt" ? (Math.floor(t / 4) % 2 ? -1 : 1) : 1;
    if (monoSide) p = MONO(p, monoSide);
    const sw = Math.sin(t * 1.7) * 3 + Math.sin(t * 3.1) * 1.5;
    let extra = "";
    if (dual === "arms") {
      const n = Math.floor(t / 1.8), k = (t % 1.8) / 1.8, s = n % 2 ? 1 : -1, up = k < 0.15 ? 0 : k < 0.35 ? ease((k - 0.15) / 0.2) : k < 0.75 ? 1 : 1 - ease((k - 0.75) / 0.2);
      p = armTo(p, s, [s * 26, 6], up);
      extra = screen(k > 0.1 && k < 0.8 ? `<rect x="132" y="-26" width="56" height="32" rx="4" fill="${s < 0 ? "#3182ce" : "#ecc94b"}"/>` : "");
    } else if (dual === "reach") {
      const n = Math.floor(t / 2.2), k = (t % 2.2) / 2.2, r = k < 0.15 ? 0 : k < 0.45 ? ease((k - 0.15) / 0.3) : k < 0.6 ? 1 : 1 - ease((k - 0.6) / 0.3);
      const free = -monoSide, kind = n % 3;
      let T;
      if (kind === 0) { T = [free * 70, 150]; p = SQUAT(0.35 * r, 0); p = legTo(p, free, T, r); }
      else if (kind === 1) { T = [free * 58, 116]; p = SQUAT(0.45 * r, 0); p = MONO(p, monoSide); p = armTo(p, free, T, r); }
      else { T = [-free * 40, 12]; p = armTo(p, -free, T, r); }
      if (kind === 0 && monoSide) { const st = monoSide > 0 ? "lf" : "rf"; p[st] = [monoSide > 0 ? -10 : 10, 162]; }
      extra = `<circle cx="${160 + T[0]}" cy="${T[1]}" r="9" fill="${kind === 0 ? "#f6ad55" : "#22d3ee"}" opacity="${0.4 + 0.6 * (1 - r)}"/>` + burst(160 + T[0], T[1], (k - 0.42) / 0.3, "#c6ff3d") +
        `<text x="160" y="-12" class="hs">nivel ${1 + (Math.floor(t / 6.6) % 6)}</text>`;
    }
    // inclinación suave del tronco
    const q = { ...p };
    for (const j of ["hd", "nk", "le", "re", "lh", "rh"]) q[j] = [p[j][0] + sw, p[j][1]];
    let zone = "";
    if (dual === "none") {
      const zr = { "0.35": 28, "0.22": 19, "0.12": 11 }[v("eZone")] ?? 19, dx = sw * 4.2, dy = Math.cos(t * 2.3) * 7, inside = Math.hypot(dx, dy) <= zr;
      zone = `<circle cx="252" cy="78" r="40" fill="#0b082055" stroke="#ffffff44" stroke-width="2"/><circle cx="252" cy="78" r="${zr}" fill="${inside ? "#38a16955" : "#e53e3e44"}" stroke="${inside ? "#c6ff3d" : "#feb2b2"}" stroke-width="2.5"/>
        <circle cx="${252 + dx}" cy="${78 + dy}" r="5.5" fill="#fff"/><text x="252" y="140" class="hs">${inside ? "en zona" : "¡fuera!"}</text>`;
    }
    return floor() + shadow(x) + extra + zone + figure(q, x);
  },

  saltos(t, v) {
    const posture = v("jPosture"), cont = v("jMode") === "cont";
    const mono = posture === "bi" ? 0 : posture === "mono-alt" ? (Math.floor(t / 3) % 2 ? -1 : 1) : posture === "mono-izq" ? 1 : -1;
    const base = (d) => { let p = SQUAT(d); if (mono) p = MONO(p, mono); return p; };
    const x = 160;
    let p, y = 0, info = "", sig = "", rings = "";
    if (cont) {
      const C = 0.7, k = (t % C) / C;
      if (k < 0.3) { const d = Math.sin((k / 0.3) * Math.PI) * 0.35; p = base(d); }
      else { const f = (k - 0.3) / 0.7; y = -4 * 26 * f * (1 - f); p = base(0); p = { ...p, lf: [p.lf[0], p.lf[1] - 6], rf: mono ? p.rf : [p.rf[0], p.rf[1] - 6] }; }
      if (k < 0.08) rings = burst(x, 164, k / 0.08 * 0.6, "#c6ff3d");
      info = `<text x="270" y="40" class="hb">TC</text><text x="270" y="68" class="hn" style="font-size:24px">${190 + Math.floor(t / C) % 5 * 7} ms</text>`;
    } else {
      const C = 3, k = (t % C) / C;
      if (k < 0.18) p = base(0);
      else if (k < 0.3) p = base(0.45 * ease((k - 0.18) / 0.12));
      else if (k < 0.5) { const f = (k - 0.3) / 0.2; y = -4 * 48 * f * (1 - f); p = base(f < 0.5 ? 0 : 0.1); p = { ...p, lf: [p.lf[0], p.lf[1] - 10], rf: mono ? p.rf : [p.rf[0], p.rf[1] - 10] }; }
      else if (k < 0.58) p = base(0.55 * Math.sin(((k - 0.5) / 0.08) * Math.PI / 2));
      else p = base(0.55 - 0.15 * ease((k - 0.58) / 0.4));
      if (k > 0.5 && k < 0.62) rings = burst(x, 164, (k - 0.5) / 0.12, "#c6ff3d");
      sig = screen(k > 0.16 && k < 0.32 ? `<text x="160" y="-3" class="hb" style="fill:#c6ff3d">¡YA!</text>` : "");
      if (k > 0.58) info = ring(270, 64, 22, (k - 0.58) / 0.4, "#c6ff3d") + `<text x="270" y="70" class="hs" style="font-size:13px">1 s</text><text x="270" y="108" class="hs">aguanta</text>`;
      if (k > 0.52 && k < 0.98) info += `<text x="270" y="124" class="hs" style="fill:#c6ff3d">suave ✓</text>`;
    }
    return floor() + `<ellipse cx="${x}" cy="166" rx="${30 + y / 3}" ry="5" fill="#000" opacity="${0.25 + y / 200}"/>` + rings + sig + info + figure(move(p, 0, y), x);
  },

  esquiva(t, v) {
    const types = v("xTypes"), C = Math.max(1.3, (+v("xSpeed") || 1.6) * 1.15);
    const n = Math.floor(t / C), k = (t % C) / C;
    const kind = types === "duck" ? "duck" : types === "side" ? "side" : n % 2 ? "duck" : "side";
    const from = n % 4 < 2 ? 1 : -1;
    let p = STAND, x = 160, obj = "";
    const ox = 160 + from * (190 - 380 * k);
    if (kind === "duck") {
      const dd = Math.max(0, 1 - Math.abs(k - 0.47) / 0.3); p = SQUAT(Math.min(1, ease(dd * 1.8)) * 1.05);
      obj = `<g transform="translate(${ox} 52)"><rect x="-34" y="-7" width="68" height="14" rx="7" fill="#f6e05e"/><rect x="-34" y="-7" width="68" height="14" rx="7" fill="none" stroke="#0b082066" stroke-width="2" stroke-dasharray="8 8"/></g>`;
    } else {
      const away = -from, dd = Math.max(0, 1 - Math.abs(k - 0.5) / 0.26), m = ease(Math.min(1, dd * 1.5));
      x = 160 + away * 62 * m; p = mix(STAND, WIDE, m);
      obj = `<g transform="translate(${ox} 96) rotate(${k * 720 * -from})"><circle r="17" fill="#f43f5e"/><path d="M -17 0 H 17 M 0 -17 V 17" stroke="#fff" stroke-width="3"/></g>`;
    }
    const speed = Array.from({ length: 3 }, (_, i) => `<line x1="${ox + from * (26 + i * 10)}" y1="${(kind === "duck" ? 46 : 88) + i * 6}" x2="${ox + from * (46 + i * 14)}" y2="${(kind === "duck" ? 46 : 88) + i * 6}" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".5"/>`).join("");
    return floor() + shadow(x) + figure(p, x) + speed + obj;
  },

  conos(t, v) {
    const four = v("cCones") !== "2", screenOnly = v("cMode") === "screen";
    const CONES = [["#2b6cb0", [60, 104]], ["#ecc94b", [260, 104]], ["#2f855a", [160, 166]], ["#c53030", [160, 58]]];
    const list = four ? CONES : CONES.slice(0, 2);
    const C = 2.2, n = Math.floor(t / C), k = (t % C) / C, cur = list[(n * 3 + (n >> 1)) % list.length];
    const go = k < 0.2 ? 0 : k < 0.5 ? ease((k - 0.2) / 0.3) : k < 0.62 ? 1 : k < 0.9 ? 1 - ease((k - 0.62) / 0.28) : 0;
    const home = [160, 108], tgt = [lerp(home[0], cur[1][0], 0.78), lerp(home[1], cur[1][1], 0.78)];
    const ax = lerp(home[0], tgt[0], go), ay = lerp(home[1], tgt[1], go);
    // pista vista desde arriba
    let s = `<ellipse cx="160" cy="110" rx="140" ry="62" fill="#0b082033" stroke="#ffffff33" stroke-width="2" stroke-dasharray="3 7"/>`;
    s += `<line x1="${home[0]}" y1="${home[1]}" x2="${ax}" y2="${ay}" stroke="#ffffff66" stroke-width="5" stroke-linecap="round"/>`;
    for (const [col, [cx, cy]] of list) {
      const lit = col === cur[0] && k > 0.12 && k < 0.7;
      s += (lit ? `<circle cx="${cx}" cy="${cy}" r="${18 + 4 * Math.sin(t * 12)}" fill="${col}" opacity=".35"/>` : "") +
        `<path d="M ${cx} ${cy - 14} L ${cx + 10} ${cy + 8} L ${cx - 10} ${cy + 8} Z" fill="${col}" stroke="#fff" stroke-width="${lit ? 2.5 : 0}"/><rect x="${cx - 13}" y="${cy + 7}" width="26" height="4" rx="2" fill="${col}"/>`;
    }
    // atleta visto desde arriba: hombros + cabeza
    const ang = go > 0.02 ? Math.atan2(tgt[1] - home[1], tgt[0] - home[0]) * 180 / Math.PI + 90 : 0;
    s += `<g transform="translate(${ax} ${ay}) rotate(${ang})"><ellipse rx="17" ry="8" fill="#fff"/><circle r="7.5" fill="#ff3d8b" stroke="#fff" stroke-width="2.5"/></g>`;
    const lit = k > 0.12 && k < 0.7;
    s += `<rect x="128" y="-26" width="64" height="34" rx="6" fill="#0b0820" stroke="#ffffff66" stroke-width="2"/>` + (lit ? `<rect x="131" y="-23" width="58" height="28" rx="4" fill="${cur[0]}"/>` : "");
    s += `<text x="290" y="-6" class="hs">${screenOnly ? "📺 solo pantalla" : "📷 mide reacción"}</text>`.replace('x="290"', 'x="262"');
    if (!screenOnly && go > 0.9) s += `<text x="${ax}" y="${ay - 18}" class="hs" style="fill:#c6ff3d">${480 + (n * 37) % 120} ms</text>`;
    return s;
  },

  ybalance(t, v) {
    const legs = v("ybLegs"), C = 1.6, n = Math.floor(t / C), k = (t % C) / C;
    const dirs = ["ant", "pm", "pl"], dir = dirs[n % 3];
    const leg = legs === "both" ? (Math.floor(n / 3) % 2 ? "izq" : "der") : legs;
    const O = [110, 104], tip = { ant: [110, 18], bl: [42, 166], br: [178, 166] };
    const tape = dir === "ant" ? "ant" : (dir === "pm") === (leg === "der") ? "bl" : "br";
    const val = { ant: 66, pm: 104, pl: 98 }[dir] + (leg === "izq" ? -4 : 0);
    const r = k < 0.1 ? 0 : k < 0.5 ? ease((k - 0.1) / 0.4) : k < 0.62 ? 1 : 1 - ease((k - 0.62) / 0.3);
    const [tx, ty] = tip[tape], f = (val / 120) * 0.95;
    const px = lerp(O[0], lerp(O[0], tx, f), r), py = lerp(O[1], lerp(O[1], ty, f), r);
    let s = "";
    for (const [kk, [x, y]] of Object.entries(tip)) {
      s += `<line x1="${O[0]}" y1="${O[1]}" x2="${x}" y2="${y}" stroke="${kk === tape ? "#c6ff3d" : "#ffffff55"}" stroke-width="8" stroke-linecap="round"/>`;
      for (let i = 1; i < 6; i++) { const mx = lerp(O[0], x, i / 6), my = lerp(O[1], y, i / 6); s += `<circle cx="${mx}" cy="${my}" r="1.6" fill="#0b0820"/>`; }
    }
    s += `<ellipse cx="${O[0]}" cy="${O[1] + 6}" rx="8" ry="13" fill="#ff3d8b" stroke="#fff" stroke-width="2"/>`;
    s += `<line x1="${O[0]}" y1="${O[1]}" x2="${px}" y2="${py}" stroke="#ffffff88" stroke-width="2" stroke-dasharray="3 4"/>`;
    s += `<ellipse cx="${px}" cy="${py}" rx="7" ry="11" fill="#fff" transform="rotate(${tape === "ant" ? 0 : tape === "bl" ? 40 : -40} ${px} ${py})"/>`;
    if (k > 0.45 && k < 0.7) s += burst(px, py, (k - 0.45) / 0.25, "#c6ff3d");
    // resultados que se van llenando
    const done = n % 3;
    const bars = dirs.map((d, i) => {
      const vv = { ant: 66, pm: 104, pl: 98 }[d] + (leg === "izq" ? -4 : 0), filled = i < done || (i === done && k > 0.5);
      const w = filled ? (vv / 120) * 80 : i === done ? (vv / 120) * 80 * r : 0;
      return `<text x="214" y="${66 + i * 30}" class="hs" style="text-anchor:start">${["ANT", "PM", "PL"][i]}</text><rect x="214" y="${71 + i * 30}" width="80" height="9" rx="4.5" fill="#ffffff22"/>
        <rect x="214" y="${71 + i * 30}" width="${w.toFixed(1)}" height="9" rx="4.5" fill="${i === done ? "#c6ff3d" : "#22d3ee"}"/>${filled ? `<text x="298" y="${66 + i * 30}" class="hs" style="text-anchor:end">${vv} %</text>` : ""}`;
    }).join("");
    s += `<text x="254" y="40" class="hb" style="font-size:13px">APOYO ${leg === "izq" ? "IZQ." : "DER."}</text>` + bars;
    return s;
  },
});

function mirrorHero(t, v) {
  const groups = MIRROR_SETS[v("eMirror")] || MIRROR_SETS.all, list = groups.flatMap((g) => MIRROR[g]);
  const hold = Math.min(6, Math.max(2, +v("eHold") || 5)), C = 1.2 + hold * 0.45;
  const n = Math.floor(t / C), e = t % C, [name, tgt] = list[n % list.length], prev = list[(n + list.length - 1) % list.length][1];
  const m = e < 0.3 ? 0 : e < 1.1 ? ease((e - 0.3) / 0.8) : 1, ok = e >= 1.1, hk = ok ? (e - 1.1) / (C - 1.1) : 0;
  const p = mix(prev, tgt, m), x = 130;
  const ghost = `<g opacity="${ok ? 0.55 : 0.4}" style="filter:none">${figure(tgt, x, ok ? "#c6ff3d" : "#22d3ee")}</g>`;
  const pct = Math.round(40 + 60 * m * (ok ? 1 : 0.85));
  const side = `<text x="252" y="38" class="hb" style="font-size:15px">${name.toUpperCase()}</text>` + ring(252, 86, 26, ok ? hk : 0, "#c6ff3d") +
    `<text x="252" y="${ok ? 92 : 91}" class="hn" style="font-size:${ok ? 20 : 15}px">${ok ? Math.max(1, Math.ceil(hold * (1 - hk))) : pct + "%"}</text>` +
    `<text x="252" y="134" class="hs" style="${ok ? "fill:#c6ff3d" : ""}">${ok ? "¡sostén!" : `imítala · ≥ ${v("eMatch")} %`}</text>`;
  return floor() + shadow(x) + ghost.replace('class="fig"', 'class="fig ghost"') + figure(p, x, ok ? "#c6ff3d" : "#fff") + side;
}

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
