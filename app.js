// ReadAPP: juegos de readaptación con detección de pose por cámara.
// Juegos: Reacción lateral, Dianas, Equilibrio (con Espejo de posturas), Aterrizaje suave, Esquiva, Conos, Sentadilla con tempo.
// Tests: Evaluación de salto (vídeo) y Y-Balance (cámara en directo).
import { PoseLandmarker, FilesetResolver, DrawingUtils }
  from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { initCfgUI } from "./cfgui.js?v=2026-12-13a";
import { initHistory } from "./histui.js?v=2026-12-13a";

const $ = (id) => document.getElementById(id);
const STORE = "readapta.sessions.v1";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const now = () => performance.now();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const ms = (v) => (v == null ? "–" : `${Math.round(v)} ms`);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
const pctTxt = (v) => (v == null ? "–" : `${Math.round(v)} %`);
const sideName = (s) => (s > 0 ? "der" : "izq");
// Suavizado por tiempo (no por fotograma): da el mismo resultado a 10, 30 o 60 fps. tau en ms.
const ema = (prev, x, dt, tau) => (prev == null ? x : prev + (x - prev) * (1 - Math.exp(-Math.max(0, dt) / tau)));
// Instante en que una señal cruzó un umbral, interpolado entre el fotograma anterior (t0, v0) y el actual (t1, v1):
// así los tiempos no dependen de cuántos fotogramas por segundo procese el móvil.
const crossT = (t0, v0, t1, v1, thr) => (t0 == null || v0 == null || v1 === v0 ? t1 : t0 + (t1 - t0) * Math.min(1, Math.max(0, (thr - v0) / (v1 - v0))));

// Landmarks MediaPipe Pose (izquierda/derecha = del atleta)
const L = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28, lFoot: 31, rFoot: 32 };
const vis = (p) => p && (p.visibility ?? 1) > 0.5 && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99;

// ---------- Navegación ----------
function show(id) {
  document.querySelectorAll(".screen").forEach((s) => (s.hidden = s.id !== id));
  if (id === "s-config" || id === "s-eval") fillPlayers();
  if (id === "s-history") renderHistory();
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-game]:not(fieldset)");
  if (g) return openConfig(g.dataset.game);
  const b = e.target.closest("[data-go]");
  if (b) show(b.dataset.go);
});

// ---------- Almacenamiento ----------
const loadSessions = () => {
  try {
    return (JSON.parse(localStorage.getItem(STORE)) || []).map((s) => (s.game === "reaccion-lateral" ? { ...s, game: "lateral" } : s));
  } catch { return []; }
};
const saveSessions = (arr) => localStorage.setItem(STORE, JSON.stringify(arr));
function fillPlayers() {
  const names = [...new Set(loadSessions().map((s) => s.player))].sort();
  $("players").innerHTML = names.map((n) => `<option value="${esc(n)}">`).join("");
}

// ---------- Sonido ----------
let audio = null;
function beep(freq = 880, dur = 120, vol = 0.25) {
  if (!audio || !game?.cfg.sound) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; o.type = "square"; g.gain.value = vol;
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur / 1000);
}

// ---------- Modelo y cámara ----------
let landmarker = null, stream = null, wakeLock = null;
async function loadModel() {
  if (landmarker) return landmarker;
  const fileset = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  const opts = (delegate) => ({
    baseOptions: {
      modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
      delegate,
    },
    runningMode: "VIDEO", numPoses: 1,
  });
  try { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("CPU")); }
  return landmarker;
}
const video = $("video"), canvas = $("canvas"), ctx = canvas.getContext("2d");
let mirrored = false;
async function openCamera(facing) {
  stopCamera();
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
  video.srcObject = stream; await video.play();
  watchFrames();
  camShape = video.videoWidth > video.videoHeight ? "h" : "v";
  mirrored = facing === "user";
  video.classList.toggle("mirror", mirrored); canvas.classList.toggle("mirror", mirrored);
  fit();
}
function stopCamera() { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; cam.gen++; }
// Solo se analiza cada fotograma NUEVO de la cámara (30 fps), no cada refresco de pantalla (60 Hz en iPhone, 120 Hz en
// iPad Pro): antes se analizaba el mismo fotograma 2–4 veces, gastando batería y calentando el móvil.
const cam = { n: 0, done: -1, gen: 0, rvfc: "requestVideoFrameCallback" in HTMLVideoElement.prototype };
function watchFrames() {
  if (!cam.rvfc) return;
  const gen = ++cam.gen;
  const cb = () => { if (gen !== cam.gen) return; cam.n++; video.requestVideoFrameCallback(cb); };
  video.requestVideoFrameCallback(cb);
}
// Si el móvil se gira en mitad del juego, la imagen cambia de forma y la calibración deja de valer.
let camShape = "";
video.addEventListener("resize", () => {
  fit();
  const sh = video.videoWidth > video.videoHeight ? "h" : "v";
  if (camShape && sh !== camShape && game && !["done", "loading", "calib"].includes(game.phase)) interrupted("Has girado el móvil: volvemos a calibrar", true);
  camShape = sh;
});
function fit() {
  if (!video.videoWidth) return;
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const scale = Math.min(innerWidth / video.videoWidth, innerHeight / video.videoHeight);
  for (const el of [video, canvas]) { el.style.width = video.videoWidth * scale + "px"; el.style.height = video.videoHeight * scale + "px"; }
}
addEventListener("resize", fit);
// coordenadas en píxeles del vídeo (para distancias reales sin deformar)
const P = (p) => ({ x: p.x * canvas.width, y: p.y * canvas.height });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function text(x, y, txt, size = 40, color = "#fff") {
  ctx.save(); ctx.translate(x, y); if (mirrored) ctx.scale(-1, 1);
  ctx.font = `800 ${size}px -apple-system, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = 6; ctx.strokeStyle = "#000a"; ctx.strokeText(txt, 0, 0); ctx.fillStyle = color; ctx.fillText(txt, 0, 0);
  ctx.restore();
}

// ---------- UI del juego ----------
const stim = $("stim"), overlay = $("overlay");
const hud = { status: $("hud-status"), set: $("hud-set"), time: $("hud-time"), score: $("hud-score") };
function setStatus(t, cls = "") { hud.status.textContent = t; hud.status.className = "pill " + cls; }
function say(big, small = "") {
  const html = big ? `<div>${big}</div>${small ? `<small>${small}</small>` : ""}` : "";
  if (overlay.innerHTML !== html) overlay.innerHTML = html;
}
function hideStim() { stim.className = ""; stim.style.background = "transparent"; stim.textContent = ""; }
function flash(color, band = false) { stim.className = "show full" + (band ? " band" : ""); stim.style.background = color; stim.textContent = ""; }

// ======================================================================
// JUEGO 1: REACCIÓN LATERAL
// ======================================================================
const lateral = {
  name: "Reacción lateral",
  durationLabel: "Duración serie (s)",
  presets: {
    inicial:    { duration: 30, sets: 3, rest: 60, waitMin: 2.0, waitMax: 3.5, maxResp: 3.0, distance: "1.0", stimulus: "arrow", falsePct: "0" },
    intermedia: { duration: 30, sets: 4, rest: 45, waitMin: 1.2, waitMax: 2.5, maxResp: 2.0, distance: "1.8", stimulus: "arrow", falsePct: "0" },
    avanzada:   { duration: 30, sets: 5, rest: 40, waitMin: 0.8, waitMax: 1.8, maxResp: 1.5, distance: "2.6", stimulus: "color", falsePct: "15" },
    vuelta:     { duration: 40, sets: 5, rest: 40, waitMin: 0.6, waitMax: 1.5, maxResp: 1.3, distance: "2.6", stimulus: "inverse", falsePct: "25" },
  },
  presetNames: { inicial: "Inicial: lento, distancia corta", intermedia: "Intermedia: ritmo medio", avanzada: "Avanzada: rápido, distancia larga", vuelta: "Vuelta al juego: decisión y falsos" },
  readCfg: (f) => ({
    waitMin: +f.get("waitMin"), waitMax: Math.max(+f.get("waitMin"), +f.get("waitMax")), maxResp: +f.get("maxResp"),
    distance: +f.get("distance"), sides: f.get("sides"), stimulus: f.get("stimulus"), falsePct: +f.get("falsePct"),
  }),
  calibHint: "De pie, quieto y de frente a la cámara",
  afterCalib(g) {
    const reach = g.cfg.distance * g.center.shW;
    g.calibWarn = g.center.x - reach < 0.03 || g.center.x + reach > 0.97
      ? "Aviso: la línea de llegada queda cerca del borde. Aleja la cámara o usa una distancia más corta." : "";
  },
  startSet(g) { Object.assign(g, { phase: "toCenter", centerSince: null }); },
  update(g, t, pose) {
    const c = g.cfg;
    let d = g.d || 0;
    const prev = { t: g.dT, d: g.d };
    if (pose) {
      const raw = -(g.hipX - g.center.x) / g.center.shW; // positivo = derecha del atleta
      d = g.d = ema(g.d, raw, g.dt, 35); g.dT = t;
    } else prev.t = null;
    const lost = t - g.lastPoseT > 1000;
    switch (g.phase) {
      case "toCenter":
        if (t >= g.setEnd) return endSet();
        if (lost) { say("No te veo", "Vuelve al centro"); g.centerSince = null; break; }
        if (Math.abs(d) < 0.5) {
          g.centerSince ??= t; say("");
          if (t - g.centerSince > 300) {
            const isFalse = Math.random() * 100 < c.falsePct;
            const target = c.sides === "izq" ? -1 : c.sides === "der" ? 1 : (Math.random() < 0.5 ? -1 : 1);
            Object.assign(g, { phase: "waiting", stimAt: t + rand(c.waitMin, c.waitMax) * 1000, trial: { set: g.set, type: isFalse ? "false" : "real", target } });
          }
        } else { g.centerSince = null; say("Vuelve al centro"); }
        break;
      case "waiting":
        if (t >= g.setEnd) return endSet();
        if (Math.abs(d) > 0.8) {
          g.trials.push({ set: g.set, type: "anticip", outcome: "anticip" });
          say("¡Espera la señal!"); beep(220, 200);
          Object.assign(g, { phase: "toCenter", centerSince: null }); break;
        }
        if (t >= g.stimAt) {
          const kind = g.trial.type === "false" ? "false" : c.stimulus;
          lateral.showStim(kind, g.trial.target);
          beep(kind === "false" ? 300 : 980, 110);
          Object.assign(g, { phase: "stim", t0: t, d0: d, moveT: null, moveDir: 0 });
        }
        break;
      case "stim": {
        const el = t - g.t0, tr = g.trial;
        if (g.moveT === null && Math.abs(d - g.d0) > 0.3) {
          g.moveT = Math.max(0, crossT(prev.t, Math.abs(prev.d - g.d0), t, Math.abs(d - g.d0), 0.3) - g.t0); g.moveDir = Math.sign(d - g.d0);
        }
        if (tr.type === "false") {
          if (Math.abs(d) >= c.distance * 0.6) lateral.finish(g, "error", { rt: g.moveT });
          else if (el >= c.maxResp * 1000) lateral.finish(g, "inhibit");
        } else {
          if (d * tr.target >= c.distance) {
            const mt = Math.max(0, crossT(prev.t, prev.d * tr.target, t, d * tr.target, c.distance) - g.t0);
            lateral.finish(g, "hit", { rt: Math.min(g.moveT ?? mt, mt), mt, corrected: g.moveDir !== 0 && g.moveDir !== tr.target });
          }
          else if (-d * tr.target >= c.distance) lateral.finish(g, "error", { rt: g.moveT });
          else if (el >= c.maxResp * 1000) lateral.finish(g, "miss", { rt: g.moveT });
        }
        break;
      }
      case "feedback":
        if (t - g.phaseT > 350) { hideStim(); Object.assign(g, { phase: "toCenter", centerSince: null }); }
        break;
    }
    if (pose) lateral.draw(g);
    const st = g.trials.filter((x) => x.set === g.set);
    hud.score.textContent = `✓ ${st.filter((x) => x.outcome === "hit" || x.outcome === "inhibit").length}  ✗ ${st.filter((x) => ["error", "miss", "anticip"].includes(x.outcome)).length}`;
  },
  showStim(kind, target) {
    stim.className = "show"; stim.style.background = "transparent"; stim.style.color = "#fff";
    if (kind === "false") { stim.classList.add("full"); stim.style.background = "#e53e3ef0"; stim.textContent = ""; return; }
    if (kind === "color") { stim.classList.add("full"); stim.style.background = target > 0 ? "#ecc94bf0" : "#3182cef0"; stim.textContent = ""; return; }
    const shown = kind === "inverse" ? -target : target;
    stim.style.color = kind === "inverse" ? "#f6ad55" : "#fff";
    stim.textContent = shown > 0 ? "→" : "←";
  },
  finish(g, outcome, extra = {}) {
    g.trials.push(Object.assign(g.trial, { outcome }, extra));
    const good = outcome === "hit" || outcome === "inhibit";
    flash(good ? "#38a169cc" : "#e53e3ecc"); beep(good ? 1200 : 220, good ? 90 : 250);
    Object.assign(g, { phase: "feedback", phaseT: now() });
  },
  draw(g) {
    const { x, shW } = g.center, W = canvas.width, H = canvas.height, reach = g.cfg.distance * shW;
    const line = (px) => { ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke(); };
    ctx.lineWidth = 4; ctx.setLineDash([14, 12]); ctx.strokeStyle = "#ffffff66"; line(x * W);
    ctx.setLineDash([]); ctx.strokeStyle = "#f6ad55cc"; line((x - reach) * W); line((x + reach) * W);
    ctx.fillStyle = "#f6e05e"; ctx.beginPath(); ctx.arc(g.hipX * W, H * 0.92, 14, 0, Math.PI * 2); ctx.fill();
  },
  summarize(trials) {
    const real = trials.filter((t) => t.type === "real"), fals = trials.filter((t) => t.type === "false");
    const hits = real.filter((t) => t.outcome === "hit");
    const side = (s) => hits.filter((t) => t.target === s);
    return {
      realTrials: real.length, hits: hits.length, errors: real.filter((t) => t.outcome === "error").length,
      misses: real.filter((t) => t.outcome === "miss").length, corrected: hits.filter((t) => t.corrected).length,
      hitPct: pct(hits.length, real.length), rt: mean(hits.map((t) => t.rt)), mt: mean(hits.map((t) => t.mt)),
      rtL: mean(side(-1).map((t) => t.rt)), rtR: mean(side(1).map((t) => t.rt)),
      mtL: mean(side(-1).map((t) => t.mt)), mtR: mean(side(1).map((t) => t.mt)),
      falseTrials: fals.length, inhibitPct: pct(fals.filter((t) => t.outcome === "inhibit").length, fals.length),
      anticip: trials.filter((t) => t.type === "anticip").length,
    };
  },
  asym: (m, inj) => timeAsym(m.mtL, m.mtR, inj),
  results(s) {
    const m = s.summary, a = lateral.asym(m, s.injured);
    return `
    <div class="stats">
      ${stat(m.hitPct != null ? m.hitPct + " %" : "–", `Aciertos (${m.hits}/${m.realTrials})`)}
      ${stat(ms(m.rt), "Tiempo de reacción medio")}
      ${stat(ms(m.mt), "Tiempo hasta la línea")}
      ${stat(a ? a.txt : "–", a ? a.label : "Asimetría")}
    </div>
    <table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Reacción</td><td>${ms(m.rtL)}</td><td>${ms(m.rtR)}</td></tr>
      <tr><td>Llegada</td><td>${ms(m.mtL)}</td><td>${ms(m.mtR)}</td></tr>
    </table>
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Aciertos</th><th>Reacción</th><th>Llegada</th><th>Err.</th><th>Sin resp.</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${pctTxt(p.hitPct)}</td><td>${ms(p.rt)}</td><td>${ms(p.mt)}</td><td>${p.errors}</td><td>${p.misses}</td></tr>`).join("")}
    </table>
    <p class="note">Errores de dirección: ${m.errors} · Sin respuesta a tiempo: ${m.misses} · Salidas anticipadas: ${m.anticip} · Corrigió dirección: ${m.corrected}${m.falseTrials ? ` · Inhibición en falsos: ${m.inhibitPct} % (${m.falseTrials})` : ""}</p>`;
  },
  histMain: (m) => `${pctTxt(m.hitPct)} aciertos · reacción ${ms(m.rt)}`,
  histDetail: (m) => `Llegada I/D: ${m.mtL ? Math.round(m.mtL) : "–"} / ${m.mtR ? Math.round(m.mtR) : "–"} ms`,
};

// ======================================================================
// JUEGO 2: DIANAS
// ======================================================================
const dianas = {
  name: "Dianas",
  durationLabel: "Duración serie (s)",
  presets: {
    inicial:    { duration: 30, sets: 3, rest: 45, dParts: "hand", dHeight: "mid", dReach: "near", dTime: 4, dSize: "0.55", dSeq: "1" },
    intermedia: { duration: 40, sets: 3, rest: 45, dParts: "mix", dHeight: "all", dReach: "near", dTime: 3, dSize: "0.42", dSeq: "1" },
    avanzada:   { duration: 40, sets: 4, rest: 40, dParts: "mix", dHeight: "all", dReach: "far", dTime: 2, dSize: "0.42", dSeq: "1" },
    vuelta:     { duration: 45, sets: 4, rest: 40, dParts: "mix", dHeight: "all", dReach: "far", dTime: 1.6, dSize: "0.3", dSeq: "3" },
  },
  presetNames: { inicial: "Inicial: manos, cerca, dianas grandes", intermedia: "Intermedia: manos y pies", avanzada: "Avanzada: lejos y rápido", vuelta: "Vuelta al juego: secuencias rápidas" },
  readCfg: (f) => ({ parts: f.get("dParts"), side: f.get("dSide"), height: f.get("dHeight"), reach: f.get("dReach"), time: +f.get("dTime"), size: +f.get("dSize"), seq: +f.get("dSeq") }),
  calibHint: "De pie, quieto y de frente a la cámara",
  mirrorView: true,
  afterCalib(g) { g.calibWarn = ""; },
  startSet(g) { Object.assign(g, { phase: "gap", phaseT: now() - 1000 }); },
  spawn(g) {
    const c = g.cfg, C = g.center, n = c.seq;
    const W = canvas.width, H = canvas.height;
    const shWpx = C.shW * W, torso = (C.hipY - C.shY) * H, leg = (C.ankY - C.hipY) * H;
    const r = Math.max(28, c.size * shWpx);
    const targets = [];
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const part = c.parts === "mix" ? pick(["hand", "foot"]) : c.parts;
        const s = c.side === "izq" ? -1 : c.side === "der" ? 1 : pick([-1, 1]);
        let u, y, zone;
        if (part === "hand") {
          zone = c.height === "all" ? pick(["high", "mid", "low"]) : c.height;
          u = c.reach === "far" ? rand(1.9, 2.7) : rand(0.9, 1.6);
          y = zone === "high" ? C.shY * H - torso * rand(0.4, 0.65) : zone === "mid" ? C.shY * H + torso * rand(-0.15, 0.2) : C.hipY * H + leg * rand(0.25, 0.5);
        } else {
          zone = "floor";
          u = c.reach === "far" ? rand(1.7, 2.5) : rand(0.9, 1.4);
          y = C.ankY * H - leg * rand(0.0, 0.2);
        }
        const x = C.x * W - s * u * shWpx; // positivo = derecha del atleta = izquierda de la imagen
        const tgt = { x, y, r, part, side: s, zone, n: i + 1 };
        const inside = x > r && x < W - r && y > r && y < H - r;
        const overlaps = targets.some((o) => dist(o, tgt) < o.r + r + 10);
        if (inside && !overlaps) { targets.push(tgt); break; }
      }
    }
    if (!targets.length) { g.calibWarn = "No caben las dianas en la imagen: aleja la cámara."; return false; }
    Object.assign(g, { phase: "target", targets, idx: 0, t0: now(), tIdx: now(), timeLimit: c.time * 1000 * targets.length });
    beep(980, 80);
    return true;
  },
  limb(pose, part, side) {
    // side +1 = derecha del atleta
    if (part === "hand") return [pose[side > 0 ? L.rWr : L.lWr]];
    return side > 0 ? [pose[L.rAnk], pose[L.rFoot]] : [pose[L.lAnk], pose[L.lFoot]];
  },
  update(g, t, pose) {
    switch (g.phase) {
      case "gap":
        if (t >= g.setEnd) return endSet();
        if (t - g.phaseT > 400) { say(""); if (!dianas.spawn(g)) say("Aleja la cámara", g.calibWarn); }
        break;
      case "target": {
        const tg = g.targets[g.idx];
        if (pose) {
          const touching = dianas.limb(pose, tg.part, tg.side).some((p) => p && (p.visibility ?? 1) > 0.4 && dist(P(p), tg) < tg.r * 1.1);
          if (touching) {
            g.trials.push({ set: g.set, outcome: "hit", part: tg.part, side: tg.side, zone: tg.zone, t: t - g.tIdx, seq: g.targets.length > 1 });
            beep(1200, 70);
            g.idx++; g.tIdx = t;
            if (g.idx >= g.targets.length) {
              if (g.targets.length > 1) g.seqs.push({ set: g.set, ok: true, t: t - g.t0 });
              flash("#38a16966", true);
              Object.assign(g, { phase: "gap", phaseT: t });
              setTimeout(hideStim, 200);
            }
            break;
          }
        }
        if (t - g.t0 > g.timeLimit) {
          for (let i = g.idx; i < g.targets.length; i++) {
            const m = g.targets[i];
            g.trials.push({ set: g.set, outcome: "miss", part: m.part, side: m.side, zone: m.zone, seq: g.targets.length > 1 });
          }
          if (g.targets.length > 1) g.seqs.push({ set: g.set, ok: false });
          flash("#e53e3e66", true); beep(220, 200);
          setTimeout(hideStim, 250);
          Object.assign(g, { phase: "gap", phaseT: t });
        }
        break;
      }
    }
    dianas.draw(g, t);
    const st = g.trials.filter((x) => x.set === g.set);
    hud.score.textContent = `✓ ${st.filter((x) => x.outcome === "hit").length}  ✗ ${st.filter((x) => x.outcome === "miss").length}`;
  },
  draw(g, t) {
    if (g.phase !== "target") return;
    const left = 1 - (t - g.t0) / g.timeLimit;
    g.targets.forEach((tg, i) => {
      if (i < g.idx) return;
      const col = tg.part === "hand" ? "#3182ce" : "#ed8936";
      const active = i === g.idx;
      ctx.globalAlpha = active ? 1 : 0.55;
      ctx.fillStyle = col + "cc"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r * 0.45, 0, Math.PI * 2); ctx.stroke();
      if (active) { // anillo de tiempo
        ctx.strokeStyle = "#f6e05e"; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left)); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      text(tg.x, tg.y, g.targets.length > 1 ? String(tg.n) : tg.part === "hand" ? "✋" : "🦶", tg.r * 0.8);
    });
  },
  summarize(trials, seqs = []) {
    const hits = trials.filter((t) => t.outcome === "hit");
    const by = (f) => { const a = trials.filter(f), h = a.filter((t) => t.outcome === "hit"); return { n: a.length, hitPct: pct(h.length, a.length), t: mean(h.filter((x) => !x.seq || true).map((x) => x.t)) }; };
    const zones = {};
    for (const z of ["high", "mid", "low", "floor"]) { const r = by((t) => t.zone === z); if (r.n) zones[z] = r; }
    const L_ = by((t) => t.side < 0), R_ = by((t) => t.side > 0);
    return {
      total: trials.length, hits: hits.length, misses: trials.length - hits.length, hitPct: pct(hits.length, trials.length),
      t: mean(hits.map((x) => x.t)), hitPctL: L_.hitPct, hitPctR: R_.hitPct, tL: L_.t, tR: R_.t,
      zones, seqTotal: seqs.length, seqOk: seqs.filter((s) => s.ok).length, seqT: mean(seqs.filter((s) => s.ok).map((s) => s.t)),
    };
  },
  asym: (m, inj) => timeAsym(m.tL, m.tR, inj),
  results(s) {
    const m = s.summary, a = dianas.asym(m, s.injured);
    const zn = { high: "Altas", mid: "Medias", low: "Bajas", floor: "Pies (suelo)" };
    return `
    <div class="stats">
      ${stat(pctTxt(m.hitPct), `Dianas tocadas (${m.hits}/${m.total})`)}
      ${stat(ms(m.t), "Tiempo medio por diana")}
      ${stat(a ? a.txt : "–", a ? a.label : "Asimetría")}
      ${m.seqTotal ? stat(`${m.seqOk}/${m.seqTotal}`, `Secuencias completas · ${ms(m.seqT)}`) : ""}
    </div>
    <table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Tocadas</td><td>${pctTxt(m.hitPctL)}</td><td>${pctTxt(m.hitPctR)}</td></tr>
      <tr><td>Tiempo</td><td>${ms(m.tL)}</td><td>${ms(m.tR)}</td></tr>
    </table>
    <h3>Por zona</h3>
    <table>
      <tr><th>Zona</th><th>Dianas</th><th>Tocadas</th><th>Tiempo</th></tr>
      ${Object.entries(m.zones).map(([z, r]) => `<tr><td>${zn[z]}</td><td>${r.n}</td><td>${pctTxt(r.hitPct)}</td><td>${ms(r.t)}</td></tr>`).join("")}
    </table>
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Tocadas</th><th>Tiempo</th><th>Falladas</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${pctTxt(p.hitPct)}</td><td>${ms(p.t)}</td><td>${p.misses}</td></tr>`).join("")}
    </table>`;
  },
  histMain: (m) => `${pctTxt(m.hitPct)} tocadas · ${ms(m.t)}/diana`,
  histDetail: (m) => `Tocadas I/D: ${pctTxt(m.hitPctL)} / ${pctTxt(m.hitPctR)}`,
};

// ======================================================================
// JUEGO 3: EQUILIBRIO
// ======================================================================
const POSTURE = {
  bi: { label: "Bipodal", hint: "De pie sobre los dos pies, quieto" },
  "mono-izq": { label: "Monopodal izquierda", hint: "Apoyado solo en la pierna IZQUIERDA, pie derecho levantado", stance: -1 },
  "mono-der": { label: "Monopodal derecha", hint: "Apoyado solo en la pierna DERECHA, pie izquierdo levantado", stance: 1 },
  squat: { label: "Sentadilla", hint: "Baja a la sentadilla y mantén la posición" },
};
// ---- Espejo de posturas ----
// Cada segmento se define en el plano de la cámara: [ángulo, acortamiento]. Ángulo 0° = hacia abajo, 90° = hacia fuera,
// 180° = hacia arriba. Acortamiento 1 = se ve entero; menos de 1 = el segmento apunta hacia la cámara o se aleja de ella.
// side: -1/+1 = pierna de apoyo (monopodal) o pierna delantera (zancada); izquierda/derecha del atleta.
const SEG = (ua, fa, th = [0, 1], sh = [0, 1]) => ({ ua, fa, th, sh });
const ARMS_DOWN = SEG([8, 1], [8, 1]);
const MIRROR_POSES = [
  { id: "Y", label: "Brazos en Y", group: "upper", R: SEG([150, 1], [150, 1]), L: SEG([150, 1], [150, 1]) },
  { id: "T", label: "Brazos en T", group: "upper", R: SEG([90, 1], [90, 1]), L: SEG([90, 1], [90, 1]) },
  { id: "W", label: "Brazos en W", group: "upper", R: SEG([55, 1], [155, 1]), L: SEG([55, 1], [155, 1]) },
  { id: "zancada-izq", label: "Zancada, pierna IZQUIERDA delante", group: "lower", side: -1, L: SEG([8, 1], [8, 1], [0, 0.35], [0, 1]), R: SEG([8, 1], [8, 1], [0, 1], [0, 0.25]) },
  { id: "zancada-der", label: "Zancada, pierna DERECHA delante", group: "lower", side: 1, R: SEG([8, 1], [8, 1], [0, 0.35], [0, 1]), L: SEG([8, 1], [8, 1], [0, 1], [0, 0.25]) },
  { id: "bisagra", label: "Bisagra de cadera", group: "lower", trunk: 0.45, R: SEG([0, 0.9], [0, 0.9], [0, 0.95]), L: SEG([0, 0.9], [0, 0.9], [0, 0.95]) },
  { id: "rodilla-izq", label: "Apoyo IZQUIERDO, rodilla arriba y brazos en T", group: "mono", side: -1, L: SEG([90, 1], [90, 1]), R: SEG([90, 1], [90, 1], [0, 0.3], [0, 1]) },
  { id: "rodilla-der", label: "Apoyo DERECHO, rodilla arriba y brazos en T", group: "mono", side: 1, R: SEG([90, 1], [90, 1]), L: SEG([90, 1], [90, 1], [0, 0.3], [0, 1]) },
  { id: "bisagra1-izq", label: "Bisagra a una pierna, apoyo IZQUIERDO", group: "mono", side: -1, trunk: 0.45, L: SEG([0, 0.9], [0, 0.9]), R: SEG([0, 0.9], [0, 0.9], [15, 0.3], [15, 0.3]) },
  { id: "bisagra1-der", label: "Bisagra a una pierna, apoyo DERECHO", group: "mono", side: 1, trunk: 0.45, R: SEG([0, 0.9], [0, 0.9]), L: SEG([0, 0.9], [0, 0.9], [15, 0.3], [15, 0.3]) },
];
// Ficha de referencia: dibujo de cada postura (de frente o de perfil) en una caja de 100 x 130 y un consejo corto.
// Cada figura: cabeza [x, y] y líneas (listas de puntos). "hi" = segmentos resaltados (lo que más importa).
const FRONT_LEGS = [[[43, 70], [42, 97], [42, 124]], [[57, 70], [58, 97], [58, 124]]];
const FRONT_BODY = [[[38, 32], [62, 32]], [[50, 30], [50, 70]], [[43, 70], [57, 70]]];
const MIRROR_FIG = {
  Y: { view: "De frente", cue: "Brazos arriba en diagonal, como una Y", head: [50, 18],
    lines: [...FRONT_BODY, ...FRONT_LEGS], hi: [[[38, 32], [29, 18], [20, 4]], [[62, 32], [71, 18], [80, 4]]] },
  T: { view: "De frente", cue: "Brazos en cruz, a la altura de los hombros", head: [50, 18],
    lines: [...FRONT_BODY, ...FRONT_LEGS], hi: [[[38, 32], [22, 32], [6, 32]], [[62, 32], [78, 32], [94, 32]]] },
  W: { view: "De frente", cue: "Codos abajo y hacia fuera, manos arriba, junta las escápulas", head: [50, 18],
    lines: [...FRONT_BODY, ...FRONT_LEGS], hi: [[[38, 32], [26, 48], [18, 22]], [[62, 32], [74, 48], [82, 22]]] },
  zancada: { view: "De perfil", cue: "Paso largo, rodilla de atrás cerca del suelo, tronco recto", head: [52, 38],
    lines: [[[52, 50], [52, 88]], [[52, 53], [53, 70], [55, 84]]], hi: [[[52, 88], [74, 92], [74, 124]], [[52, 88], [36, 117], [14, 122]]] },
  bisagra: { view: "De perfil", cue: "Cadera atrás, espalda recta, rodillas un poco flexionadas", head: [88, 42],
    lines: [[[76, 51], [76, 67], [77, 83]], [[40, 70], [46, 97], [42, 124]]], hi: [[[40, 70], [78, 48]]] },
  bisagra1: { view: "De perfil", cue: "Tronco adelante y pierna libre estirada atrás, en línea con la espalda", head: [90, 52],
    lines: [[[78, 59], [78, 75], [79, 90]], [[44, 68], [47, 96], [44, 124]]], hi: [[[44, 68], [80, 56]], [[44, 68], [22, 66], [2, 64]]] },
  rodilla: { view: "De perfil", cue: "Muslo a la altura de la cadera y brazos en cruz", head: [50, 18],
    lines: [[[50, 30], [50, 70]], [[50, 70], [50, 97], [50, 124]]], hi: [[[50, 70], [74, 70], [74, 97]]] },
};
const figKey = (id) => (MIRROR_FIG[id] ? id : id.replace(/-(izq|der)$/, ""));
function poseCard(pz, next = false) {
  const el = $("pose-card");
  if (!pz) { el.hidden = true; return; }
  const f = MIRROR_FIG[figKey(pz.id)];
  const path = (pts) => `<polyline points="${pts.map((p) => p.join(",")).join(" ")}"/>`;
  el.innerHTML = `<svg viewBox="-4 -6 108 138" aria-hidden="true">
      <line x1="-4" y1="126" x2="104" y2="126" class="floor"/>
      <g class="base">${f.lines.map(path).join("")}</g>
      <g class="hi">${f.hi.map(path).join("")}</g>
      <circle cx="${f.head[0]}" cy="${f.head[1]}" r="9"/>
    </svg>
    <div><small>${next ? "Siguiente" : f.view}</small><b>${esc(pz.label)}</b><span>${esc(f.cue)}</span></div>`;
  el.classList.toggle("next", next);
  el.hidden = false;
}

const MIRROR_GROUPS = { all: ["upper", "lower", "mono"], upper: ["upper"], lower: ["lower", "mono"], mono: ["mono"] };
// puntos que se comparan: [lado, articulación del objetivo, landmark]
const MIRROR_PTS = [["R", "sh", 12], ["L", "sh", 11], ["R", "el", 14], ["L", "el", 13], ["R", "wr", 16], ["L", "wr", 15],
  ["R", "kn", 26], ["L", "kn", 25], ["R", "an", 28], ["L", "an", 27]];

const equilibrio = {
  name: "Equilibrio",
  durationLabel: "Tiempo por serie (s)",
  calibEachSet: true,
  presets: {
    inicial:    { duration: 20, sets: 3, rest: 40, ePosture: "bi", eZone: "0.35", eDual: "none" },
    intermedia: { duration: 30, sets: 4, rest: 40, ePosture: "mono-alt", eZone: "0.35", eDual: "none" },
    avanzada:   { duration: 30, sets: 4, rest: 40, ePosture: "mono-alt", eZone: "0.22", eDual: "none" },
    vuelta:     { duration: 30, sets: 6, rest: 30, ePosture: "mono-alt", eZone: "0.22", eDual: "arms" },
    dinamico:   { duration: 40, sets: 4, rest: 40, ePosture: "mono-alt", eZone: "0.22", eDual: "reach" },
    espejo:     { duration: 60, sets: 3, rest: 45, ePosture: "bi", eZone: "0.22", eDual: "mirror", eMirror: "all", eHold: 5, eMatch: "75" },
  },
  presetNames: { inicial: "Inicial: bipodal, zona amplia", intermedia: "Intermedia: monopodal alternando", avanzada: "Avanzada: monopodal, zona media", vuelta: "Vuelta al juego: monopodal con doble tarea", dinamico: "Dinámico: alcances sobre una pierna, dificultad progresiva", espejo: "Espejo de posturas: imitar la silueta y sostenerla" },
  readCfg: (f) => ({ posture: f.get("ePosture"), zone: +f.get("eZone"), dual: f.get("eDual"), mirror: f.get("eMirror"), hold: +f.get("eHold"), match: +f.get("eMatch") }),
  postureFor(g) {
    const p = g.cfg.posture;
    if (g.cfg.dual === "mirror") return "bi";
    if (p === "mono-alt") return g.set % 2 === 1 ? "mono-izq" : "mono-der";
    return p;
  },
  calibHintFor(g) { return g.cfg.dual === "mirror" ? "De pie, de frente y con los brazos relajados a los lados" : POSTURE[equilibrio.postureFor(g)].hint; },
  calibCheck(g, pose) {
    const post = POSTURE[equilibrio.postureFor(g)];
    if (!post.stance) return true;
    const st = pose[post.stance > 0 ? L.rAnk : L.lAnk], fr = pose[post.stance > 0 ? L.lAnk : L.rAnk];
    return (st.y - fr.y) * canvas.height > 0.25 * g.shW * canvas.width; // pie libre levantado
  },
  calibFailMsg: "Levanta más el pie libre",
  afterCalib(g, pose) {
    g.calibWarn = "";
    g.posture = equilibrio.postureFor(g);
    const post = POSTURE[g.posture];
    g.ref = { hip: { x: g.center.x * canvas.width, y: g.center.y * canvas.height }, shWpx: g.center.shW * canvas.width };
    if (post.stance) {
      const st = P(pose[post.stance > 0 ? L.rAnk : L.lAnk]), fr = P(pose[post.stance > 0 ? L.lAnk : L.rAnk]);
      g.ref.lift = st.y - fr.y;
      g.ref.floorY = st.y; g.ref.stX = st.x;
    }
    const C = g.center, H = canvas.height;
    g.ref.shY = C.shY * H; g.ref.torso = (C.hipY - C.shY) * H;
    g.ref.floorY = g.ref.floorY ?? C.ankY * H;
    if (g.cfg.dual === "mirror") equilibrio.mirrorCalib(g, pose);
  },
  startSet(g) {
    Object.assign(g, { phase: "hold", acc: { tot: 0, inZone: 0, path: 0, dsum: 0, frames: 0, touches: 0, valgus: 0, dualN: 0, dualOk: 0 },
      touching: false, prevOff: null, lastT: now(), nextDual: now() + rand(3000, 5000), dual: null });
    if (g.cfg.dual === "reach") {
      g.lvl = g.lvl || 1; g.streak = 0; g.fails = 0;
      Object.assign(g.acc, { rN: 0, rOk: 0, rT: 0, rMax: g.lvl, rHand: 0, rFoot: 0 });
      g.reach = null; g.nextReach = now() + 1200;
    }
    if (g.cfg.dual === "mirror") Object.assign(g, { mpose: null, mNext: now() + 2000, mUpcoming: null, mHip: null, mSim: null, mTgt: null, mMsg: null });
  },
  // ---- alcances sobre la pierna de apoyo (dificultad progresiva por niveles 1-6) ----
  spawnReach(g, t) {
    const W = canvas.width, H = canvas.height, R = g.ref, sw = R.shWpx, lv = g.lvl, post = POSTURE[g.posture];
    const leg = R.floorY - R.hip.y;
    const kinds = ["hmid"];
    if (lv >= 2) kinds.push("hhigh");
    if (lv >= 3) kinds.push("hlow", "hlow");
    if (post.stance && lv >= 4) kinds.push("flat", "flat");
    if (post.stance && lv >= 5) kinds.push("fcross", "hlow");
    const r = sw * Math.max(0.3, 0.48 - 0.03 * lv);
    for (let tries = 0; tries < 30; tries++) {
      const k = pick(kinds);
      let side = pick([-1, 1]), u, y, part = "hand";
      if (k === "hmid") { u = 1.0 + 0.18 * lv; y = R.shY + R.torso * rand(-0.1, 0.2); }
      else if (k === "hhigh") { u = 0.5 + 0.15 * lv; y = R.shY - R.torso * rand(0.4, 0.6); }
      else if (k === "hlow") { u = 0.5 + 0.12 * lv; y = R.hip.y + leg * Math.min(0.75, 0.3 + 0.07 * lv); }
      else if (k === "flat") { part = "foot"; side = -post.stance; u = 0.9 + 0.2 * (lv - 3); y = R.floorY - leg * 0.14; }
      else { part = "foot"; side = post.stance; u = 0.8 + 0.2 * (lv - 4); y = R.floorY - leg * 0.14; }
      const x = R.hip.x - side * u * sw;
      if (x > r && x < W - r && y > r && y < H - r) {
        g.reach = { x, y, r, part, side, kind: k, t0: t, limit: Math.max(1800, 4200 - 400 * (lv - 1)) };
        g.acc.rN++; beep(980, 80);
        return;
      }
    }
    g.nextReach = t + 500; // no cabe: reintenta
  },
  reachTouch(g, pose) {
    const rc = g.reach, post = POSTURE[g.posture];
    let pts;
    if (rc.part === "hand") pts = [pose[L.lWr], pose[L.rWr]];
    else { const f = -post.stance; pts = f > 0 ? [pose[L.rAnk], pose[L.rFoot]] : [pose[L.lAnk], pose[L.lFoot]]; }
    return pts.some((p) => p && (p.visibility ?? 1) > 0.4 && dist(P(p), rc) < rc.r * 1.15);
  },
  reachResult(g, t, ok) {
    const a = g.acc;
    if (ok) {
      a.rOk++; a.rT += t - g.reach.t0; if (g.reach.part === "hand") a.rHand++; else a.rFoot++;
      beep(1200, 70); g.streak++; g.fails = 0;
      if (g.streak >= 3 && g.lvl < 6) { g.lvl++; g.streak = 0; g.lvlMsgT = t; beep(1500, 120); }
    } else {
      beep(220, 150); g.fails++; g.streak = 0;
      if (g.fails >= 2 && g.lvl > 1) { g.lvl--; g.fails = 0; }
    }
    a.rMax = Math.max(a.rMax, g.lvl);
    g.reach = null; g.nextReach = t + rand(500, 900);
  },
  update(g, t, pose) {
    if (g.phase !== "hold") return;
    if (g.cfg.dual === "mirror") return equilibrio.updateMirror(g, t, pose);
    if (t >= g.setEnd) { equilibrio.closeSet(g); return endSet(); }
    const dt = Math.min(250, t - g.lastT); g.lastT = t;
    const a = g.acc, z = g.cfg.zone, post = POSTURE[g.posture];
    if (pose) {
      const hip = { x: (pose[L.lHip].x + pose[L.rHip].x) / 2 * canvas.width, y: (pose[L.lHip].y + pose[L.rHip].y) / 2 * canvas.height };
      const off = { x: (hip.x - g.ref.hip.x) / g.ref.shWpx, y: (hip.y - g.ref.hip.y) / g.ref.shWpx };
      g.off = g.off ? { x: ema(g.off.x, off.x, dt, 50), y: ema(g.off.y, off.y, dt, 50) } : off;
      const d = Math.hypot(g.off.x, g.off.y);
      a.tot += dt; a.frames++; a.dsum += d * dt; // oscilación media ponderada por tiempo
      if (d <= z) a.inZone += dt;
      // recorrido medido a 10 muestras por segundo: antes se sumaba en cada fotograma y salía más alto
      // cuantos más fotogramas procesaba el móvil (el mismo atleta daba ~3 veces más a 60 fps que a 13 fps)
      if (!g.prevOff) g.prevOff = { ...g.off, t };
      else if (t - g.prevOff.t >= 100) { a.path += Math.hypot(g.off.x - g.prevOff.x, g.off.y - g.prevOff.y); g.prevOff = { ...g.off, t }; }
      // apoyo del pie libre
      if (post.stance && g.ref.lift > 0) {
        const lift = P(pose[post.stance > 0 ? L.rAnk : L.lAnk]).y - P(pose[post.stance > 0 ? L.lAnk : L.rAnk]).y;
        if (!g.touching && lift < 0.3 * g.ref.lift) { g.touching = true; a.touches++; beep(220, 150); }
        else if (g.touching && lift > 0.6 * g.ref.lift) g.touching = false;
      }
      // valgo de rodilla (orientativo, vista frontal)
      const legs = post.stance ? [post.stance] : [-1, 1];
      if (legs.some((s) => equilibrio.valgus(pose, s, g.ref.shWpx) > 0.2)) a.valgus += dt;
      // alcances
      if (g.cfg.dual === "reach") {
        if (!g.reach && t >= g.nextReach) equilibrio.spawnReach(g, t);
        else if (g.reach) {
          if (equilibrio.reachTouch(g, pose)) equilibrio.reachResult(g, t, true);
          else if (t - g.reach.t0 > g.reach.limit) equilibrio.reachResult(g, t, false);
        }
      }
      // doble tarea
      if (g.cfg.dual === "arms") {
        if (!g.dual && t >= g.nextDual) {
          g.dual = { side: pick([-1, 1]), t0: t };
          a.dualN++; flash(g.dual.side > 0 ? "#ecc94b" : "#3182ce", true); beep(980, 90);
        } else if (g.dual) {
          const s = g.dual.side;
          const wr = pose[s > 0 ? L.rWr : L.lWr], sh = pose[s > 0 ? L.rSh : L.lSh];
          if (wr.y < sh.y - 0.02) { a.dualOk++; beep(1200, 70); g.dual = null; hideStim(); g.nextDual = t + rand(2500, 4500); }
          else if (t - g.dual.t0 > 2000) { beep(220, 150); g.dual = null; hideStim(); g.nextDual = t + rand(2500, 4500); }
        }
      }
    }
    equilibrio.draw(g);
    say("", "");
    hud.score.textContent = g.cfg.dual === "reach" ? `Nivel ${g.lvl} · ${a.rOk}/${a.rN}` : a.tot ? `En zona ${Math.round((100 * a.inZone) / a.tot)} %` : "";
  },
  // ---- Espejo de posturas: medidas del atleta de pie (longitud de cada segmento en píxeles) ----
  mirrorCalib(g, pose) {
    const p = (i) => P(pose[i]), mid = (a, b) => ({ x: (p(a).x + p(b).x) / 2, y: (p(a).y + p(b).y) / 2 });
    const two = (a, b, c, d) => (dist(p(a), p(b)) + dist(p(c), p(d))) / 2;
    const trunk = Math.max(30, dist(mid(L.lSh, L.rSh), mid(L.lHip, L.rHip)));
    g.mref = {
      trunk, shHalf: dist(p(L.lSh), p(L.rSh)) / 2, hipHalf: dist(p(L.lHip), p(L.rHip)) / 2,
      ua: Math.max(0.4 * trunk, two(L.lSh, L.lEl, L.rSh, L.rEl)), fa: Math.max(0.35 * trunk, two(L.lEl, L.lWr, L.rEl, L.rWr)),
      th: Math.max(0.5 * trunk, two(L.lHip, L.lKnee, L.rHip, L.rKnee)), sh: Math.max(0.5 * trunk, two(L.lKnee, L.lAnk, L.rKnee, L.rAnk)),
    };
  },
  // posición de cada articulación del objetivo, colgada de la cadera actual del atleta
  mirrorTarget(g, pz, hip) {
    const S = g.mref, tk = pz.trunk ?? 1, shC = { x: hip.x, y: hip.y - S.trunk * tk }, out = {};
    for (const [s, key] of [[1, "R"], [-1, "L"]]) {
      const d = pz[key];
      const go = (from, [a, k], len) => { const r = (a * Math.PI) / 180; return { x: from.x - s * Math.sin(r) * len * k, y: from.y + Math.cos(r) * len * k }; };
      const sh = { x: shC.x - s * S.shHalf, y: shC.y }, hp = { x: hip.x - s * S.hipHalf, y: hip.y };
      const el = go(sh, d.ua, S.ua), kn = go(hp, d.th, S.th);
      out[key] = { sh, el, wr: go(el, d.fa, S.fa), hp, kn, an: go(kn, d.sh, S.sh) };
    }
    out.head = { x: shC.x, y: shC.y - S.trunk * 0.4 * tk };
    return out;
  },
  // pesos: cuentan más las articulaciones que la postura aleja de estar de pie con los brazos abajo
  mirrorWeights(g, pz) {
    const h = { x: 0, y: 0 }, a = equilibrio.mirrorTarget(g, pz, h);
    const n = equilibrio.mirrorTarget(g, { R: ARMS_DOWN, L: ARMS_DOWN }, h);
    return MIRROR_PTS.map(([k, j]) => 1 + 3 * Math.min(1, dist(a[k][j], n[k][j]) / g.mref.trunk));
  },
  pickMirror(g) {
    const groups = MIRROR_GROUPS[g.cfg.mirror] || MIRROR_GROUPS.all;
    const pool = MIRROR_POSES.filter((p) => groups.includes(p.group) && p.id !== g.mPrev);
    const pz = pick(pool.length ? pool : MIRROR_POSES);
    g.mPrev = pz.id;
    return pz;
  },
  startMirror(g, t) {
    const pz = g.mUpcoming || equilibrio.pickMirror(g);
    g.mUpcoming = null;
    poseCard(pz);
    Object.assign(g, { mpose: pz, mW: equilibrio.mirrorWeights(g, pz), mSim: null, mTgt: null,
      m: { t0: t, hold: 0, best: 0, simSum: 0, simN: 0, matchT: null, inPose: false, breaks: 0 } });
    beep(980, 80);
  },
  finishMirror(g, t, ok) {
    const m = g.m, pz = g.mpose;
    g.trials.push({ set: g.set, mirror: true, pose: pz.id, label: pz.label, group: pz.group, side: pz.side || 0, ok,
      tMatch: m.matchT, hold: m.hold / 1000, sim: m.simN ? m.simSum / m.simN : m.best || null, best: m.best, breaks: m.breaks });
    flash(ok ? "#38a16966" : "#e53e3e55", true); setTimeout(hideStim, 250);
    beep(ok ? 1200 : 220, ok ? 90 : 200);
    g.mMsg = { txt: ok ? "¡Conseguido!" : "Siguiente postura", until: t + 1300, ok };
    Object.assign(g, { mpose: null, mTgt: null, mNext: t + 2500 });
    g.mUpcoming = equilibrio.pickMirror(g); poseCard(g.mUpcoming, true);
  },
  updateMirror(g, t, pose) {
    if (t >= g.setEnd) { poseCard(null); return endSet(); }
    if (!g.mpose && !g.mUpcoming) { g.mUpcoming = equilibrio.pickMirror(g); poseCard(g.mUpcoming, true); } // la postura a medias no se cuenta
    const c = g.cfg, dt = Math.min(250, t - g.lastT); g.lastT = t;
    if (!g.mpose) { if (t >= g.mNext) equilibrio.startMirror(g, t); }
    else {
      const m = g.m;
      if (pose) {
        const hip = { x: ((pose[L.lHip].x + pose[L.rHip].x) / 2) * canvas.width, y: ((pose[L.lHip].y + pose[L.rHip].y) / 2) * canvas.height };
        g.mHip = g.mHip ? { x: ema(g.mHip.x, hip.x, dt, 50), y: ema(g.mHip.y, hip.y, dt, 50) } : hip;
        const tg = (g.mTgt = equilibrio.mirrorTarget(g, g.mpose, g.mHip));
        const tol = g.mref.trunk;
        g.mPer = MIRROR_PTS.map(([k, j, i]) => Math.max(0, 1 - dist(P(pose[i]), tg[k][j]) / tol));
        const sim = (100 * g.mPer.reduce((a, v, i) => a + v * g.mW[i], 0)) / g.mW.reduce((a, v) => a + v, 0);
        g.mSim = ema(g.mSim, sim, dt, 65);
        m.best = Math.max(m.best, g.mSim);
        const inP = g.mSim >= c.match;
        if (inP) { m.hold += dt; m.matchT ??= t - m.t0; m.simSum += g.mSim; m.simN++; }
        else if (m.inPose) m.breaks++;
        m.inPose = inP;
      }
      if (m.hold >= c.hold * 1000) equilibrio.finishMirror(g, t, true);
      else if (t - m.t0 > c.hold * 1000 + 10000) equilibrio.finishMirror(g, t, false);
    }
    equilibrio.drawMirror(g, t);
    say("", "");
    const st = g.trials.filter((x) => x.set === g.set);
    hud.score.textContent = `Posturas ${st.filter((x) => x.ok).length}/${st.length}`;
  },
  drawMirror(g, t) {
    const W = canvas.width, c = g.cfg, tg = g.mTgt, R = g.mref;
    if (g.mMsg && t < g.mMsg.until) text(W / 2, 70, g.mMsg.txt, 56, g.mMsg.ok ? "#c6ff3d" : "#feb2b2");
    if (!g.mpose) { if (!g.mMsg || t >= g.mMsg.until) text(W / 2, 70, "Prepárate…", 50); return; }
    if (tg) {
      const inP = g.mSim >= c.match, col = inP ? "#38a169" : "#22d3ee";
      const seg = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      // silueta con cuerpo: tronco relleno, miembros gruesos, contorno oscuro y blanco para que destaque sobre la cámara
      const w = Math.max(16, R.trunk * 0.2), hr = R.trunk * 0.22;
      const limbs = () => { for (const k of ["R", "L"]) { const s = tg[k]; seg(s.sh, s.el); seg(s.el, s.wr); seg(s.hp, s.kn); seg(s.kn, s.an); } };
      const torso = () => { ctx.beginPath(); ctx.moveTo(tg.R.sh.x, tg.R.sh.y); ctx.lineTo(tg.L.sh.x, tg.L.sh.y); ctx.lineTo(tg.L.hp.x, tg.L.hp.y); ctx.lineTo(tg.R.hp.x, tg.R.hp.y); ctx.closePath(); };
      const head = () => { ctx.beginPath(); ctx.arc(tg.head.x, tg.head.y, hr, 0, Math.PI * 2); };
      ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const [stroke, extra, alpha] of [["#0b0820", 12, 0.55], ["#ffffff", 6, 0.95], [col, 0, 0.8]]) {
        ctx.globalAlpha = alpha; ctx.strokeStyle = stroke; ctx.lineWidth = w + extra;
        limbs(); torso(); ctx.stroke(); head(); ctx.stroke();
      }
      ctx.globalAlpha = 0.8; ctx.fillStyle = col; torso(); ctx.fill(); head(); ctx.fill();
      ctx.restore();
      // articulaciones: verde si coinciden, rojo si no
      MIRROR_PTS.forEach(([k, j], i) => {
        if (g.mW[i] < 1.5 && (g.mPer?.[i] ?? 1) >= 0.6) return; // solo se marcan las importantes o las que fallan
        ctx.fillStyle = (g.mPer?.[i] ?? 0) >= 0.6 ? "#38a169" : "#e53e3e";
        ctx.beginPath(); ctx.arc(tg[k][j].x, tg[k][j].y, Math.max(9, R.trunk * 0.07), 0, Math.PI * 2); ctx.fill();
      });
    }
    // nombre de la postura, similitud y barra de tiempo sostenido
    text(W / 2, 50, g.mpose.label, 40);
    text(W / 2, 105, g.mSim == null ? "–" : `${Math.round(g.mSim)} %`, 56, g.mSim >= c.match ? "#c6ff3d" : "#fff");
    const bw = W * 0.4, bx = W / 2 - bw / 2, by = 140, frac = Math.min(1, g.m.hold / (c.hold * 1000));
    ctx.fillStyle = "#0008"; ctx.fillRect(bx, by, bw, 18);
    ctx.fillStyle = "#c6ff3d"; ctx.fillRect(mirrored ? bx + bw * (1 - frac) : bx, by, bw * frac, 18);
  },
  summarizeMirror(a) {
    const ok = a.filter((t) => t.ok), Ls = a.filter((t) => t.side < 0), Rs = a.filter((t) => t.side > 0);
    const simOf = (arr) => (arr.length ? mean(arr.map((t) => t.sim).filter((v) => v != null)) : null);
    const poses = {};
    for (const t of a) {
      const p = (poses[t.pose] ??= { label: t.label, n: 0, ok: 0, sims: [] });
      p.n++; if (t.ok) p.ok++; if (t.sim != null) p.sims.push(t.sim);
    }
    return {
      mN: a.length, mOk: ok.length, mPct: pct(ok.length, a.length), mSim: simOf(a), mMatchT: mean(ok.map((t) => t.tMatch).filter((v) => v != null)),
      mHold: mean(a.map((t) => t.hold)), mBreaks: mean(a.map((t) => t.breaks)),
      mPctL: Ls.length ? pct(Ls.filter((t) => t.ok).length, Ls.length) : null, mPctR: Rs.length ? pct(Rs.filter((t) => t.ok).length, Rs.length) : null,
      mSimL: simOf(Ls), mSimR: simOf(Rs),
      poses: Object.fromEntries(Object.entries(poses).map(([k, p]) => [k, { label: p.label, n: p.n, ok: p.ok, sim: p.sims.length ? mean(p.sims) : null }])),
    };
  },
  resultsMirror(s, m) {
    if (m.mN == null) return `<p class="empty">No se completó ninguna postura.</p>`;
    const a = equilibrio.asym(m, s.injured), c = s.cfg;
    return `
    <p class="muted">Espejo de posturas · sostener ${c.hold} s · exigencia ${c.match} %</p>
    <div class="stats">
      ${stat(pctTxt(m.mPct), `Posturas conseguidas (${m.mOk}/${m.mN})`)}
      ${stat(pctTxt(m.mSim), "Similitud media")}
      ${stat(m.mMatchT != null ? `${(m.mMatchT / 1000).toFixed(1)} s` : "–", "Tiempo hasta encajar la postura")}
      ${stat(m.mBreaks != null ? m.mBreaks.toFixed(1) : "–", "Salidas de la postura (media)")}
      ${m.mSimL != null || m.mSimR != null ? stat(a ? a.txt : "–", a ? a.label : "Asimetría") : ""}
    </div>
    ${m.mSimL != null || m.mSimR != null ? `<table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Conseguidas</td><td>${pctTxt(m.mPctL)}</td><td>${pctTxt(m.mPctR)}</td></tr>
      <tr><td>Similitud</td><td>${pctTxt(m.mSimL)}</td><td>${pctTxt(m.mSimR)}</td></tr>
    </table>` : ""}
    <h3>Por postura</h3>
    <div class="overflow"><table>
      <tr><th>Postura</th><th>Veces</th><th>Conseguidas</th><th>Similitud</th></tr>
      ${Object.values(m.poses).map((p) => `<tr><td>${esc(p.label)}</td><td>${p.n}</td><td>${p.ok}</td><td>${pctTxt(p.sim)}</td></tr>`).join("")}
    </table></div>
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Posturas</th><th>Similitud</th><th>Salidas</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${p.mOk ?? 0}/${p.mN ?? 0}</td><td>${pctTxt(p.mSim)}</td><td>${p.mBreaks != null ? p.mBreaks.toFixed(1) : "–"}</td></tr>`).join("")}
    </table>
    <p class="note">Izquierda/derecha = pierna de apoyo (posturas a una pierna) o pierna delantera (zancada). La similitud compara la posición de hombros, codos, muñecas, rodillas y tobillos con la silueta, desde la vista frontal; es orientativa.</p>`;
  },
  valgus(pose, s, shWpx) {
    const hip = P(pose[s > 0 ? L.rHip : L.lHip]), knee = P(pose[s > 0 ? L.rKnee : L.lKnee]), ank = P(pose[s > 0 ? L.rAnk : L.lAnk]);
    if (Math.abs(ank.y - hip.y) < 1) return 0;
    const exp = hip.x + (ank.x - hip.x) * ((knee.y - hip.y) / (ank.y - hip.y));
    const mid = (P(pose[L.lHip]).x + P(pose[L.rHip]).x) / 2;
    const inward = Math.sign(mid - hip.x) || 1;
    return ((knee.x - exp) * inward) / shWpx;
  },
  closeSet(g) {
    const a = g.acc, post = POSTURE[g.posture];
    g.trials.push({ set: g.set, posture: g.posture, stance: post.stance || 0,
      inZonePct: a.tot ? (100 * a.inZone) / a.tot : null, sway: a.tot ? (100 * a.dsum) / a.tot : null,
      pathPerS: a.tot ? (100 * a.path) / (a.tot / 1000) : null, touches: a.touches,
      valgusPct: a.tot ? (100 * a.valgus) / a.tot : null, dualN: a.dualN, dualOk: a.dualOk,
      ...(g.cfg.dual === "reach" ? { rN: a.rN, rOk: a.rOk, rT: a.rOk ? a.rT / a.rOk : null, rMax: a.rMax, rHand: a.rHand, rFoot: a.rFoot } : {}) });
  },
  onAbort(g) { if (g.cfg.dual === "mirror") return; if (g.phase === "hold" && g.acc?.tot > 3000) equilibrio.closeSet(g); },
  draw(g) {
    if (g.cfg.dual === "reach") return equilibrio.drawReach(g);
    // la zona se dibuja ampliada (radio fijo) para que se vea bien; el punto se escala igual
    const { hip, shWpx } = g.ref, z = 1.1 * shWpx, k = z / g.cfg.zone;
    const off = g.off || { x: 0, y: 0 };
    const d = Math.hypot(off.x, off.y), inZone = d <= g.cfg.zone;
    const sc = Math.min(1.6, d / g.cfg.zone) / (d / g.cfg.zone || 1); // limita el punto a 1,6 veces la zona
    ctx.lineWidth = 6; ctx.strokeStyle = inZone ? "#38a169" : "#e53e3e"; ctx.fillStyle = inZone ? "#38a16933" : "#e53e3e33";
    ctx.beginPath(); ctx.arc(hip.x, hip.y, z, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#f6e05e";
    ctx.beginPath(); ctx.arc(hip.x + off.x * k * sc, hip.y + off.y * k * sc, Math.max(10, z * 0.15), 0, Math.PI * 2); ctx.fill();
    const left = Math.max(0, Math.ceil((g.setEnd - now()) / 1000));
    text(hip.x, hip.y - z - 50, String(left), 70);
    if (g.touching) text(hip.x, hip.y + z + 50, "¡Pie al suelo!", 40, "#feb2b2");
  },
  drawReach(g) {
    const { hip, shWpx } = g.ref, t = now();
    const rc = g.reach;
    if (rc) {
      const left = Math.max(0, 1 - (t - rc.t0) / rc.limit);
      const col = rc.part === "hand" ? "#22d3ee" : "#c6ff3d";
      ctx.fillStyle = col + "55"; ctx.strokeStyle = col; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(rc.x, rc.y, rc.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(rc.x, rc.y, rc.r + 10, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2); ctx.stroke();
      text(rc.x, rc.y + 12, rc.part === "hand" ? "✋" : "🦶", Math.max(28, rc.r * 0.9));
    }
    const secs = Math.max(0, Math.ceil((g.setEnd - t) / 1000));
    text(hip.x, Math.max(60, g.ref.shY - g.ref.torso * 0.9), `${secs}`, 60);
    if (g.lvlMsgT && t - g.lvlMsgT < 1200) text(hip.x, hip.y, `¡Nivel ${g.lvl}!`, 56, "#c6ff3d");
    if (g.touching) text(hip.x, hip.y + 1.4 * shWpx, "¡Pie al suelo!", 40, "#feb2b2");
  },
  summarize(trials) {
    if (trials.some((t) => t.mirror)) return equilibrio.summarizeMirror(trials.filter((t) => t.mirror));
    const sets = trials.filter((t) => t.inZonePct != null);
    const avg = (f, arr = sets) => mean(arr.map(f).filter((v) => v != null));
    const Ls = sets.filter((t) => t.stance < 0), Rs = sets.filter((t) => t.stance > 0);
    const dn = sets.reduce((s, t) => s + t.dualN, 0), dok = sets.reduce((s, t) => s + t.dualOk, 0);
    return {
      sets: sets.length, inZonePct: avg((t) => t.inZonePct), sway: avg((t) => t.sway), pathPerS: avg((t) => t.pathPerS),
      touches: sets.reduce((s, t) => s + t.touches, 0), valgusPct: avg((t) => t.valgusPct),
      zoneL: Ls.length ? avg((t) => t.inZonePct, Ls) : null, zoneR: Rs.length ? avg((t) => t.inZonePct, Rs) : null,
      touchesL: Ls.reduce((s, t) => s + t.touches, 0), touchesR: Rs.reduce((s, t) => s + t.touches, 0),
      dualN: dn, dualPct: pct(dok, dn),
      ...(sets.some((t) => t.rN != null) ? (() => {
        const rs = sets.filter((t) => t.rN != null), sum = (f, a = rs) => a.reduce((x, t) => x + (f(t) || 0), 0);
        const rL = rs.filter((t) => t.stance < 0), rR = rs.filter((t) => t.stance > 0);
        return { rN: sum((t) => t.rN), rOk: sum((t) => t.rOk), rPct: pct(sum((t) => t.rOk), sum((t) => t.rN)), rT: avg((t) => t.rT, rs),
          rMax: Math.max(...rs.map((t) => t.rMax)), rPctL: rL.length ? pct(sum((t) => t.rOk, rL), sum((t) => t.rN, rL)) : null,
          rPctR: rR.length ? pct(sum((t) => t.rOk, rR), sum((t) => t.rN, rR)) : null };
      })() : {}),
    };
  },
  asym(m, inj) {
    if (m.mN != null) {
      if (m.mSimL == null || m.mSimR == null) return null;
      if (inj === "izq" || inj === "der") {
        const d = inj === "izq" ? m.mSimL - m.mSimR : m.mSimR - m.mSimL;
        return { v: d, txt: `${d > 0 ? "+" : ""}${Math.round(d)} pts`, label: `Similitud: lado lesionado (${inj}.) vs sano` };
      }
      const d = Math.abs(m.mSimL - m.mSimR);
      return { v: d, txt: `${Math.round(d)} pts`, label: "Diferencia de similitud entre lados" };
    }
    if (m.rN != null) {
      if (m.rPctL == null || m.rPctR == null) return null;
      if (inj === "izq" || inj === "der") {
        const d = inj === "izq" ? m.rPctL - m.rPctR : m.rPctR - m.rPctL;
        return { v: d, txt: `${d > 0 ? "+" : ""}${Math.round(d)} pts`, label: `Alcances: lesionado (${inj}.) vs sano` };
      }
      const d = Math.abs(m.rPctL - m.rPctR);
      return { v: d, txt: `${Math.round(d)} pts`, label: "Diferencia de alcances entre piernas" };
    }
    if (m.zoneL == null || m.zoneR == null) return null;
    if (inj === "izq" || inj === "der") {
      const d = inj === "izq" ? m.zoneL - m.zoneR : m.zoneR - m.zoneL;
      return { v: d, txt: `${d > 0 ? "+" : ""}${Math.round(d)} pts`, label: `En zona: lesionado (${inj}.) vs sano` };
    }
    const d = Math.abs(m.zoneL - m.zoneR);
    return { v: d, txt: `${Math.round(d)} pts`, label: "Diferencia en zona entre piernas" };
  },
  results(s) {
    const m = s.summary, a = equilibrio.asym(m, s.injured), mono = m.zoneL != null || m.zoneR != null;
    if (m.mN != null || s.cfg?.dual === "mirror") return equilibrio.resultsMirror(s, m);
    if (m.rN != null) return equilibrio.resultsReach(s, m, mono);
    return `
    <div class="stats">
      ${stat(pctTxt(m.inZonePct), "Tiempo dentro de la zona")}
      ${stat(m.sway != null ? Math.round(m.sway) : "–", "Oscilación media (% ancho de hombros)")}
      ${mono ? stat(a ? a.txt : "–", a ? a.label : "Asimetría") : stat(pctTxt(m.valgusPct), "Tiempo con rodilla hacia dentro")}
      ${m.dualN ? stat(pctTxt(m.dualPct), `Doble tarea (${m.dualN} estímulos)`) : ""}
    </div>
    ${mono ? `<table>
      <tr><th></th><th>Pierna izq.</th><th>Pierna der.</th></tr>
      <tr><td>En zona</td><td>${pctTxt(m.zoneL)}</td><td>${pctTxt(m.zoneR)}</td></tr>
      <tr><td>Apoyos del pie libre</td><td>${m.zoneL != null ? m.touchesL : "–"}</td><td>${m.zoneR != null ? m.touchesR : "–"}</td></tr>
    </table>` : ""}
    <h3>Por serie</h3>
    <div class="overflow"><table>
      <tr><th>Serie</th><th>Postura</th><th>En zona</th><th>Oscil.</th><th>Apoyos</th><th>Rodilla dentro</th>${m.dualN ? "<th>Doble tarea</th>" : ""}</tr>
      ${s.trials.map((t) => `<tr><td>${t.set}</td><td>${POSTURE[t.posture].label}</td><td>${pctTxt(t.inZonePct)}</td><td>${t.sway != null ? Math.round(t.sway) : "–"}</td><td>${t.stance ? t.touches : "–"}</td><td>${pctTxt(t.valgusPct)}</td>${m.dualN ? `<td>${t.dualOk}/${t.dualN}</td>` : ""}</tr>`).join("")}
    </table></div>
    <p class="note">"Rodilla hacia dentro" es un aviso orientativo desde la vista frontal, no una medición clínica.</p>`;
  },
  resultsReach(s, m, mono) {
    const KIND = { hmid: "Mano lateral", hhigh: "Mano arriba", hlow: "Mano abajo", flat: "Pie hacia fuera", fcross: "Pie cruzado" };
    return `
    <div class="stats">
      ${stat(pctTxt(m.rPct), `Alcances logrados (${m.rOk}/${m.rN})`)}
      ${stat(`${m.rMax} / 6`, "Nivel máximo alcanzado")}
      ${stat(ms(m.rT), "Tiempo medio por alcance")}
      ${stat(m.touches, "Apoyos del pie libre")}
    </div>
    ${mono ? `<table>
      <tr><th></th><th>Pierna izq.</th><th>Pierna der.</th></tr>
      <tr><td>Alcances logrados</td><td>${pctTxt(m.rPctL)}</td><td>${pctTxt(m.rPctR)}</td></tr>
      <tr><td>Apoyos del pie libre</td><td>${m.zoneL != null ? m.touchesL : "–"}</td><td>${m.zoneR != null ? m.touchesR : "–"}</td></tr>
    </table>` : ""}
    <h3>Por serie</h3>
    <div class="overflow"><table>
      <tr><th>Serie</th><th>Postura</th><th>Logrados</th><th>Nivel máx.</th><th>Tiempo</th><th>Apoyos</th><th>Rodilla dentro</th></tr>
      ${s.trials.map((t) => `<tr><td>${t.set}</td><td>${POSTURE[t.posture].label}</td><td>${t.rOk ?? "–"}/${t.rN ?? "–"}</td><td>${t.rMax ?? "–"}</td><td>${ms(t.rT)}</td><td>${t.stance ? t.touches : "–"}</td><td>${pctTxt(t.valgusPct)}</td></tr>`).join("")}
    </table></div>
    <p class="note">Niveles: 1 mano a los lados · 2 también arriba · 3 también abajo (sentadilla a una pierna) · 4 pie libre hacia fuera · 5 pie cruzado · 6 más lejos y más rápido. Sube de nivel con 3 aciertos seguidos y baja con 2 fallos.</p>`;
  },
  histMain: (m) => (m.mN != null ? `Espejo: ${pctTxt(m.mPct)} posturas · similitud ${pctTxt(m.mSim)}` : m.rN != null ? `${pctTxt(m.rPct)} alcances · nivel ${m.rMax}` : `${pctTxt(m.inZonePct)} en zona · oscil. ${m.sway != null ? Math.round(m.sway) : "–"}`),
  histDetail: (m) => (m.mN != null ? `Similitud I/D: ${pctTxt(m.mSimL)} / ${pctTxt(m.mSimR)} · salidas ${m.mBreaks != null ? m.mBreaks.toFixed(1) : "–"}` : m.rN != null ? `Alcances I/D: ${pctTxt(m.rPctL)} / ${pctTxt(m.rPctR)} · apoyos ${m.touches}` : m.zoneL != null || m.zoneR != null ? `En zona I/D: ${pctTxt(m.zoneL)} / ${pctTxt(m.zoneR)} · apoyos ${m.touches}` : `Rodilla dentro ${pctTxt(m.valgusPct)}`),
};

// ======================================================================
// JUEGO 4: ATERRIZAJE SUAVE (saltos)
// ======================================================================
const JUMP_POST = {
  bi: { label: "Bipodal", hint: "De pie sobre los dos pies, quieto" },
  "mono-izq": { label: "Pierna izquierda", hint: "Apoyado solo en la pierna IZQUIERDA, pie derecho levantado", stance: -1 },
  "mono-der": { label: "Pierna derecha", hint: "Apoyado solo en la pierna DERECHA, pie izquierdo levantado", stance: 1 },
};
const saltos = {
  name: "Aterrizaje suave",
  durationLabel: "Duración serie (s)",
  calibEachSet: true,
  presets: {
    inicial:    { duration: 30, sets: 3, rest: 60, jPosture: "bi", jMode: "signal", jWaitMin: 2.0, jWaitMax: 3.5 },
    intermedia: { duration: 30, sets: 4, rest: 60, jPosture: "mono-alt", jMode: "signal", jWaitMin: 1.8, jWaitMax: 3.0 },
    avanzada:   { duration: 20, sets: 4, rest: 60, jPosture: "bi", jMode: "cont", jWaitMin: 1.5, jWaitMax: 2.5 },
    vuelta:     { duration: 20, sets: 6, rest: 60, jPosture: "mono-alt", jMode: "cont", jWaitMin: 1.0, jWaitMax: 2.0 },
  },
  presetNames: { inicial: "Inicial: bipodal, salto a la señal", intermedia: "Intermedia: monopodal alternando, a la señal", avanzada: "Avanzada: saltos continuos bipodales", vuelta: "Vuelta al juego: saltos continuos monopodales" },
  readCfg: (f) => ({ posture: f.get("jPosture"), mode: f.get("jMode"), waitMin: +f.get("jWaitMin"), waitMax: Math.max(+f.get("jWaitMin"), +f.get("jWaitMax")) }),
  postureFor(g) { const p = g.cfg.posture; return p === "mono-alt" ? (g.set % 2 === 1 ? "mono-izq" : "mono-der") : p; },
  calibHintFor(g) { return JUMP_POST[saltos.postureFor(g)].hint; },
  calibCheck(g, pose) {
    const post = JUMP_POST[saltos.postureFor(g)];
    if (!post.stance) return true;
    const st = pose[post.stance > 0 ? L.rAnk : L.lAnk], fr = pose[post.stance > 0 ? L.lAnk : L.rAnk];
    return (st.y - fr.y) * canvas.height > 0.25 * g.shW * canvas.width;
  },
  calibFailMsg: "Levanta más el pie libre",
  afterCalib(g, pose) {
    g.calibWarn = "";
    g.posture = saltos.postureFor(g);
    const H = canvas.height, W = canvas.width, post = JUMP_POST[g.posture];
    const ankY = post.stance ? pose[post.stance > 0 ? L.rAnk : L.lAnk].y * H : Math.max(pose[L.lAnk].y, pose[L.rAnk].y) * H;
    g.jref = { floor: ankY, hipY: g.center.y * H, hipX: g.center.x * W, leg: Math.max(20, ankY - g.center.y * H), shWpx: g.center.shW * W };
  },
  footY(g, pose) {
    const post = JUMP_POST[g.posture], H = canvas.height;
    return post.stance ? pose[post.stance > 0 ? L.rAnk : L.lAnk].y * H : Math.max(pose[L.lAnk].y, pose[L.rAnk].y) * H;
  },
  startSet(g) {
    Object.assign(g, { phase: g.cfg.mode === "signal" ? "ready" : "free", air: false, readySince: null, land: null, lastLandT: null, goAt: null });
    if (g.cfg.mode === "cont") say("¡Salta!", "Saltos seguidos, aterriza suave");
  },
  update(g, t, pose) {
    const c = g.cfg, R = g.jref;
    if (t >= g.setEnd && g.phase !== "stick") { saltos.closeLanding(g, t); return endSet(); }
    if (pose) {
      const fy = saltos.footY(g, pose);
      const hip = { x: (pose[L.lHip].x + pose[L.rHip].x) / 2 * canvas.width, y: (pose[L.lHip].y + pose[L.rHip].y) / 2 * canvas.height };
      let up = R.floor - fy;
      const prev = g.jPrev; g.jPrev = { t, up };
      // el suelo de referencia sigue al atleta si se desplaza poco a poco hacia la cámara o alejándose (saltos seguidos)
      if (!g.air && up < 0.05 * R.leg) {
        const f2 = ema(R.floor, fy, g.dt, 800); R.hipY += f2 - R.floor; R.floor = f2; up = R.floor - fy;
      }
      // despegue y aterrizaje: instante interpolado entre fotogramas (la altura sale del tiempo de vuelo)
      if (!g.air && up > 0.07 * R.leg) {
        g.air = true; g.takeoffT = crossT(prev?.t, prev?.up, t, up, 0.07 * R.leg);
        g.airS = [{ t, up }]; g.groundT = prev?.t ?? t - 33;
        g.early = c.mode === "signal" && g.phase === "ready"; // saltó antes de la señal
        saltos.closeLanding(g, t); // cierra la medición del aterrizaje anterior (modo continuo)
        if (g.phase === "go") { g.rt = g.takeoffT - g.goAt; hideStim(); }
      }
      else if (g.air && up >= 0.03 * R.leg) g.airS.push({ t, up });
      if (g.air && t - g.takeoffT > 1500) {
        // "en el aire" demasiado tiempo: se movió del sitio, no saltó. Nuevo suelo de referencia.
        R.hipY += fy - R.floor; R.floor = fy; g.air = false; g.early = false;
      }
      else if (g.air && up < 0.03 * R.leg) {
        g.air = false;
        let landT = crossT(prev?.t, prev?.up, t, up, 0.03 * R.leg);
        const fit = saltos.fitFlight(g.airS, g.groundT, t, 0.07 * R.leg, 0.03 * R.leg);
        if (fit && Math.abs((fit.down - fit.up) - (landT - g.takeoffT)) < 0.25 * (landT - g.takeoffT)) { g.takeoffT = fit.up; landT = fit.down; } // ajuste coherente
        const flight = landT - g.takeoffT;
        if (g.early) {
          g.early = false;
          g.trials.push({ set: g.set, posture: g.posture, outcome: "anticip" });
          beep(220, 250); g.lastMsg = { txt: "¡Espera la señal!", until: t + 1500 };
          Object.assign(g, { readySince: null, goAt: null, lastTakeoffWasFromLand: false });
        } else if (flight >= 120 && flight <= 1200) {
          const contact = g.lastLandT != null && g.lastTakeoffWasFromLand && g.takeoffT - g.lastLandT < 1000 ? g.takeoffT - g.lastLandT : null;
          g.land = { t: landT, flight, h: (9.81 * (flight / 1000) ** 2 / 8) * 100, hipX0: hip.x, maxHipY: hip.y, maxValgus: 0, maxSway: 0, contactPrev: contact, rt: g.rt ?? null };
          g.lastLandT = landT; g.lastTakeoffWasFromLand = true; g.rt = null;
          if (c.mode === "signal") Object.assign(g, { phase: "stick", stickEnd: t + 1000 });
        }
      }
      // medición del aterrizaje (hasta 600 ms o hasta el siguiente despegue)
      if (g.land && !g.air) {
        const el = t - g.land.t;
        if (el <= 600) {
          g.land.maxHipY = Math.max(g.land.maxHipY, hip.y);
          const post = JUMP_POST[g.posture];
          const legs = post.stance ? [post.stance] : [-1, 1];
          g.land.maxValgus = Math.max(g.land.maxValgus, ...legs.map((s) => equilibrio.valgus(pose, s, R.shWpx)));
        }
        if (el <= 1000) g.land.maxSway = Math.max(g.land.maxSway, Math.abs(hip.x - g.land.hipX0) / R.shWpx);
        if (c.mode === "cont" && el > 1000) saltos.closeLanding(g, t);
      }
      if (c.mode === "cont" && !g.air && g.lastLandT != null && t - g.lastLandT > 1000) g.lastTakeoffWasFromLand = false;
    }
    switch (g.phase) {
      case "ready": {
        if (pose && !g.air) {
          g.readySince ??= t;
          say("Preparado…", JUMP_POST[g.posture].label);
          if (t - g.readySince > 400 && !g.goAt) { g.goAt = t + rand(c.waitMin, c.waitMax) * 1000; }
          if (g.goAt && t >= g.goAt) {
            stim.className = "show"; stim.style.background = "transparent"; stim.style.color = "#68d391"; stim.textContent = "⬆";
            beep(980, 120); say(""); g.phase = "go";
          }
        } else { g.readySince = null; }
        break;
      }
      case "go":
        if (!g.air && t - g.goAt > 2500) {
          g.trials.push({ set: g.set, posture: g.posture, outcome: "miss" });
          hideStim(); beep(220, 200); Object.assign(g, { phase: "ready", readySince: null, goAt: null });
        }
        break;
      case "stick":
        if (t >= g.stickEnd) { saltos.closeLanding(g, t); Object.assign(g, { phase: "ready", readySince: null, goAt: null }); }
        break;
    }
    const st = g.trials.filter((x) => x.set === g.set && x.outcome === "jump");
    const soft = st.filter((x) => x.soft).length;
    hud.score.textContent = `Saltos ${st.length} · suaves ${soft}`;
    if (pose) saltos.draw(g);
  },
  // Vuelo = parábola. Con los fotogramas en el aire se ajusta up(t) = a·t² + b·t + c y se buscan los instantes en que
  // cruza los umbrales de despegue y aterrizaje. Así el tiempo de vuelo no depende de los fps (con pocos fps, interpolar
  // en línea recta entre el último fotograma en el aire y el primero en el suelo alargaba el vuelo hasta un 15 %).
  fitFlight(S, tGround, tLand, thrUp, thrDown) {
    if (!S || S.length < 3) return null;
    const t0 = S[0].t, n = S.length;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
    for (const p of S) { const x = (p.t - t0) / 1000, x2 = x * x; s0++; s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2; y0 += p.up; y1 += p.up * x; y2 += p.up * x2; }
    // ecuaciones normales 3x3 (Cramer)
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const M = [[s4, s3, s2], [s3, s2, s1], [s2, s1, s0]], Y = [y2, y1, y0], D = det3(M);
    if (!n || Math.abs(D) < 1e-12) return null;
    const col = (k) => M.map((r, i) => r.map((v, j) => (j === k ? Y[i] : v)));
    const a = det3(col(0)) / D, b = det3(col(1)) / D, c = det3(col(2)) / D;
    if (!(a < 0)) return null;
    const roots = (thr) => { const d = b * b - 4 * a * (c - thr); if (d < 0) return null; const r = Math.sqrt(d); return [(-b + r) / (2 * a), (-b - r) / (2 * a)].sort((p, q) => p - q); };
    const ru = roots(thrUp), rd = roots(thrDown);
    if (!ru || !rd) return null;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    return { up: clamp(t0 + ru[0] * 1000, tGround, S[0].t), down: clamp(t0 + rd[1] * 1000, S[n - 1].t, tLand) };
  },
  closeLanding(g) {
    const L0 = g.land; if (!L0) return;
    g.land = null;
    const R = g.jref;
    const absorb = (100 * (L0.maxHipY - R.hipY)) / R.leg; // descenso de cadera tras aterrizar (% pierna)
    const valgus = L0.maxValgus > 0.2, stable = L0.maxSway < 0.5, softDepth = absorb >= 8;
    const soft = !valgus && stable && softDepth;
    g.trials.push({ set: g.set, posture: g.posture, stance: JUMP_POST[g.posture].stance || 0, outcome: "jump",
      h: L0.h, flight: L0.flight, contact: L0.contactPrev, absorb, valgus, sway: L0.maxSway, stable, soft, rt: L0.rt });
    flash(soft ? "#38a16966" : "#ed893666", true); setTimeout(hideStim, 250);
    beep(soft ? 1200 : 400, 90);
    const why = soft ? "¡Aterrizaje suave!" : valgus ? "Rodilla hacia dentro" : !softDepth ? "Aterrizaje rígido: flexiona más" : "Estabiliza el aterrizaje";
    g.lastMsg = { txt: `${Math.round(L0.h)} cm · ${why}`, until: now() + 1500 };
  },
  draw(g) {
    const R = g.jref, W = canvas.width;
    ctx.strokeStyle = "#ffffff55"; ctx.lineWidth = 3; ctx.setLineDash([10, 10]);
    ctx.beginPath(); ctx.moveTo(0, R.floor); ctx.lineTo(W, R.floor); ctx.stroke(); ctx.setLineDash([]);
    if (g.lastMsg && now() < g.lastMsg.until) text(R.hipX, Math.max(60, R.hipY - R.leg * 1.4), g.lastMsg.txt, 44);
  },
  summarize(trials) {
    const j = trials.filter((t) => t.outcome === "jump"), miss = trials.filter((t) => t.outcome === "miss").length, anticip = trials.filter((t) => t.outcome === "anticip").length;
    const by = (s) => j.filter((t) => t.stance === s);
    const hL = mean(by(-1).map((t) => t.h)), hR = mean(by(1).map((t) => t.h));
    const contacts = j.map((t) => t.contact).filter((v) => v != null);
    const rsi = j.filter((t) => t.contact).map((t) => (t.h / 100) / (t.contact / 1000));
    return {
      jumps: j.length, misses: miss, anticip, h: mean(j.map((t) => t.h)), hMax: j.length ? Math.max(...j.map((t) => t.h)) : null,
      softPct: pct(j.filter((t) => t.soft).length, j.length), valgusPct: pct(j.filter((t) => t.valgus).length, j.length),
      absorb: mean(j.map((t) => t.absorb)), stablePct: pct(j.filter((t) => t.stable).length, j.length),
      contact: mean(contacts), rsi: mean(rsi), rt: mean(j.map((t) => t.rt).filter((v) => v != null)),
      hL, hR, softL: pct(by(-1).filter((t) => t.soft).length, by(-1).length), softR: pct(by(1).filter((t) => t.soft).length, by(1).length),
      nL: by(-1).length, nR: by(1).length,
    };
  },
  asym(m, inj) {
    if (m.hL == null || m.hR == null) return null;
    if (inj === "izq" || inj === "der") {
      const v = (100 * (inj === "izq" ? m.hL : m.hR)) / (inj === "izq" ? m.hR : m.hL);
      return { v, txt: `${Math.round(v)} %`, label: "LSI altura (lesionada / sana)" };
    }
    const v = (100 * Math.min(m.hL, m.hR)) / Math.max(m.hL, m.hR);
    return { v, txt: `${Math.round(v)} %`, label: "Simetría de altura entre piernas" };
  },
  results(s) {
    const m = s.summary, a = saltos.asym(m, s.injured), cm = (v) => (v == null ? "–" : `${v.toFixed(1)} cm`);
    const mono = m.nL || m.nR;
    return `
    <div class="stats">
      ${stat(m.jumps, `Saltos${m.misses ? ` · ${m.misses} sin respuesta` : ""}${m.anticip ? ` · ${m.anticip} antes de la señal` : ""}`)}
      ${stat(cm(m.h), `Altura media · máx. ${cm(m.hMax)}`)}
      ${stat(pctTxt(m.softPct), "Aterrizajes suaves")}
      ${mono ? stat(a ? a.txt : "–", a ? a.label : "Simetría") : stat(pctTxt(m.valgusPct), "Aterrizajes con rodilla hacia dentro")}
      ${m.contact != null ? stat(ms(m.contact), `Tiempo de contacto · RSI ${m.rsi != null ? m.rsi.toFixed(2) : "–"}`) : ""}
      ${m.rt != null ? stat(ms(m.rt), "Reacción a la señal") : ""}
    </div>
    <table>
      <tr><th>Calidad del aterrizaje</th><th></th></tr>
      <tr><td>Rodilla hacia dentro</td><td>${pctTxt(m.valgusPct)} de los saltos</td></tr>
      <tr><td>Amortiguación (bajada de cadera)</td><td>${m.absorb != null ? Math.round(m.absorb) + " % de la pierna" : "–"}</td></tr>
      <tr><td>Estable en 1 s</td><td>${pctTxt(m.stablePct)}</td></tr>
    </table>
    ${mono ? `<h3>Por pierna</h3><table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Saltos</td><td>${m.nL}</td><td>${m.nR}</td></tr>
      <tr><td>Altura</td><td>${cm(m.hL)}</td><td>${cm(m.hR)}</td></tr>
      <tr><td>Suaves</td><td>${pctTxt(m.softL)}</td><td>${pctTxt(m.softR)}</td></tr>
    </table>` : ""}
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Saltos</th><th>Altura</th><th>Suaves</th><th>Rodilla dentro</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${p.jumps}</td><td>${cm(p.h)}</td><td>${pctTxt(p.softPct)}</td><td>${pctTxt(p.valgusPct)}</td></tr>`).join("")}
    </table>
    <p class="note">Altura estimada por el tiempo de vuelo. Suave = sin rodilla hacia dentro, con flexión al aterrizar (bajada de cadera ≥ 8 % de la pierna) y estable durante 1 s. Valores orientativos.</p>`;
  },
  histMain: (m) => `${m.jumps} saltos · ${m.h != null ? m.h.toFixed(1) : "–"} cm`,
  histDetail: (m) => `Suaves ${pctTxt(m.softPct)} · rodilla dentro ${pctTxt(m.valgusPct)}`,
};

// ======================================================================
// JUEGO 5: ESQUIVA
// ======================================================================
const esquiva = {
  name: "Esquiva",
  durationLabel: "Duración serie (s)",
  mirrorView: true,
  presets: {
    inicial:    { duration: 30, sets: 3, rest: 45, xTypes: "side", xSpeed: "2.2", xGapMin: 1.5, xGapMax: 2.5 },
    intermedia: { duration: 40, sets: 3, rest: 45, xTypes: "mix", xSpeed: "1.6", xGapMin: 1.0, xGapMax: 2.0 },
    avanzada:   { duration: 40, sets: 4, rest: 40, xTypes: "mix", xSpeed: "1.2", xGapMin: 0.6, xGapMax: 1.4 },
    vuelta:     { duration: 45, sets: 4, rest: 40, xTypes: "mix", xSpeed: "0.9", xGapMin: 0.4, xGapMax: 1.0 },
  },
  presetNames: { inicial: "Inicial: solo laterales, lento", intermedia: "Intermedia: mixto", avanzada: "Avanzada: mixto rápido", vuelta: "Vuelta al juego: muy rápido" },
  readCfg: (f) => ({ types: f.get("xTypes"), speed: +f.get("xSpeed"), gapMin: +f.get("xGapMin"), gapMax: Math.max(+f.get("xGapMin"), +f.get("xGapMax")) }),
  calibHint: "De pie, quieto y de frente a la cámara",
  afterCalib(g) {
    g.calibWarn = "";
    const W = canvas.width, H = canvas.height, C = g.center;
    g.xref = { noseY: C.noseY * H, hipY: C.hipY * H, shWpx: C.shW * W, head: Math.max(20, (C.hipY - C.noseY) * H) };
  },
  startSet(g) { Object.assign(g, { phase: "gap", nextAt: now() + 1000, obj: null, streak: 0 }); },
  spawn(g, t, pose) {
    const c = g.cfg, R = g.xref, W = canvas.width;
    const type = c.types === "mix" ? pick(["duck", "side", "side"]) : c.types;
    const hipX = (pose[L.lHip].x + pose[L.rHip].x) / 2 * W;
    const nose = pose[L.nose].y * canvas.height;
    g.obj = { type, t0: t, T: c.speed * 1000, x: hipX, startHipX: hipX, startNose: nose, moveT: null, duck: 0, side: 0, mv: 0, pt: null };
    beep(type === "duck" ? 500 : 760, 80);
    g.phase = "incoming";
  },
  update(g, t, pose) {
    const R = g.xref, W = canvas.width, H = canvas.height;
    if (g.phase === "gap") {
      if (t >= g.setEnd) return endSet();
      // espera a que esté de pie antes del siguiente objeto
      const upright = pose && (pose[L.nose].y * H - R.noseY) / R.head < 0.15;
      if (!pose) say("", t - g.lastPoseT > 600 ? "No te veo: vuelve al centro" : "");
      else if (!upright) say("", "Ponte de pie");
      else say("");
      if (pose && upright && t >= g.nextAt) esquiva.spawn(g, t, pose);
    } else if (g.phase === "incoming") {
      const o = g.obj, el = t - o.t0;
      if (pose) {
        // se guarda la última posición vista: si al esquivar sale del cuadro, se juzga con lo último que se vio
        const hipX = (pose[L.lHip].x + pose[L.rHip].x) / 2 * W, nose = pose[L.nose].y * H;
        o.duck = (nose - R.noseY) / R.head;
        o.side = Math.abs(hipX - o.x) / R.shWpx;
        const mv = o.type === "duck" ? (nose - o.startNose) / R.head / 0.1 : Math.abs(hipX - o.startHipX) / R.shWpx / 0.3; // 1 = empieza a moverse
        if (o.moveT === null && mv > 1) { o.moveT = Math.max(0, crossT(o.pt, o.mv, t, mv, 1) - o.t0); o.dir = Math.sign(-(hipX - o.startHipX)); } // +1 = hacia la derecha del atleta
        o.mv = mv; o.pt = t;
      }
      if (el >= o.T) {
        const ok = o.type === "duck" ? o.duck > 0.3 : o.side > 0.9;
        g.trials.push({ set: g.set, type: o.type, outcome: ok ? "dodge" : "hit", rt: o.moveT, dir: o.type === "side" ? o.dir || 0 : 0 });
        g.streak = ok ? g.streak + 1 : 0;
        flash(ok ? "#38a16966" : "#e53e3e99", true); setTimeout(hideStim, 220);
        beep(ok ? 1200 : 180, ok ? 80 : 300);
        Object.assign(g, { phase: "gap", obj: null, nextAt: t + rand(g.cfg.gapMin, g.cfg.gapMax) * 1000 });
      }
    }
    if (g.phase === "incoming" && t >= g.setEnd + 3000) { g.obj = null; return endSet(); }
    esquiva.draw(g, t);
    const st = g.trials.filter((x) => x.set === g.set);
    hud.score.textContent = `✓ ${st.filter((x) => x.outcome === "dodge").length}  ✗ ${st.filter((x) => x.outcome === "hit").length}${g.streak > 2 ? `  🔥${g.streak}` : ""}`;
  },
  draw(g, t) {
    const o = g.obj; if (!o) return;
    const R = g.xref, W = canvas.width, p = Math.min(1, (t - o.t0) / o.T);
    if (o.type === "duck") {
      // barra a la altura de la cabeza que se acerca (se hace más gruesa y opaca)
      const y = R.noseY, th = 8 + p * R.head * 0.35;
      ctx.fillStyle = `rgba(229,62,62,${0.25 + 0.7 * p})`;
      ctx.fillRect(0, y - th / 2, W, th);
      text(W / 2, y - th / 2 - 30, "¡AGÁCHATE!", 36 + p * 20, "#feb2b2");
    } else {
      // bola que cae sobre la posición del atleta
      const r = R.shWpx * (0.35 + 0.35 * p), y = 20 + (R.noseY - 20) * p;
      ctx.fillStyle = `rgba(237,137,54,${0.5 + 0.5 * p})`; ctx.strokeStyle = "#fff"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(o.x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(237,137,54,.5)"; ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(o.x - 0.9 * R.shWpx, 0); ctx.lineTo(o.x - 0.9 * R.shWpx, canvas.height); ctx.moveTo(o.x + 0.9 * R.shWpx, 0); ctx.lineTo(o.x + 0.9 * R.shWpx, canvas.height); ctx.stroke();
      ctx.setLineDash([]);
    }
  },
  summarize(trials) {
    const d = trials.filter((t) => t.outcome === "dodge");
    const by = (f) => { const a = trials.filter(f); return { n: a.length, pct: pct(a.filter((t) => t.outcome === "dodge").length, a.length), rt: mean(a.filter((t) => t.outcome === "dodge" && t.rt != null).map((t) => t.rt)) }; };
    const duck = by((t) => t.type === "duck"), side = by((t) => t.type === "side");
    const sl = by((t) => t.type === "side" && t.dir < 0), sr = by((t) => t.type === "side" && t.dir > 0);
    return {
      total: trials.length, dodged: d.length, dodgePct: pct(d.length, trials.length), rt: mean(d.filter((t) => t.rt != null).map((t) => t.rt)),
      duckN: duck.n, duckPct: duck.pct, duckRt: duck.rt, sideN: side.n, sidePct: side.pct, sideRt: side.rt,
      toL: sl.n, toR: sr.n, rtL: sl.rt, rtR: sr.rt,
    };
  },
  asym: (m, inj) => timeAsym(m.rtL, m.rtR, inj),
  results(s) {
    const m = s.summary, a = esquiva.asym(m, s.injured);
    return `
    <div class="stats">
      ${stat(pctTxt(m.dodgePct), `Esquivados (${m.dodged}/${m.total})`)}
      ${stat(ms(m.rt), "Reacción media")}
      ${stat(a ? a.txt : "–", a ? a.label + " (reacción)" : "Asimetría")}
    </div>
    <table>
      <tr><th>Tipo</th><th>Objetos</th><th>Esquivados</th><th>Reacción</th></tr>
      ${m.duckN ? `<tr><td>Agacharse</td><td>${m.duckN}</td><td>${pctTxt(m.duckPct)}</td><td>${ms(m.duckRt)}</td></tr>` : ""}
      ${m.sideN ? `<tr><td>Lateral</td><td>${m.sideN}</td><td>${pctTxt(m.sidePct)}</td><td>${ms(m.sideRt)}</td></tr>` : ""}
    </table>
    ${m.sideN ? `<h3>Esquivas laterales por dirección</h3><table>
      <tr><th></th><th>Hacia la izquierda</th><th>Hacia la derecha</th></tr>
      <tr><td>Veces</td><td>${m.toL}</td><td>${m.toR}</td></tr>
      <tr><td>Reacción</td><td>${ms(m.rtL)}</td><td>${ms(m.rtR)}</td></tr>
    </table><p class="note">Si siempre esquiva hacia el mismo lado, puede estar evitando cargar la pierna lesionada.</p>` : ""}
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Esquivados</th><th>Reacción</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${pctTxt(p.dodgePct)}</td><td>${ms(p.rt)}</td></tr>`).join("")}
    </table>`;
  },
  histMain: (m) => `${pctTxt(m.dodgePct)} esquivados · ${ms(m.rt)}`,
  histDetail: (m) => `Hacia izq./der.: ${m.toL} / ${m.toR}`,
};

// ======================================================================
// JUEGO 6: CONOS DE COLORES (reacción multidireccional)
// ======================================================================
// Disposición en cruz alrededor del atleta (mirando a la pantalla):
// azul = izquierda, amarillo = derecha, verde = adelante (hacia la pantalla), rojo = atrás
const CONES = {
  azul:     { name: "Azul", color: "#2b6cb0", dir: "izq" },
  amarillo: { name: "Amarillo", color: "#ecc94b", dir: "der" },
  verde:    { name: "Verde", color: "#2f855a", dir: "adelante" },
  rojo:     { name: "Rojo", color: "#c53030", dir: "atras" },
};
const DIR_NAME = { izq: "izquierda", der: "derecha", adelante: "adelante", atras: "atrás" };
const conos = {
  name: "Conos de colores",
  durationLabel: "Duración serie (s)",
  whiteBg: true,
  presets: {
    inicial:    { duration: 30, sets: 3, rest: 60, cCones: "2", cWaitMin: 2.0, cWaitMax: 3.5, cMaxResp: 2.5, cMode: "camera", cCheckDir: true },
    intermedia: { duration: 40, sets: 4, rest: 60, cCones: "4", cWaitMin: 1.5, cWaitMax: 3.0, cMaxResp: 2.0, cMode: "camera", cCheckDir: true },
    avanzada:   { duration: 40, sets: 5, rest: 50, cCones: "4", cWaitMin: 0.8, cWaitMax: 2.0, cMaxResp: 1.5, cMode: "camera", cCheckDir: true },
    vuelta:     { duration: 45, sets: 5, rest: 45, cCones: "4", cWaitMin: 0.5, cWaitMax: 1.5, cMaxResp: 1.2, cMode: "camera", cCheckDir: true },
  },
  presetNames: { inicial: "Inicial: 2 conos laterales, lento", intermedia: "Intermedia: 4 conos", avanzada: "Avanzada: 4 conos, rápido", vuelta: "Vuelta al juego: 4 conos, muy rápido" },
  readCfg: (f) => ({ cones: f.get("cCones"), waitMin: +f.get("cWaitMin"), waitMax: Math.max(+f.get("cWaitMin"), +f.get("cWaitMax")),
    maxResp: +f.get("cMaxResp"), mode: f.get("cMode"), checkDir: !!f.get("cCheckDir"), showTime: +f.get("cShowTime") }),
  noCamera: (cfg) => cfg.mode === "screen",
  calibHint: "De pie en el centro de la cruz de conos, mirando a la pantalla",
  afterCalib(g) { g.calibWarn = ""; },
  colorsFor: (c) => (c.cones === "2" ? ["azul", "amarillo"] : ["azul", "amarillo", "verde", "rojo"]),
  startSet(g) {
    Object.assign(g, { phase: g.cfg.mode === "screen" ? "waiting" : "toCenter", centerSince: null, stimAt: now() + rand(g.cfg.waitMin, g.cfg.waitMax) * 1000, lastColor: null });
  },
  // desplazamiento respecto a la calibración: dx en anchos de hombro (+ = derecha del atleta), escala (>1 = más cerca de la pantalla)
  // La escala usa lo mayor entre el ancho de hombros y la altura del tronco: al girar el cuerpo para salir hacia un cono
  // lateral, los hombros se ven estrechos (antes eso se leía como "va hacia atrás" y daba error de dirección).
  offset(g, pose) {
    const C = g.center, torso = (pose[L.lHip].y + pose[L.rHip].y - pose[L.lSh].y - pose[L.rSh].y) / 2;
    return { dx: -(g.hipX - C.x) / C.shW, sc: Math.max(g.shW / C.shW, torso / Math.max(0.01, C.hipY - C.shY)) };
  },
  // cuánto se ha salido del centro (1 = empieza a moverse)
  excursion: (o) => Math.max(Math.abs(o.dx) / 0.3, Math.abs(o.sc - 1) / 0.07),
  dirOf(o) {
    const lat = Math.abs(o.dx) / 0.8, dep = Math.abs(o.sc - 1) / 0.18;
    if (Math.max(lat, dep) < 1) return null;
    return lat >= dep ? (o.dx > 0 ? "der" : "izq") : (o.sc > 1 ? "adelante" : "atras");
  },
  pickColor(g) {
    const cols = conos.colorsFor(g.cfg).filter((k) => k !== g.lastColor || Math.random() < 0.25);
    return pick(cols.length ? cols : conos.colorsFor(g.cfg));
  },
  show(color) { stim.className = "show full"; stim.style.background = CONES[color].color; stim.textContent = ""; },
  update(g, t, pose) {
    const c = g.cfg, cam = c.mode !== "screen";
    let o = null;
    const prev = { t: g.oT, e: g.o ? conos.excursion(g.o) : null };
    if (cam && pose && g.center) {
      const r = conos.offset(g, pose);
      g.o = g.o ? { dx: ema(g.o.dx, r.dx, g.dt, 35), sc: ema(g.o.sc, r.sc, g.dt, 35) } : r; o = g.o; g.oT = t;
    }
    const lost = cam && t - g.lastPoseT > 1000;
    const inCenter = o && Math.abs(o.dx) < 0.5 && Math.abs(o.sc - 1) < 0.1;
    switch (g.phase) {
      case "toCenter":
        if (t >= g.setEnd) return endSet();
        if (lost) { say("No te veo", "Vuelve al centro"); g.centerSince = null; break; }
        if (inCenter) {
          g.centerSince ??= t; say("");
          if (t - g.centerSince > 300) Object.assign(g, { phase: "waiting", stimAt: t + rand(c.waitMin, c.waitMax) * 1000 });
        } else { g.centerSince = null; say("Vuelve al centro"); }
        break;
      case "waiting":
        if (t >= g.setEnd) return endSet();
        if (cam && o && !inCenter && (Math.abs(o.dx) > 0.6 || Math.abs(o.sc - 1) > 0.12)) {
          g.trials.push({ set: g.set, outcome: "anticip" });
          say("¡Espera el color!"); beep(220, 200);
          Object.assign(g, { phase: "toCenter", centerSince: null }); break;
        }
        if (t >= g.stimAt) {
          const color = conos.pickColor(g); g.lastColor = color;
          conos.show(color); beep(980, 110);
          Object.assign(g, { phase: "stim", t0: t, trial: { set: g.set, color, dir: CONES[color].dir }, moveT: null, firstDir: null, leftAt: null });
        }
        break;
      case "stim": {
        const el = t - g.t0, tr = g.trial;
        if (!cam) {
          if (el >= c.showTime * 1000) {
            g.trials.push({ ...tr, outcome: "shown" }); hideStim();
            Object.assign(g, { phase: "waiting", stimAt: t + rand(c.waitMin, c.waitMax) * 1000 });
          }
          break;
        }
        // sin detección (se salió del cuadro o lo tapó alguien) los tiempos límite siguen corriendo
        if (!o) {
          if (!g.firstDir && el >= c.maxResp * 1000) {
            g.trials.push({ ...tr, outcome: "miss", rt: g.moveT }); hideStim(); beep(220, 200);
            Object.assign(g, { phase: "toCenter", centerSince: null });
          } else if (g.firstDir && el > 8000) {
            g.trials.push({ ...tr, outcome: "hit", rt: g.moveT ?? g.reachT, trip: null, went: g.firstDir });
            Object.assign(g, { phase: "toCenter", centerSince: null });
          }
          break;
        }
        if (g.moveT === null && conos.excursion(o) > 1) g.moveT = Math.max(0, crossT(prev.t, prev.e, t, conos.excursion(o), 1) - g.t0);
        const d = conos.dirOf(o);
        if (d && !g.firstDir) {
          g.firstDir = d; g.reachT = el;
          if (c.checkDir && d !== tr.dir) {
            g.trials.push({ ...tr, outcome: "error", rt: g.moveT, went: d });
            stim.style.background = "#000"; beep(220, 250);
            Object.assign(g, { phase: "toCenter", centerSince: null }); setTimeout(hideStim, 300); break;
          }
          hideStim(); // el color desaparece al salir: debe volver al centro
        }
        if (g.firstDir && inCenter) {
          g.trials.push({ ...tr, outcome: "hit", rt: g.moveT ?? g.reachT, trip: el, went: g.firstDir });
          beep(1200, 80);
          Object.assign(g, { phase: "toCenter", centerSince: t }); break;
        }
        if (!g.firstDir && el >= c.maxResp * 1000) {
          g.trials.push({ ...tr, outcome: "miss", rt: g.moveT });
          hideStim(); beep(220, 200);
          Object.assign(g, { phase: "toCenter", centerSince: null });
        }
        if (g.firstDir && el > 8000) { // no volvió al centro
          g.trials.push({ ...tr, outcome: "hit", rt: g.moveT ?? g.reachT, trip: null, went: g.firstDir });
          Object.assign(g, { phase: "toCenter", centerSince: null });
        }
        break;
      }
    }
    const st = g.trials.filter((x) => x.set === g.set);
    hud.score.textContent = cam ? `✓ ${st.filter((x) => x.outcome === "hit").length}  ✗ ${st.filter((x) => ["error", "miss", "anticip"].includes(x.outcome)).length}` : `Estímulos ${st.length}`;
  },
  summarize(trials) {
    const real = trials.filter((t) => ["hit", "error", "miss"].includes(t.outcome)), hits = real.filter((t) => t.outcome === "hit");
    const byDir = {};
    for (const d of ["izq", "der", "adelante", "atras"]) {
      const a = real.filter((t) => t.dir === d); if (!a.length) continue;
      const h = a.filter((t) => t.outcome === "hit");
      byDir[d] = { n: a.length, hitPct: pct(h.length, a.length), rt: mean(h.map((t) => t.rt).filter((v) => v != null)), trip: mean(h.map((t) => t.trip).filter((v) => v != null)) };
    }
    return {
      total: real.length, hits: hits.length, errors: real.filter((t) => t.outcome === "error").length, misses: real.filter((t) => t.outcome === "miss").length,
      hitPct: pct(hits.length, real.length), rt: mean(hits.map((t) => t.rt).filter((v) => v != null)),
      trip: mean(hits.map((t) => t.trip).filter((v) => v != null)),
      rtL: byDir.izq?.rt ?? null, rtR: byDir.der?.rt ?? null, byDir,
      anticip: trials.filter((t) => t.outcome === "anticip").length, shown: trials.filter((t) => t.outcome === "shown").length,
    };
  },
  asym: (m, inj) => timeAsym(m.rtL, m.rtR, inj),
  results(s) {
    const m = s.summary;
    if (s.cfg.mode === "screen") return `<div class="stats">${stat(m.shown, "Estímulos mostrados")}</div><p class="note">Modo solo pantalla: sin medición. Usa el modo con cámara para medir la reacción.</p>`;
    const a = conos.asym(m, s.injured);
    const colorOf = Object.fromEntries(Object.entries(CONES).map(([k, v]) => [v.dir, k]));
    return `
    <div class="stats">
      ${stat(ms(m.rt), "Tiempo de reacción medio")}
      ${stat(pctTxt(m.hitPct), `Aciertos (${m.hits}/${m.total})`)}
      ${stat(ms(m.trip), "Ida y vuelta al centro")}
      ${stat(a ? a.txt : "–", a ? a.label + " (reacción)" : "Asimetría")}
    </div>
    <table>
      <tr><th>Cono</th><th>Estímulos</th><th>Aciertos</th><th>Reacción</th><th>Ida y vuelta</th></tr>
      ${Object.entries(m.byDir).map(([d, r]) => `<tr><td><span class="dot" style="background:${CONES[colorOf[d]].color}"></span>${CONES[colorOf[d]].name} (${DIR_NAME[d]})</td><td>${r.n}</td><td>${pctTxt(r.hitPct)}</td><td>${ms(r.rt)}</td><td>${ms(r.trip)}</td></tr>`).join("")}
    </table>
    <h3>Por serie</h3>
    <table>
      <tr><th>Serie</th><th>Reacción</th><th>Aciertos</th><th>Errores</th><th>Sin resp.</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${ms(p.rt)}</td><td>${pctTxt(p.hitPct)}</td><td>${p.errors}</td><td>${p.misses}</td></tr>`).join("")}
    </table>
    <p class="note">Reacción = desde que cambia el color hasta que el atleta empieza a moverse. Errores de dirección: ${m.errors} · Sin respuesta: ${m.misses} · Salidas anticipadas: ${m.anticip}. Adelante y atrás se detectan peor que los laterales con una sola cámara.</p>`;
  },
  histMain: (m) => (m.shown && !m.total ? `${m.shown} estímulos (sin cámara)` : `Reacción ${ms(m.rt)} · ${pctTxt(m.hitPct)} aciertos`),
  histDetail: (m) => `Reacción I/D: ${ms(m.rtL)} / ${ms(m.rtR)}`,
};

// ======================================================================
// JUEGO 7: SENTADILLA CON TEMPO
// ======================================================================
// Profundidad = bajada de la cadera respecto a la distancia cadera-rodilla de pie (100 % ≈ cadera a la altura de la rodilla).
const SQ_POST = {
  bi: { label: "Bipodal", hint: "De pie, pies al ancho de caderas, de frente a la cámara" },
  "mono-izq": { label: "Pierna izquierda", hint: "Apoyado solo en la pierna IZQUIERDA, pie derecho levantado", stance: -1 },
  "mono-der": { label: "Pierna derecha", hint: "Apoyado solo en la pierna DERECHA, pie izquierdo levantado", stance: 1 },
};
const SQ_PHASE = { ecc: ["BAJA", "#22d3ee"], pause: ["AGUANTA", "#f6e05e"], con: ["SUBE", "#c6ff3d"], top: ["ARRIBA", "#ffffff"] };
const tempo = {
  name: "Sentadilla con tempo",
  durationLabel: "Repeticiones por serie",
  durationRange: [1, 30],
  calibEachSet: true,
  presets: {
    inicial:    { duration: 6, sets: 3, rest: 60, sqPosture: "bi", sqDepth: "70", sqEcc: 3, sqPause: 1, sqCon: 1, sqTop: 1.5 },
    intermedia: { duration: 8, sets: 3, rest: 60, sqPosture: "bi", sqDepth: "100", sqEcc: 3, sqPause: 1, sqCon: 1, sqTop: 1 },
    tendon:     { duration: 6, sets: 4, rest: 90, sqPosture: "bi", sqDepth: "70", sqEcc: 3, sqPause: 0, sqCon: 3, sqTop: 1 },
    avanzada:   { duration: 6, sets: 4, rest: 60, sqPosture: "mono-alt", sqDepth: "40", sqEcc: 3, sqPause: 1, sqCon: 1, sqTop: 1.5 },
    vuelta:     { duration: 6, sets: 4, rest: 60, sqPosture: "mono-alt", sqDepth: "70", sqEcc: 4, sqPause: 2, sqCon: 1, sqTop: 1.5 },
  },
  presetNames: {
    inicial: "Inicial: bipodal 3-1-1, media sentadilla", intermedia: "Intermedia: bipodal 3-1-1, paralela",
    tendon: "Tendón: lenta 3-0-3, media sentadilla", avanzada: "Avanzada: a una pierna 3-1-1, cuarto",
    vuelta: "Vuelta al juego: a una pierna 4-2-1, media",
  },
  readCfg: (f) => ({ posture: f.get("sqPosture"), depth: +f.get("sqDepth"), ecc: +f.get("sqEcc"), pause: +f.get("sqPause"), con: +f.get("sqCon"), top: +f.get("sqTop") }),
  postureFor(g) { const p = g.cfg.posture; return p === "mono-alt" ? (g.set % 2 === 1 ? "mono-izq" : "mono-der") : p; },
  calibHintFor(g) { return SQ_POST[tempo.postureFor(g)].hint; },
  calibCheck(g, pose) {
    const post = SQ_POST[tempo.postureFor(g)];
    if (!post.stance) return true;
    const st = pose[post.stance > 0 ? L.rAnk : L.lAnk], fr = pose[post.stance > 0 ? L.lAnk : L.rAnk];
    return (st.y - fr.y) * canvas.height > 0.25 * g.shW * canvas.width;
  },
  calibFailMsg: "Levanta más el pie libre",
  afterCalib(g, pose) {
    g.calibWarn = "";
    g.posture = tempo.postureFor(g);
    const H = canvas.height, W = canvas.width, post = SQ_POST[g.posture], hipY = g.center.y * H;
    const kneeY = post.stance ? pose[post.stance > 0 ? L.rKnee : L.lKnee].y * H : ((pose[L.lKnee].y + pose[L.rKnee].y) / 2) * H;
    g.sq = { hipY, hipX: g.center.x * W, thigh: Math.max(20, kneeY - hipY), shWpx: g.center.shW * W, shY: g.center.shY * H };
  },
  // guía del ritmo: fase actual, profundidad esperada y segundos que quedan de la fase
  guide(g, t) {
    const c = g.cfg, el = ((t - g.setStart) / 1000) % g.cycle;
    const e1 = c.ecc, e2 = e1 + c.pause, e3 = e2 + c.con;
    if (el < e1) return { ph: "ecc", depth: (c.depth * el) / c.ecc, left: e1 - el };
    if (el < e2) return { ph: "pause", depth: c.depth, left: e2 - el };
    if (el < e3) return { ph: "con", depth: c.depth * (1 - (el - e2) / c.con), left: e3 - el };
    return { ph: "top", depth: 0, left: g.cycle - el };
  },
  startSet(g) {
    const c = g.cfg, cycle = c.ecc + c.pause + c.con + c.top;
    Object.assign(g, { phase: "squat", cycle, reps: 0, rep: null, sqBuf: [], sqD: 0, lastPh: null, lastMsg: null, finishAt: null,
      setEnd: g.setStart + cycle * 1000 * c.duration * 2 + 15000 }); // tope de seguridad
  },
  hudTime: (g) => `Rep ${g.reps}/${g.cfg.duration}`,
  update(g, t, pose) {
    const c = g.cfg, R = g.sq;
    if (t >= g.setEnd || (g.finishAt && t >= g.finishAt)) return endSet();
    const gd = tempo.guide(g, t);
    if (gd.ph !== g.lastPh) { g.lastPh = gd.ph; const f = { ecc: 660, pause: 880, con: 1100 }[gd.ph]; if (f) beep(f, 110); }
    if (pose) {
      const W = canvas.width, H = canvas.height;
      const hip = { x: ((pose[L.lHip].x + pose[L.rHip].x) / 2) * W, y: ((pose[L.lHip].y + pose[L.rHip].y) / 2) * H };
      g.sqD = ema(g.sqD, (100 * (hip.y - R.hipY)) / R.thigh, g.dt, 35);
      const d = g.sqD, smp = { t, d, gd: gd.depth };
      if (!g.rep) {
        g.sqBuf = (g.sqBuf || []).filter((x) => t - x.t < 3000); g.sqBuf.push(smp); // muestras previas al inicio de la bajada
        if (d > 12 && !g.finishAt) g.rep = { t0: t, s: g.sqBuf, maxD: d, vL: 0, vR: 0, shift: 0 };
      } else g.rep.s.push(smp);
      if (g.rep) {
        const r = g.rep, post = SQ_POST[g.posture];
        r.maxD = Math.max(r.maxD, d);
        if (d > 30) {
          for (const s of post.stance ? [post.stance] : [-1, 1]) {
            const v = equilibrio.valgus(pose, s, R.shWpx);
            if (s < 0) r.vL = Math.max(r.vL, v); else r.vR = Math.max(r.vR, v);
          }
          const sh = -(hip.x - R.hipX) / R.shWpx; // + = hacia la derecha del atleta
          if (Math.abs(sh) > Math.abs(r.shift)) r.shift = sh;
        }
        if (d < Math.max(12, 0.15 * r.maxD)) { tempo.closeRep(g, t); g.sqBuf = []; }
        else if (t - r.t0 > 20000) g.rep = null; // demasiado larga: se descarta
      }
    }
    tempo.draw(g, gd);
    hud.score.textContent = `Perfectas ${g.trials.filter((x) => x.set === g.set && x.good).length}`;
  },
  closeRep(g, t) {
    const r = g.rep, c = g.cfg, post = SQ_POST[g.posture];
    g.rep = null;
    const maxD = r.maxD;
    if (maxD < 25 || t - r.t0 < 600) return; // no era una repetición
    // fases medidas entre el 15 % y el 85 % de la profundidad máxima, extrapoladas al recorrido completo
    const lo = 0.15 * maxD, hi = 0.85 * maxD, S = r.s;
    const iA = S.findIndex((x) => x.d >= hi);
    let iB = S.length - 1; while (iB > iA && S[iB].d < hi) iB--;
    let iS = iA; while (iS > 0 && S[iS].d >= lo) iS--;
    let iE = iB; while (iE < S.length - 1 && S[iE].d >= lo) iE++;
    const ecc = (S[iA].t - S[iS].t) / 700, con = (S[iE].t - S[iB].t) / 700;
    const pause = Math.max(0, (S[iB].t - S[iA].t) / 1000 - 0.15 * (ecc + con));
    const tol = (p) => Math.max(0.6, 0.3 * p);
    const okE = Math.abs(ecc - c.ecc) <= tol(c.ecc), okP = Math.abs(pause - c.pause) <= tol(c.pause), okC = Math.abs(con - c.con) <= tol(c.con);
    const tempoOk = okE && okP && okC, deep = maxD >= 0.9 * c.depth;
    const vL = r.vL > 0.2, vR = r.vR > 0.2;
    const valgus = post.stance ? (post.stance > 0 ? vR : vL) : vL || vR;
    const sync = Math.max(0, 100 - (100 * mean(S.slice(iS, iE + 1).map((x) => Math.abs(x.d - x.gd)))) / c.depth);
    const good = tempoOk && deep && !valgus;
    g.reps++;
    g.trials.push({ set: g.set, posture: g.posture, stance: post.stance || 0, depth: maxD, deep, ecc, pause, con, tempoOk, okE, okP, okC,
      valgus, valgusL: vL, valgusR: vR, shift: r.shift, sync, good });
    flash(good ? "#38a16966" : "#ed893666", true); setTimeout(hideStim, 250);
    beep(good ? 1200 : 400, 90);
    const why = good ? "¡Perfecta!" : !deep ? "Baja más" : valgus ? "Rodilla hacia dentro"
      : !okE ? (ecc < c.ecc ? "Baja más lento" : "Baja más rápido")
      : !okP ? (pause < c.pause ? "Aguanta más abajo" : "Pausa más corta")
      : con < c.con ? "Sube más lento" : "Sube más rápido";
    g.lastMsg = { txt: `${g.reps}/${c.duration} · ${why}`, until: now() + 1800 };
    if (g.reps >= c.duration) g.finishAt = t + 900;
  },
  draw(g, gd) {
    const R = g.sq, c = g.cfg, W = canvas.width, H = canvas.height;
    const yAt = (d) => R.hipY + (d / 100) * R.thigh;
    const side = R.hipX - 2.2 * R.shWpx > 40 ? -1 : 1;
    const bx = R.hipX + side * 2.2 * R.shWpx;
    const lineP = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffffff40"; ctx.lineWidth = 14; lineP(bx, yAt(0), bx, yAt(c.depth * 1.15));
    ctx.strokeStyle = "#c6ff3d"; ctx.lineWidth = 4; ctx.setLineDash([12, 10]);
    lineP(R.hipX - side * 1.4 * R.shWpx, yAt(c.depth), bx + side * 30, yAt(c.depth)); ctx.setLineDash([]);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(bx, yAt(gd.depth), 24, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = g.sqD >= 0.9 * c.depth ? "#c6ff3d" : "#f6e05e";
    ctx.beginPath(); ctx.arc(bx, yAt(Math.max(-10, Math.min(c.depth * 1.3, g.sqD))), 15, 0, Math.PI * 2); ctx.fill();
    const [txt, col] = SQ_PHASE[gd.ph];
    text(R.hipX, Math.max(60, R.shY - R.thigh * 1.3), gd.ph === "top" ? txt : `${txt} ${Math.ceil(gd.left)}`, 64, col);
    if (g.lastMsg && now() < g.lastMsg.until) text(R.hipX, Math.min(H - 40, yAt(c.depth) + R.thigh * 1.6), g.lastMsg.txt, 42);
  },
  summarize(trials) {
    const r = trials.filter((t) => t.depth != null);
    const by = (s) => r.filter((t) => t.stance === s), L_ = by(-1), R_ = by(1);
    const p = (a, f) => pct(a.filter(f).length, a.length);
    const leftKnee = r.filter((t) => t.stance <= 0), rightKnee = r.filter((t) => t.stance >= 0);
    return {
      reps: r.length, depth: mean(r.map((t) => t.depth)), deepPct: p(r, (t) => t.deep), tempoPct: p(r, (t) => t.tempoOk),
      goodPct: p(r, (t) => t.good), valgusPct: p(r, (t) => t.valgus), sync: mean(r.map((t) => t.sync)),
      ecc: mean(r.map((t) => t.ecc)), pause: mean(r.map((t) => t.pause)), con: mean(r.map((t) => t.con)),
      shift: mean(r.map((t) => t.shift)),
      valgusLPct: p(leftKnee, (t) => t.valgusL), valgusRPct: p(rightKnee, (t) => t.valgusR),
      nL: L_.length, nR: R_.length,
      depthL: L_.length ? mean(L_.map((t) => t.depth)) : null, depthR: R_.length ? mean(R_.map((t) => t.depth)) : null,
      goodL: p(L_, (t) => t.good), goodR: p(R_, (t) => t.good), tempoL: p(L_, (t) => t.tempoOk), tempoR: p(R_, (t) => t.tempoOk),
    };
  },
  asym(m, inj) {
    if (m.depthL == null || m.depthR == null) return null;
    if (inj === "izq" || inj === "der") {
      const v = (100 * (inj === "izq" ? m.depthL : m.depthR)) / (inj === "izq" ? m.depthR : m.depthL);
      return { v, txt: `${Math.round(v)} %`, label: "Profundidad lesionada / sana" };
    }
    const v = (100 * Math.min(m.depthL, m.depthR)) / Math.max(m.depthL, m.depthR);
    return { v, txt: `${Math.round(v)} %`, label: "Simetría de profundidad" };
  },
  results(s) {
    const m = s.summary, c = s.cfg, a = tempo.asym(m, s.injured), mono = m.nL || m.nR;
    const sec = (v) => (v == null ? "–" : `${v.toFixed(1)} s`);
    const depthName = { 40: "cuarto", 70: "media", 100: "paralela" }[c.depth] || `${c.depth} %`;
    const shiftTxt = m.shift == null ? "–" : Math.abs(m.shift) < 0.05 ? "Centrada" : `${Math.round(Math.abs(m.shift) * 100)} % hacia la ${m.shift > 0 ? "derecha" : "izquierda"}`;
    return `
    <p class="muted">Tempo ${c.ecc}-${c.pause}-${c.con} · profundidad objetivo: ${depthName}</p>
    <div class="stats">
      ${stat(pctTxt(m.goodPct), `Repeticiones perfectas (${m.reps} hechas)`)}
      ${stat(pctTxt(m.tempoPct), "Cumplen el tempo")}
      ${stat(pctTxt(m.deepPct), `Llegan a la profundidad · media ${m.depth != null ? Math.round(m.depth) : "–"} %`)}
      ${stat(pctTxt(m.valgusPct), "Con rodilla hacia dentro")}
      ${mono ? stat(a ? a.txt : "–", a ? a.label : "Simetría") : ""}
    </div>
    <table>
      <tr><th>Tempo</th><th>Pedido</th><th>Medido (media)</th></tr>
      <tr><td>Bajar</td><td>${c.ecc} s</td><td>${sec(m.ecc)}</td></tr>
      <tr><td>Pausa abajo</td><td>${c.pause} s</td><td>${sec(m.pause)}</td></tr>
      <tr><td>Subir</td><td>${c.con} s</td><td>${sec(m.con)}</td></tr>
      <tr><td>Sincronía con la guía</td><td></td><td>${pctTxt(m.sync)}</td></tr>
    </table>
    ${mono ? `<h3>Por pierna</h3><table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Repeticiones</td><td>${m.nL}</td><td>${m.nR}</td></tr>
      <tr><td>Profundidad</td><td>${m.depthL != null ? Math.round(m.depthL) + " %" : "–"}</td><td>${m.depthR != null ? Math.round(m.depthR) + " %" : "–"}</td></tr>
      <tr><td>Cumplen el tempo</td><td>${pctTxt(m.tempoL)}</td><td>${pctTxt(m.tempoR)}</td></tr>
      <tr><td>Rodilla hacia dentro</td><td>${pctTxt(m.valgusLPct)}</td><td>${pctTxt(m.valgusRPct)}</td></tr>
    </table>` : `<table>
      <tr><th></th><th>Izquierda</th><th>Derecha</th></tr>
      <tr><td>Rodilla hacia dentro</td><td>${pctTxt(m.valgusLPct)}</td><td>${pctTxt(m.valgusRPct)}</td></tr>
      <tr><td colspan="3">Desplazamiento de la cadera en el fondo: ${shiftTxt}</td></tr>
    </table>`}
    <h3>Por serie</h3>
    <div class="overflow"><table>
      <tr><th>Serie</th><th>Reps</th><th>Perfectas</th><th>Tempo</th><th>Profundas</th><th>Rodilla dentro</th></tr>
      ${s.perSet.map((p) => `<tr><td>${p.set}</td><td>${p.reps}</td><td>${pctTxt(p.goodPct)}</td><td>${pctTxt(p.tempoPct)}</td><td>${pctTxt(p.deepPct)}</td><td>${pctTxt(p.valgusPct)}</td></tr>`).join("")}
    </table></div>
    <p class="note">Profundidad: 100 % = cadera a la altura de la rodilla (paralela). Una repetición cumple el tempo si cada fase está a ±0,6 s (o ±30 %) de lo pedido. Perfecta = tempo, profundidad y sin rodilla hacia dentro. Valores orientativos con cámara frontal.</p>`;
  },
  histMain: (m) => `${m.reps} reps · ${pctTxt(m.goodPct)} perfectas`,
  histDetail: (m) => `Tempo ${pctTxt(m.tempoPct)} · prof. ${pctTxt(m.deepPct)} · rodilla dentro ${pctTxt(m.valgusPct)}`,
};

const GAMES = { lateral, dianas, equilibrio, saltos, esquiva, conos, tempo };


// ---------- Utilidades de resultados ----------
function stat(big, label) { return `<div class="stat"><b>${big}</b><span>${label}</span></div>`; }
function timeAsym(l, r, inj) {
  if (l == null || r == null) return null;
  let v, label;
  if (inj === "izq") { v = (100 * (l - r)) / r; label = "Lesionado (izq.) vs sano"; }
  else if (inj === "der") { v = (100 * (r - l)) / l; label = "Lesionado (der.) vs sano"; }
  else { v = (100 * Math.abs(l - r)) / Math.min(l, r); label = "Diferencia entre lados"; }
  return { v, txt: `${v > 0 && inj ? "+" : ""}${v.toFixed(0)} %`, label };
}

// ---------- Configuración ----------
const form = $("cfg");
const cfgUI = initCfgUI(form);
let currentGame = "lateral";
function openConfig(key) {
  currentGame = key;
  const def = GAMES[key];
  $("cfg-title").textContent = def.name;
  $("cfg-back").dataset.go = def.back || "s-games";
  $("cfg-back").textContent = def.back === "s-tests" ? "‹ Tests" : "‹ Juegos";
  $("cfg-preset").hidden = !!def.hideCommon;
  $("cfg-common").hidden = !!def.hideCommon;
  $("cfg-common").querySelectorAll("input").forEach((el) => (el.disabled = !!def.hideCommon));
  $("lbl-duration").textContent = def.durationLabel;
  form.querySelectorAll("fieldset[data-game]").forEach((fs) => { const on = fs.dataset.game === key; fs.hidden = !on; fs.disabled = !on; });
  form.preset.innerHTML = `<option value="">Personalizado</option>` + Object.entries(def.presetNames).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  try {
    const last = JSON.parse(localStorage.getItem("readapta.lastform." + key) || "null");
    if (last) for (const [k, v] of Object.entries(last)) {
      const el = form.elements[k];
      if (!el || !el.name || el.disabled) continue;
      if (el.type === "checkbox") el.checked = v; else el.value = v;
    }
  } catch {}
  const [mn, mx] = def.durationRange || [10, 180];
  form.duration.min = mn; form.duration.max = mx;
  if (!(+form.duration.value >= mn && +form.duration.value <= mx)) form.duration.value = Object.values(def.presets)[0].duration;
  eqToggle();
  ybFillLeg();
  cfgUI.open(key);
  show("s-config");
}
// Equilibrio: el modo Espejo de posturas usa sus propias opciones
function eqToggle() {
  const m = form.eDual.value === "mirror";
  form.querySelectorAll("[data-eq]").forEach((el) => (el.hidden = (el.dataset.eq === "mirror") !== m));
}
form.eDual.addEventListener("change", eqToggle);
form.preset.addEventListener("change", () => {
  const p = GAMES[currentGame].presets[form.preset.value];
  if (p) for (const [k, v] of Object.entries(p)) if (form.elements[k]) form.elements[k].value = v;
  eqToggle();
  cfgUI.refresh();
});
form.addEventListener("input", (e) => { if (!["preset", "player", "injured", "sound", "skeleton", "camera"].includes(e.target.name)) form.preset.value = ""; });
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(form), def = GAMES[currentGame];
  const cfg = {
    game: currentGame, player: f.get("player").trim(), injured: f.get("injured"), preset: f.get("preset"),
    duration: +f.get("duration"), sets: +f.get("sets"), rest: +f.get("rest"),
    sound: !!f.get("sound"), skeleton: !!f.get("skeleton"), camera: f.get("camera"),
    ...def.readCfg(f),
  };
  const raw = {};
  for (const el of form.elements) if (el.name && !el.disabled) raw[el.name] = el.type === "checkbox" ? el.checked : el.value;
  delete raw.ybLeg; // la longitud de pierna se guarda por jugador
  if (cfg.ll) ybLegs.set(cfg.player, cfg.ll);
  localStorage.setItem("readapta.lastform." + currentGame, JSON.stringify(raw));
  startGame(cfg);
});
$("btn-repeat").onclick = () => openConfig(lastSession?.game || currentGame);

// ======================================================================
// TEST: Y-BALANCE (alcance sobre una pierna en 3 direcciones)
// ======================================================================
// Cinta en Y: anterior (adelante) y dos posteriores a 135° (atrás-izquierda y atrás-derecha, vistas por el atleta).
// La cámara va siempre en ángulo recto con la cinta que se mide, así el alcance queda en el plano de la imagen:
// anterior = de lado; atrás-izquierda = delante-izquierda a 45°; atrás-derecha = delante-derecha a 45°.
// Alcance = distancia horizontal en la imagen entre la punta del pie de apoyo y la punta del pie libre,
// dividida por la longitud de pierna (cadera-tobillo) que mide la pose de pie en la calibración: sale en % de pierna.
const YB_DIR = { ant: "Anterior", pm: "Posteromedial", pl: "Posterolateral" };
const YB_ABBR = { ant: "ANT", pm: "PM", pl: "PL" };
const LEG_NAME = { izq: "izquierda", der: "derecha" };
const YB_FAULT = { apoyo: "Apoyó el pie libre", talon: "Levantó el talón", pie: "Movió el pie de apoyo", deteccion: "Se perdió la detección",
  tiempo: "No volvió al inicio", manual: "Anulado a mano" };
const YB_FOOT = { izq: { hip: 23, knee: 25, ank: 27, heel: 29, toe: 31 }, der: { hip: 24, knee: 26, ank: 28, heel: 30, toe: 32 } };
// cinta física que corresponde a cada dirección según la pierna de apoyo (medial = hacia la otra pierna)
const ybTape = (dir, leg) => (dir === "ant" ? "ant" : (dir === "pm") === (leg === "der") ? "bl" : "br");
const YB_CAM = {
  ant: { n: "①", title: "Cámara de lado", txt: "Trípode a un lado del atleta, a 2,5–3 m y a la altura de la rodilla, mirando la cinta ANTERIOR en ángulo recto. Tienen que verse el cuerpo entero y la cinta." },
  bl: { n: "②", title: "Cámara delante a la izquierda (45°)", txt: "Trípode delante y a la IZQUIERDA del atleta, en diagonal, mirando en ángulo recto la cinta de ATRÁS-IZQUIERDA. A 2,5–3 m, a la altura de la rodilla." },
  br: { n: "③", title: "Cámara delante a la derecha (45°)", txt: "Trípode delante y a la DERECHA del atleta, en diagonal, mirando en ángulo recto la cinta de ATRÁS-DERECHA. A 2,5–3 m, a la altura de la rodilla." },
};
// dibujo visto desde arriba: atleta en el centro mirando hacia arriba (adelante)
function ybDiagram(on = null) {
  const C = [100, 112], tip = { ant: [100, 22], bl: [38, 174], br: [162, 174] };
  const cam = { ant: [22, 112, 0], bl: [40, 52, 45], br: [160, 52, -45] };
  const lab = { ant: ["Anterior", 100, 14], bl: ["Atrás-izq.", 34, 192], br: ["Atrás-der.", 166, 192] };
  const tapes = Object.entries(tip).map(([k, [x, y]]) => `<line class="tape${!on || on === k ? " on" : ""}" x1="${C[0]}" y1="${C[1]}" x2="${x}" y2="${y}"/><text x="${lab[k][1]}" y="${lab[k][2]}">${lab[k][0]}</text>`).join("");
  const cams = Object.entries(cam).filter(([k]) => !on || on === k).map(([k, [x, y, r]]) =>
    `<g class="cam" transform="translate(${x} ${y})"><rect x="-13" y="-10" width="26" height="20" rx="4" transform="rotate(${r})"/><text x="0" y="4">${YB_CAM[k].n}</text></g>`).join("");
  return `<svg class="yb-svg" viewBox="0 0 200 200" aria-hidden="true">${tapes}
    <circle class="athlete" cx="${C[0]}" cy="${C[1]}" r="9"/><path class="athlete" d="M ${C[0] - 6} ${C[1] - 8} L ${C[0]} ${C[1] - 20} L ${C[0] + 6} ${C[1] - 8} Z"/>${cams}</svg>`;
}
function ybBlocks(legs, injured) {
  const L2 = legs === "both" ? (injured === "der" ? ["izq", "der"] : ["der", "izq"]) : [legs]; // primero la pierna sana
  const out = L2.map((leg) => ({ dir: "ant", leg }));
  if (L2.length === 2) { for (const tape of ["bl", "br"]) for (const leg of L2) for (const dir of ["pm", "pl"]) if (ybTape(dir, leg) === tape) out.push({ dir, leg }); }
  else out.push({ dir: "pm", leg: L2[0] }, { dir: "pl", leg: L2[0] });
  return out.map((b) => ({ ...b, tape: ybTape(b.dir, b.leg) }));
}
// longitud de pierna real (cm) recordada por jugador
const ybLegs = {
  key: "readapta.leglen",
  all() { try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch { return {}; } },
  get(p) { return this.all()[p] || null; },
  set(p, v) { const a = this.all(); a[p] = v; localStorage.setItem(this.key, JSON.stringify(a)); },
};
function ybFillLeg() { if (currentGame === "ybalance") form.ybLeg.value = ybLegs.get(form.player.value.trim()) || ""; }
form.player.addEventListener("change", ybFillLeg);
$("yb-diagram").innerHTML = ybDiagram();
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
const deg = (r) => (r * 180) / Math.PI;

const ybalance = {
  name: "Y-Balance test",
  back: "s-tests",
  hideCommon: true,
  durationRange: [1, 99999],
  calibEachSet: true,
  presets: { ybt: { duration: 600 } },
  presetNames: { ybt: "Protocolo Y-Balance" },
  readCfg(f) {
    const legs = f.get("ybLegs"), blocks = ybBlocks(legs, f.get("injured")), nValid = Math.max(1, +f.get("ybValid") || 3);
    return { legs, blocks, ll: +f.get("ybLeg") || null, nValid, nMax: Math.max(nValid, +f.get("ybMax") || 6),
      touch: !!f.get("ybTouch"), heel: !!f.get("ybHeel"), sets: blocks.length, rest: 8, duration: 600 };
  },
  block: (g) => g.cfg.blocks[g.set - 1],
  calibHintFor(g) {
    const b = ybalance.block(g);
    return `Dos pies juntos en el centro de la Y. Después: apoyo ${LEG_NAME[b.leg].toUpperCase()}, alcance ${YB_DIR[b.dir].toUpperCase()}`;
  },
  // de lado los hombros casi se superponen: solo se exige que la cadera esté quieta
  calibBad(xs) { const r = (k) => Math.max(...xs.map((s) => s[k])) - Math.min(...xs.map((s) => s[k])); return r("x") > 0.04 || r("y") > 0.03; },
  // medidas de cada fotograma de la calibración (de pie con los dos pies)
  calibCheck(g, pose) {
    if (g.calibStart == null) g.ybCal = [];
    const W = canvas.width, H = canvas.height, b = ybalance.block(g), S = YB_FOOT[b.leg], R = YB_FOOT[b.leg === "der" ? "izq" : "der"];
    const x = (i) => pose[i].x * W, y = (i) => pose[i].y * H;
    const leg = (F) => Math.hypot(x(F.hip) - x(F.ank), y(F.hip) - y(F.ank));
    const shMid = [(x(11) + x(12)) / 2, (y(11) + y(12)) / 2], hpMid = [(x(23) + x(24)) / 2, (y(23) + y(24)) / 2];
    g.ybCal.push({
      leg: (leg(S) + leg(R)) / 2, floor: Math.max(...[27, 28, 29, 30, 31, 32].map(y)), dx: x(R.toe) - x(S.toe), heel: y(S.heel),
      shW: Math.abs(x(11) - x(12)), pelvis: deg(Math.atan2(y(R.hip) - y(S.hip), Math.max(1, Math.abs(x(R.hip) - x(S.hip))))),
      trunk: deg(Math.atan2(Math.abs(shMid[0] - hpMid[0]), hpMid[1] - shMid[1])),
    });
    return true;
  },
  afterCalib(g) {
    const m = (k) => median(g.ybCal.map((s) => s[k])), b = ybalance.block(g);
    const legPx = Math.max(40, m("leg")), view = m("shW") / legPx;
    const keep = g.yb?.b === b ? { n: g.yb.n, nv: g.yb.nv } : {}; // recalibrar a mitad de dirección no borra los intentos hechos
    g.yb = { b, legPx, view, frontal: view > 0.25, floorY: m("floor"), dx0: m("dx"), heelY: m("heel"), shWpx: m("shW"),
      pelv0: m("pelvis"), trunk0: m("trunk"), n: 0, nv: 0, st: "wait", waitUntil: 0, buf: [], att: null, msg: null, doneAt: null, last: null, ...keep };
    g.calibWarn = b.tape === "ant"
      ? (view > 0.3 ? "La cámara parece de frente: para el alcance anterior va de lado" : "")
      : view < 0.12 ? "La cámara parece de lado: para esta dirección va delante en diagonal (45°)" : view > 0.45 ? "La cámara parece de frente: gírala a 45°" : "";
    if (!g.calibWarn) g.calibWarn = `Apoyo ${LEG_NAME[b.leg]} · ${YB_DIR[b.dir]}`;
  },
  begin(g) { ybalance.toMove(g); },
  toMove(g) {
    const b = ybalance.block(g), cam = YB_CAM[b.tape];
    g.phase = "ybMove";
    overlay.innerHTML = `<div class="yb-move"><div>${cam.n} ${cam.title}</div>${ybDiagram(b.tape)}<small>${cam.txt}<br>Siguiente: apoyo ${LEG_NAME[b.leg]}, alcance ${YB_DIR[b.dir].toLowerCase()}.</small></div>`;
    const btn = $("btn-next");
    btn.hidden = false;
    btn.onclick = () => { btn.hidden = true; overlay.innerHTML = ""; enterCalib(); };
  },
  onAbort() { $("btn-next").hidden = true; },
  // interrupción: el intento en curso no cuenta; si se giró el móvil, se recalibra la misma dirección
  onInterrupt(g, msg, recalib) {
    if (g.phase === "ybMove" || g.yb?.doneAt) return;
    if (recalib) { hideStim(); g.redo = msg; return enterCalib(); }
    if (g.phase === "yb" && g.yb) Object.assign(g.yb, { att: null, st: "wait", waitUntil: now() + 1000, buf: [], msg: { txt: "Intento interrumpido: no cuenta", col: "#feb2b2", until: now() + 2200 } });
  },
  restMsg(g, s) { const b = ybalance.block(g); return [`Cambio de pierna ${s}`, `Siguiente: apoyo ${LEG_NAME[b.leg]}, alcance ${YB_DIR[b.dir].toLowerCase()}. La cámara se queda donde está.`]; },
  hudSet: (g) => `Dirección ${g.set}/${g.cfg.sets}`,
  hudTime: (g) => (g.yb ? `Válidos ${g.yb.nv}/${g.cfg.nValid}` : ""),
  startSet(g) { g.phase = "yb"; g.setEnd = Infinity; g.yb.st = "wait"; },
  update(g, t, pose) {
    if (g.phase === "ybMove") return;
    const Y = g.yb, c = g.cfg, b = Y.b;
    hud.score.textContent = `Intento ${Y.n + (Y.att ? 1 : 0)}`;
    if (Y.doneAt) { if (t >= Y.doneAt) return ybalance.nextBlock(g); return ybalance.draw(g, t, null); }
    if (!pose) {
      if (Y.att && t - g.lastPoseT > 700) ybalance.close(g, t, "deteccion");
      return ybalance.draw(g, t, null);
    }
    const W = canvas.width, H = canvas.height, S = YB_FOOT[b.leg], R = YB_FOOT[b.leg === "der" ? "izq" : "der"];
    const x = (i) => pose[i].x * W, y = (i) => pose[i].y * H;
    Y.buf.push(x(R.toe) - x(S.toe)); if (Y.buf.length > 3) Y.buf.shift();
    const dx = median(Y.buf), disp = Math.abs(dx - Y.dx0) / Y.legPx, reach = Math.abs(dx) / Y.legPx;
    Y.last = { sx: x(S.toe), rx: x(R.toe), reach };
    if (Y.st === "wait") { if (t >= Y.waitUntil && disp < 0.1) Y.st = "ready"; }
    else if (Y.st === "ready" && disp > 0.15) {
      Y.st = "reach";
      Y.att = { t0: t, max: 0, maxDisp: 0, toe0: x(S.toe), fault: null, lowT: null, heelT: null, moveT: null, valgus: null, pelvis: null, trunk: null };
    }
    const A = Y.att;
    if (Y.st === "reach" && A) {
      A.maxDisp = Math.max(A.maxDisp, disp);
      if (reach > A.max) {
        A.max = reach;
        // calidad del movimiento en el momento de máximo alcance
        const shMid = [(x(11) + x(12)) / 2, (y(11) + y(12)) / 2], hpMid = [(x(23) + x(24)) / 2, (y(23) + y(24)) / 2];
        A.trunk = Math.max(0, deg(Math.atan2(Math.abs(shMid[0] - hpMid[0]), hpMid[1] - shMid[1])) - Y.trunk0);
        if (Y.frontal) {
          A.valgus = equilibrio.valgus(pose, b.leg === "der" ? 1 : -1, Y.shWpx);
          A.pelvis = deg(Math.atan2(y(R.hip) - y(S.hip), Math.max(1, Math.abs(x(R.hip) - x(S.hip))))) - Y.pelv0;
        }
      }
      const footLow = Math.max(y(R.ank), y(R.heel), y(R.toe));
      const hold = (key, cond, ms_, fault) => { if (cond) { A[key] ??= t; if (t - A[key] > ms_) A.fault ??= fault; } else A[key] = null; };
      hold("lowT", c.touch && disp > 0.25 && footLow >= Y.floorY - 0.025 * Y.legPx, 300, "apoyo");
      hold("heelT", c.heel && y(S.heel) < Y.heelY - 0.04 * Y.legPx, 200, "talon");
      hold("moveT", Math.abs(x(S.toe) - A.toe0) / Y.legPx > 0.1, 200, "pie");
      if (disp < 0.1) ybalance.close(g, t);
      else if (t - A.t0 > 15000) ybalance.close(g, t, A.fault || "tiempo");
    }
    ybalance.draw(g, t, pose);
  },
  close(g, t, why = null) {
    const Y = g.yb, A = Y.att, c = g.cfg, b = Y.b;
    Y.att = null; Y.st = "wait"; Y.waitUntil = t + 1000; Y.buf = [];
    const fault = why || A.fault;
    if (A.maxDisp < 0.2 && !fault) return; // movimiento pequeño: no era un intento
    Y.n++;
    const valid = !fault;
    if (valid) Y.nv++;
    g.trials.push({ set: g.set, dir: b.dir, leg: b.leg, n: Y.n, valid, fault: fault || null, pct: 100 * A.max, ll: c.ll,
      view: Y.view, frontal: Y.frontal, valgus: A.valgus, pelvis: A.pelvis, trunk: A.trunk });
    beep(valid ? 1200 : 400, 120);
    flash(valid ? "#38a16955" : "#e53e3e55", true); setTimeout(hideStim, 300);
    Y.msg = { txt: valid ? `Intento ${Y.n}: ${Math.round(100 * A.max)} % ✓` : `Intento ${Y.n} no vale: ${YB_FAULT[fault]}`, col: valid ? "#c6ff3d" : "#feb2b2", until: t + 2200 };
    if (Y.nv >= c.nValid || Y.n >= c.nMax) Y.doneAt = t + 2000;
  },
  nextBlock(g) {
    const prev = ybalance.block(g);
    if (g.set >= g.cfg.sets) return endGame();
    g.set++;
    hideStim();
    if (ybalance.block(g).tape !== prev.tape) return ybalance.toMove(g);
    Object.assign(g, { phase: "rest", restEnd: now() + g.cfg.rest * 1000, lastCount: null });
  },
  draw(g, t, pose) {
    const Y = g.yb, b = Y.b, W = canvas.width;
    text(W / 2, 50, `Apoyo ${LEG_NAME[b.leg]} · ${YB_DIR[b.dir]}`, 40, "#fff");
    if (Y.last && pose) {
      // línea del suelo desde la punta del pie de apoyo hasta el alcance actual y el máximo del intento
      const fy = Y.floorY + 8, sx = Y.last.sx;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#ffffff55"; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(sx, fy); ctx.lineTo(Y.last.rx, fy); ctx.stroke();
      if (Y.att && Y.att.max > 0) {
        const mx = sx + Math.sign(Y.last.rx - sx || 1) * Y.att.max * Y.legPx;
        ctx.strokeStyle = "#c6ff3d"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(mx, fy - 40); ctx.lineTo(mx, fy + 20); ctx.stroke();
      }
      ctx.fillStyle = "#ff3d8b"; ctx.beginPath(); ctx.arc(sx, fy, 9, 0, Math.PI * 2); ctx.fill();
    }
    if (Y.att) text(W / 2, 110, `${Math.round(100 * Y.att.max)} %`, 64, Y.att.fault ? "#feb2b2" : "#c6ff3d");
    else if (Y.msg && t < Y.msg.until) text(W / 2, 110, Y.msg.txt, 40, Y.msg.col);
    else if (Y.doneAt) text(W / 2, 110, "Dirección terminada", 44, "#c6ff3d");
    else if (Y.st === "ready") text(W / 2, 110, `Alcanza ${YB_DIR[b.dir].toLowerCase()} y vuelve`, 40, "#fff");
  },
  summarize(trials) {
    const m = { ll: trials.find((t) => t.ll)?.ll || null, validos: trials.filter((t) => t.valid).length, intentos: trials.length };
    const legs = ["izq", "der"].filter((l) => trials.some((t) => t.leg === l));
    for (const leg of legs) {
      for (const dir of ["ant", "pm", "pl"]) {
        const all = trials.filter((t) => t.leg === leg && t.dir === dir), v = all.filter((t) => t.valid);
        if (!all.length) continue;
        const best = v.length ? Math.max(...v.map((t) => t.pct)) : null;
        m[`${dir}_${leg}`] = best;
        m[`n_${dir}_${leg}`] = v.length;
        if (m.ll && best != null) m[`${dir}_${leg}_cm`] = (best * m.ll) / 100;
      }
      const d3 = ["ant", "pm", "pl"].map((d) => m[`${d}_${leg}`]);
      m[`comp_${leg}`] = d3.every((v) => v != null) ? mean(d3) : null;
      const q = trials.filter((t) => t.leg === leg && t.valid);
      const fr = q.filter((t) => t.valgus != null), pel = q.filter((t) => t.pelvis != null);
      m[`valgo_${leg}_pct`] = fr.length ? pct(fr.filter((t) => t.valgus > 0.2).length, fr.length) : null;
      m[`pelvis_${leg}_deg`] = pel.length ? mean(pel.map((t) => t.pelvis)) : null;
      const tr = (dirs) => { const a = q.filter((t) => dirs.includes(t.dir) && t.trunk != null); return a.length ? mean(a.map((t) => t.trunk)) : null; };
      m[`tronco_ant_${leg}_deg`] = tr(["ant"]);
      m[`tronco_post_${leg}_deg`] = tr(["pm", "pl"]);
    }
    if (legs.length === 2) {
      for (const d of ["ant", "pm", "pl", "comp"]) {
        const a = m[`${d}_izq`], b = m[`${d}_der`];
        if (a == null || b == null) continue;
        m[`asim_${d}_pct`] = Math.abs(a - b);
        if (m.ll && d !== "comp") m[`asim_${d}_cm`] = (Math.abs(a - b) * m.ll) / 100;
      }
    }
    return m;
  },
  // resumen completo de una sesión: medidas de la cámara + cinta anotada a mano
  fullSummary(s) {
    const m = ybalance.summarize(s.trials), tape = s.tape || {};
    for (const [k, v] of Object.entries(tape)) if (v != null) m[`cinta_${k}`] = v;
    for (const leg of ["izq", "der"]) {
      const d3 = ["ant", "pm", "pl"].map((d) => tape[`${d}_${leg}`]);
      if (m.ll && d3.every((v) => v != null)) m[`comp_cinta_${leg}`] = (100 * d3.reduce((a, b) => a + b, 0)) / (3 * m.ll);
    }
    return m;
  },
  asym(m) {
    if (m.asim_ant_cm != null) return { v: m.asim_ant_cm, txt: `${m.asim_ant_cm.toFixed(1)} cm`, label: "Asimetría anterior" };
    if (m.asim_ant_pct != null) return { v: m.asim_ant_pct, txt: `${m.asim_ant_pct.toFixed(1)} % LP`, label: "Asimetría anterior" };
    return null;
  },
  results(s) {
    const m = s.summary, legs = ["izq", "der"].filter((l) => s.trials.some((t) => t.leg === l)), two = legs.length === 2;
    const P_ = (v) => (v == null ? "–" : `${Math.round(v)} %`), C_ = (v) => (v == null ? "" : `<br><small>${v.toFixed(1)} cm</small>`);
    const prev = loadSessions().filter((x) => x.game === "ybalance" && x.player === s.player && x.id < s.id).sort((a, b) => b.id - a.id)[0];
    const pv = (k) => (prev?.summary?.[k] != null ? ` · antes ${Math.round(prev.summary[k])} %` : "");
    const asymCell = (d) => {
      if (m[`asim_${d}_cm`] != null) { const v = m[`asim_${d}_cm`]; return `${v.toFixed(1)} cm${d === "ant" && v >= 4 ? ' <span class="flag">⚠</span>' : ""}`; }
      return m[`asim_${d}_pct`] != null ? `${m[`asim_${d}_pct`].toFixed(1)} % LP` : "–";
    };
    const a = ybalance.asym(m);
    const head = `<tr><th></th>${legs.map((l) => `<th>Apoyo ${LEG_NAME[l]}</th>`).join("")}${two ? "<th>Diferencia</th>" : ""}</tr>`;
    const tape = s.tape || {};
    const diff = (d, l) => { const tp = tape[`${d}_${l}`], ap = m[`${d}_${l}_cm`]; return tp != null && ap != null ? `${ap - tp >= 0 ? "+" : ""}${(ap - tp).toFixed(1)}` : "–"; };
    const qrow = (label, key, fmt) => `<tr><td>${label}</td>${legs.map((l) => `<td>${fmt(m[key.replace("#", l)])}</td>`).join("")}</tr>`;
    const degTxt = (v) => (v == null ? "–" : `${Math.round(v)}°`);
    return `
    <div class="stats">
      ${legs.map((l) => stat(P_(m[`comp_${l}`]), `Compuesto apoyo ${LEG_NAME[l]}${pv(`comp_${l}`)}`)).join("")}
      ${two ? stat(a ? a.txt : "–", `${a ? a.label : "Asimetría anterior"}${m.asim_ant_cm != null && m.asim_ant_cm >= 4 ? " · ⚠ 4 cm o más" : ""}`) : ""}
      ${stat(`${m.validos}/${m.intentos}`, "Intentos válidos")}
    </div>
    <h3>Mejor alcance (% de la longitud de pierna)</h3>
    <table class="yb-table">${head}
      ${["ant", "pm", "pl"].map((d) => `<tr><td>${YB_DIR[d]}</td>${legs.map((l) => `<td>${P_(m[`${d}_${l}`])}${C_(m[`${d}_${l}_cm`])}<small> · ${m[`n_${d}_${l}`] ?? 0} válidos</small></td>`).join("")}${two ? `<td>${asymCell(d)}</td>` : ""}</tr>`).join("")}
      <tr><td><b>Compuesto</b></td>${legs.map((l) => `<td><b>${P_(m[`comp_${l}`])}</b></td>`).join("")}${two ? `<td>${m.asim_comp_pct != null ? m.asim_comp_pct.toFixed(1) + " %" : "–"}</td>` : ""}</tr>
    </table>
    <h3>Medida con la cinta (opcional)</h3>
    <label class="yb-ll">Longitud de pierna (cm)<input type="number" step="0.5" min="40" max="130" data-ll value="${m.ll ?? ""}" placeholder="EIAS a maléolo"></label>
    <table class="yb-table"><tr><th></th>${legs.map((l) => `<th>Cinta ${LEG_NAME[l]} (cm)</th><th>App − cinta</th>`).join("")}</tr>
      ${["ant", "pm", "pl"].map((d) => `<tr><td>${YB_ABBR[d]}</td>${legs.map((l) => `<td><input type="number" step="0.5" min="0" max="200" data-tape="${d}_${l}" value="${tape[`${d}_${l}`] ?? ""}"></td><td>${diff(d, l)}</td>`).join("")}</tr>`).join("")}
      ${legs.some((l) => m[`comp_cinta_${l}`] != null) ? `<tr><td>Compuesto cinta</td>${legs.map((l) => `<td>${P_(m[`comp_cinta_${l}`])}</td><td></td>`).join("")}</tr>` : ""}
    </table>
    <p class="note">Anota el mejor alcance que marca la cinta en cada dirección. La app guarda los dos valores, y la columna "App − cinta" te sirve para validar la medida de la cámara.</p>
    <h3>Calidad del movimiento</h3>
    <table>${head.replace("<th>Diferencia</th>", "")}
      ${qrow("Valgo de rodilla (intentos)", "valgo_#_pct", pctTxt)}
      ${qrow("Caída de la pelvis (media)", "pelvis_#_deg", degTxt)}
      ${qrow("Flexión de tronco en anterior", "tronco_ant_#_deg", degTxt)}
      ${qrow("Flexión de tronco en posteriores", "tronco_post_#_deg", degTxt)}
    </table>
    <p class="note">El valgo y la caída de la pelvis se miden en las direcciones posteriores (cámara a 45°) y son aproximados. La flexión de tronco es exacta con la cámara de lado (anterior). En las posteriores es normal flexionar más el tronco.</p>
    <h3>Intentos</h3>
    <div class="overflow"><table>
      <tr><th>Dirección</th><th>Apoyo</th><th>#</th><th>Alcance</th><th>Estado</th><th></th></tr>
      ${s.trials.map((t, i) => `<tr class="${t.valid ? "" : "inv"}"><td>${YB_ABBR[t.dir]}</td><td>${t.leg}</td><td>${t.n}</td><td>${Math.round(t.pct)} %${m.ll ? ` · ${((t.pct * m.ll) / 100).toFixed(1)} cm` : ""}</td>
        <td>${t.valid ? "✓ válido" : YB_FAULT[t.fault] || "No válido"}</td><td><button class="mini" data-tgl="${i}">${t.valid ? "Anular" : "Validar"}</button></td></tr>`).join("")}
    </table></div>
    <p class="note">Mejor de los intentos válidos por dirección. Compuesto = (ANT + PM + PL) / (3 × longitud de pierna) × 100. Referencias orientativas (Plisky 2006): una diferencia anterior de 4 cm o más entre piernas y un compuesto por debajo del 94 % se asociaron a más riesgo de lesión. La longitud de pierna de la cámara va de la cadera al tobillo; con una sola cámara el alcance es aproximado, así que valídalo con la cinta.</p>`;
  },
  // cambios hechos en la pantalla de resultados (cinta, longitud de pierna, anular o validar intentos)
  edit(e) {
    const s = lastSession, el = e.target;
    if (!s || s.game !== "ybalance") return;
    if (el.matches("[data-tape]")) { s.tape = { ...(s.tape || {}) }; s.tape[el.dataset.tape] = el.value === "" ? null : +el.value; }
    else if (el.matches("[data-ll]")) { const v = +el.value || null; s.trials.forEach((t) => (t.ll = v)); if (v) ybLegs.set(s.player, v); }
    else if (el.matches("[data-tgl]")) { const t = s.trials[+el.dataset.tgl]; t.valid = !t.valid; if (!t.valid && !t.fault) t.fault = "manual"; if (t.valid && t.fault === "manual") t.fault = null; }
    else return;
    s.summary = ybalance.fullSummary(s);
    s.perSet = [];
    const all = loadSessions(), i = all.findIndex((x) => x.id === s.id);
    if (i >= 0) { all[i] = s; saveSessions(all); }
    renderResults(s);
  },
  histMain: (m) => ["izq", "der"].filter((l) => m[`comp_${l}`] !== undefined).map((l) => `${l === "izq" ? "Izq." : "Der."} ${m[`comp_${l}`] != null ? Math.round(m[`comp_${l}`]) + " %" : "–"}`).join(" · ") || "–",
  histDetail: (m) => ["izq", "der"].filter((l) => m[`ant_${l}`] !== undefined).map((l) => `${l}: ${["ant", "pm", "pl"].map((d) => (m[`${d}_${l}`] != null ? Math.round(m[`${d}_${l}`]) : "–")).join("/")}`).join(" · "),
};
$("results").addEventListener("change", (e) => ybalance.edit(e));
$("results").addEventListener("click", (e) => { if (e.target.closest("[data-tgl]")) ybalance.edit({ target: e.target.closest("[data-tgl]") }); });
GAMES.ybalance = ybalance;

// ---------- Motor común ----------
let game = null, lastSession = null;

async function startGame(cfg) {
  const def = GAMES[cfg.game];
  show("s-play");
  $("s-play").classList.toggle("mirror-view", !!def.mirrorView);
  $("s-play").classList.toggle("white-bg", !!def.whiteBg && !cfg.skeleton);
  hideStim(); poseCard(null); say("Preparando…", "Cargando detección y cámara");
  setStatus("Cargando…"); hud.set.textContent = hud.time.textContent = hud.score.textContent = "";
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") await audio.resume();
  } catch {}
  game = { cfg, def, phase: "loading", trials: [], seqs: [], set: 1, center: null, lastPoseT: now() };
  if (def.noCamera?.(cfg)) {
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
    setStatus("Sin cámara");
    Object.assign(game, { phase: "countdown", countEnd: now() + 3000, lastCount: null, calibWarn: "" });
    requestAnimationFrame(tick);
    return;
  }
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no permite usar la cámara. Ábrelo con https en Safari o Chrome.");
    await loadModel();
    await openCamera(cfg.camera);
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  } catch (e) {
    say("No se pudo iniciar", e.name === "NotAllowedError" ? "Permite el acceso a la cámara en Ajustes > Safari > Cámara." : esc(e.message || e));
    return;
  }
  enterCalib();
  def.begin?.(game);
  requestAnimationFrame(tick);
}

function enterCalib() {
  Object.assign(game, { phase: "calib", calibSamples: [], calibStart: null });
}

function startSet() {
  Object.assign(game, { setStart: now(), setEnd: now() + game.cfg.duration * 1000, redo: null });
  say(""); hideStim(); beep(660, 200);
  game.def.startSet(game);
}

function endSet() {
  if (game.set >= game.cfg.sets) return endGame();
  game.set++;
  Object.assign(game, { phase: "rest", restEnd: now() + game.cfg.rest * 1000 });
  hideStim();
}

function endGame(aborted = false) {
  if (!game || game.phase === "done") return;
  if (aborted) game.def.onAbort?.(game);
  game.phase = "done";
  poseCard(null);
  stopCamera(); hideStim(); say("");
  try { wakeLock?.release(); } catch {}
  const session = buildSession(game, aborted);
  if (game.trials.length > 0) { const all = loadSessions(); all.push(session); saveSessions(all); }
  lastSession = session;
  renderResults(session);
  show("s-results");
}
$("btn-stop").onclick = () => endGame(true);

function tick() {
  if (!game || game.phase === "done") return;
  requestAnimationFrame(tick);
  const t = now(), g = game, def = g.def, c = g.cfg, camOn = !def.noCamera?.(c);
  // sin fotograma nuevo de la cámara no hay nada que analizar (salvo que la cámara lleve 250 ms parada)
  const fresh = !cam.rvfc || cam.n !== cam.done;
  if (camOn && !fresh && g.tickT != null && t - g.tickT < 250) return;
  g.dt = g.tickT == null ? 33 : Math.min(250, t - g.tickT); g.tickT = t;
  try { step(g, t, def, c, camOn && fresh); }
  catch (e) {
    // un fallo en un fotograma no debe congelar el juego
    console.error(e);
    g.errN = (g.errN || 0) + 1;
    if (g.errN === 1 || g.errN % 200 === 0) setStatus(`Error: ${e.message}`, "bad");
  }
}
function step(g, t, def, c, detect) {
  let pose = null;
  if (detect && video.readyState >= 2) {
    cam.done = cam.n;
    const res = landmarker.detectForVideo(video, t);
    pose = res.landmarks?.[0] || null;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let full = false;
  if (pose) {
    g.lastPoseT = t;
    if (c.skeleton) new DrawingUtils(ctx).drawConnectors(pose, PoseLandmarker.POSE_CONNECTIONS, { color: "#4fd1c5", lineWidth: 4 });
    full = vis(pose[L.nose]) && vis(pose[L.lAnk]) && vis(pose[L.rAnk]);
    g.hipX = (pose[L.lHip].x + pose[L.rHip].x) / 2;
    g.hipY = (pose[L.lHip].y + pose[L.rHip].y) / 2;
    g.shW = Math.abs(pose[L.lSh].x - pose[L.rSh].x);
    setStatus(full ? "Cuerpo completo" : "No se ve el cuerpo entero", full ? "ok" : "warn");
  } else if (def.noCamera?.(c)) setStatus("Sin cámara"); else setStatus("No se detecta a nadie", "bad");

  switch (g.phase) {
    case "calib": {
      const hint = def.calibHintFor ? def.calibHintFor(g) : def.calibHint;
      const ok = pose && full && (!def.calibCheck || def.calibCheck(g, pose));
      if (ok) {
        g.calibStart ??= t;
        g.calibSamples.push({ x: g.hipX, y: g.hipY, w: g.shW, shY: (pose[L.lSh].y + pose[L.rSh].y) / 2, ankY: (pose[L.lAnk].y + pose[L.rAnk].y) / 2, noseY: pose[L.nose].y });
        say("Quieto…", `Calibrando ${Math.max(Math.ceil((1500 - (t - g.calibStart)) / 1000), 0)}`);
        if (t - g.calibStart > 1500) {
          const xs = g.calibSamples, avg = (k) => mean(xs.map((s) => s[k]));
          const x = avg("x"), w = avg("w");
          const spread = Math.max(...xs.map((s) => Math.abs(s.x - x)));
          if (def.calibBad ? def.calibBad(xs) : w < 0.03 || spread > 0.4 * w) { g.calibSamples = []; g.calibStart = null; say("Quieto, por favor", "Vuelve a intentarlo"); break; }
          g.center = { x, y: avg("y"), shW: w, shY: avg("shY"), hipY: avg("y"), ankY: avg("ankY"), noseY: avg("noseY") };
          g.d = 0; g.off = null;
          def.afterCalib(g, pose);
          Object.assign(g, { phase: "countdown", countEnd: t + 3000, lastCount: null });
        }
      } else {
        g.calibSamples = []; g.calibStart = null;
        const inside = (p) => p && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99;
        const blurry = pose && !full && [L.nose, L.lAnk, L.rAnk].every((i) => inside(pose[i]));
        say(g.redo ? "Seguimos" : def.calibEachSet ? `Serie ${g.set}: colócate` : "Colócate en el centro",
          !pose ? (g.redo ? `${g.redo}. ${hint}` : hint)
            : blurry ? "Se te ve poco claro: más luz, fondo despejado y ropa que contraste con el fondo"
            : !full ? "Aléjate o baja la cámara: deben verse cabeza y pies" : def.calibFailMsg || hint);
      }
      break;
    }
    case "countdown": {
      const s = Math.ceil((g.countEnd - t) / 1000);
      if (s !== g.lastCount) { g.lastCount = s; if (s > 0) beep(520, 90); }
      say(s > 0 ? String(s) : "¡Ya!", g.redo || g.calibWarn || `Serie ${g.set} de ${c.sets}`);
      if (t >= g.countEnd) startSet();
      break;
    }
    case "rest": {
      const s = Math.ceil((g.restEnd - t) / 1000);
      const next = def.calibEachSet && def.calibHintFor ? ` · ${def.calibHintFor(g)}` : "";
      if (def.restMsg) say(...def.restMsg(g, s)); else say(`Descanso ${s}`, `Siguiente: serie ${g.set} de ${c.sets}${next}`);
      if (s <= 3 && s !== g.lastCount) { g.lastCount = s; if (s > 0) beep(520, 90); }
      if (t >= g.restEnd) { if (def.calibEachSet) enterCalib(); else startSet(); }
      break;
    }
    default:
      def.update(g, t, pose);
  }
  if (!["calib", "countdown", "rest", "done", "loading"].includes(g.phase)) {
    hud.set.textContent = def.hudSet ? def.hudSet(g) : `Serie ${g.set}/${c.sets}`;
    hud.time.textContent = def.hudTime ? def.hudTime(g, t) : `${Math.max(0, Math.ceil((g.setEnd - t) / 1000))} s`;
  } else { hud.set.textContent = hud.time.textContent = hud.score.textContent = ""; }
}

// ---------- Interrupciones: llamada, bloqueo de pantalla, cambio de app o giro del móvil ----------
// Al volver: se recuperan cámara, sonido y pantalla encendida, y la serie interrumpida se repite desde la calibración
// (sus datos se descartan: medir una serie partida daría tiempos falsos).
let hiddenAt = null;
document.addEventListener("visibilitychange", async () => {
  if (!game || game.phase === "done") return;
  if (document.hidden) { hiddenAt = now(); return; }
  const away = hiddenAt == null ? 0 : now() - hiddenAt;
  hiddenAt = null;
  try { if (audio && audio.state !== "running") await audio.resume(); } catch {}
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  if (!game.def.noCamera?.(game.cfg) && game.phase !== "loading") {
    try {
      if (!stream?.getVideoTracks().some((tr) => tr.readyState === "live")) await openCamera(game.cfg.camera);
      else if (video.paused) await video.play();
    } catch { say("No se pudo recuperar la cámara", "Pulsa Terminar y vuelve a empezar"); return; }
  }
  if (away > 1000) interrupted(`Se interrumpió la serie ${game.set}: se repite`);
});
function interrupted(msg, recalib = false) {
  const g = game;
  if (!g || ["done", "loading"].includes(g.phase)) return;
  if (g.def.onInterrupt) return g.def.onInterrupt(g, msg, recalib);
  g.trials = g.trials.filter((x) => x.set !== g.set);
  g.seqs = g.seqs.filter((x) => x.set !== g.set);
  hideStim(); poseCard(null);
  g.redo = msg;
  if (g.def.noCamera?.(g.cfg)) Object.assign(g, { phase: "countdown", countEnd: now() + 3000, lastCount: null });
  else enterCalib();
}

// ---------- Resultados ----------
function buildSession(g, aborted) {
  const def = g.def, perSet = [];
  for (let i = 1; i <= g.set; i++) {
    const tr = g.trials.filter((t) => t.set === i);
    if (tr.length) perSet.push({ set: i, ...def.summarize(tr, g.seqs.filter((s) => s.set === i)) });
  }
  return { id: Date.now(), date: new Date().toISOString(), game: g.cfg.game, player: g.cfg.player, injured: g.cfg.injured,
    cfg: g.cfg, aborted, summary: def.summarize(g.trials, g.seqs), perSet, trials: g.trials };
}
function renderResults(s) {
  const def = GAMES[s.game];
  $("results").innerHTML = `
    <p class="muted">${esc(def.name)} · ${esc(s.player)} · ${new Date(s.date).toLocaleString("es")}${s.aborted ? " · terminada antes" : ""}</p>
    ${def.results(s)}
    <p class="note">Medidas orientativas con una sola cámara. Úsalas para comparar al mismo jugador con el mismo montaje.</p>`;
}

// ---------- Historial ----------
// Historial visual (histui.js)
let histUI = null;
function renderHistory() {
  histUI ||= initHistory({ GAMES, loadSessions, saveSessions, openSession: (s) => { lastSession = s; renderResults(s); show("s-results"); } });
  histUI.render();
}
$("btn-csv").onclick = () => {
  const sessions = loadSessions().filter((s) => GAMES[s.game]);
  const keys = [...new Set(sessions.flatMap((s) => Object.keys(s.summary).filter((k) => typeof s.summary[k] !== "object")))];
  const head = ["fecha", "jugador", "juego", "lado_lesionado", "series", "preset", "asimetria", ...keys];
  const r = (v) => (v == null ? "" : typeof v === "number" ? Math.round(v * 10) / 10 : `"${String(v).replace(/"/g, '""')}"`);
  const lines = sessions.map((s) => { const a = GAMES[s.game].asym(s.summary, s.injured);
    return [s.date, s.player, GAMES[s.game].name, s.injured, s.perSet?.length || s.trials.length, s.cfg.preset, a?.v, ...keys.map((k) => s.summary[k])].map(r).join(","); });
  const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const aEl = Object.assign(document.createElement("a"), { href: url, download: `readapp-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.appendChild(aEl); aEl.click(); aEl.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
};


// ======================================================================
// EVALUACIÓN DE SALTO (vídeo a cámara lenta, estilo My Jump)
// ======================================================================
const TESTS = { cmj: "CMJ", sj: "SJ", cmj1: "CMJ una pierna", dj: "Drop jump" };
const evalJump = {
  name: "Evaluación de salto",
  asym: () => null,
  histMain: (m) => `${TESTS[m.test]}${m.test === "cmj1" ? ` (${m.side})` : ""}: ${m.h.toFixed(1)} cm`,
  histDetail: (m) => `Vuelo ${Math.round(m.flight)} ms${m.rsi != null ? ` · RSI ${m.rsi.toFixed(2)} · contacto ${Math.round(m.contact)} ms` : ""}`,
};
GAMES.eval = evalJump;

const ev = {
  form: $("ev-form"), work: $("ev-work"), video: $("ev-video"), canvas: $("ev-canvas"),
  slider: $("ev-slider"), frameEl: $("ev-frame"), statusEl: $("ev-status"),
  fileFps: 30, times: [], n: 0, i: 0, marks: {}, url: null, ts: 0, floor: null, exact: false,
};
const evCfg = () => {
  const f = new FormData(ev.form);
  return { player: (f.get("player") || "").trim(), injured: f.get("injured"), test: f.get("test"), side: f.get("side"), box: +f.get("box"), fps: f.get("fps") };
};
// Cuántas veces está ralentizado el vídeo respecto a la realidad.
// - Si el archivo trae ≥ 90 fotogramas por segundo, son fotogramas reales (vídeo original de alta velocidad
//   reproducido a velocidad real): no hay ralentización, el tiempo del vídeo ya es el tiempo real.
// - Si el archivo es de 24–60 fps pero se grabó a cámara lenta, el iPhone lo exporta reproduciéndose a
//   ~30 fps: 240 fps → 8 veces más lento, 120 fps → 4 veces.
function evSlow(c = evCfg()) {
  if (ev.fileFps >= 90 || c.fps === "normal") return 1;
  return (+c.fps || 240) / 30;
}
function evToggleFields() {
  const t = ev.form.test.value;
  ev.form.querySelectorAll("[data-ev]").forEach((el) => (el.hidden = el.dataset.ev !== t));
  $("ev-m-contact").hidden = t !== "dj";
  evRender();
}
ev.form.test.addEventListener("change", evToggleFields);
ev.form.addEventListener("change", (e) => { if (e.target.name !== "video") { evStatusFps(); evRender(); } });
evToggleFields();

function evStatusFps() {
  if (!ev.n) return;
  const slow = evSlow(), ms = 1000 / ev.fileFps / slow;
  const f = Math.round(ev.fileFps);
  ev.statusEl.textContent = ev.fileFps >= 90
    ? `Archivo de ${f} fps reales · 1 fotograma = ${ms.toFixed(1)} ms`
    : slow > 1
      ? `Archivo de ${f} fps ralentizado ×${slow} · 1 fotograma = ${ms.toFixed(1)} ms reales`
      : `Vídeo normal de ${f} fps · 1 fotograma = ${ms.toFixed(1)} ms (poca precisión: mejor cámara lenta)`;
  if (!ev.exact) ev.statusEl.textContent += " · fps estimados";
  const want = +evCfg().fps;
  if (ev.fileFps >= 90 && want && ev.fileFps < want - 20)
    ev.statusEl.textContent += ` · ⚠️ grabaste a ${want} fps pero el archivo trae ${f}: ¿pasó por WhatsApp? Se calcula bien, pero con menos precisión`;
}

ev.form.video.addEventListener("change", async () => {
  const file = ev.form.video.files[0];
  if (!file) return;
  if (!ev.form.player.value.trim()) { alert("Escribe primero el nombre del jugador."); ev.form.video.value = ""; return; }
  if (ev.url) URL.revokeObjectURL(ev.url);
  ev.url = URL.createObjectURL(file);
  ev.marks = {}; ev.floor = null;
  ev.work.hidden = false;
  const guide = ev.form.querySelector(".ev-guide"); if (guide) guide.open = false;
  ev.statusEl.textContent = "Cargando vídeo…";
  ev.video.src = ev.url;
  await new Promise((r) => ev.video.addEventListener("loadedmetadata", r, { once: true }));
  // Tiempos exactos de cada fotograma leídos del archivo (MP4/MOV). Si no se puede, se estiman.
  let times = null;
  try { times = await evFrameTimes(file); } catch (e) { console.warn("No se pudo leer el MP4", e); }
  ev.exact = !!times;
  if (!times) {
    const fps = await evDetectFps();
    times = Array.from({ length: Math.max(1, Math.floor(ev.video.duration * fps)) }, (_, k) => k / fps);
  }
  ev.times = times;
  ev.n = times.length;
  const span = times[times.length - 1] - times[0];
  ev.fileFps = ev.n > 1 && span > 0 ? (ev.n - 1) / span : 30;
  ev.slider.max = ev.n - 1;
  evStatusFps();
  await evSeek(0);
  evRender();
  ev.work.scrollIntoView({ behavior: "smooth" });
});

// --- Lectura del contenedor MP4/MOV: tiempo de presentación de cada fotograma de vídeo ---
async function evFrameTimes(file) {
  const read = async (o, n) => new DataView(await file.slice(o, o + n).arrayBuffer());
  const typ = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  // busca 'moov' en el nivel superior (puede estar al final del archivo)
  let off = 0, moov = null;
  while (off + 8 <= file.size) {
    const h = await read(off, 16);
    let size = h.getUint32(0), hdr = 8;
    if (size === 1) { size = Number(h.getBigUint64(8)); hdr = 16; } else if (size === 0) size = file.size - off;
    if (size < hdr) return null;
    if (typ(h, 4) === "moov") { moov = await read(off, size); break; }
    off += size;
  }
  if (!moov) return null;
  const kids = (s, e) => {
    const out = [];
    for (let o = s; o + 8 <= e;) {
      let size = moov.getUint32(o), hdr = 8;
      if (size === 1) { size = Number(moov.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = e - o;
      if (size < hdr || o + size > e) break;
      out.push({ t: typ(moov, o + 4), s: o + hdr, e: o + size });
      o += size;
    }
    return out;
  };
  const find = (list, t) => list.find((b) => b.t === t);
  const top = kids(8, moov.byteLength);
  const mvhd = find(top, "mvhd");
  const movieTs = mvhd ? moov.getUint32(mvhd.s + (moov.getUint8(mvhd.s) === 1 ? 20 : 12)) : 1000;
  for (const trak of top.filter((b) => b.t === "trak")) {
    const tk = kids(trak.s, trak.e), mdia = find(tk, "mdia"); if (!mdia) continue;
    const md = kids(mdia.s, mdia.e), hdlr = find(md, "hdlr"), mdhd = find(md, "mdhd");
    if (!hdlr || !mdhd || typ(moov, hdlr.s + 8) !== "vide") continue;
    const ts = moov.getUint32(mdhd.s + (moov.getUint8(mdhd.s) === 1 ? 20 : 12));
    const minf = find(md, "minf"); if (!minf) continue;
    const stbl = find(kids(minf.s, minf.e), "stbl"); if (!stbl) continue;
    const sb = kids(stbl.s, stbl.e), stts = find(sb, "stts"), ctts = find(sb, "ctts");
    if (!stts || !ts) continue;
    const dts = [];
    let t = 0;
    for (let k = 0, n = moov.getUint32(stts.s + 4); k < n; k++) {
      const cnt = moov.getUint32(stts.s + 8 + 8 * k), d = moov.getUint32(stts.s + 12 + 8 * k);
      for (let j = 0; j < cnt; j++) { dts.push(t); t += d; }
    }
    if (dts.length < 2) continue;
    const pts = dts.slice();
    if (ctts) {
      let idx = 0;
      for (let k = 0, n = moov.getUint32(ctts.s + 4); k < n && idx < pts.length; k++) {
        const cnt = moov.getUint32(ctts.s + 8 + 8 * k), o = moov.getInt32(ctts.s + 12 + 8 * k);
        for (let j = 0; j < cnt && idx < pts.length; j++) pts[idx++] += o;
      }
    }
    // lista de ediciones: retraso inicial (ediciones vacías) y punto de inicio en el medio
    let empty = 0, start = null;
    const edts = find(tk, "edts"), elst = edts && find(kids(edts.s, edts.e), "elst");
    if (elst) {
      const v1 = moov.getUint8(elst.s) === 1, n = moov.getUint32(elst.s + 4), sz = v1 ? 20 : 12;
      for (let k = 0; k < n && start == null; k++) {
        const o = elst.s + 8 + sz * k;
        const dur = v1 ? Number(moov.getBigUint64(o)) : moov.getUint32(o);
        const mt = v1 ? Number(moov.getBigInt64(o + 8)) : moov.getInt32(o + 4);
        if (mt === -1) empty += dur / movieTs; else start = mt;
      }
    }
    if (start == null) start = Math.min(...pts);
    return pts.map((p) => (p - start) / ts + empty).sort((a, b) => a - b).filter((x) => x >= -1e-6);
  }
  return null;
}

// Respaldo si el archivo no es MP4/MOV: reproduce muy lento para que el navegador entregue todos los
// fotogramas (a velocidad normal la pantalla, de 60 Hz, se salta fotogramas y un vídeo de 240 fps parecería de 60).
async function evDetectFps() {
  const v = ev.video;
  if (!("requestVideoFrameCallback" in HTMLVideoElement.prototype)) return 30;
  const times = [];
  await new Promise((resolve) => {
    let done = false;
    const cb = (_, meta) => {
      times.push(meta.mediaTime);
      if (times.length < 25 && !done) v.requestVideoFrameCallback(cb); else finish();
    };
    const finish = () => { if (done) return; done = true; v.pause(); resolve(); };
    v.requestVideoFrameCallback(cb);
    v.playbackRate = 0.125;
    v.play().catch(finish);
    setTimeout(finish, 4000);
  });
  v.pause(); v.playbackRate = 1; v.currentTime = 0;
  const d = [];
  for (let k = 1; k < times.length; k++) { const x = times[k] - times[k - 1]; if (x > 0.0005) d.push(x); }
  if (d.length < 3) return 30;
  d.sort((a, b) => a - b);
  const fps = 1 / d[Math.floor(d.length / 2)];
  return [24, 25, 30, 48, 50, 60, 120, 240].reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
}

function evSeek(i) {
  ev.i = Math.max(0, Math.min(ev.n - 1, i));
  ev.slider.value = ev.i;
  ev.frameEl.textContent = `Fotograma ${ev.i + 1} / ${ev.n}`;
  return new Promise((resolve) => {
    // a mitad de camino hacia el siguiente fotograma, para no caer en el anterior por redondeo
    const a = ev.times[ev.i], b = ev.times[ev.i + 1] ?? a + 1 / ev.fileFps;
    const t = a + (b - a) / 2;
    if (Math.abs(ev.video.currentTime - t) < 1e-4) return resolve();
    ev.video.addEventListener("seeked", () => resolve(), { once: true });
    ev.video.currentTime = t;
  }).then(evDraw);
}
ev.slider.addEventListener("input", () => evSeek(+ev.slider.value));
document.querySelector(".ev-step").addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (b) evSeek(ev.i + +b.dataset.step); });
document.querySelector(".ev-marks").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mark]"); if (!b) return;
  ev.marks[b.dataset.mark] = ev.i; evRender(); evDraw();
});
// jump to a mark by long-press-free method: double click on the mark's value
document.querySelector(".ev-marks").addEventListener("dblclick", (e) => {
  const b = e.target.closest("[data-mark]"); if (b && ev.marks[b.dataset.mark] != null) evSeek(ev.marks[b.dataset.mark]);
});

function evCompute() {
  const c = evCfg(), m = ev.marks, slow = evSlow(c);
  if (m.takeoff == null || m.landing == null || m.landing <= m.takeoff) return null;
  const real = (a, b) => (ev.times[b] - ev.times[a]) / slow; // segundos reales entre dos fotogramas
  const flight = real(m.takeoff, m.landing);
  const h = (9.81 * flight * flight) / 8 * 100;
  const r = { test: c.test, side: c.test === "cmj1" ? c.side : null, flight: flight * 1000, h, frames: m.landing - m.takeoff,
    fpsCapture: c.fps, fileFps: ev.fileFps, slow, frameMs: 1000 / ev.fileFps / slow };
  if (c.test === "dj") {
    if (m.contact == null || m.contact >= m.takeoff) return null;
    r.contact = real(m.contact, m.takeoff) * 1000;
    r.rsi = (h / 100) / (r.contact / 1000);
    r.box = c.box;
  }
  return r;
}
function evRender() {
  const set = (id, k) => { const b = $(id); if (b) b.querySelector("b").textContent = ev.marks[k] != null ? `#${ev.marks[k] + 1}` : "–"; };
  set("ev-m-contact", "contact"); set("ev-m-takeoff", "takeoff"); set("ev-m-landing", "landing");
  const r = evCompute();
  $("ev-save").disabled = !r;
  const odd = r && (r.h < 3 || r.h > 80);
  $("ev-result").innerHTML = r ? `
    ${stat(`${r.h.toFixed(1)} cm`, "Altura (tiempo de vuelo)")}
    ${stat(`${Math.round(r.flight)} ms`, `Tiempo de vuelo · ${r.frames} fotogramas de ${r.frameMs.toFixed(1)} ms`)}
    ${r.rsi != null ? stat(r.rsi.toFixed(2), `RSI · contacto ${Math.round(r.contact)} ms`) : ""}
    ${odd ? `<p class="note warn">Resultado poco creíble. Revisa "Grabado a" (cámara lenta o normal) y que las marcas sean el primer fotograma en el aire y el primero tocando el suelo.</p>` : ""}` :
    `<p class="hint">Marca ${evCfg().test === "dj" ? "contacto, despegue y aterrizaje" : "despegue y aterrizaje"} con los botones, o pulsa "Detectar automáticamente" y ajusta.</p>`;
}
function evDraw() {
  const cv = ev.canvas, v = ev.video;
  if (!v.videoWidth) return;
  cv.width = v.videoWidth; cv.height = v.videoHeight;
  const c2 = cv.getContext("2d"); c2.clearRect(0, 0, cv.width, cv.height);
  if (ev.floor != null) {
    c2.strokeStyle = "#f6ad55"; c2.lineWidth = 3; c2.setLineDash([12, 10]);
    c2.beginPath(); c2.moveTo(0, ev.floor * cv.height); c2.lineTo(cv.width, ev.floor * cv.height); c2.stroke();
  }
  const mk = Object.entries(ev.marks).find(([, f]) => f === ev.i);
  if (mk) {
    c2.fillStyle = "#ecc94b"; c2.font = `700 ${Math.round(cv.height / 14)}px sans-serif`;
    c2.fillText({ contact: "CONTACTO", takeoff: "DESPEGUE", landing: "ATERRIZAJE" }[mk[0]], 20, cv.height / 10);
  }
}

// --- detección automática con pose ---
async function evFootY(c) {
  await evSeek(ev.i);
  ev.ts = Math.max(ev.ts + 1, performance.now());
  const res = landmarker.detectForVideo(ev.video, ev.ts);
  const p = res.landmarks?.[0];
  if (!p) return null;
  const pts = c.test === "cmj1" ? (c.side === "izq" ? [27, 29, 31] : [28, 30, 32]) : [27, 28, 29, 30, 31, 32];
  return { y: Math.max(...pts.map((k) => p[k].y)), leg: Math.abs((p[27].y + p[28].y) / 2 - (p[23].y + p[24].y) / 2) };
}
$("ev-auto").onclick = async () => {
  const btn = $("ev-auto"), c = evCfg();
  btn.disabled = true;
  try {
    ev.statusEl.textContent = "Cargando detección…";
    await loadModel();
    const step = Math.max(1, Math.ceil(ev.n / 300));
    const ys = new Map(), legs = [];
    const at = async (i) => {
      if (ys.has(i)) return ys.get(i);
      ev.i = i; const r = await evFootY(c);
      ys.set(i, r ? r.y : null); if (r) legs.push(r.leg);
      return ys.get(i);
    };
    for (let i = 0; i < ev.n; i += step) {
      await at(i);
      if ((i / step) % 10 === 0) ev.statusEl.textContent = `Analizando… ${Math.round((100 * i) / ev.n)} %`;
    }
    const vals = [...ys.values()].filter((v) => v != null).sort((a, b) => a - b);
    if (vals.length < 10) throw new Error("No se detecta bien al atleta en el vídeo.");
    const leg = legs.sort((a, b) => a - b)[Math.floor(legs.length / 2)] || 0.3;
    const thr = 0.04 * leg;
    const air = async (i, floor) => { const y = await at(i); return y != null && y < floor - thr; };
    // refina una transición entre dos muestras: devuelve el primer fotograma con estado 'target'
    const refine = async (lo, hi, target, floor) => { for (let i = lo + 1; i <= hi; i++) if ((await air(i, floor)) === target) return i; return hi; };
    const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    // muestras con pose, suavizadas (mediana de 3) para que un fallo suelto de la pose no cuente como salto
    const raw = [...ys.entries()].filter(([, y]) => y != null).sort((a, b) => a[0] - b[0]);
    const smp = raw.map(([i], k) => ({ i, y: median(raw.slice(Math.max(0, k - 1), k + 2).map((e) => e[1])) }));
    let takeoff = null, landing = null, contact = null;
    if (c.test === "dj") {
      // suelo = donde termina de pie (último cuarto del vídeo); cajón (aire) -> contacto -> salto -> aterrizaje
      const floor = median(smp.slice(Math.floor(smp.length * 0.75)).map((s) => s.y));
      ev.floor = floor;
      const states = smp.map((s) => ({ i: s.i, a: s.y < floor - thr }));
      const k = states.findIndex((s) => s.a);
      const kc = states.findIndex((s, j) => j > k && !s.a);
      const kt = states.findIndex((s, j) => j > kc && s.a);
      const kl = states.findIndex((s, j) => j > kt && !s.a);
      if (k < 0 || kc < 1 || kt < 1 || kl < 1) throw new Error("No encuentro caída, contacto y salto. Márcalos a mano.");
      contact = await refine(states[kc - 1].i, states[kc].i, false, floor);
      takeoff = await refine(states[kt - 1].i, states[kt].i, true, floor);
      landing = await refine(states[kl - 1].i, states[kl].i, false, floor);
    } else {
      // punto más alto de los pies = mitad del vuelo. El suelo se mide por separado antes y después,
      // porque el atleta casi nunca aterriza exactamente donde despegó (y la cámara lo ve más arriba o abajo).
      let pk = 0;
      smp.forEach((s, k) => { if (s.y < smp[pk].y) pk = k; });
      const before = smp.slice(0, pk), after = smp.slice(pk + 1);
      if (before.length < 3 || after.length < 3) throw new Error("No encuentro el salto completo en el vídeo. Márcalo a mano.");
      const fB = median(before.map((s) => s.y)), fA = median(after.map((s) => s.y));
      if (Math.min(fB, fA) - smp[pk].y < 3 * thr) throw new Error("No encuentro el salto. Márcalo a mano.");
      ev.floor = fA;
      let kb = pk - 1; while (kb >= 0 && smp[kb].y < fB - thr) kb--;
      let ka = pk + 1; while (ka < smp.length && smp[ka].y < fA - thr) ka++;
      if (kb < 0 || ka >= smp.length) throw new Error("No veo los pies en el suelo antes y después del salto. Márcalo a mano.");
      takeoff = await refine(smp[kb].i, smp[kb + 1].i, true, fB);
      landing = await refine(smp[ka - 1].i, smp[ka].i, false, fA);
    }
    ev.marks = { takeoff, landing, ...(contact != null ? { contact } : {}) };
    await evSeek(takeoff);
    evRender();
    ev.statusEl.textContent = "Propuesta automática: revisa cada marca fotograma a fotograma";
  } catch (e) {
    ev.statusEl.textContent = e.message || String(e);
  } finally { btn.disabled = false; }
};

$("ev-save").onclick = () => {
  const r = evCompute(), c = evCfg(); if (!r) return;
  const session = { id: Date.now(), date: new Date().toISOString(), game: "eval", player: c.player, injured: c.injured,
    cfg: { ...c, preset: "" }, aborted: false, summary: r, perSet: [], trials: [r] };
  const all = loadSessions(); all.push(session); saveSessions(all);
  $("ev-save").disabled = true;
  ev.statusEl.textContent = "Guardado ✓";
  evRenderToday();
};
$("ev-new").onclick = () => { ev.form.video.value = ""; ev.work.hidden = true; ev.marks = {}; window.scrollTo(0, 0); };

function evRenderToday() {
  const c = evCfg(), today = new Date().toDateString();
  const rows = loadSessions().filter((s) => s.game === "eval" && s.player === c.player && new Date(s.date).toDateString() === today);
  if (!rows.length) { $("ev-today").innerHTML = ""; return; }
  const groups = {};
  for (const s of rows) { const k = s.summary.test + (s.summary.side ? "-" + s.summary.side : ""); (groups[k] ||= []).push(s.summary); }
  const line = (k, a) => {
    const hs = a.map((x) => x.h), mu = mean(hs), best = Math.max(...hs);
    const rsi = a.filter((x) => x.rsi != null).map((x) => x.rsi);
    const [t, side] = k.split("-");
    return `<tr><td>${TESTS[t]}${side ? ` ${side}.` : ""}</td><td>${a.length}</td><td>${mu.toFixed(1)} cm</td><td>${best.toFixed(1)} cm</td><td>${rsi.length ? mean(rsi).toFixed(2) : "–"}</td></tr>`;
  };
  let lsi = "";
  if (groups["cmj1-izq"] && groups["cmj1-der"]) {
    const L_ = mean(groups["cmj1-izq"].map((x) => x.h)), R_ = mean(groups["cmj1-der"].map((x) => x.h));
    const inj = c.injured;
    const v = inj === "izq" ? (100 * L_) / R_ : inj === "der" ? (100 * R_) / L_ : (100 * Math.min(L_, R_)) / Math.max(L_, R_);
    lsi = `<p class="note"><b>LSI ${inj ? `(lesionada / sana)` : "(menor / mayor)"}: ${Math.round(v)} %</b>${v < 90 ? " · por debajo del 90 % habitual para la vuelta al juego" : ""}</p>`;
  }
  $("ev-today").innerHTML = `<h3>Hoy · ${esc(c.player)}</h3><table>
    <tr><th>Test</th><th>Saltos</th><th>Media</th><th>Mejor</th><th>RSI</th></tr>
    ${Object.entries(groups).map(([k, a]) => line(k, a)).join("")}</table>${lsi}
    <p class="note">Recomendado: 3 saltos válidos por test y quedarse con la media.</p>`;
}
ev.form.player.addEventListener("change", evRenderToday);

// Acceso para pruebas automáticas
window.__readapta = { get game() { return game; }, GAMES };
