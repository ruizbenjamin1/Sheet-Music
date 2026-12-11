# Diseño e identidad (D-01)

Dirección de arte de la app. Los valores viven como variables CSS (tokens) al principio de `frontend/src/index.css`; este documento explica qué son y por qué. Si cambiás un token, actualizá la tabla de acá.

## Concepto: "Tinta sobre papel pautado"

La app es el **cuaderno de música de un buen profe**: papel marfil con renglones de pentagrama, tinta azul para lo que se hace (los botones) y el **rojo del lápiz bicolor** —el rojo y azul de la escuela— para marcar lo importante. De noche, el papel se apaga y queda la **laca negra del piano**, con marfil como texto.

- **Personalidad:** cálida, paciente, precisa. Habla claro y no apura. Nada de gamificación chillona: se celebra con poco.
- **Referencias en palabras:** una edición vieja de Henle o Peters (tipografía con serifa, márgenes generosos), el atril de madera, el lápiz bicolor rojo/azul, el paño bordó que protege las teclas, la tapa negra brillante de un piano vertical, una partitura fotocopiada con anotaciones del profe en el margen.
- **Qué evitar:**
  - El look de plantilla: violeta genérico, degradados de "startup", tarjetas con sombra gris en todos lados, ilustraciones de personitas.
  - Neón, glassmorphism, fondos oscuros azulados fríos tipo "dashboard".
  - Íconos de clave de sol como logo (todas las apps de música lo usan).
  - Animar la partitura: la partitura se lee, no se mueve. Lo que se anima es lo que rodea (botones, paneles, el teclado).
  - Usar el bermellón como color de error: el error tiene su propio rojo (`--bad`) y siempre va con texto.

## Nombre (provisional)

Elegido para usar ya: **Pauta** — **provisional hasta que Benjamin lo apruebe (D-04)**.

| Nombre | Por qué |
| --- | --- |
| **Pauta** (elegido) | El papel pautado es donde se escribe la música, y "pauta" también es "guía": la app te guía para tocar. Corto, se dice igual en todo el mundo hispano. |
| Atril | Donde se apoya la partitura para tocar. Cálido y fácil, pero ya es el nombre del lector de PDF del escritorio MATE (Linux), y lo usan varias tiendas de música. |
| Corchea | Simpático y musical, pero lo usan muchas escuelas y academias de música, y se confunde con "corchete". |

Búsqueda rápida en la web (2026-12-11): "Pauta" es palabra común (diccionario, una radio chilena "Radio Pauta", medios y "pauta publicitaria"); no apareció una app de partituras ni de música con ese nombre. No es una verificación legal: antes de publicar hay que buscar en el registro de marcas (INPI en Argentina, EUIPO, USPTO) en la clase 9 (software) y 41 (educación).

Dónde aparece: marca del inicio (`App.tsx`), `<title>` y `apple-mobile-web-app-title` (`index.html`), `name` / `short_name` del manifiesto (`vite.config.ts`), `public/logo.svg` y el `<title>` de `public/favicon.svg`. El nombre del paquete (`partituras-frontend`) y del repo no cambian.

## Logo

- **Marca** (`public/favicon.svg`, 512 × 512): baldosa azul tinta `#2b3bb0` con esquinas de 120, cinco renglones marfil `#f6f1e7` que **salen de los bordes** (el papel pautado sigue) y una **negra** (cabeza ovalada inclinada −22° y plica) en bermellón `#ff6a45`. Se lee como "una nota sobre la pauta" también a 16 px, porque la nota roja manda aunque los renglones se pierdan.
- **Logotipo** (`public/logo.svg`): marca + "Pauta" en Fraunces 600 **pasado a trazos** (no depende de la fuente). El texto es tinta `#1b1824` en claro y marfil `#f3ede1` en oscuro (`prefers-color-scheme` dentro del SVG).
- Contraste de la marca: bermellón sobre azul 3,1:1, marfil sobre azul 7,9:1 (gráfico, mínimo 3:1). En modo oscuro la baldosa contra el fondo queda en 2,1:1: no importa porque lo que se lee es el contenido, no el borde.
- **Íconos de la PWA** (en `frontend/public/`, rasterizados desde el mismo dibujo con Chromium sin ventana; ver `docs/frontend.md`, "PWA"):
  - `pwa-192x192.png` y `pwa-512x512.png`: con esquinas redondeadas y transparencia;
  - `maskable-512x512.png`: fondo lleno, renglones de borde a borde y la nota achicada al 78 % para que entre en el círculo seguro;
  - `apple-touch-icon.png` (180 × 180): fondo lleno, sin transparencia (el iPhone redondea solo).
- Usos: la marca nunca se deforma ni se le cambian los colores. Tamaño mínimo 16 px. Aire alrededor: al menos un cuarto de su lado.

## Color

Claro = **papel**. Oscuro = **laca**. Los nombres de los tokens son los mismos en los dos modos; solo cambia el valor. Contraste WCAG medido con la fórmula de luminancia relativa (script fuera del repo). Mínimo pedido: AA, 4,5:1 en texto y 3:1 en gráficos y bordes que importan.

| Token | Uso | Claro | Oscuro |
| --- | --- | --- | --- |
| `--bg` | fondo de la app | `#f6f1e7` papel marfil | `#14120f` laca |
| `--surface` | tarjetas, barras | `#fffcf6` | `#1d1a16` |
| `--surface-2` | botones suaves, chips | `#ede6d8` | `#29251f` |
| `--border` | líneas | `#ddd3c0` | `#3a342b` |
| `--text` | texto | `#1b1824` tinta — 15,5:1 sobre `--bg` | `#f3ede1` marfil — 16,0:1 |
| `--muted` | texto secundario | `#5c564b` — 6,5 (bg) / 5,9 (surface-2) | `#b3a996` — 8,0 / 6,6 |
| `--accent` | acciones, enlaces, foco | `#2b3bb0` azul tinta — 7,9:1 | `#aab4ff` — 9,5:1 |
| `--on-accent` | texto sobre `--accent` | `#ffffff` — 8,9:1 | `#14120f` — 9,5:1 |
| `--accent-soft` | fondo de lo elegido | `#e3e5f6` (accent encima 7,1:1) | `#272a4c` (7,0:1) |
| `--brand` | bermellón, solo gráfico | `#ff6a45` (2,5:1 sobre bg: **nunca texto**) | `#ff7a5a` |
| `--brand-ink` | bermellón en texto | `#b0351c` — 5,5:1 | `#ff8f73` — 8,4:1 |
| `--ok` | bien | `#1d6e37` — 5,6:1 | `#74d394` — 10,2:1 |
| `--bad` / `--bad-bg` | error | `#b3261e` / `#fae4df` (5,4:1) | `#ff8b7e` / `#3d1c18` (6,7:1) |
| `--warn` / `--warn-bg` | aviso | `#7f5200` / `#f9ecce` (5,8:1) | `#f5c86b` / `#3a2e16` (8,4:1) |
| `--highlight` | compases elegidos (Entender) | `#3b82f6` | igual |
| `--highlight-strong` | etiqueta con texto blanco | `#2563eb` (5,2:1) | igual |
| `--doubt` / `--doubt-edge` | compases dudosos | `#ffc93c` / `#e0a800` | igual |
| `--paper` / `--ink` | la partitura | `#fffefa` / `#000000` (20,8:1) | igual (siempre papel) |
| `--ink-soft` | texto oscuro sobre fichas claras | `#1d1b20` | igual |
| `--scrim` | fondo detrás de diálogos | tinta al 50 % | negro al 60 % |

Colores del teclado y de las manos (`--hand-right`, `--hand-left`, `--kb-*`, `--kb-ok`, `--kb-bad`): ya estaban medidos contra las teclas (ver comentarios en `index.css`) y no cambian. El azul de la derecha y el naranja de la izquierda conviven bien con el azul tinta y el bermellón de la marca.

`theme-color` del navegador: el fondo (`#f6f1e7` / `#14120f`, en `index.html`). En el manifiesto, `theme_color` es el azul de la marca (`#2b3bb0`) y `background_color` el papel (`#f6f1e7`, la pantalla de arranque de Android).

## Tipografía

| Familia | Rol | Pesos servidos | Licencia |
| --- | --- | --- | --- |
| **Fraunces** (Undercase Type) | titulares: inicio, secciones, diálogos (`h1`, `h2`) y la marca | 600 | SIL OFL 1.1 |
| **Atkinson Hyperlegible Next** (Braille Institute) | todo el resto: texto, botones, números | 400, 600, 700 | SIL OFL 1.1 |

- Por qué: Fraunces es una serifa "old style" blanda, con aire de edición de partituras antigua pero con calidez (no es una Times). Atkinson Hyperlegible fue diseñada para gente con baja visión: cada letra se distingue de las parecidas (I l 1, O 0 —el cero va cruzado—, b d). Para alguien que mira la pantalla de reojo mientras toca, eso suma.
- Servidas desde la app con los paquetes `@fontsource/fraunces` y `@fontsource/atkinson-hyperlegible-next` (5.3.1, versión fija), importando **solo el subconjunto latino** de cada peso (`latin-600.css`, etc.; incluye tildes, ñ, ¿ ¡). `font-display: swap` viene en esos CSS. Peso total: ~56 KB en woff2. Los woff2 entran en la precaché del service worker (andan sin conexión).
- `font-synthesis-weight: none`: el navegador no inventa negritas; si se pide 800, usa la 700.
- El título de la partitura en el encabezado va en Atkinson (es información, no un titular, y es más angosta).
- Respaldo: `system-ui` para el texto y `Georgia` para los titulares, mientras carga.
- Números: `tabular-nums` en contadores y tempo (las cifras no saltan). En Atkinson las cifras tabulares tienen el 1 con base: es así, no es un error.

Escala (1rem = 17 px, el tamaño base de `:root`):

| Token | rem | ≈ px | Uso |
| --- | --- | --- | --- |
| `--fs-2xs` | 0,68 | 11,6 | etiquetas en las teclas |
| `--fs-xs` | 0,76 | 13 | notas al pie, chips chicos |
| `--fs-sm` | 0,82 | 14 | créditos, metadatos |
| `--fs-md` | 0,88 | 15 | texto secundario |
| `--fs-body-sm` | 0,95 | 16 | avisos, enlaces |
| `--fs-base` | 1 | 17 | texto |
| `--fs-lg` | 1,05 | 18 | títulos de sección y de la partitura |
| `--fs-xl` | 1,4 | 24 | marca del inicio, títulos de pantalla |
| `--fs-2xl` | 1,75 | 30 | titular del inicio (celular) |
| `--fs-3xl` | 2,1 | 36 | titular del inicio (compu), porcentaje del resultado |

Pesos: 400 (el de base, sin token), `--fw-semibold` 600, `--fw-bold` 700; no se usa 500 (no hay archivo y caería en 400). Interlineados: `--lh-tight` 1,18 (titulares), `--lh-body` 1,5. Los placeholders usan `--muted` (4,5:1 o más); las pistas apagadas de los interruptores llevan un borde `--muted` (≥ 3:1). El tamaño de 0,62rem de los nombres en las teclas queda suelto a propósito (está medido contra el ancho de la tecla).

## Espacio, radios y sombras

- **Espacio** (base 4 px): `--space-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-7` 32 · `-8` 40 · `-9` 56. Medios pasos para ajustes finos de controles: `--space-0-5` 2 · `-1-5` 6 · `-2-5` 10 · `-3-5` 14. Quedan sueltos pocos valores puntuales (18, 22, 28 px y anchos fijos).
- **Radios:** `--radius-xs` 4 · `-sm` 8 · `-md` 12 · `-lg` 16 · `-xl` 24 · `-pill` 999. Redondeados pero no "burbuja": el papel tiene esquinas suaves, no es un globo. Los radios de 2, 3 y 5 px de detalles del teclado quedan sueltos. La hoja de Entender usa `--radius-xl` arriba.
- **Barras fijas opacas** (sin `backdrop-filter`).
- **Sombras** (tinta tibia `rgb(27 24 36 / …)` en claro, negro en oscuro): `--shadow-sm` (fichas, pulgar del interruptor), `--shadow-md` (menús), `--shadow-bar` (barra de abajo; alias `--shadow`), `--shadow-sheet` (hojas que suben), `--shadow-side` (panel lateral). Pocas y suaves: la jerarquía la dan el color de superficie y los bordes, no las sombras.
- Botones: mínimo 44 px de alto; los principales 52–64 px (ver `docs/frontend.md`).

## Movimiento

| Token | Valor | Para qué |
| --- | --- | --- |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | casi todo: entra rápido y se apoya suave |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | cosas que van y vuelven (cambio de pantalla) |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | un rebote chico, solo para lo que aparece (un logro, un chip) |
| `--dur-instant` | 80 ms | apretar un botón |
| `--dur-fast` | 150 ms | hover, colores, íconos que giran |
| `--dur-base` | 220 ms | paneles y hojas que suben |
| `--dur-slow` | 400 ms | barras de progreso, cambios de pantalla |

- **Se anima:** respuesta al tocar (escala 0,98), paneles, hojas, menús y diálogos que entran, la entrada de cada pantalla (`rise-in`), el teclado (las teclas que suenan), la lectura, el progreso, la pieza visual del inicio y el subrayado de "escuchala" (ver "Pantallas (D-02)").
- **No se anima:** la partitura (ni el zoom, ni el redibujo), el cursor de reproducción (salta de nota en nota, como debe), textos que el usuario está leyendo, nada que dure más de 400 ms entre un toque y su respuesta.
- Las animaciones sincronizadas con el audio (teclas que se prenden) usan sus propias duraciones cortas (`kb-hit` 120–160 ms) y no se tocan.
- **Reducir movimiento** (`prefers-reduced-motion: reduce`): se cortan todas las animaciones y transiciones (regla global en `index.css`); queda solo el cambio de brillo de las teclas, que no es movimiento. Toda animación nueva tiene que respetar esto; las de JavaScript (por ejemplo con `motion` o 3D) tienen que preguntar `matchMedia('(prefers-reduced-motion: reduce)')` y mostrar una versión quieta.

## La partitura (OSMD)

- Siempre **papel y tinta**: fondo `--paper` (`#fffefa`, un blanco apenas tibio para que no encandile al lado del marfil) y tinta negra, **también en modo oscuro**. No se invierten los colores de la partitura: una partitura en negativo cuesta leer y los resaltados pierden sentido.
- En modo oscuro el papel queda como una hoja sobre la tapa del piano: borde `--border` y radio `--radius-lg` en la compu; de borde a borde en el celular.
- Los resaltados sobre la partitura (dudosos en amarillo, compases elegidos en azul, la nota elegida al corregir, el cursor) se dibujan pensando en el papel claro y no cambian con el modo.
- La fuente de la partitura (títulos de compás, tempo, "Piano") es la de OSMD: no se le pone Fraunces ni Atkinson para no tocar las medidas del dibujo.
- Nada tapa la partitura sin que el usuario lo pida: las barras fijas dejan `scroll-padding` para que el cursor no quede abajo.

## Pantallas (D-02)

### La pieza del inicio: "la partitura que suena sola"

`components/HeroScore.tsx`. Una hoja de papel pautado apoyada en el atril (girada −1,4°, con su sombra), con una melodía propia de 8 negras (Do Mi Sol Mi | Fa La Sol Do), y abajo un teclado chico de una octava con el paño bordó encima de las teclas. Una línea bermellón recorre la hoja; cada nota que toca se prende en bermellón, suelta una onda y aprieta su tecla (azul de la mano derecha). Una vuelta dura 6,4 s: 80 % de recorrido y un silencio.

- **Por qué no 3D:** una escena con three.js pesaba ~150 KB gzip más y necesitaba WebGL. Con SVG y animaciones CSS (casi todo `transform` y `opacity`) se logra la misma idea —la partitura que suena y el teclado que responde, que es lo que hace la app— con **0 KB de librerías**, nítido en cualquier pantalla, sin esperar ninguna descarga y sin retrasar el botón de subir. Las animaciones se sincronizan solas: todas duran lo mismo y cada nota tiene su `animation-delay`, calculado de su posición.
- **Quieta** (`.is-still`): con reducir movimiento, en equipos con 2 núcleos o menos y con "ahorro de datos". Queda la línea parada sobre la tercera nota, prendida, con su tecla. Fuera de la pantalla se pausa (`IntersectionObserver`).
- **En la lectura** (`reading`): sin teclado; una franja de luz azul recorre el papel y las notas aparecen a su paso, como si se fueran leyendo.
- El papel y el teclado tienen colores fijos (no cambian con el tema), igual que la partitura.

### Qué cambió en cada pantalla

- **Inicio:** la pieza; "escuchala" en bermellón y subrayada con un trazo de lápiz que se dibuja una vez al entrar; interruptor "Está escrita a mano" como switch de verdad; entrada en cascada (pieza, texto, botones, 60 ms entre cada uno). En la compu: dos columnas (texto y botones a la izquierda, pieza grande a la derecha) y Descubrir en dos columnas.
- **Descubrir:** cada pieza es una ficha con el borde izquierdo del color del nivel (verde fácil, azul intermedia, bermellón difícil) y puntitos ●○○ / ●●○ / ●●●; las fichas aparecen escalonadas. Los filtros van en una sola fila (se deslizan si no entran).
- **Leyendo:** la pieza en modo lectura.
- **Partitura:** en el celular, el título va grande (Fraunces) arriba de la partitura y la barra queda para volver, los tres modos y el menú (antes el título se cortaba en "Od…"). Con digitación, los números de compás van solo al principio del renglón (ya no se pegan a los dedos).
- **Barras** (encabezado, reproductor, práctica, corrección): opacas. El vidrio esmerilado se veía como un recuadro gris sobre el papel blanco en modo oscuro y en el celular cuesta batería.
- **Entender:** títulos de cada parte ("Partes", "Lo importante"…) en Fraunces, sin mayúsculas; en la compu el panel entra desde la derecha.
- **Práctica:** el porcentaje del resultado en Fraunces, con un saltito al aparecer. Mientras se toca no se anima nada nuevo.
- **Versión fácil:** el diálogo aparece con un rebote chico y sombra; el fondo se oscurece con un fundido.
- **Botón principal:** brillo arriba y sombra del color de la tinta; en la compu sube 1 px al pasar el mouse.

### Peso y carga (medido el 2026-12-11)

- **Librerías nuevas: ninguna.** El JS del inicio pasó de 402,2 a 405,9 KB (gzip 127,5 → 128,8 KB, +1,3 KB) y el CSS de 47,4 a 57,4 KB (gzip 9,4 → 11,2 KB). No hay chunks nuevos.
- Inicio con el build de producción (`vite preview`), Chromium a 360 px, **CPU 4× más lenta**, caché vacía, promedio de 3:
  - sin límite de red: primer pintado 0,41 s, LCP 0,41 s;
  - Fast 4G (9 Mb/s, 60 ms): primer pintado 0,68 s, LCP 0,82 s;
  - Slow 4G (1,6 Mb/s, 150 ms): primer pintado 1,42 s, LCP 1,86 s.
  - En los tres casos los botones de subir están en la página antes del primer pintado, y el hilo principal se bloquea menos de 45 ms en total (tareas de más de 50 ms).

## Arquitectura de información (D-06)

Benjamin (2026-12-11): "medio básico, le falta hasta organización". Hasta D-05 la app era una sola página larga (presentación, Descubrir y Tus partituras apilados). Desde D-06 es una app con **secciones** y **herramientas**.

### Mapa de pantallas

```
Navegación (pestañas abajo en el celular · barra lateral desde 1024 px)
├── Inicio            #/                 tablero: seguí donde dejaste · abrir una partitura · tu semana
│                                         · abiertas hace poco · recomendadas para tu nivel
│                                         (primera vez: presentación con la pieza animada)
├── Descubrir         #/descubrir        buscar · nivel · colecciones · por compositor
├── Mis partituras    #/mis-partituras   grilla con tapas · buscar · ordenar · versiones fáciles · menú ⋯
└── Progreso          #/progreso         racha · días · 12 semanas · tus piezas · últimas prácticas

Herramientas (pantalla completa, sin navegación, con "Volver" = atrás)
├── Leyendo           #/leyendo          lectura de foto / PDF, con Cancelar
└── Partitura         #/partitura[/id]   reproducir · Entender · Practicar · Corregir · menú ⋯
    (Abrir una partitura también vive en una hoja: botón de la barra lateral y "Abrir" en Mis partituras)
```

### Decisiones

- **Secciones vs. herramienta.** Las cuatro secciones son lugares para elegir qué hacer; la partitura es donde se hace. La partitura no lleva la navegación: necesita todo el alto para el papel, el teclado y las barras de abajo, y una barra de pestañas encima del reproductor sería un tercer piso de controles. Se sale con "Volver" o con el atrás del celular (las rutas viven en el historial).
- **Cuatro pestañas, no cinco.** "Abrir una partitura" no es una pestaña: es una acción. Vive donde se la busca (el inicio, como panel principal la primera vez y en la compu, y como fila compacta —"Abrir partitura" + cámara— en el tablero del celular, para que no empuje lo propio hacia abajo; la barra lateral, como botón; Mis partituras, como "Abrir") en el mismo panel ordenado: lo principal (foto o archivo) arriba, el interruptor de manuscrita justo abajo porque cambia cómo se lee, y después MusicXML y el ejemplo. En la compu se puede soltar un archivo.
- **Inicio = tablero, no folleto.** Quien vuelve quiere seguir: primero "Seguí donde dejaste" con su tapa y su mejor resultado. La presentación (la pieza animada y "Sacale una foto…") queda para la primera vez, cuando todavía no hay nada propio que mostrar.
- **Progreso solo con datos reales.** Se guarda cada práctica terminada (IndexedDB) y de ahí salen racha, días y mejores resultados. Sin prácticas, un estado vacío que invita a practicar; nada de números de ejemplo. La racha se celebra con poco: un fueguito bermellón, sin medallas ni sonidos.
- **Colecciones armadas con datos.** Para empezar, Piezas cortas, Un paso más, Desafíos y Por compositor salen del índice del catálogo (nivel, compases, compositor); no hay listas a mano que envejezcan.
- **Rutas con el hash**, sin librería (unas 150 líneas en `lib/router.ts`): no hace falta configurar el hosting (todavía sin decidir) y el atrás del celular funciona.

### Jerarquía visual

- Cada sección abre con su título en Fraunces (30 px en el celular, 44 px en la compu), una bajada en `--muted` y un **renglón de pentagrama** que se apaga hacia la derecha: la "pauta" de la marca, como firma de todas las secciones.
- Ritmo: 24 px entre el encabezado y el contenido, 40 px entre secciones en el celular y 56 px en la compu. Títulos de sección en Fraunces 20/24 px con su bajada y, a la derecha, una acción con flecha ("Ver progreso →").
- Las tarjetas (seguir, abrir, semana, estadísticas) son `--surface` con borde y radio 24; las fichas de piezas no tienen caja: la tapa es la ficha, como un libro en un estante.
- Navegación: en el celular la sección elegida abre una pastilla `--accent-soft` detrás del ícono; en la compu, fondo `--accent-soft` y la **marca del lápiz bermellón** al costado.

### Tapas generadas

`lib/cover.ts` + `components/Cover.tsx` (SVG de unos 2 KB por tapa, sin OSMD ni imágenes). Cada pieza tiene una tapa como la de una edición de partituras: color de tela de encuadernación (8 tonos fijos: azul tinta, bordó del paño, verde botella, ocre, pizarra, ciruela, petróleo, sepia), marco fino, el apellido del compositor en versalitas (opaco: 4,5:1 o más sobre los 8 tonos, con el brillo de la tapa; D-08 oscureció el ocre a `#7a4e0e` y el petróleo a `#1a5763`), el título en Fraunces y un pentagrama con una melodía corta (un paseo al azar con pasos chicos, como una melodía de verdad) con una nota bermellón. Todo sale de un generador con semilla a partir del título y el compositor: la misma pieza tiene la misma tapa en todas las secciones y visitas, y la versión fácil usa la de su original. En miniaturas (Progreso) va solo la inicial grande. Las tapas tienen colores fijos (no cambian con el tema, como el papel de la partitura); son decorativas (`aria-hidden`): el título va en texto al lado. Lomo con una luz a la izquierda y sombra; con mouse, la tapa sube 4 px y se inclina apenas.

Por qué no una miniatura real del primer sistema: haría falta dibujar con OSMD (más de 2 MB y cientos de ms por pieza) o guardar imágenes, y las del catálogo no están en el dispositivo hasta abrirlas. La tapa generada es instantánea, igual en todas partes y más fácil de reconocer en una grilla.

### Movimiento (D-06)

- Cambio de sección: **View Transition** (el contenido se funde y sube 10 px en 260 ms; la navegación queda quieta). Sin soporte o con reducir movimiento, cambio directo.
- Fichas: la grilla aparece en cascada corta (30 ms entre fichas); la tapa se hunde al tocar (0,97). Los días de "Tu semana" aparecen con un rebote chico, las barras de mejor resultado se llenan una vez (700 ms), los números de Progreso aparecen con el saltito del resultado de práctica.
- Carga del catálogo: fichas fantasma con un brillo que pasa. Todo respeta la regla global de reducir movimiento.

### Peso y carga (medido el 2026-12-11, D-06)

- **Librerías nuevas: ninguna.** Rutas, transiciones, tapas y estados vacíos son código propio, CSS y SVG. El JS del inicio pasó de 405,9 a 445,8 KB (gzip 128,8 → 140,7 KB, +11,9 KB) y el CSS de 57,4 a 81,1 KB (gzip 11,2 → 15,1 KB). No hay chunks nuevos.
- Inicio con el build (`vite preview`), Chromium a 360 px, **CPU 4× más lenta**, caché vacía, primera vez, promedio de 3:
  - sin límite de red: primer pintado 0,26 s, botones listos 0,32 s, LCP 0,50 s;
  - Fast 4G: primer pintado 0,55 s, botones listos 0,59 s, LCP 0,96 s;
  - Slow 4G: primer pintado 1,35 s, botones listos 1,39 s, LCP 1,99 s.
  - Hilo principal bloqueado menos de 55 ms en total (tareas de más de 50 ms).

## Librerías para lo que viene

En D-01, D-02 y D-06 no se agregó ninguna librería de animación, rutas ni 3D: alcanzó con CSS, SVG y la View Transitions API. Si más adelante hace falta:

- **`motion`** (ex Framer Motion, MIT) para transiciones entre pantallas y microanimaciones, si el CSS no alcanza. Respeta reducir movimiento con `useReducedMotion`.
- **three.js** (MIT) con **@react-three/fiber** (MIT) solo si la pieza del inicio es 3D (por ejemplo, un teclado o un papel pautado que se curva). Siempre con **import dinámico** y solo en la compu o en celulares que lo aguanten; en el resto, y con reducir movimiento, una imagen SVG quieta.
- Regla: nada que sume más de ~30 KB (gzip) a la carga inicial; lo pesado, bajo demanda.
