# Sprint 4 · Backlog: app del jugador y control de salas

Problemas y cosas pendientes tras conectar la app del jugador (`escape-room/`) con el back.

Leyenda de prioridad:
- **P0**: decisión o base que bloquea el resto.
- **P1**: necesario para usar la app de verdad.
- **P2**: mejora.

---

## Lo que ya funciona

- [x] Bienvenida, login y registro (Better Auth, rol `player` por defecto).
- [x] Escoger sala, con el estado de cada sala ahora: libre, partida en curso, reservada, tu reserva o cerrada.
- [x] Reservar una sesión (10, 12, 14, 16, 18 y 20 h, hasta 60 días por delante).
- [x] **Jugar ahora**: crea la reserva y la partida `in_progress` en una transacción que bloquea la fila de la sala (`SELECT … FOR UPDATE`). Mientras dura, nadie más puede jugar ni reservar en esa franja.
- [x] Cuenta atrás con la hora del servidor; el panel de empresa ve la partida en directo con su reloj.
- [x] Abandonar la partida (libera la sala). Al acabarse el tiempo, el back cierra la partida solo.

Endpoints nuevos (todos exigen sesión, de cualquier rol):

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/play/maps` | Salas sin puzzles, con `state_now` |
| GET | `/play/maps/:id/slots?date=AAAA-MM-DD` | Sesiones del día: `free`, `taken`, `past` |
| POST | `/play/reservations` | `{ id_map, reserve_at, team? }` → 201, 409 si está ocupada |
| GET | `/play/games/current` | Partida en curso del jugador con `ends_at` y `server_time`, o `null` |
| POST | `/play/games` | Jugar ahora: `{ id_map, team? }` → 201, 409 si no se puede |
| POST | `/play/games/:id/abandon` | Abandonar la partida propia |

Código: `back/src/repositoryPlayer/repositoryPlayer.ts`, `back/src/servicesPlayer/` y `escape-room/src/screens/{Rooms,Book,Game}`.

---

## 1. Pausar y reanudar una sala desde el panel de administración

- [x] **P1 · Pausar y reanudar la partida de una sala desde el panel.** El personal puede parar el reloj (un problema en la sala, una emergencia, una pista en persona) y reanudarlo sin que el equipo pierda tiempo.
  - **Base de datos:** migración `back/drizzle/20261224230959_pausa_partidas` (ya aplicada). Añade a `game_table`:
    - `paused_at`: inicio de la pausa actual; nulo = el reloj corre;
    - `paused_seconds`: segundos de pausas anteriores.
    - La partida sigue en `in_progress` mientras está en pausa.
  - **Cálculo del fin**, en un solo sitio: `back/src/models/tiempoPartida.ts`.
    - El fin por tiempo es `started_at + time_limit + paused_seconds`, más la pausa en curso si la hay.
    - El fin real es lo que llegue antes: ese fin por tiempo o la siguiente reserva de otro equipo.
    - El panel (`front/src/utils/gameClock.ts`) y la app del jugador (`escape-room/src/utils/gameClock.ts`) calculan igual.
  - **Back:** `POST /admin/games/:id/pause` y `POST /admin/games/:id/resume`. Devuelven 409 si la partida ya acabó, ya está en pausa o no lo está; 403 para quien no es admin.
    - `GET /admin/games/live` y `GET /admin/games/:id` devuelven `paused_at`, `paused_seconds` y `cut_at`.
  - **Panel:**
    - Botón "Pausar partida" / "Reanudar partida" en la ficha de la partida, con aviso.
    - En la planta, el reloj queda quieto en grafito sobre la trama de la zona, con la nota "En pausa".
  - **App del jugador:** "Partida en pausa", con el reloj congelado. La pantalla vuelve a pedir la partida cada 5 s, así que se entera sin recargar.

## 2. Problemas encontrados

### 2.1 Datos que cambian sin que la app se entere

- [x] **P1 · Actualizar cada 3 segundos las pantallas de escoger sala y de reservar o jugar.** Hoy solo se actualiza sola la pantalla de la partida (cada 5 s). En "Escoger sala" (`#/salas`) y "Reservar o jugar" (`#/salas/:id`), si otro equipo empieza a jugar, reserva una sesión o el personal cierra la sala mientras miras, no cambia hasta recargar. *(Hecho: `RoomsScreen` y `BookScreen` sondean cada 3 s. Si la sesión escogida se reserva, se quita y sale "Esa sesión se acaba de reservar. Escoge otra."; el día y el equipo se quedan.)*
  - **Escoger sala** (`escape-room/src/screens/Rooms/RoomsScreen.tsx`): volver a pedir cada 3 s:
    - `GET /play/maps`, para el estado de cada sala ahora (libre, partida en curso, reservada, cerrada) y el contador "N libres ahora";
    - `GET /play/games/current`, para el aviso "Tienes una partida en curso".
  - **Reservar o jugar** (`escape-room/src/screens/Book/BookScreen.tsx`): volver a pedir cada 3 s:
    - `GET /play/maps`, para el panel "Jugar ahora": activa o desactiva el botón según la sala esté libre;
    - `GET /play/maps/:id/slots`, para las sesiones del día escogido. Una sesión que otro acaba de reservar pasa a "Reservada";
    - `GET /play/games/current`.
  - **Cómo:** el `useQuery` de `escape-room` ya acepta un tercer parámetro `pollMs` (`useQuery(getMaps, [], 3000)`). Al sondear conserva el dato mientras llega el nuevo, así que la pantalla no parpadea ni vuelve a "Cargando…".
  - **Cuidado:**
    - Si la sesión que el jugador tenía escogida pasa a "Reservada", hay que quitar la selección y avisarle ("Esa sesión se acaba de reservar").
    - No borrar lo que está escribiendo (nombre del equipo, día).
  - **Coste:** son 2–3 peticiones cada 3 s por jugador con la pantalla abierta. Para el uso de un local está bien. Si crece, pasar a Server-Sent Events o WebSocket, o parar el sondeo con la pestaña oculta (`document.visibilityState`).
  - Hoy no es grave: "Jugar ahora" y "Reservar" se vuelven a comprobar en el servidor, y si otro equipo se adelantó, la app enseña el 409.

### 2.2 Estados y fin de partida

- [x] **P1 · Fin por tiempo guardado como `abandoned`.** No existe un estado para "se acabó el tiempo", así que una partida que agota el tiempo y una que el equipo deja a medias se ven igual en el historial. Propuesta: añadir `timeout` a `PARTIDA` y su etiqueta en el panel. *(Hecho: nuevos estados `timeout` (se acabó el tiempo) e `interrupted` (la cortó la reserva de otro equipo) en `back/src/models/status.ts`. En el panel salen como "Sin tiempo" y "Cortada por reserva", y el filtro "Sin salir" agrupa las tres. Las partidas antiguas siguen como `abandoned`.)*
- [x] **P1 · Terminar una partida como `completed`.** Falta el endpoint para salir (resolver los 4 puzzles) y calcular la puntuación. Depende de `backlog-puzzles.md` §2.3. *(Hecho: `POST /play/games/:id/exit` y puntuación de 25 por pregunta.)*
- [x] **P1 · Cortar la partida en curso cuando empieza la siguiente reserva de la sala.** La reserva manda: a su hora, la partida se termina como `interrupted` y la sala queda para el equipo que reservó.
  - El corte es la primera reserva activa de **otro** equipo en la sala posterior al inicio de la partida (`cortesDePartidas` en `back/src/repositoryPlayer/repositoryPlayer.ts`). Las reservas del mismo jugador no cortan.
  - `cerrarPartidasCaducadas` cierra por lo que llegue antes, tiempo o reserva, también si la partida está en pausa.
    - Guarda `ended_at` igual a la hora de la reserva y deja su reserva como `completed`.
    - Corre cada 30 s, en cada llamada a `/play` y en `GET /admin/games/live`.
  - **Avisos antes del corte:**
    - El panel enseña "Llega la reserva de las HH:MM" en la sala y lo explica en la ficha.
    - El jugador ve "La sala tiene una reserva a las HH:MM" junto a su reloj, que cuenta hasta el corte.
    - Al cortarse, el jugador ve "La partida ha terminado: empezó la reserva de otro equipo".
  - Se guarda como `interrupted` ("Cortada por reserva" en el panel), distinto de un abandono de verdad.

- [ ] **P2 · Cierre de partidas caducadas cada 30 s.** Hoy lo hace un `setInterval` en `back/index.ts`, además de comprobarse en cada llamada a `/play` y en `GET /admin/games/live`. Basta con un solo servidor; con varios habría que llevarlo a un trabajo programado.

### 2.3 Reglas de reserva que hay que decidir

- [x] **P0 · ¿"Jugar ahora" a cualquier hora?** Hoy funciona a cualquier hora (también a las 23:48), mientras la sala esté libre. Hay que decidir: *(Decidido: a cualquier hora, mientras la sala esté libre y la partida quepa antes de la siguiente reserva. Sin cambios en el código.)*
  - si solo se puede en horario de apertura (10:00–22:00);
  - si la partida tiene que caber antes de la siguiente sesión reservada. Hoy se comprueba que ninguna reserva caiga a menos del tiempo límite de ahora.
- [x] **P1 · La agenda del panel no enseña las partidas de "Jugar ahora" fuera de hora en punto.** `AgendaMatrix.tsx` coloca cada reserva en la fila de su hora (10, 12…). Una reserva creada a las 17:30 no sale en la agenda, aunque la partida sí sale en la planta. Opciones: *(Hecho: cada reserva va a la fila de la sesión en la que cae (antes de abrir, a la primera) y enseña su hora real, p. ej. "17:30 · Jugada".)*
  - redondear `reserve_at` a la sesión en curso;
  - o que la agenda tenga una fila "Fuera de sesión".
- [x] **P1 · Dos reglas distintas de hueco ocupado.** *(Hecho: una sola función, `reservaQueChoca` en `back/src/repositoryShared/huecos.ts`, para el jugador y para el panel: ninguna otra reserva activa de la sala a menos de su tiempo límite.)*
  - El jugador usa solapamiento: una reserva ocupa la sala durante el tiempo límite.
  - El panel (`huecoOcupado` en `repositoryComp.ts`, al mover una reserva) solo mira la hora exacta, así que puede colocar una reserva encima de una partida de "Jugar ahora".
  - Unificar en una sola función.
- [x] **P2 · Las reservas nacen `confirmed`.** Decidir si deben nacer `pending` y que el personal las confirme desde el panel. *(Decidido: siguen naciendo `confirmed`.)*
- [x] **P2 · Sin límite de reservas por usuario.** Un jugador puede reservar todas las sesiones de un día. Poner un máximo de reservas activas por persona. *(Hecho: máximo 3 reservas por jugar (activas y futuras) por jugador; la cuarta da 409. "Jugar ahora" no cuenta.)*

### 2.4 Lo que le falta al jugador

- [x] **P1 · Ver y cancelar mis reservas:** `GET /play/reservations` (las propias) y `DELETE /play/reservations/:id` (pasa a `cancelled`), con su pantalla. *(Hecho: `GET /play/reservations`, `DELETE /play/reservations/:id` (solo propias y que aún no han empezado) y la pantalla `#/reservas`, enlazada desde "Escoger sala".)*
- [x] **P1 · Empezar la partida desde mi reserva.** Hoy "Jugar ahora" usa tu reserva si su hora está a menos del tiempo límite de ahora (la sala sale como "Tu reserva es ahora"). Falta hacerlo explícito desde "Mis reservas". *(Hecho: en "Mis reservas" sale "Empezar partida" cuando llega la hora (`can_start`).)*
- [x] **P1 · Jugar los puzzles:** pantalla de enigmas y endpoints de respuesta sin exponer soluciones (`backlog-puzzles.md` §2.3 y §3). La pantalla de la partida ya enseña las 4 casillas con el progreso. *(Hecho: las 3 salas en 3D con respuesta, pista y puerta por la API.)*
- [ ] **P2 · Recuperar la contraseña y verificar el correo** (Better Auth lo trae, falta configurar el envío de correos).

### 2.5 Configuración y entorno

- [x] **P1 · Zona horaria.** *(Hecho: `back/src/config/zonaHoraria.ts` fija `TZ` desde `ZONA_HORARIA` (por defecto `Europe/Madrid`) antes de usar ninguna fecha. Las fechas se guardan en UTC, así que no cambia lo guardado.)*
  - Las sesiones (10, 12… h) se calculan con la hora local del servidor (`getHours()` en el back) y del navegador.
  - Si el back se ejecuta en Docker con UTC, las horas se desplazan.
  - Solución: fijar `TZ=Europe/Madrid` en el contenedor, o calcular las sesiones con una zona explícita.
- [x] **P2 · `trustedOrigins` escrito a mano** (`5173` y `5174` en `back/src/lib/auth.ts`). Leerlo de una variable de entorno. *(Hecho: se lee de `TRUSTED_ORIGINS` (separados por comas), con 5173 y 5174 por defecto. Documentado en `back/.env_example`.)*

- [x] **P2 · `back/src/db/seed.ts` está desactualizado:** crea las salas antiguas. Cambiarlo por las 3 salas actuales más el admin, o borrarlo. *(Hecho: crea las 3 salas actuales con sus 12 puzzles y dígitos y la cuenta de administración; sigue sin tocar una base con datos.)*
- [x] **P2 · `escape-room/` no tiene ESLint** (el panel sí). Copiar `front/eslint.config.js` y sus dependencias. *(Hecho: `eslint.config.js` como el del panel y `npm run lint`. typescript-eslint aún no admite TS 7, así que `typescript` apunta a `@typescript/typescript6` y `tsc` sigue siendo TS 7.1 (`@typescript/native`), como indica el anuncio de TS 7.0. Corregidos los 6 errores que salieron.)*
