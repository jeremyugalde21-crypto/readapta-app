// ReadAPP: guía "¿Cómo se usa?" de cada juego y test, y guía rápida de montaje.
// Módulo independiente: añade los botones a la configuración de cada juego, a la Evaluación de salto
// y al inicio, sin tocar la lógica de los juegos.
//
// VÍDEOS: cuando Jeremy grabe el vídeo de un juego, se pone aquí su dirección y aparece solo en la guía.
// Vale un enlace de YouTube (público u "oculto") o un archivo subido al repositorio, por ejemplo "videos/lateral.mp4".
export const VIDEOS = {
  montaje: "",
  lateral: "",
  dianas: "",
  equilibrio: "",
  saltos: "",
  esquiva: "",
  conos: "",
  tempo: "",
  ybalance: "",
  eval: "",
};

// ---------- Contenido de cada guía ----------
// setup: montaje en 4 fichas · steps: paso a paso · measures: qué mide · tips: consejos y errores frecuentes
const G = {
  lateral: {
    name: "Reacción lateral", ic: "⚡", g: ["#ff7a18", "#ff3d77"],
    goal: "El atleta reacciona a una señal en la pantalla y se desplaza lo más rápido posible al lado correcto.",
    setup: [["📏", "Distancia", "2,5–3 m del móvil"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "De frente, en el centro"], ["↔️", "Espacio", "2–3 pasos libres a cada lado"]],
    steps: [
      "Elige el nivel (o ajusta espera, distancia y tipo de estímulo) y pulsa <b>Empezar</b>.",
      "El atleta se queda <b>quieto en el centro, de frente</b>, hasta que acabe la calibración y la cuenta atrás.",
      "Cuando aparece la señal, se desplaza al lado que indica hasta pasar la <b>línea de llegada</b> y vuelve al centro.",
      "Flechas: ir hacia la flecha. Colores: <b>azul = izquierda, amarillo = derecha</b>. Flecha inversa: ir al lado <b>contrario</b>.",
      "Si sale una señal <b>roja</b> (estímulo falso), no hay que moverse.",
      "Al acabar las series verás los resultados y se guardan en el Historial.",
    ],
    measures: "Tiempo de reacción, tiempo hasta la línea, aciertos, errores de dirección y diferencia entre lados.",
    tips: [
      "Usa el móvil en <b>horizontal</b>: así cabe el recorrido completo a los dos lados.",
      "Si la app avisa de que la línea queda cerca del borde, aleja el móvil o elige una distancia más corta.",
      "Izquierda y derecha son siempre las <b>del atleta</b>.",
    ],
  },
  dianas: {
    name: "Dianas", ic: "🎯", g: ["#00c6ff", "#0062ff"],
    goal: "Aparecen dianas alrededor del atleta en la pantalla y tiene que tocarlas con la mano o el pie.",
    setup: [["📏", "Distancia", "2–3 m del móvil"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "De frente, en el centro"], ["🙆", "Espacio", "Brazos y piernas libres alrededor"]],
    steps: [
      "Elige con qué se toca (manos, pies o mixto), la altura y el alcance, y pulsa <b>Empezar</b>.",
      "El atleta se queda <b>quieto y de frente</b> hasta que acabe la calibración.",
      "La pantalla funciona como un <b>espejo</b>: el atleta se ve a sí mismo y alcanza la diana con la parte del cuerpo que toca.",
      "En mixto: diana <b>azul = mano</b>, diana <b>naranja = pie</b>.",
      "En modo secuencia, se tocan en orden <b>1-2-3</b>.",
      "Si se acaba el tiempo de la diana sin tocarla, cuenta como fallo y sale la siguiente.",
    ],
    measures: "Dianas tocadas, tiempo hasta tocar, fallos y diferencia entre lado izquierdo y derecho.",
    tips: [
      "Con alcance <b>Lejos</b> el atleta tiene que dar un paso: deja espacio a los lados.",
      "Las dianas bajas obligan a flexionar: buen trabajo de bisagra y sentadilla.",
      "Que el atleta mire la pantalla, no la diana real: no hay nada físico que tocar.",
    ],
  },
  equilibrio: {
    name: "Equilibrio", ic: "🧘", g: ["#10b981", "#0891b2"],
    goal: "Mantener el centro del cuerpo dentro de una zona, hacer alcances sobre una pierna o imitar posturas (Espejo).",
    setup: [["📏", "Distancia", "2–3 m del móvil"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "De frente, en el centro"], ["🦶", "Suelo", "Firme y sin obstáculos"]],
    steps: [
      "Elige el nivel: bipodal, monopodal, sentadilla isométrica, <b>Dinámico</b> (alcances) o <b>Espejo de posturas</b>.",
      "El atleta adopta la postura que pide la pantalla (por ejemplo, apoyado solo en la pierna izquierda) y se queda quieto para calibrar.",
      "Durante la serie, el punto de la cadera tiene que quedarse <b>dentro de la zona</b> marcada.",
      "Doble tarea con brazos: <b>azul = brazo izquierdo, amarillo = brazo derecho</b>.",
      "Espejo: aparece una silueta encima del atleta; tiene que <b>imitarla y sostenerla</b>. Verde = conseguida; los puntos rojos marcan qué corregir.",
      "En monopodal alternando, cada serie cambia de pierna: la app lo indica en el descanso.",
    ],
    measures: "Tiempo dentro de la zona, oscilación, apoyos del pie libre, rodilla hacia dentro y diferencia entre piernas. En Espejo: similitud con la silueta y tiempo hasta encajarla.",
    tips: [
      "Vale el móvil en <b>vertical</b>: el atleta no se desplaza.",
      "Si el pie libre toca el suelo, la app lo cuenta: útil para ver la fatiga.",
      "Empieza con zona <b>Amplia</b> y estrecha cuando lo domine.",
    ],
  },
  saltos: {
    name: "Aterrizaje suave", ic: "🦘", g: ["#8b5cf6", "#ec4899"],
    goal: "Saltar y aterrizar suave y estable, con una o dos piernas. La app mide la calidad del aterrizaje y la simetría.",
    setup: [["📏", "Distancia", "2,5–3 m del móvil"], ["📐", "Altura", "Rodilla–cadera del atleta"], ["🧍", "Atleta", "De frente, en el centro"], ["⬆️", "Encuadre", "Margen por encima de la cabeza"]],
    steps: [
      "Elige postura (bipodal o a una pierna) y modo: <b>a la señal</b> o <b>saltos continuos</b>.",
      "El atleta adopta la postura y se queda quieto para calibrar (en monopodal, con el pie libre bien levantado).",
      "A la señal: espera el aviso, salta, aterriza y <b>aguanta 1 s quieto</b>. Si salta antes de la señal, no cuenta.",
      "Continuos: saltos seguidos con el menor tiempo de contacto posible.",
      "En monopodal alternando, cada serie cambia de pierna.",
    ],
    measures: "Altura por tiempo de vuelo, rodilla hacia dentro, amortiguación, estabilidad al caer, tiempo de contacto, RSI y LSI entre piernas.",
    tips: [
      "Deja <b>espacio por encima de la cabeza</b> en la imagen: en lo alto del salto tiene que seguir viéndose entero.",
      "Saltar en el sitio, sin desplazarse hacia delante.",
      "Para medir la altura con precisión usa el test <b>Evaluación de salto</b> (vídeo a cámara lenta).",
    ],
  },
  esquiva: {
    name: "Esquiva", ic: "🏃", g: ["#f43f5e", "#f59e0b"],
    goal: "Esquivar los objetos que llegan por la pantalla: agacharse ante las barras y apartarse de las bolas.",
    setup: [["📏", "Distancia", "2,5–3 m del móvil"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "De frente, en el centro"], ["↔️", "Espacio", "1–2 pasos libres a cada lado"]],
    steps: [
      "Elige el tipo de objetos (mixto, solo laterales o solo agacharse) y la velocidad, y pulsa <b>Empezar</b>.",
      "El atleta se queda quieto y de frente para calibrar.",
      "<b>Barra a la altura de la cabeza:</b> ¡agáchate! <b>Bola que cae encima:</b> apártate a un lado.",
      "Después de cada objeto, vuelve a ponerte de pie en el centro: el siguiente no sale hasta que estés de pie.",
    ],
    measures: "Objetos esquivados, tiempo de reacción y lado preferido para esquivar.",
    tips: [
      "Usa el móvil en <b>horizontal</b>.",
      "La pantalla funciona como un espejo: el atleta se ve a sí mismo.",
      "Empieza en <b>Lenta</b> y sube la velocidad cuando esquive casi todo.",
    ],
  },
  conos: {
    name: "Conos de colores", ic: "🚦", g: ["#2b6cb0", "#c53030"],
    goal: "La pantalla cambia de color y el atleta sale hacia el cono de ese color y vuelve al centro.",
    setup: [["🚦", "Conos", "En cruz, a 2–4 m del atleta"], ["📏", "Móvil", "Delante, detrás del cono verde"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "En el centro, mirando la pantalla"]],
    steps: [
      "Coloca los conos: <b>azul a la izquierda, amarillo a la derecha, verde adelante, rojo atrás</b> (izquierda y derecha del atleta).",
      "Pon el móvil en el trípode delante del atleta, detrás del cono verde.",
      "Elige 2 o 4 conos y el modo: <b>con cámara</b> (mide) o <b>solo pantalla</b> (solo cambia de color, sin medir).",
      "El atleta se queda quieto en el centro de la cruz para calibrar.",
      "Cuando la pantalla cambia de color, sale hacia ese cono y <b>vuelve al centro</b>. El siguiente color sale cuando ha vuelto.",
    ],
    measures: "Tiempo de reacción, si fue al cono correcto y tiempo de ida y vuelta, por color.",
    tips: [
      "Con cámara, el atleta tiene que verse de cuerpo entero también cuando va al cono rojo (atrás): no pongas el móvil demasiado cerca.",
      "El modo <b>solo pantalla</b> sirve para campo grande o para varios atletas a la vez.",
      "Sube el brillo del móvil al máximo para que el color se vea bien de lejos.",
    ],
  },
  tempo: {
    name: "Sentadilla con tempo", ic: "🏋️", g: ["#7c3aed", "#ff3d8b"],
    goal: "Hacer sentadillas siguiendo un ritmo de bajada, pausa y subida marcado en pantalla con una guía y pitidos.",
    setup: [["📏", "Distancia", "2,5–3 m del móvil"], ["📐", "Altura", "Cadera del atleta"], ["🧍", "Atleta", "De frente, pies al ancho de caderas"], ["🔊", "Sonido", "Volumen alto"]],
    steps: [
      "Elige postura (bipodal o a una pierna), la profundidad y el tempo (por ejemplo <b>3-1-1</b>: 3 s bajar, 1 s pausa, 1 s subir).",
      "El atleta se queda quieto y de frente para calibrar.",
      "Sigue la <b>guía de la pantalla y los pitidos</b>: baja, aguanta abajo, sube y espera arriba la siguiente repetición.",
      "Al final de cada repetición la app marca si fue perfecta (tempo, profundidad y sin rodilla hacia dentro).",
    ],
    measures: "Por repetición: profundidad, tiempo real de cada fase frente al pedido, rodilla hacia dentro y desplazamiento de la cadera. Simetría entre piernas.",
    tips: [
      "Vale el móvil en <b>vertical</b>.",
      "Profundidad 100 % = cadera a la altura de la rodilla (paralela).",
      "Quita el <b>modo silencio</b> del iPhone: sin pitidos cuesta seguir el ritmo.",
    ],
  },
  ybalance: {
    name: "Y-Balance test", ic: "🧭", g: ["#00c6ff", "#7c3aed"], test: true,
    goal: "Test de alcance máximo sobre una pierna en tres direcciones: anterior, posteromedial y posterolateral.",
    setup: [["📏", "Cinta", "En Y, marcada en cm"], ["📷", "Cámara", "En ángulo recto con la cinta"], ["📐", "Altura", "Rodilla del atleta"], ["📏", "Distancia", "2,5–3 m"]],
    steps: [
      "Pega la cinta en forma de Y. El <b>dedo gordo del pie de apoyo</b> va en el centro.",
      "Opcional: escribe la <b>longitud de pierna</b> (EIAS a maléolo) para tener el resultado también en cm.",
      "La app te dice dónde poner la cámara en cada momento: ① de lado para la anterior; ② y ③ delante en diagonal (45°) para las posteriores.",
      "En cada dirección: dos pies juntos para calibrar, después apoyo en una pierna, <b>alcanza con el pie libre y vuelve</b> sin apoyarlo.",
      "No vale si apoya el pie libre, levanta el talón o mueve el pie de apoyo: la app lo anula y pide otro intento.",
      "Con las dos piernas, la cámara solo se mueve dos veces.",
    ],
    measures: "Mejor alcance válido por dirección (% de pierna y cm), compuesto, asimetría entre piernas, valgo de rodilla, caída de pelvis y flexión de tronco.",
    tips: [
      "Haz 2–3 intentos de práctica por dirección antes de medir.",
      "Anota también los cm de la cinta en los resultados: sirve para validar la medida de la app.",
      "Apoyo derecho: posteromedial = atrás-izquierda. Al revés con el apoyo izquierdo.",
    ],
  },
  eval: {
    name: "Evaluación de salto", ic: "🦘", g: ["#00c6ff", "#ec4899"], test: true,
    goal: "Medir la altura del salto (CMJ, SJ, a una pierna o drop jump) a partir de un vídeo a cámara lenta.",
    setup: [["🎞️", "Cámara", "Cámara lenta 240 fps"], ["📏", "Distancia", "1,5–2 m"], ["📐", "Altura", "20–30 cm del suelo"], ["👟", "Encuadre", "Pies y suelo siempre a la vista"]],
    steps: [
      "Graba el salto con la cámara del iPhone en modo <b>CÁM. LENTA</b> (1080p a 240 fps), con el móvil fijo en trípode.",
      "Un salto por vídeo: 1–2 s quieto, el salto y 1–2 s quieto después de aterrizar. Manos en la cadera.",
      "En la app: escribe el jugador, elige el test y pulsa <b>Elegir vídeo del salto</b> (desde Fotos, sin pasar por WhatsApp).",
      "Pulsa <b>Detectar automáticamente</b> y revisa los fotogramas de despegue y aterrizaje con los botones −1 / +1.",
      "Pulsa <b>Guardar salto</b>. Repite con <b>Otro vídeo</b> para los siguientes intentos.",
    ],
    measures: "Altura por tiempo de vuelo, RSI (drop jump) y LSI entre piernas.",
    tips: [
      "Despegue = primer fotograma en el aire. Aterrizaje = primer fotograma tocando el suelo.",
      "Si cae con las rodillas flexionadas, la altura sale inflada: aterrizar con las piernas estiradas.",
      "Con 240 fps cada fotograma dura unos <b>4,2 ms</b>; si la app indica 8,3 ms o más, el vídeo ha perdido fotogramas.",
    ],
  },
};
const KEY_BY_NAME = Object.fromEntries(Object.entries(G).map(([k, v]) => [v.name, k]));

// ---------- Utilidades ----------
const SEEN = "readapp.howto.seen";
const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || {}; } catch { return {}; } };
const markSeen = (k) => { const s = seen(); s[k] = 1; localStorage.setItem(SEEN, JSON.stringify(s)); };
const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// Vídeo de YouTube (enlace normal, corto o Shorts) o archivo de vídeo
function videoHTML(src, title) {
  if (!src) return null;
  const yt = src.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
  if (yt) {
    const short = /shorts\//.test(src);
    return `<div class="ht-video${short ? " tall" : ""}"><iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}?playsinline=1&rel=0&modestbranding=1"
      title="${title}" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
  }
  return `<div class="ht-video file"><video src="${src}" controls playsinline preload="metadata"></video></div>`;
}
function videoBlock(k, d) {
  return videoHTML(VIDEOS[k], d.name) || `<div class="ht-video empty"><div class="ht-play">▶</div>
    <b>Vídeo tutorial próximamente</b><span>Mientras tanto, sigue estos pasos.</span></div>`;
}

// ---------- Ilustración del montaje (vista lateral) ----------
const SETUP_SVG = `<svg class="ht-svg" viewBox="0 0 340 190" aria-hidden="true">
  <defs><linearGradient id="htlight" x1="0" x2="1"><stop offset="0" stop-color="#ffe58a" stop-opacity=".55"/><stop offset="1" stop-color="#ffe58a" stop-opacity="0"/></linearGradient></defs>
  <path d="M30 30 L260 70 L260 165 L30 120 Z" fill="url(#htlight)" opacity=".35"/>
  <g><circle cx="22" cy="26" r="11" fill="#ffd84d"/><g stroke="#ffd84d" stroke-width="3" stroke-linecap="round">
    <line x1="22" y1="6" x2="22" y2="10"/><line x1="2" y1="26" x2="6" y2="26"/><line x1="8" y1="12" x2="11" y2="15"/><line x1="36" y1="12" x2="33" y2="15"/><line x1="38" y1="26" x2="42" y2="26"/></g></g>
  <line x1="10" y1="166" x2="330" y2="166" stroke="#ffffff55" stroke-width="2"/>
  <g stroke="#cfd8e3" stroke-width="3" stroke-linecap="round"><line x1="70" y1="104" x2="56" y2="166"/><line x1="70" y1="104" x2="84" y2="166"/><line x1="70" y1="104" x2="70" y2="166"/></g>
  <rect x="62" y="84" width="16" height="22" rx="3" fill="#0b0820" stroke="#4fd1c5" stroke-width="2.5"/>
  <circle cx="74" cy="95" r="2.5" fill="#4fd1c5"/>
  <path d="M78 95 L262 34 M78 95 L262 168" stroke="#4fd1c5" stroke-width="1.5" stroke-dasharray="4 5" fill="none" opacity=".8"/>
  <g stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <polyline points="262,62 262,104"/><polyline points="262,70 252,88 250,104"/><polyline points="262,70 272,88 274,104"/>
    <polyline points="262,104 256,134 254,164"/><polyline points="262,104 268,134 270,164"/></g>
  <circle cx="262" cy="48" r="10" fill="#fff"/>
  <g stroke="#ffd84d" stroke-width="2" fill="#ffd84d"><line x1="84" y1="178" x2="246" y2="178"/><path d="M84 178 l8 -4 v8 z M246 178 l-8 -4 v8 z" stroke="none"/></g>
  <text x="165" y="174" text-anchor="middle" fill="#ffd84d" font-size="12" font-weight="800">2,5–3 m</text>
  <g stroke="#ff8fb8" stroke-width="2"><line x1="104" y1="104" x2="104" y2="164"/><line x1="99" y1="104" x2="109" y2="104"/><line x1="99" y1="164" x2="109" y2="164"/></g>
  <text x="110" y="138" fill="#ff8fb8" font-size="11" font-weight="800">altura de cadera</text>
  <text x="296" y="40" text-anchor="middle" fill="#c6ff3d" font-size="11" font-weight="800">cabeza</text>
  <text x="300" y="160" text-anchor="middle" fill="#c6ff3d" font-size="11" font-weight="800">y pies</text>
  <text x="300" y="173" text-anchor="middle" fill="#c6ff3d" font-size="11" font-weight="800">a la vista</text>
</svg>`;

const MONTAJE = {
  name: "Guía rápida de montaje", ic: "📐", g: ["#0ea5e9", "#6366f1"],
  goal: "Cinco minutos de montaje bien hecho = medidas fiables. Esto vale para todos los juegos con cámara.",
  sections: [
    ["📱", "Colocación del móvil", [
      "En un <b>trípode</b> o apoyado en algo fijo: nunca en la mano.",
      "A <b>2,5–3 m</b> del atleta y a la <b>altura de su cadera</b>.",
      "Cámara <b>frontal</b> (pantalla hacia el atleta) para que se vea jugando. La trasera da mejor imagen, pero el atleta no ve la pantalla.",
      "<b>Horizontal</b> para los juegos con desplazamiento (Reacción lateral, Esquiva, Conos). <b>Vertical</b> vale para los que se hacen en el sitio (Equilibrio, Sentadilla).",
      "No muevas ni gires el móvil durante la serie: si se gira, la app vuelve a calibrar.",
    ]],
    ["🖼️", "Encuadre", [
      "Se tiene que ver el <b>cuerpo entero</b>: de la cabeza a los pies, con un poco de margen.",
      "En la calibración la barra de arriba dice <b>\"Cuerpo completo\"</b> cuando está bien.",
      "Si dice \"No se ve el cuerpo entero\": aleja el móvil o bájalo un poco.",
      "Solo una persona en la imagen: que nadie pase por detrás del atleta.",
    ]],
    ["💡", "Luz, ropa y fondo", [
      "La luz tiene que dar <b>de frente al atleta</b>. Evita ventanas o focos detrás de él (contraluz).",
      "Mejor <b>ropa ajustada</b> que contraste con el fondo (oscura con pared clara o al revés).",
      "Fondo despejado: sin espejos, ni gente, ni pósters de personas.",
    ]],
    ["🔊", "Sonido y pantalla", [
      "Quita el <b>modo silencio</b> del iPhone (el interruptor o botón lateral) y sube el volumen: si no, los pitidos no suenan.",
      "Brillo alto para que los colores se vean de lejos.",
      "No bloquees la pantalla ni cambies de app durante la serie: la serie interrumpida se repite.",
    ]],
    ["✅", "Antes de empezar", [
      "Batería cargada (la cámara gasta bastante).",
      "Añade ReadAPP a la <b>pantalla de inicio</b>: Safari → Compartir → <b>Añadir a pantalla de inicio</b>.",
      "La primera vez, <b>permite el acceso a la cámara</b> cuando lo pida.",
      "Espacio libre alrededor del atleta y suelo que no resbale.",
    ]],
  ],
};

// ---------- Hoja (pantalla completa) ----------
let sheet = null, lastFocus = null;
function close() {
  if (!sheet) return;
  sheet.querySelectorAll("video").forEach((v) => v.pause());
  const s = sheet; sheet = null;
  s.classList.add("out");
  setTimeout(() => s.remove(), 220);
  document.documentElement.classList.remove("ht-lock");
  lastFocus?.focus?.();
}
function openSheet(html, g) {
  if (sheet) { sheet.remove(); sheet = null; }
  lastFocus = document.activeElement;
  sheet = el(`<div class="ht-sheet" role="dialog" aria-modal="true" style="--g1:${g[0]};--g2:${g[1]}">${html}</div>`);
  document.body.appendChild(sheet);
  document.documentElement.classList.add("ht-lock");
  sheet.addEventListener("click", (e) => {
    if (e.target.closest(".ht-close")) close();
    else if (e.target.closest(".ht-to-montaje")) openMontaje();
  });
  sheet.querySelector(".ht-close")?.focus({ preventScroll: true });
}
addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
addEventListener("popstate", close);

const head = (d, sub) => `<div class="ht-head"><button type="button" class="ht-close" aria-label="Cerrar">✕</button>
  <div class="ht-ic">${d.ic}</div><div class="ht-kick">${sub}</div><h2>${d.name}</h2><p>${d.goal}</p></div>`;

export function openGuide(k) {
  const d = G[k];
  if (!d) return openMontaje();
  markSeen(k);
  updateNudge();
  openSheet(`${head(d, d.test ? "¿Cómo se hace el test?" : "¿Cómo se usa?")}
    <div class="ht-body">
      ${videoBlock(k, d)}
      <h3>Montaje</h3>
      <div class="ht-tiles">${d.setup.map(([i, t, v]) => `<div class="ht-tile"><span>${i}</span><b>${t}</b><small>${v}</small></div>`).join("")}</div>
      <h3>Paso a paso</h3>
      <ol class="ht-steps">${d.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
      <div class="ht-measure"><b>📊 Qué mide</b><span>${d.measures}</span></div>
      <h3>Consejos</h3>
      <ul class="ht-tips">${d.tips.map((s) => `<li>${s}</li>`).join("")}</ul>
      <button type="button" class="ht-link ht-to-montaje"><span>📐</span><span><b>Guía rápida de montaje</b><small>Móvil, distancia, luz y sonido</small></span><span>›</span></button>
      <button type="button" class="ht-ok ht-close">Entendido</button>
    </div>`, d.g);
}

export function openMontaje() {
  const d = MONTAJE;
  openSheet(`${head(d, "Antes de empezar")}
    <div class="ht-body">
      ${videoHTML(VIDEOS.montaje, d.name) || ""}
      <div class="ht-figure">${SETUP_SVG}</div>
      ${d.sections.map(([i, t, items]) => `<section class="ht-sec"><h3><span>${i}</span>${t}</h3><ul class="ht-tips">${items.map((s) => `<li>${s}</li>`).join("")}</ul></section>`).join("")}
      <div class="ht-measure"><b>🧪 Test y Evaluación de salto</b><span>Tienen su propio montaje: lo explica el botón <b>¿Cómo se hace?</b> de cada test.</span></div>
      <button type="button" class="ht-ok ht-close">Entendido</button>
    </div>`, d.g);
}

// ---------- Botones en la app ----------
function currentKey() { return KEY_BY_NAME[document.getElementById("cfg-title")?.textContent?.trim()] || null; }
let cfgBtn = null;
function updateNudge() {
  const k = currentKey();
  if (cfgBtn && k) {
    cfgBtn.classList.toggle("new", !seen()[k]);
    cfgBtn.querySelector("b").textContent = G[k]?.test ? "¿Cómo se hace?" : "¿Cómo se usa?";
  }
}

function init() {
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.href = new URL("howto.css" + new URL(import.meta.url).search, import.meta.url).href;
  document.head.appendChild(link);

  // Configuración de cada juego y del Y-Balance: botón en la cabecera
  const top = document.querySelector("#cfg-hero .hero-top");
  if (top) {
    cfgBtn = el(`<button type="button" class="ht-btn"><span>❔</span><b>¿Cómo se usa?</b></button>`);
    cfgBtn.onclick = () => openGuide(currentKey());
    top.insertBefore(cfgBtn, document.getElementById("cfg-badge"));
    const title = document.getElementById("cfg-title");
    if (title) new MutationObserver(updateNudge).observe(title, { childList: true, characterData: true, subtree: true });
  }

  // Evaluación de salto: botón en la barra superior
  const evBar = document.querySelector("#s-eval .bar");
  if (evBar) {
    const b = el(`<button type="button" class="ht-btn solid" aria-label="¿Cómo se hace?"><span>❔</span><b>Guía</b></button>`);
    b.onclick = () => openGuide("eval");
    evBar.appendChild(b);
  }

  // Inicio: acceso a la guía de montaje
  const rows = document.querySelector("#s-home .rows");
  if (rows) {
    const r = el(`<button type="button" class="row ht-row"><span class="ic">📐</span><span class="tx"><strong>Guía de montaje</strong><span>Dónde poner el móvil, distancia, luz y sonido</span></span><span class="go">›</span></button>`);
    r.onclick = openMontaje;
    rows.appendChild(r);
  }
  // Juegos y Tests: acceso rápido a la misma guía
  for (const id of ["s-games", "s-tests"]) {
    const bar = document.querySelector(`#${id} .bar`);
    if (!bar) continue;
    const b = el(`<button type="button" class="ht-btn solid"><span>📐</span><b>Montaje</b></button>`);
    b.onclick = openMontaje;
    bar.appendChild(b);
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
