# Sprint 4 · Backlog: los puzzles del escape room

Contenido de los 3 puzzles y tareas para llevarlos a la base de datos, al back y al juego en 3D.

El juego será **otro proyecto** (la app del jugador): elegir sala, reservar y jugar los puzzles, todo usando la API de este back (`back/index.ts`). Este repo pone la base de datos, la API y el panel de empresa; el otro proyecto solo consume la API.

Cada puzzle tiene **4 preguntas**. Cada pregunta da **un dígito**, y los 4 dígitos forman el **código de salida** que se escribe en un teclado 3D.

Leyenda de prioridad:
- **P0**: decisión o base que bloquea el resto.
- **P1**: necesario para jugar.
- **P2**: mejora.

---

## 0. Cómo encaja con la base de datos actual

Hoy la base guarda **salas** (`map_table`) con **4 puzzles cada una** (`puzzles_table`: `index1_4`, `title`, `message`, `solution`, `hint`). Encaja así:

| Este documento | En la base de datos |
|---|---|
| Puzzle (El servidor caído, La estación perdida, El laboratorio sellado) | Una sala (`map_table`) |
| Pregunta 1–4 | Un puzzle de esa sala (`puzzles_table`, `index1_4` = 1–4) |
| Título de la pregunta | `title` |
| Pregunta que ve el jugador | `message` |
| Solución | `solution` (en el formato de la sección 5) |
| Pista | `hint` |
| Dígito y su mensaje | **No existe todavía** (tarea 1.2) |
| Código de salida | Los 4 dígitos en orden (se calcula, no hace falta guardarlo) |

- [x] **P0 · Decidir si son 3 salas sueltas o una partida seguida.** El texto dice "al acertar, se abre la puerta al puzzle 2", pero hoy cada sala se reserva y se juega por separado (una reserva = una sala = una partida). *(Hecho: opción A, 3 salas independientes; la puerta termina la partida.)*
  - **Opción A (recomendada, encaja con lo que hay):** 3 salas independientes. La frase final de los puzzles 1 y 2 pasa a ser "se abre la puerta y termina la partida".
  - **Opción B:** una sola sala con 3 fases y 12 preguntas. Obliga a cambiar el modelo (hoy son 4 puzzles por sala), el panel de empresa y el progreso (`progress` suma 25 por puzzle).

---

## 1. Base de datos

- [x] **P1 · Sustituir las 3 salas de desarrollo** (Cripta del Alquimista, Laboratorio 47, Expreso de Medianoche) por estas 3 en `back/src/db/seed.ts`. *(Hecho: `seed.ts` crea las 3 salas actuales.)*
  - Nombres: *El servidor caído*, *La estación perdida* y *El laboratorio sellado*.
  - Falta decidir dificultad, tiempo límite y puntuación máxima de cada sala.
- [x] **P1 · Guardar el dígito de cada pregunta.** Añadir a `puzzles_table`: *(Hecho: migración `respuestas_puzzles`.)*
  - `digit` (entero 0–9);
  - `digit_label` (texto del mensaje al resolver, p. ej. "Interruptores encendidos").
  - Crear la migración con drizzle-kit y actualizar `back/src/db/schema.ts`.
- [ ] **P2 · Guardar el tipo de interacción** de cada pregunta (`interaction`: `switches`, `logic-gates`, `graph-path`, `stack`, `drag-to-slot`, `orbit-slider`, `camera-angle`, `dial`, `molecule`, `pour-order`, `pick-sample`…). Así el juego sabe qué escena 3D cargar sin depender del título.

## 2. Back: API para la app del jugador

Hoy solo existen endpoints de administración (`/admin/*`), que exigen rol admin y devuelven las soluciones. La app del jugador necesita su propia API (`/play/*`), con sesión de jugador y **sin soluciones nunca**.

### 2.1 Conexión desde otro proyecto

- [x] **P0 · Permitir el origen de la app del jugador.** *(Hecho: proxy en `escape-room/vite.config.ts` y `5174` en `trustedOrigins`.)*
  - En desarrollo, lo más simple es lo mismo que hace el panel: un `server.proxy` en el `vite.config.ts` del otro proyecto que mande `/play` y `/api` a `http://localhost:3000`. Así no hace falta CORS.
  - Better Auth solo acepta `http://localhost:5173` (`trustedOrigins` en `back/src/lib/auth.ts`). Añadir el puerto del otro proyecto (p. ej. `5174`), mejor leyendo la lista de una variable de entorno.
  - Si en algún momento llama al back directamente (sin proxy), hará falta CORS con `credentials: true` para ese origen.
- [x] **P1 · Registro de jugadores:** Better Auth ya trae `POST /api/auth/sign-up/email`; los usuarios nuevos se crean con rol `player` (valor por defecto). Solo falta usarlo desde la app.

### 2.2 Elegir sala y reservar

- [x] **P1 · `GET /play/maps`**: salas abiertas (`is_active = true`) con nombre, dificultad, tiempo y puntuación máxima. Sin puzzles.
- [x] **P1 · `GET /play/maps/:id/availability?day=`**: las sesiones de ese día (10, 12, 14, 16, 18 y 20 h) con si están libres u ocupadas. Sin datos de otros jugadores. *(Hecho: es `GET /play/maps/:id/slots?date=`.)*
- [x] **P1 · `POST /play/reservations`**: reservar una sala a una hora con nombre de equipo opcional.
  - Rechazar (409) si el hueco está ocupado (reutilizar `huecoOcupado`), si la sala está cerrada o si la hora ya pasó.
- [x] **P1 · `GET /play/reservations`**: las reservas del jugador con sesión.
- [x] **P1 · `DELETE /play/reservations/:id`**: cancelar una reserva propia que aún no se ha jugado.
- [ ] **P1 · Las horas de sesión en un solo sitio:** hoy están repetidas en el back (`SESIONES_POR_DIA` del dashboard) y en el panel (`SESSION_HOURS`). Moverlas al back y que los dos fronts las lean de la API.

### 2.3 Jugar sin enseñar las soluciones

- [ ] **P1 · `POST /play/reservations/:id/start`**: crea la partida (`game_table`, estado `in_progress`) solo si la reserva es del jugador y es su hora.
- [x] **P1 · `GET /play/games/:id`**: la partida con sus 4 preguntas **sin `solution`** (título, pregunta, pista, tipo de interacción y cuáles ya resolvió) y el tiempo que queda. *(Hecho: repartido en `GET /play/games/current` (partida y tiempo) y `GET /play/games/:id/puzzles` (preguntas sin solución ni pista).)*
- [x] **P1 · `POST /play/games/:id/puzzles/:index/answer`**: comprueba la respuesta en el servidor. *(Hecho: guarda las resueltas en `game_table.solved`, el dígito sale de `puzzles_table.digit`/`digit_label` (migración `respuestas_puzzles`) y suma 25 a `progress` y a `score`.)*
  - Si es correcta: devuelve el dígito y su mensaje, suma 25 a `progress` y actualiza `score`.
  - Si no: devuelve solo "incorrecta".
- [x] **P1 · `POST /play/games/:id/exit`**: comprueba el código de 4 dígitos. Si es correcto, la partida pasa a `completed` con su `ended_at` y la reserva a `completed`.
- [x] **P1 · Partida abandonada:** si se acaba el `time_limit` de la sala sin código, la partida pasa a `abandoned`. Hoy las partidas en curso del seed se quedan en 00:00 para siempre porque nadie las cierra. *(Hecho: `cerrarPartidasCaducadas`.)*
- [x] **P1 · Proteger `/play/*`** con la sesión de Better Auth: 401 sin sesión, y el jugador solo puede ver y tocar sus propias reservas y partidas.
- [ ] **P2 · Pedir pista:** decidir si cuesta puntos y registrarlo.
- [x] **P2 · Regla de puntuación:** cuánto vale cada pregunta, la bonificación por tiempo sobrante y la penalización por pista. *(Hecho: 25 puntos por pregunta, 100 con las 4; si se queda a medias conserva los que lleva. Sin bonificación por tiempo ni penalización por pista.)*

## 3. App del jugador (proyecto nuevo)

Vive fuera de `front/` (el panel de empresa) y solo habla con el back por la API de la sección 2.

- [x] **P0 · Crear el proyecto** y elegir la librería 3D. Opción natural con React: `three` + `@react-three/fiber` + `@react-three/drei`. *(Hecho: `escape-room/` con React, `three` y `gsap` (sin @react-three/fiber).)*
- [x] **P1 · Registro, login y logout** con Better Auth (`/api/auth/*`).
- [x] **P1 · Elegir sala:** lista de salas abiertas con su dificultad y tiempo.
- [x] **P1 · Reservar:** elegir día y una sesión libre, poner nombre de equipo y confirmar.
- [x] **P1 · Mis reservas:** ver las próximas, cancelarlas y empezar la partida cuando sea la hora. *(Hecho: pantalla `#/reservas`.)*
- [x] **P1 · Escena base de cada sala:** cámara orbital, los 4 objetos de las preguntas y el teclado del código. *(Hecho: las 3 salas en `escape-room/src/three/`.)*
- [x] **P1 · Una escena por pregunta** con su interacción (sección 5). Las 12 son distintas.
- [x] **P1 · Al resolver una pregunta, mostrar su dígito y de dónde sale** (p. ej. "Interruptores encendidos: 3").
- [x] **P1 · Teclado 3D del código de salida** al final de cada sala.
- [x] **P1 · Reloj de la partida** con el tiempo que devuelve el back.
- [x] **P2 · Botón de pista** en cada pregunta.
- [ ] **P2 · Accesibilidad:** las preguntas tienen que poder resolverse también con teclado, no solo arrastrando.

## 4. Panel de empresa (este repo)

- [ ] **P1 · Editor de sala:** mostrar y editar `digit` y `digit_label` junto a cada puzzle.
- [ ] **P2 · Detalle de partida:** mostrar qué preguntas resolvió y qué dígitos consiguió.

---

## 5. Contenido de los puzzles

Las respuestas están comprobadas: los dígitos y los códigos cuadran con las soluciones.
La columna **`solution`** propone cómo guardar cada respuesta como texto para que el back la compare.

### Puzzle 1 · El servidor caído (Ingeniería Informática)

**Historia:** el servidor de la universidad se ha bloqueado y ha cerrado la puerta. Hay que reparar 4 componentes. Cada uno da un dígito, y los 4 juntos forman el código de salida.

| # | Título | Objeto 3D e interacción | Pregunta | Pista | Solución | `solution` | Dígito |
|---|---|---|---|---|---|---|---|
| 1 | Binario | Panel con 8 interruptores apagados, con sus valores debajo (128, 64, 32, 16, 8, 4, 2, 1). Clic para subir o bajar cada uno. | "Solo se puede entrar por el puerto de SSH. Escríbelo en binario." | "El puerto está entre el 20 y el 25. Suma los valores de los interruptores encendidos hasta llegar a él." | Puerto 22 = 00010110 (16 + 4 + 2) | `00010110` | **3** · Interruptores encendidos |
| 2 | Puertas lógicas | Placa con dos huecos conectados así: (A ▢ B) ▢ C, y tres chips sueltos (AND, OR y XOR). Arrastrar los chips a los huecos y activar A, B y C para probar. | "La luz se enciende si están puestas las dos llaves, A y B, o si se usa la llave maestra C. Repara el circuito." | "Lee la frase otra vez: las palabras 'y' y 'o' son chips." | (A AND B) OR C. Hay que validar las 8 combinaciones, no solo una. | `AND,OR` | **5** · Combinaciones que encienden la luz |
| 3 | Camino más corto | Red giratoria de 5 esferas (A–E) unidas por cables con su latencia. Girar la red y hacer clic en los nodos en orden; el paquete recorre el camino elegido. | "Envía el paquete de A a E en el menor tiempo posible." | "Menos saltos no significa menos tiempo. Suma los milisegundos." | A → C → B → D → E (1 + 2 + 1 + 3) | `A-C-B-D-E` | **7** · Latencia total (ms) |
| 4 | Pila (stack) | Tubo transparente abierto solo por arriba y 4 discos que entran siempre en orden (1, 2, 3, 4). Botones PUSH, POP y reiniciar. | "Saca los discos en este orden: 2, 4, 3, 1." | "El último en entrar es el primero en salir. No hace falta meterlos todos antes de sacar uno." | push, push, pop, push, push, pop, pop, pop | `2,4,3,1` (comprobar el orden de salida, no los botones) | **3** · Máximo de discos a la vez en el tubo |

Latencias de la pregunta 3:

| Cable | A-B | A-C | C-B | B-D | C-D | D-E | C-E |
|---|---|---|---|---|---|---|---|
| ms | 4 | 1 | 2 | 1 | 5 | 3 | 8 |

**Código de salida: 3 5 7 3.** Al acertar, se abre la puerta (al puzzle 2 o fin de la partida, según la decisión de la sección 0).

### Puzzle 2 · La estación perdida (Espacio)

**Historia:** la estación espacial va a la deriva y ha perdido el rumbo. Hay que recuperar 4 sistemas de navegación. Cada uno da un dígito, y los 4 juntos forman el código de salida.

| # | Título | Objeto 3D e interacción | Pregunta | Pista | Solución | `solution` | Dígito |
|---|---|---|---|---|---|---|---|
| 1 | Sistema solar | Maqueta con el Sol en el centro, 8 órbitas vacías y los 8 planetas sueltos. Arrastrar cada planeta a su anillo: si es correcto empieza a orbitar; si no, vuelve a su sitio. | "Devuelve cada planeta a su órbita." | "Primero van los cuatro rocosos. Entre los gigantes, el mayor va primero." | Mercurio, Venus, Tierra, Marte, Júpiter, Saturno, Urano, Neptuno | `MERCURIO,VENUS,TIERRA,MARTE,JUPITER,SATURNO,URANO,NEPTUNO` | **6** · Posición de Saturno |
| 2 | Eclipse solar | Sol, Tierra y Luna sobre una base. La órbita de la Luna tiene 8 posiciones numeradas; la 4 está justo entre el Sol y la Tierra. Deslizar la Luna y ver moverse su sombra. | "Provoca un eclipse solar." | "La sombra de la Luna debe caer sobre la Tierra." | La Luna entre el Sol y la Tierra | `4` | **4** · Posición de la Luna |
| 3 | Constelación | Nube de estrellas que parece desordenada. Girarla hasta que, desde un único ángulo, aparece la figura; entonces las estrellas se unen con líneas. | "Encuentra el Carro de la Osa Mayor." | "Las estrellas no se mueven. Muévete tú." | La cámara cerca del ángulo correcto, con un pequeño margen de error | Lo valida el juego (ángulo); al back solo llega "resuelta" | **7** · Estrellas del Carro |
| 4 | Gravedad lunar | Báscula sobre el suelo de la Luna, con una caja encima y una rueda para marcar el peso. Girar la rueda y pulsar para confirmar. | "Esta caja pesa 54 N en la Tierra. ¿Cuánto pesa en la Luna?" | "En la Luna pesas unas seis veces menos." | 54 ÷ 6 = 9 N | `9` | **9** · Peso en la Luna (N) |

**Código de salida: 6 4 7 9.** Al acertar, se abre la puerta (al puzzle 3 o fin de la partida, según la decisión de la sección 0).

### Puzzle 3 · El laboratorio sellado (Química)

**Historia:** ha saltado la alarma del laboratorio y las puertas se han bloqueado. Hay que completar 4 experimentos. Cada uno da un dígito, y los 4 juntos forman el código de salida.

| # | Título | Objeto 3D e interacción | Pregunta | Pista | Solución | `solution` | Dígito |
|---|---|---|---|---|---|---|---|
| 1 | Molécula | Átomos sueltos de carbono (negro), hidrógeno (blanco) y oxígeno (rojo). Arrastrarlos hasta que se enlazan y girar la molécula para verla entera. | "Construye una molécula de metano." | "El metano solo tiene carbono e hidrógeno. El carbono siempre quiere 4 enlaces." | CH₄ (1 carbono + 4 hidrógenos). El oxígeno está para despistar. | `C1H4` | **5** · Átomos |
| 2 | pH | 3 vasos con líquidos transparentes (limón, agua y bicarbonato), un cuentagotas con jugo de col lombarda y un medidor con dial. Echar gotas, observar el color, elegir el vaso y girar el dial. | "Uno es agua pura. Encuéntralo y marca su pH." | "El limón se vuelve rosa y el bicarbonato, azul verdoso. El agua no es ácida ni básica." | El vaso que queda morado, con el dial en 7 | `AGUA:7` | **7** · pH |
| 3 | Color de la llama | Mechero Bunsen y 3 muestras numeradas: 1 (sodio), 2 (cobre) y 3 (potasio); el jugador solo ve los números. Acercar cada muestra a la llama, ver el color y elegir una. | "¿Qué muestra contiene cobre?" | "Piensa en el color de la Estatua de la Libertad: es de cobre." | La muestra con llama verde. El sodio da amarillo y el potasio, lila. | `2` | **2** · Muestra de cobre |
| 4 | Densidad | Probeta vacía y 3 frascos: aceite, miel y agua. Inclinar cada frasco para verter; si el orden es incorrecto, el contenido se pone turbio y la probeta se vacía. | "Llena la probeta con capas separadas, sin que se mezclen." | "Lo más denso va al fondo. El aceite flota en el agua." | Miel, agua y aceite, en ese orden | `MIEL,AGUA,ACEITE` | **3** · Capas |

**Código de salida: 5 7 2 3.** Al acertar, se abre la puerta de salida y termina el escape room.

---

## 6. Límites del modelo actual a tener en cuenta

- `message`, `solution` y `hint` son `varchar(255)`. Las preguntas caben, pero las descripciones de los objetos 3D no deben ir ahí: son parte del juego, no de la base.
- El editor del panel de empresa permite cambiar la solución de cualquier pregunta. Con estas interacciones, una solución mal escrita (p. ej. `and,or` en vez de `AND,OR`) dejaría la pregunta imposible: conviene que el back normalice mayúsculas y espacios al comparar.
