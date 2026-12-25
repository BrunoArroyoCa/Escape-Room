//Lo primero: la zona horaria del local (ZONA_HORARIA en .env)
import "./src/config/zonaHoraria.ts";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { obtenerDashboard } from "./src/servicesCompany/dashboardService.ts";
import {
  listarPartidas,
  listarPartidasEnCurso,
  obtenerPartida,
  pausarPartidaAdmin,
  reanudarPartidaAdmin,
} from "./src/servicesCompany/gamesService.ts";
import {
  crearSala,
  editarPuzzleDeSala,
  editarSala,
  eliminarSala,
  listarSalas,
  obtenerSala,
} from "./src/servicesCompany/mapsService.ts";
import {
  cancelarReserva,
  editarReserva,
  listarAgenda,
  obtenerReserva,
} from "./src/servicesCompany/reservationsService.ts";
import { listarUsuariosAdmin } from "./src/servicesCompany/usersService.ts";
import { huecosDeSala, listarSalasJugador } from "./src/servicesPlayer/playMapsService.ts";
import { cancelarMiReserva, misReservas, reservarSala } from "./src/servicesPlayer/playReservationsService.ts";
import {
  abandonarPartida,
  jugarAhora,
  partidaActual,
  pedirPista,
  preguntasDeMiPartida,
  responder,
  salir,
} from "./src/servicesPlayer/playGamesService.ts";
import { cerrarPartidasCaducadas } from "./src/repositoryPlayer/repositoryPlayer.ts";
import { BadRequestError, ConflictError } from "./src/servicesCompany/errors.ts";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { auth } from "./src/lib/auth.ts";

const app: Express = express();

//Better Auth (login, logout, sesión). Va antes de express.json(): lee el body él mismo
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json());

//Lee un query param de texto (?map=...)
const texto = (v: unknown) => (typeof v === "string" && v ? v : undefined);
//Lee un query param de fecha ISO (?from=...)
const fecha = (v: unknown) => {
  const s = texto(v);
  const d = s ? new Date(s) : undefined;
  return d && !Number.isNaN(d.getTime()) ? d : undefined;
};
//Del body solo pasan los campos editables (nunca ids ni columnas internas)
const campos = (body: unknown, permitidos: readonly string[]) =>
  Object.fromEntries(
    Object.entries(body && typeof body === "object" ? body : {}).filter(
      ([k, v]) => permitidos.includes(k) && v !== undefined,
    ),
  );
const CAMPOS_SALA = ["name", "difficulty", "max_score", "time_limit", "is_active"] as const;
const CAMPOS_PUZZLE = ["title", "message", "solution", "hint"] as const;
const CAMPOS_RESERVA = ["id_map", "reserve_at", "status", "team"] as const;
//Responde 404 si el servicio devuelve null
const enviar = (res: Response, data: unknown) =>
  data === null
    ? res.status(404).json({ error: "No encontrado" })
    : res.json(data);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.param("id", (req, res, next, id) => {
  if (!UUID.test(id)) {
    res.status(404).json({ error: "No encontrado" });
    return;
  }
  next();
});

app.get("/", (req: Request, res: Response) => {
  res.send("Hello World!");
});

//Todo /admin exige una sesión de Better Auth con rol admin
app.use("/admin", async (req: Request, res: Response, next: NextFunction) => {
  const sesion = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!sesion) {
    res.status(401).json({ error: "Inicia sesión para continuar." });
    return;
  }
  if (sesion.user.role !== "admin") {
    res.status(403).json({ error: "Solo la administración puede entrar." });
    return;
  }
  next();
});

//Todo /play (la app del jugador) exige una sesión de Better Auth, de cualquier rol
app.use("/play", async (req: Request, res: Response, next: NextFunction) => {
  const sesion = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!sesion) {
    res.status(401).json({ error: "Inicia sesión para continuar." });
    return;
  }
  //Los handlers de /play leen el usuario de aquí
  res.locals.userId = sesion.user.id;
  next();
});

/* ───────────── Dashboard y partidas ───────────── */

app.get("/admin/dashboard", async (req, res) => {
  res.json(await obtenerDashboard(fecha(req.query.from), fecha(req.query.to)));
});

app.get("/admin/games", async (req, res) => {
  res.json(
    await listarPartidas({
      status: texto(req.query.status),
      mapId: texto(req.query.map),
      from: fecha(req.query.from),
      to: fecha(req.query.to),
    }),
  );
});

//Antes que /admin/games/:id para que "live" no se lea como id
app.get("/admin/games/live", async (req, res) => {
  res.json(await listarPartidasEnCurso());
});

app.get("/admin/games/:id", async (req, res) => {
  enviar(res, await obtenerPartida(req.params.id));
});

//Pausar y reanudar el reloj de una partida en curso (409 si ya acabó o ya está así)
app.post("/admin/games/:id/pause", async (req, res) => {
  enviar(res, await pausarPartidaAdmin(req.params.id));
});

app.post("/admin/games/:id/resume", async (req, res) => {
  enviar(res, await reanudarPartidaAdmin(req.params.id));
});

/* ───────────── Salas y puzzles ───────────── */

app.get("/admin/maps", async (req, res) => {
  res.json(await listarSalas());
});

app.get("/admin/maps/:id", async (req, res) => {
  enviar(res, await obtenerSala(req.params.id));
});

app.post("/admin/maps", async (req, res) => {
  const puzzles = req.body?.puzzles;
  if (!Array.isArray(puzzles) || puzzles.length !== 4) {
    res.status(400).json({ error: "La sala necesita exactamente 4 puzzles." });
    return;
  }
  res
    .status(201)
    .json(
      await crearSala(
        campos(req.body, CAMPOS_SALA) as never,
        puzzles.map((p) => campos(p, CAMPOS_PUZZLE)) as never,
      ),
    );
});

app.put("/admin/maps/:id", async (req, res) => {
  enviar(res, await editarSala(req.params.id, campos(req.body, CAMPOS_SALA)));
});

app.put("/admin/maps/:id/puzzles/:index", async (req, res) => {
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 1 || index > 4) {
    res.status(400).json({ error: "El índice del puzzle va de 1 a 4." });
    return;
  }
  enviar(
    res,
    await editarPuzzleDeSala(req.params.id, index, campos(req.body, CAMPOS_PUZZLE)),
  );
});

app.delete("/admin/maps/:id", async (req, res) => {
  enviar(res, await eliminarSala(req.params.id));
});

/* ───────────── Agenda de reservas ───────────── */

app.get("/admin/reservations", async (req, res) => {
  res.json(
    await listarAgenda({
      from: fecha(req.query.from),
      to: fecha(req.query.to),
      status: texto(req.query.status),
      mapId: texto(req.query.map),
    }),
  );
});

app.get("/admin/reservations/:id", async (req, res) => {
  enviar(res, await obtenerReserva(req.params.id));
});

app.put("/admin/reservations/:id", async (req, res) => {
  const cambios = campos(req.body, CAMPOS_RESERVA);
  if (typeof cambios.reserve_at === "string") {
    cambios.reserve_at = new Date(cambios.reserve_at);
  }
  enviar(res, await editarReserva(req.params.id, cambios));
});

app.delete("/admin/reservations/:id", async (req, res) => {
  enviar(res, await cancelarReserva(req.params.id));
});

/* ───────────── App del jugador ───────────── */

//id_map del body: un UUID o 400
const idMapDelBody = (body: unknown) => {
  const id = body && typeof body === "object" ? (body as { id_map?: unknown }).id_map : undefined;
  if (typeof id !== "string" || !UUID.test(id)) throw new BadRequestError("Falta la sala (id_map).");
  return id;
};

//Salas con su estado ahora (libre, en curso, reservada, tuya, cerrada)
app.get("/play/maps", async (req, res) => {
  res.json(await listarSalasJugador(res.locals.userId));
});

//Sesiones de un día de una sala: ?date=YYYY-MM-DD
app.get("/play/maps/:id/slots", async (req, res) => {
  const date = texto(req.query.date);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date).getTime())) {
    res.status(400).json({ error: "Falta el día (?date=AAAA-MM-DD)." });
    return;
  }
  enviar(res, await huecosDeSala(req.params.id, date));
});

//Reservar una sesión: { id_map, reserve_at, team? }
app.post("/play/reservations", async (req, res) => {
  const idMap = idMapDelBody(req.body);
  const reserveAt = fecha(req.body?.reserve_at);
  if (!reserveAt) throw new BadRequestError("Falta la hora de la reserva (reserve_at).");
  res.status(201).json(await reservarSala(res.locals.userId, idMap, reserveAt, req.body?.team));
});

//Mis reservas por jugar
app.get("/play/reservations", async (req, res) => {
  res.json(await misReservas(res.locals.userId));
});

//Cancelar una reserva propia que aún no ha empezado
app.delete("/play/reservations/:id", async (req, res) => {
  enviar(res, await cancelarMiReserva(res.locals.userId, req.params.id));
});

//Partida en curso del jugador (o null)
app.get("/play/games/current", async (req, res) => {
  res.json(await partidaActual(res.locals.userId));
});

//Jugar ahora: { id_map, team? }. Bloquea la sala y empieza la cuenta atrás
app.post("/play/games", async (req, res) => {
  res.status(201).json(await jugarAhora(res.locals.userId, idMapDelBody(req.body), req.body?.team));
});

//Las 4 preguntas de la sala de tu partida en curso (sin soluciones ni pistas)
app.get("/play/games/:id/puzzles", async (req, res) => {
  enviar(res, await preguntasDeMiPartida(res.locals.userId, req.params.id));
});

//Pedir la pista de una pregunta (1–4) de tu partida en curso
app.post("/play/games/:id/puzzles/:index/hint", async (req, res) => {
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 1 || index > 4) {
    res.status(400).json({ error: "La pregunta va del 1 al 4." });
    return;
  }
  enviar(res, await pedirPista(res.locals.userId, req.params.id, index));
});

//Responder una pregunta (1–4) de tu partida en curso: { answer }
app.post("/play/games/:id/puzzles/:index/answer", async (req, res) => {
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 1 || index > 4) {
    res.status(400).json({ error: "La pregunta va del 1 al 4." });
    return;
  }
  enviar(res, await responder(res.locals.userId, req.params.id, index, req.body?.answer));
});

//Puerta de salida: { code }. Si están todas resueltas y el código es correcto, la partida termina como completada
app.post("/play/games/:id/exit", async (req, res) => {
  enviar(res, await salir(res.locals.userId, req.params.id, req.body?.code));
});

//Abandonar la partida propia en curso (libera la sala)
app.post("/play/games/:id/abandon", async (req, res) => {
  enviar(res, await abandonarPartida(res.locals.userId, req.params.id));
});

/* ───────────── Usuarios ───────────── */

app.get("/admin/users", async (req, res) => {
  res.json(await listarUsuariosAdmin());
});

/* ───────────── Errores ───────────── */

//Express 5 manda aquí los errores de los handlers async
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof ConflictError) {
    res.status(409).json({ error: err.message });
    return;
  }
  if (err instanceof BadRequestError) {
    res.status(400).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Error interno del servidor" });
});

//Cada 30 s se cierran las partidas cuyo tiempo se acabó (libera la sala también para el panel)
setInterval(() => {
  cerrarPartidasCaducadas(new Date()).catch((e) => console.error("Cerrando partidas caducadas:", e));
}, 30_000);

app.listen(3000);
