// ReadAPP: Historial visual.
// Cabecera con resumen, filtros en chips (jugador y juego), gráfico de evolución, comparación izquierda/derecha
// y tarjetas por sesión con el color de cada juego.
import { LOOK } from "./cfgui.js?v=2026-12-11h";

const LOOK_H = { ...LOOK, eval: { g: ["#c6ff3d", "#14b8a6"], ic: "🦘", dark: true } };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const avg = (a) => { const b = a.filter((x) => x != null); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : null; };

// Métrica principal (para la evolución) y valores izquierda/derecha de cada juego
const METRIC = {
  lateral:    { label: "Tiempo de reacción", unit: "ms", low: true, get: (m) => m.rt, L: (m) => m.mtL, R: (m) => m.mtR, lr: "Tiempo de llegada", lrUnit: "ms", lrLow: true },
  dianas:     { label: "Dianas tocadas", unit: "%", get: (m) => m.hitPct, L: (m) => m.hitPctL, R: (m) => m.hitPctR, lr: "Dianas tocadas", lrUnit: "%" },
  equilibrio: { label: "Rendimiento", unit: "%", get: (m) => (m.mN != null ? m.mSim : m.rN != null ? m.rPct : m.inZonePct),
    L: (m) => (m.mN != null ? m.mSimL : m.rN != null ? m.rPctL : m.zoneL), R: (m) => (m.mN != null ? m.mSimR : m.rN != null ? m.rPctR : m.zoneR), lr: "Por lado", lrUnit: "%" },
  saltos:     { label: "Altura media", unit: "cm", dec: 1, get: (m) => m.h, L: (m) => m.hL, R: (m) => m.hR, lr: "Altura por pierna", lrUnit: "cm", dec2: 1 },
  esquiva:    { label: "Objetos esquivados", unit: "%", get: (m) => m.dodgePct, L: (m) => m.rtL, R: (m) => m.rtR, lr: "Reacción hacia cada lado", lrUnit: "ms", lrLow: true },
  conos:      { label: "Tiempo de reacción", unit: "ms", low: true, get: (m) => m.rt, L: (m) => m.rtL, R: (m) => m.rtR, lr: "Reacción por lado", lrUnit: "ms", lrLow: true },
  tempo:      { label: "Repeticiones perfectas", unit: "%", get: (m) => m.goodPct, L: (m) => m.depthL, R: (m) => m.depthR, lr: "Profundidad por pierna", lrUnit: "%" },
  ybalance:   { label: "Compuesto", unit: "%", get: (m) => avg([m.comp_izq, m.comp_der]), L: (m) => m.comp_izq, R: (m) => m.comp_der, lr: "Compuesto por pierna", lrUnit: "%" },
  eval:       { label: "Altura de salto", unit: "cm", dec: 1, get: (m) => m.h },
};
const fmt = (v, dec = 0) => (v == null || !isFinite(v) ? "–" : dec ? v.toFixed(dec).replace(".", ",") : String(Math.round(v)));

// Semáforo de la asimetría (cada juego la da a su manera: % de diferencia, LSI, puntos o cm)
function asymLevel(a) {
  if (!a || a.v == null) return null;
  let dev;
  if (/LSI|Simetría|\/ sana|lesionada/.test(a.label) && /%/.test(a.txt)) dev = Math.abs(100 - a.v);
  else if (/cm/.test(a.txt)) dev = Math.abs(a.v) * 2.5; // Y-Balance: 4 cm ≈ límite
  else dev = Math.abs(a.v);
  return dev < 10 ? "ok" : dev < 15 ? "mid" : "bad";
}

function dayLabel(d) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((t - x) / 864e5);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  return new Date(d).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
}
const initials = (n) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");
const hue = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

// ---------- Gráfico de evolución ----------
function chart(series, met) {
  const W = 320, H = 150, P = { l: 34, r: 12, t: 14, b: 24 };
  const pts = series.flatMap((s) => s.pts);
  if (pts.length < 2) return "";
  const xs = pts.map((p) => p.t), ys = pts.map((p) => p.v);
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 === x0) { x0 -= 864e5; x1 += 864e5; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.15 || Math.max(1, Math.abs(y1) * 0.1); y0 -= pad; y1 += pad;
  const X = (t) => P.l + ((t - x0) / (x1 - x0)) * (W - P.l - P.r), Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  let g = "";
  for (let i = 0; i <= 3; i++) { const v = y0 + ((y1 - y0) * i) / 3, y = Y(v); g += `<line x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}" class="gl"/><text x="${P.l - 6}" y="${y + 4}" class="gy">${fmt(v, met.dec)}</text>`; }
  const d0 = new Date(x0 + (x1 - x0) * 0.02), d1 = new Date(x1);
  g += `<text x="${P.l}" y="${H - 6}" class="gx" text-anchor="start">${d0.toLocaleDateString("es", { day: "numeric", month: "short" })}</text><text x="${W - P.r}" y="${H - 6}" class="gx" text-anchor="end">${d1.toLocaleDateString("es", { day: "numeric", month: "short" })}</text>`;
  const lines = series.map((s, i) => {
    const sp = s.pts.slice().sort((a, b) => a.t - b.t);
    if (!sp.length) return "";
    const path = sp.map((p, j) => `${j ? "L" : "M"} ${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
    const area = sp.length > 1 && series.length === 1 ? `<path d="${path} L ${X(sp.at(-1).t).toFixed(1)} ${H - P.b} L ${X(sp[0].t).toFixed(1)} ${H - P.b} Z" fill="url(#hg)" class="ga"/>` : "";
    return `${area}<path d="${path}" class="gp" pathLength="1" stroke="${s.col}" style="animation-delay:${i * 0.12}s"/>` +
      sp.map((p, j) => `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${j === sp.length - 1 ? 5 : 3.5}" fill="${j === sp.length - 1 ? "#fff" : s.col}" stroke="${s.col}" stroke-width="2" class="gd" style="animation-delay:${0.5 + j * 0.05}s"/>`).join("");
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="hchart"><defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--g1)" stop-opacity=".45"/><stop offset="1" stop-color="var(--g1)" stop-opacity="0"/></linearGradient></defs>${g}${lines}</svg>`;
}

export function initHistory({ GAMES, loadSessions, saveSessions, openSession }) {
  const root = document.getElementById("history"), hero = document.getElementById("hist-hero");
  const pBox = document.getElementById("hist-players"), gBox = document.getElementById("hist-games");
  let player = "", game = "";

  function render() {
    const all = loadSessions().filter((s) => GAMES[s.game]);
    const names = [...new Set(all.map((s) => s.player))].sort((a, b) => a.localeCompare(b, "es"));
    if (player && !names.includes(player)) player = "";
    const byPlayer = all.filter((s) => !player || s.player === player);
    const gamesHere = [...new Set(byPlayer.map((s) => s.game))];
    if (game && !gamesHere.includes(game)) game = "";
    const rows = byPlayer.filter((s) => !game || s.game === game).sort((a, b) => b.id - a.id);
    const L = LOOK_H[game] || { g: ["#7c3aed", "#22d3ee"] };
    const scr = document.getElementById("s-history");
    scr.style.setProperty("--g1", L.g[0]); scr.style.setProperty("--g2", L.g[1]);

    // Cabecera
    const last = rows[0];
    const week = rows.filter((s) => Date.now() - new Date(s.date) < 7 * 864e5).length;
    hero.innerHTML = `
      <div class="hero-top"><button type="button" class="back hero-back" data-go="s-home">‹ Inicio</button><span class="hero-badge">${game ? (LOOK_H[game].ic + " " + GAMES[game].name).toUpperCase() : "TODOS"}</span></div>
      <div class="hh-title"><h2>${player ? esc(player) : "Historial"}</h2><p>${player ? "Evolución y sesiones del jugador" : "Todas las sesiones guardadas"}</p></div>
      <div class="hh-stats">
        <div><b>${rows.length}</b><span>sesiones</span></div>
        <div><b>${week}</b><span>últimos 7 días</span></div>
        <div><b>${player ? (gamesHere.length) : names.length}</b><span>${player ? "juegos" : "jugadores"}</span></div>
        <div><b>${last ? new Date(last.date).toLocaleDateString("es", { day: "numeric", month: "short" }) : "–"}</b><span>última</span></div>
      </div>`;

    // Filtros
    pBox.innerHTML = `<button type="button" class="hp ${!player ? "on" : ""}" data-p=""><i>👥</i><span>Todos</span></button>` +
      names.map((n) => `<button type="button" class="hp ${n === player ? "on" : ""}" data-p="${esc(n)}"><i style="--h:${hue(n)}">${esc(initials(n))}</i><span>${esc(n)}</span></button>`).join("");
    gBox.innerHTML = `<button type="button" class="hg ${!game ? "on" : ""}" data-g="">Todos</button>` +
      Object.keys(LOOK_H).filter((k) => gamesHere.includes(k)).map((k) => `<button type="button" class="hg ${k === game ? "on" : ""}" data-g="${k}" style="--a:${LOOK_H[k].g[0]};--b:${LOOK_H[k].g[1]}">${LOOK_H[k].ic} ${GAMES[k].name}</button>`).join("");

    if (!rows.length) {
      root.innerHTML = `<div class="h-empty"><span>📭</span><b>Aún no hay sesiones</b><p>Cuando termines un juego o un test, aparecerá aquí con su resultado.</p></div>`;
      return;
    }

    let html = "";
    // Evolución (con un juego elegido)
    const met = METRIC[game];
    if (met) {
      const plist = player ? [player] : [...new Set(rows.map((s) => s.player))].slice(0, 5);
      const cols = ["#c6ff3d", "#22d3ee", "#ff3d8b", "#f6e05e", "#a78bfa"];
      const series = plist.map((p, i) => ({ name: p, col: player ? "#c6ff3d" : cols[i], pts: rows.filter((s) => s.player === p).map((s) => ({ t: +new Date(s.date), v: met.get(s.summary) })).filter((x) => x.v != null && isFinite(x.v)) }));
      const svg = chart(series, met);
      const mine = series.length === 1 ? series[0].pts.slice().sort((a, b) => a.t - b.t) : [];
      let kpis = "";
      if (mine.length) {
        const best = met.low ? Math.min(...mine.map((p) => p.v)) : Math.max(...mine.map((p) => p.v));
        const lastV = mine.at(-1).v, first = mine[0].v, ch = mine.length > 1 ? lastV - first : null;
        const good = ch == null ? null : met.low ? ch < 0 : ch > 0;
        kpis = `<div class="h-kpis"><div><span>Última</span><b>${fmt(lastV, met.dec)} <small>${met.unit}</small></b></div><div><span>Mejor</span><b>${fmt(best, met.dec)} <small>${met.unit}</small></b></div>
          <div><span>Cambio</span><b class="${good == null ? "" : good ? "up" : "down"}">${ch == null ? "–" : `${ch > 0 ? "▲" : ch < 0 ? "▼" : "="} ${fmt(Math.abs(ch), met.dec)}`} <small>${ch == null ? "" : met.unit}</small></b></div></div>`;
      }
      html += `<section class="h-card h-evo"><h3><span class="si">📈</span>Evolución · ${met.label}</h3>${kpis}
        ${svg || `<p class="h-note">Con dos sesiones o más verás aquí la curva de evolución.</p>`}
        ${series.length > 1 ? `<div class="h-legend">${series.map((s) => `<span><i style="background:${s.col}"></i>${esc(s.name)}</span>`).join("")}</div>` : ""}
        <p class="h-note">${met.low ? "Más bajo es mejor." : "Más alto es mejor."}</p></section>`;

      // Izquierda vs derecha (última sesión con datos de los dos lados)
      if (met.L) {
        const s = rows.find((x) => met.L(x.summary) != null && met.R(x.summary) != null);
        if (s) {
          const l = met.L(s.summary), r = met.R(s.summary), mx = Math.max(l, r) || 1, a = GAMES[s.game].asym(s.summary, s.injured), lv = asymLevel(a);
          const better = met.lrLow ? (l < r ? "L" : "R") : l > r ? "L" : "R";
          const inj = s.injured;
          html += `<section class="h-card h-lr"><h3><span class="si">⚖️</span>Izquierda vs derecha</h3>
            <p class="h-note" style="margin-top:-6px">${met.lr} · ${esc(s.player)} · ${new Date(s.date).toLocaleDateString("es", { day: "numeric", month: "short" })}</p>
            <div class="lr">
              <div class="lr-side ${better === "L" ? "best" : ""}"><span>Izquierda${inj === "izq" ? " 🩹" : ""}</span><b>${fmt(l, met.dec2)} <small>${met.lrUnit}</small></b><div class="lr-bar"><i style="--w:${(100 * l) / mx}%"></i></div></div>
              <div class="lr-mid ${lv || ""}">${a ? `<b>${a.txt}</b><span>${a.label}</span>` : "<b>–</b>"}</div>
              <div class="lr-side r ${better === "R" ? "best" : ""}"><span>Derecha${inj === "der" ? " 🩹" : ""}</span><b>${fmt(r, met.dec2)} <small>${met.lrUnit}</small></b><div class="lr-bar"><i style="--w:${(100 * r) / mx}%"></i></div></div>
            </div>
            <p class="h-note">🟢 menos de 10 % de diferencia · 🟡 10–15 % · 🔴 más de 15 %</p></section>`;
        }
      }
    } else {
      // Sin juego elegido: resumen por juego
      const groups = Object.keys(LOOK_H).filter((k) => gamesHere.includes(k)).map((k) => {
        const ss = rows.filter((s) => s.game === k), m = METRIC[k], lastS = ss[0];
        return `<button type="button" class="h-tile" data-g="${k}" style="--a:${LOOK_H[k].g[0]};--b:${LOOK_H[k].g[1]}${LOOK_H[k].dark ? ";color:#0b0820" : ""}">
          <i>${LOOK_H[k].ic}</i><b>${GAMES[k].name}</b><span>${ss.length} ${ss.length === 1 ? "sesión" : "sesiones"}</span>
          <em>${m && lastS && m.get(lastS.summary) != null ? `${fmt(m.get(lastS.summary), m.dec)} ${m.unit}` : ""}</em></button>`;
      }).join("");
      html += `<section class="h-tiles">${groups}</section><p class="h-note" style="text-align:center;margin:-4px 0 14px">Toca un juego para ver su evolución.</p>`;
    }

    // Lista de sesiones por día
    let lastDay = "";
    html += `<section class="h-list">`;
    rows.forEach((s, i) => {
      const d = GAMES[s.game], Lk = LOOK_H[s.game], m = s.summary, a = d.asym(m, s.injured), lv = asymLevel(a);
      const day = dayLabel(s.date);
      if (day !== lastDay) { html += `<h4>${day}</h4>`; lastDay = day; }
      html += `<article class="h-item" style="--a:${Lk.g[0]};--b:${Lk.g[1]};animation-delay:${Math.min(i, 12) * 0.035}s">
        <button type="button" class="h-open" ${d.results ? `data-open="${s.id}"` : "disabled"}>
          <i class="h-ic">${Lk.ic}</i>
          <span class="h-tx"><small>${esc(s.player)} · ${new Date(s.date).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}${s.injured ? ` · 🩹 ${s.injured}.` : ""}</small><b>${d.name}</b><span>${d.histMain(m)}</span><em>${d.histDetail(m)}</em></span>
          ${a ? `<span class="h-asym ${lv || ""}" title="${esc(a.label)}">${a.txt}</span>` : ""}
          ${d.results ? `<span class="h-go">›</span>` : ""}
        </button>
        <button type="button" class="h-del" data-del="${s.id}" title="Borrar">🗑</button>
      </article>`;
    });
    html += `</section>`;
    root.innerHTML = html;
  }

  pBox.addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (!b) return; player = b.dataset.p; render(); });
  gBox.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (!b) return; game = b.dataset.g; render(); });
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-g]");
    if (t) { game = t.dataset.g; render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const op = e.target.closest("[data-open]")?.dataset.open;
    if (op) { const s = loadSessions().find((x) => String(x.id) === op); if (s) openSession(s); return; }
    const id = e.target.closest("[data-del]")?.dataset.del;
    if (id && confirm("¿Borrar esta sesión?")) { saveSessions(loadSessions().filter((s) => String(s.id) !== id)); render(); }
  });
  return { render };
}
