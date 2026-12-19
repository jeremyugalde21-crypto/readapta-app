// ReadAPP: acceso solo con correo verificado y aprobado por el administrador.
//
// Cómo funciona:
// - Cada persona crea su cuenta (correo + contraseña) y confirma su correo con el enlace que envía Firebase.
// - Con el correo confirmado, la app busca su correo en la lista "permitidos" (Firestore).
//   Si no está, deja una solicitud en "solicitudes" y espera a que el administrador la apruebe.
// - El administrador (el correo puesto en las reglas de Firestore) ve la fila "Accesos" en el inicio
//   para aprobar solicitudes, añadir correos a mano o quitar el acceso.
// - Sin conexión: si el acceso se comprobó hace menos de 30 días en este dispositivo, la app abre igual.
//
// Este archivo es el código fuente. La app carga auth.bundle.js, que se genera con:
//   npm install firebase esbuild && npx esbuild src/auth.js --bundle --format=esm --minify --outfile=auth.bundle.js
import { initializeApp } from "firebase/app";
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, signOut, reload, connectAuthEmulator,
} from "firebase/auth";
import {
  getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, serverTimestamp, connectFirestoreEmulator,
} from "firebase/firestore/lite";

const CACHE = "readapp.acceso";           // { email, ok: fecha ms, admin }
const OFFLINE_DAYS = 30;
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const gate = $("auth-gate");
const norm = (e) => String(e || "").trim().toLowerCase();
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

let auth, db, current = null, isAdmin = false;

// ---------- Pantallas del acceso ----------
function view(name, data = {}) {
  gate.querySelectorAll("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== name));
  gate.querySelectorAll("[data-mail]").forEach((n) => (n.textContent = data.email || (current && current.email) || ""));
  msg("");
  root.classList.add("locked");
}
function msg(text, ok = false) {
  gate.querySelectorAll(".ag-msg").forEach((m) => { m.textContent = text; m.classList.toggle("ok", ok); });
}
function busy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  if (on) { btn.dataset.txt = btn.textContent; btn.textContent = "Un momento…"; }
  else if (btn.dataset.txt) btn.textContent = btn.dataset.txt;
}
function unlock(email, admin) {
  root.classList.remove("locked");
  const bar = $("session-bar");
  if (bar) { bar.querySelector(".sb-mail").textContent = email; bar.hidden = false; }
  const row = $("row-access");
  if (row) row.hidden = !admin;
}
function readCache() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch { return null; } }
function writeCache(v) { try { v ? localStorage.setItem(CACHE, JSON.stringify(v)) : localStorage.removeItem(CACHE); } catch {} }

const ERR = {
  "auth/invalid-email": "Ese correo no es válido.",
  "auth/missing-password": "Escribe la contraseña.",
  "auth/invalid-credential": "Correo o contraseña incorrectos.",
  "auth/wrong-password": "Correo o contraseña incorrectos.",
  "auth/user-not-found": "Correo o contraseña incorrectos.",
  "auth/email-already-in-use": "Ese correo ya tiene cuenta. Usa «Entrar» o «¿Olvidaste tu contraseña?».",
  "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
  "auth/too-many-requests": "Demasiados intentos. Espera unos minutos y vuelve a probar.",
  "auth/network-request-failed": "Sin conexión. Revisa el internet y vuelve a probar.",
};
const errText = (e) => ERR[e && e.code] || "Algo falló (" + ((e && (e.code || e.message)) || "error") + "). Vuelve a probar.";

// ---------- Comprobar el acceso ----------
async function check(user) {
  current = user;
  if (!user) { writeCache(null); return view("login"); }
  const email = norm(user.email);
  if (!user.emailVerified) return view("verify", { email });

  const cache = readCache();
  try {
    // Tras confirmar el correo, el token guardado aún dice "sin verificar": pedir uno nuevo.
    const tok = await user.getIdTokenResult();
    if (!tok.claims.email_verified) await user.getIdToken(true);
    const snap = await getDoc(doc(db, "permitidos", email));
    let admin = null;
    if (!snap.exists() && (admin = await probeAdmin())) {
      // El administrador entra siempre: se añade a sí mismo a la lista la primera vez.
      await setDoc(doc(db, "permitidos", email), { email, fecha: serverTimestamp(), por: email });
    } else if (!snap.exists()) {
      writeCache(null);
      // Deja (o renueva) la solicitud para que el administrador la vea.
      await setDoc(doc(db, "solicitudes", email), { email, fecha: serverTimestamp() }).catch(() => {});
      return view("pending", { email });
    }
    isAdmin = admin === null ? await probeAdmin() : admin;
    writeCache({ email, ok: Date.now(), admin: isAdmin });
    unlock(email, isAdmin);
  } catch (e) {
    // Sin conexión o Firestore caído: usar la última comprobación si es reciente.
    if (cache && cache.email === email && Date.now() - cache.ok < OFFLINE_DAYS * 864e5) {
      isAdmin = !!cache.admin;
      return unlock(email, isAdmin);
    }
    view("error");
    msg(e && e.code === "permission-denied"
      ? "Las reglas de acceso no están bien configuradas (permiso denegado)."
      : "No se pudo comprobar tu acceso. Revisa el internet y pulsa «Reintentar».");
  }
}
// Solo el administrador puede leer la lista de solicitudes (lo deciden las reglas de Firestore).
async function probeAdmin() {
  try { await getDocs(collection(db, "solicitudes")); return true; } catch { return false; }
}

// ---------- Panel de accesos (solo administrador) ----------
async function renderAccess() {
  const box = $("acc-lists");
  if (!box) return;
  box.innerHTML = '<p class="acc-empty">Cargando…</p>';
  try {
    const [req, ok] = await Promise.all([getDocs(collection(db, "solicitudes")), getDocs(collection(db, "permitidos"))]);
    const allowed = new Set(ok.docs.map((d) => d.id));
    const pend = req.docs.map((d) => d.id).filter((e) => !allowed.has(e)).sort();
    const me = norm(current && current.email);
    const li = (e, btns) => `<li><span>${esc(e)}</span><span class="acc-btns">${btns}</span></li>`;
    box.innerHTML =
      `<h3>Solicitudes pendientes <em>${pend.length}</em></h3>` +
      (pend.length ? `<ul>${pend.map((e) => li(e,
        `<button class="acc-ok" data-approve="${esc(e)}">Aprobar</button><button class="acc-no" data-reject="${esc(e)}">Rechazar</button>`)).join("")}</ul>`
        : '<p class="acc-empty">No hay solicitudes. Cuando alguien cree su cuenta y confirme su correo, aparecerá aquí.</p>') +
      `<h3>Con acceso <em>${allowed.size}</em></h3>` +
      `<ul>${[...allowed].sort().map((e) => li(e, e === me ? '<span class="acc-you">Tú</span>'
        : `<button class="acc-no" data-remove="${esc(e)}">Quitar</button>`)).join("")}</ul>`;
  } catch (e) {
    box.innerHTML = `<p class="acc-empty">No se pudo cargar (${esc(e.code || e.message)}).</p>`;
  }
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
async function approve(email) {
  await setDoc(doc(db, "permitidos", email), { email, fecha: serverTimestamp(), por: norm(current.email) });
  await deleteDoc(doc(db, "solicitudes", email)).catch(() => {});
}

function wireAccessPanel() {
  const panel = $("s-access");
  if (!panel) return;
  document.addEventListener("click", (e) => { if (e.target.closest('[data-go="s-access"]')) renderAccess(); });
  panel.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-approve],button[data-reject],button[data-remove]");
    if (!b) return;
    const email = b.dataset.approve || b.dataset.reject || b.dataset.remove;
    if (b.dataset.remove && !confirm("¿Quitar el acceso a " + email + "?")) return;
    busy(b, true);
    try {
      if (b.dataset.approve) await approve(email);
      else if (b.dataset.reject) await deleteDoc(doc(db, "solicitudes", email));
      else await deleteDoc(doc(db, "permitidos", email));
    } catch (err) { alert("No se pudo: " + (err.code || err.message)); }
    renderAccess();
  });
  const form = $("acc-add");
  if (form) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = form.querySelector("input"), btn = form.querySelector("button");
    const email = norm(inp.value);
    if (!isEmail(email)) { inp.focus(); return; }
    busy(btn, true);
    try { await approve(email); inp.value = ""; } catch (err) { alert("No se pudo: " + (err.code || err.message)); }
    busy(btn, false);
    renderAccess();
  });
}

// ---------- Botones y formularios del acceso ----------
function wireGate() {
  gate.addEventListener("click", async (e) => {
    const go = e.target.closest("[data-to]");
    if (go) { e.preventDefault(); return view(go.dataset.to); }
    const act = e.target.closest("[data-act]");
    if (!act) return;
    e.preventDefault();
    const a = act.dataset.act;
    busy(act, true);
    try {
      if (a === "logout") await signOut(auth);
      else if (a === "recheck") { if (current) { await reload(current); await check(auth.currentUser); } }
      else if (a === "resend") { await sendEmailVerification(current); msg("Enlace enviado de nuevo. Mira también en «Spam».", true); }
    } catch (err) {
      if (err && err.code === "auth/too-many-requests") msg(ERR[err.code]); else msg(errText(err));
    }
    busy(act, false);
    if (a === "recheck" && current && !current.emailVerified && !gate.querySelector('[data-view="verify"]').hidden)
      msg("Todavía no aparece confirmado. Abre el enlace del correo y vuelve a pulsar.");
  });

  gate.querySelectorAll("form[data-form]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = f.dataset.form;
    const email = norm(f.querySelector('[name="email"]').value);
    const pass = (f.querySelector('[name="pass"]') || {}).value || "";
    const pass2 = (f.querySelector('[name="pass2"]') || {}).value;
    const btn = f.querySelector('button[type="submit"]');
    if (!isEmail(email)) return msg("Escribe un correo válido.");
    if (kind === "register" && pass !== pass2) return msg("Las contraseñas no coinciden.");
    busy(btn, true);
    try {
      if (kind === "login") await signInWithEmailAndPassword(auth, email, pass);
      else if (kind === "register") {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        await sendEmailVerification(cred.user).catch(() => {});
      } else if (kind === "reset") {
        await sendPasswordResetEmail(auth, email);
        msg("Si ese correo tiene cuenta, te llegó un enlace para crear una contraseña nueva.", true);
      }
    } catch (err) { msg(errText(err)); }
    busy(btn, false);
  }));

  const out = $("btn-logout");
  if (out) out.addEventListener("click", async () => {
    if (!confirm("¿Cerrar sesión? Tus resultados guardados en este dispositivo no se borran.")) return;
    writeCache(null);
    await signOut(auth);
  });
}

// ---------- Arranque ----------
function start() {
  const cfg = window.READAPP_FIREBASE;
  if (!gate) return;
  if (!cfg || !cfg.apiKey) return view("noconfig");
  const app = initializeApp(cfg);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  auth.languageCode = "es";
  db = getFirestore(app);
  if (cfg.emulator) { // solo para pruebas locales
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8085);
  }
  wireGate();
  wireAccessPanel();
  // Si ya se comprobó antes en este dispositivo, no hacer esperar: se abre y luego se confirma.
  const cache = readCache();
  if (cache && Date.now() - cache.ok < OFFLINE_DAYS * 864e5) unlock(cache.email, !!cache.admin);
  onAuthStateChanged(auth, (u) => {
    if (!u) { $("session-bar") && ($("session-bar").hidden = true); $("row-access") && ($("row-access").hidden = true); }
    check(u);
  });
}
start();
