// ReadAPP: pantalla de presentación (splash) y copia de seguridad de los datos.
// Script clásico (no módulo) para que el splash se quite aunque app.js tarde en cargar.
(function () {
  "use strict";

  // ---------- Pantalla de presentación ----------
  // Se ve al abrir la app (una vez por sesión del navegador). Un toque la salta.
  var splash = document.getElementById("splash");
  if (splash) {
    var seen = false;
    try { seen = sessionStorage.getItem("readapp.splash") === "1"; sessionStorage.setItem("readapp.splash", "1"); } catch (e) {}
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var hide = function () {
      if (!splash || splash.classList.contains("out")) return;
      splash.classList.add("out");
      setTimeout(function () { if (splash) { splash.remove(); splash = null; } }, 450);
    };
    if (seen) { splash.remove(); splash = null; }
    else {
      splash.addEventListener("click", hide);
      setTimeout(hide, reduce ? 700 : 2300);
    }
  }

  // ---------- Copia de seguridad ----------
  // Guarda todo lo que la app tiene en este dispositivo (historial, jugadores recientes, ajustes) en un
  // archivo .json, y lo restaura en otro dispositivo o en otra dirección web (dominio nuevo).
  var PREFIXES = ["readapta.", "readapp."];
  var SESSIONS = "readapta.sessions.v1";
  var mine = function (k) { return k && k !== "readapp.splash" && PREFIXES.some(function (p) { return k.indexOf(p) === 0; }); };

  function collect() {
    var data = {};
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (mine(k)) data[k] = localStorage.getItem(k); }
    return data;
  }
  function countSessions(raw) { try { return (JSON.parse(raw) || []).length; } catch (e) { return 0; } }

  function exportBackup() {
    var data = collect();
    var n = countSessions(data[SESSIONS]);
    var body = JSON.stringify({ app: "ReadAPP", tipo: "copia", version: 1, fecha: new Date().toISOString(), origen: location.host, datos: data });
    var name = "readapp-copia-" + new Date().toISOString().slice(0, 10) + ".json";
    var file;
    try { file = new File([body], name, { type: "application/json" }); } catch (e) { file = null; }
    // En iPhone/iPad, compartir permite guardarla en Archivos, AirDrop o WhatsApp.
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "Copia de ReadAPP" }).then(function () { toast("Copia guardada: " + n + " sesiones"); }).catch(function () {});
      return;
    }
    var url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    var a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast("Copia descargada: " + n + " sesiones");
  }

  // Une las sesiones (sin duplicar, por id) y copia el resto de ajustes que falten en este dispositivo.
  function importBackup(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return toast("Ese archivo no es una copia de ReadAPP", true); }
    if (!j || j.app !== "ReadAPP" || !j.datos) return toast("Ese archivo no es una copia de ReadAPP", true);
    var cur = [], inc = [];
    try { cur = JSON.parse(localStorage.getItem(SESSIONS)) || []; } catch (e) {}
    try { inc = JSON.parse(j.datos[SESSIONS] || "[]") || []; } catch (e) {}
    var ids = {}; cur.forEach(function (s) { ids[s.id] = 1; });
    var added = inc.filter(function (s) { return s && !ids[s.id]; });
    var all = cur.concat(added).sort(function (a, b) { return (a.id || 0) - (b.id || 0); });
    if (added.length) localStorage.setItem(SESSIONS, JSON.stringify(all));
    Object.keys(j.datos).forEach(function (k) {
      if (k === SESSIONS || !mine(k)) return;
      if (localStorage.getItem(k) == null) localStorage.setItem(k, j.datos[k]);
    });
    toast(added.length ? "Restauradas " + added.length + " sesiones nuevas" : "No había sesiones nuevas: ya estaban todas");
    if (added.length) setTimeout(function () { location.reload(); }, 1400);
  }

  function toast(msg, bad) {
    var t = document.createElement("div");
    t.className = "rb-toast" + (bad ? " bad" : "");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("out"); }, 2600);
    setTimeout(function () { t.remove(); }, 3100);
  }

  var exp = document.getElementById("btn-backup");
  var imp = document.getElementById("btn-restore");
  var inp = document.getElementById("restore-file");
  if (exp) exp.addEventListener("click", exportBackup);
  if (imp && inp) {
    imp.addEventListener("click", function () { inp.value = ""; inp.click(); });
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () { importBackup(String(r.result)); };
      r.readAsText(f);
    });
  }

  // ---------- Sesión (acceso privado con Cloudflare Access) ----------
  // Si la app está detrás de Cloudflare Access, muestra con qué correo se entró y un botón para salir.
  // En cualquier otro sitio (p. ej. sin Access) la petición falla y no se muestra nada.
  var who = document.getElementById("session-bar");
  if (who && location.protocol === "https:" && !/github\.io$/.test(location.hostname)) {
    fetch("/cdn-cgi/access/get-identity", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.email) return;
        who.querySelector(".sb-mail").textContent = j.email;
        who.hidden = false;
      }).catch(function () {});
  }
})();
