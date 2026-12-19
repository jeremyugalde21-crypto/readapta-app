# ReadAPP

Juegos interactivos para readaptación deportiva. La cámara del móvil o tablet detecta el movimiento del atleta (MediaPipe Pose); el atleta no toca el dispositivo.

## Juegos

- **Reacción lateral**: tiempo de reacción y cambio de dirección a izquierda/derecha, con flechas, colores, flecha inversa y estímulos falsos.
- **Dianas**: tocar dianas con manos o pies, a distintas alturas y alcances, simples o en secuencia 1-2-3.
- **Equilibrio**: mantener el centro de la cadera en una zona en bipodal, monopodal (alternando pierna) o sentadilla, con aviso de apoyo del pie libre, rodilla hacia dentro y doble tarea opcional. Modo dinámico: alcances con las manos (a los lados, arriba, abajo) y con el pie libre (hacia fuera y cruzado) sobre la pierna de apoyo, con 6 niveles que suben con 3 aciertos seguidos y bajan con 2 fallos. Modo Espejo de posturas: aparece una silueta (brazos en Y-T-W, zancada, bisagra de cadera, bisagra a una pierna, apoyo monopodal con rodilla arriba) y el atleta la imita y la sostiene; puntúa la similitud, el tiempo hasta encajar la postura, las salidas y la diferencia entre lados.
- **Aterrizaje suave**: saltos bipodales o monopodales (a la señal o continuos): altura por tiempo de vuelo, calidad del aterrizaje (rodilla hacia dentro, amortiguación, estabilidad), tiempo de contacto, RSI y LSI entre piernas.
- **Esquiva**: agacharse ante barras y desplazarse ante bolas; % esquivados, reacción y dirección preferida.
- **Conos de colores**: la pantalla en blanco cambia a azul, amarillo, verde o rojo y el atleta va al cono de ese color (en cruz: izquierda, derecha, adelante, atrás) y vuelve al centro. Mide reacción, dirección correcta e ida y vuelta. Modo solo pantalla sin cámara.
- **Sentadilla con tempo**: el atleta sigue un ritmo configurable (bajar · pausa abajo · subir, por ejemplo 3-1-1) marcado en pantalla con una guía y pitidos. Bipodal o a una pierna. Mide por repetición la profundidad (100 % = cadera a la altura de la rodilla), el tiempo real de cada fase frente al pedido, la rodilla hacia dentro y el desplazamiento lateral de la cadera; simetría de profundidad entre piernas.

## Inicio

La pantalla de inicio tiene tres espacios: **Juegos** (los 7 juegos con cámara), **Tests** (Evaluación de salto y Y-Balance) y **Realidad Virtual** (próximamente), además del Historial.

## Y-Balance test

Alcance sobre una pierna en las direcciones anterior, posteromedial y posterolateral, con la cámara en directo. La cámara va siempre en ángulo recto con la cinta que se mide (de lado para la anterior, delante-izquierda y delante-derecha a 45° para las posteriores); la app indica dónde colocarla en cada momento y con las dos piernas solo se mueve dos veces. Calibra la longitud de pierna (cadera-tobillo) desde la pose, mide el alcance de punta a punta de los pies en % de la longitud de pierna (y en cm si se escribe la longitud real), anula los intentos en que se apoya el pie libre, se levanta el talón de apoyo o se mueve el pie de apoyo, y registra valgo de rodilla, caída de la pelvis y flexión de tronco. Resultado: mejor de los intentos válidos por dirección, compuesto, asimetría entre piernas (aviso con 4 cm o más en anterior), comparación con la evaluación anterior y campos para anotar los cm medidos con la cinta. Los intentos se pueden anular o validar a mano en los resultados.

## Evaluación de salto

CMJ, SJ, CMJ a una pierna y drop jump a partir de un vídeo a cámara lenta (240 fps recomendado). La app propone el despegue y el aterrizaje con detección de pose y el evaluador los ajusta fotograma a fotograma. Altura por tiempo de vuelo (g·t²/8), RSI y LSI entre piernas. Pendiente de validación frente a plataformas de fuerza.

## Uso

1. Abre la app en Safari (iPhone) o Chrome (Android) y añádela a la pantalla de inicio.
2. Coloca el dispositivo en un trípode a 2,5–3 m, a la altura de la cadera; el atleta debe verse de cuerpo entero.
3. Configura la sesión, pulsa Empezar y deja que el atleta se calibre quieto en el centro.

Los resultados se guardan solo en el dispositivo (historial por jugador, exportable a CSV). El vídeo no sale del dispositivo.

Las medidas son orientativas: sirven para comparar al mismo jugador con el mismo montaje.

## Guía "¿Cómo se usa?"

Cada juego y test tiene un botón **¿Cómo se usa?** (en los tests, **¿Cómo se hace?** / **Guía**) que abre una guía con montaje, paso a paso, qué mide y consejos. En el inicio, en Juegos y en Tests hay acceso a la **Guía de montaje** (móvil, distancia, luz, sonido). Todo está en `howto.js` y `howto.css`.

Para añadir un vídeo tutorial, pon su dirección en `VIDEOS` al principio de `howto.js` (enlace de YouTube público u oculto, o un archivo subido al repositorio como `videos/lateral.mp4`). Mientras está vacío se ve el aviso "Vídeo tutorial próximamente".

## Publicar una versión nueva

iPhone y iPad guardan la app en caché. Al publicar, cambia la misma versión en `version.json`, en `V` dentro de `index.html` y en los `?v=` de `app.js`, `styles.css` y `howto.js`. La app compara su versión con `version.json` al abrirse y al volver a primer plano, y si hay una más nueva se recarga sola.

## Acceso (solo correos aprobados)

La app pide entrar con correo y contraseña (Firebase Authentication). Solo abre si el correo está confirmado
y aparece en la lista `permitidos` de Firestore. El administrador (el correo escrito en `firestore.rules`)
ve la fila **Accesos** en el inicio para aprobar solicitudes o quitar el acceso.

- `firebase-config.js`: datos públicos del proyecto de Firebase.
- `src/auth.js`: código fuente del acceso. La app carga `auth.bundle.js`, que se genera con
  `npm install firebase esbuild && npx esbuild src/auth.js --bundle --format=esm --minify --outfile=auth.bundle.js`.
- `firestore.rules`: reglas que se pegan en la consola de Firebase.
