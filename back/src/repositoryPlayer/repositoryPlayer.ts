import { and, count, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { gameTable, mapTable, puzzlesTable, reservations } from "../db/schema.ts";
import { db } from "../index.ts";
import { PARTIDA, RESERVAS } from "../models/status.ts";
import { finEfectivo, finPorTiempo } from "../models/tiempoPartida.ts";
import { RESERVAS_ACTIVAS, reservaQueChoca, type Exec, type Tx } from "../repositoryShared/huecos.ts";

//Queries de la app del jugador (/play). Las fechas se pasan siempre desde JS
//(nunca now() de Postgres) para que se comparen igual que se guardan.

const MINUTO = 60_000;

//------------------------------------------------------------ LECTURA ----------------------------------------------------------\\

//Partidas en curso con el tiempo límite de su sala
async function partidasEnCursoConLimite(exec: Exec, filtro?: { idMap?: string; idUser?: string }) {
  return await exec
    .select({
      id_game: gameTable.id_game,
      id_reservations: gameTable.id_reservations,
      id_map: gameTable.id_map,
      id_user: gameTable.id_user,
      started_at: gameTable.started_at,
      paused_at: gameTable.paused_at,
      paused_seconds: gameTable.paused_seconds,
      progress: gameTable.progress,
      time_limit: mapTable.time_limit,
      name: mapTable.name,
      team: reservations.team,
    })
    .from(gameTable)
    .innerJoin(mapTable, eq(mapTable.id_map, gameTable.id_map))
    .innerJoin(reservations, eq(reservations.id_reservations, gameTable.id_reservations))
    .where(
      and(
        eq(gameTable.status, PARTIDA.in_progress),
        filtro?.idMap ? eq(gameTable.id_map, filtro.idMap) : undefined,
        filtro?.idUser ? eq(gameTable.id_user, filtro.idUser) : undefined,
      ),
    );
}

//Reservas activas de una sala (o de todas) entre dos fechas (sin incluir los extremos)
async function reservasActivasEntre(exec: Exec, desde: Date, hasta: Date, idMap?: string) {
  return await exec
    .select({
      id_reservations: reservations.id_reservations,
      id_map: reservations.id_map,
      id_user: reservations.id_user,
      reserve_at: reservations.reserve_at,
    })
    .from(reservations)
    .where(
      and(
        idMap ? eq(reservations.id_map, idMap) : undefined,
        inArray(reservations.status, RESERVAS_ACTIVAS),
        gt(reservations.reserve_at, desde),
        lt(reservations.reserve_at, hasta),
      ),
    );
}

//Salas, partidas en curso y reservas alrededor de `now` (para saber si cada sala está libre ahora)
export async function salasYOcupacion(now: Date) {
  const salas = await db.select().from(mapTable).orderBy(mapTable.name);
  const margen = Math.max(0, ...salas.map((s) => s.time_limit)) * MINUTO;
  const [partidas, reservasCerca] = await Promise.all([
    partidasEnCursoConLimite(db),
    reservasActivasEntre(db, new Date(now.getTime() - margen), new Date(now.getTime() + margen)),
  ]);
  return { salas, partidas, reservasCerca };
}

export async function salaPorId(id: string) {
  const [sala] = await db.select().from(mapTable).where(eq(mapTable.id_map, id));
  return sala ?? null;
}

//Reservas activas de una sala alrededor de un día (para los huecos de ese día)
export async function reservasDeSalaEntre(idMap: string, desde: Date, hasta: Date) {
  return await reservasActivasEntre(db, desde, hasta, idMap);
}

//Reservas activas del usuario que aún no se han jugado ni han pasado
//(su hora más el tiempo límite de la sala está por llegar), con su sala
export async function reservasDeUsuario(idUser: string, now: Date) {
  const filas = await db
    .select({
      id_reservations: reservations.id_reservations,
      id_map: reservations.id_map,
      reserve_at: reservations.reserve_at,
      status: reservations.status,
      team: reservations.team,
      name: mapTable.name,
      time_limit: mapTable.time_limit,
      is_active: mapTable.is_active,
    })
    .from(reservations)
    .innerJoin(mapTable, eq(mapTable.id_map, reservations.id_map))
    .leftJoin(gameTable, eq(gameTable.id_reservations, reservations.id_reservations))
    .where(
      and(
        eq(reservations.id_user, idUser),
        inArray(reservations.status, RESERVAS_ACTIVAS),
        isNull(gameTable.id_game),
      ),
    )
    .orderBy(reservations.reserve_at);
  return filas.filter((r) => r.reserve_at.getTime() + r.time_limit * MINUTO > now.getTime());
}

//Partida en curso de un usuario (como mucho una)
export async function partidaEnCursoDeUsuario(idUser: string) {
  const [partida] = await partidasEnCursoConLimite(db, { idUser });
  return partida ?? null;
}

//Las 4 preguntas de la sala de una partida en curso del usuario, SIN solución ni pista.
//null si la partida no es suya o ya no está en curso
export async function preguntasDePartida(idUser: string, idGame: string) {
  const [partida] = await db
    .select({ id_map: gameTable.id_map, solved: gameTable.solved })
    .from(gameTable)
    .where(
      and(eq(gameTable.id_game, idGame), eq(gameTable.id_user, idUser), eq(gameTable.status, PARTIDA.in_progress)),
    );
  if (!partida) return null;
  const preguntas = await db
    .select({
      index: puzzlesTable.index1_4,
      title: puzzlesTable.title,
      message: puzzlesTable.message,
      hint: puzzlesTable.hint,
      digit: puzzlesTable.digit,
      digit_label: puzzlesTable.digit_label,
    })
    .from(puzzlesTable)
    .where(eq(puzzlesTable.id_map, partida.id_map))
    .orderBy(puzzlesTable.index1_4);
  //La pista no viaja aquí: solo si existe. Se pide aparte (pistaDePregunta).
  //El dígito solo de las preguntas ya resueltas
  return preguntas.map(({ hint, digit, digit_label, ...p }) => {
    const solved = partida.solved.includes(p.index);
    return { ...p, has_hint: Boolean(hint), solved, digit: solved ? digit : null, digit_label: solved ? digit_label : null };
  });
}

//Mayúsculas, sin espacios ni tildes: "and, or" vale igual que "AND,OR"
const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, "").toUpperCase();

const PUNTOS_POR_PREGUNTA = 25;

export type ResultadoRespuesta =
  | { estado: "no_encontrada" }
  | { estado: "pausa" }
  | { estado: "incorrecta" }
  | { estado: "correcta"; digit: number | null; digit_label: string | null; solved: number[]; progress: number };

//Comprueba la respuesta a una pregunta (1–4) de una partida en curso del usuario.
//Si es correcta la guarda en `solved` y sube `progress` y `score` (25 puntos por pregunta,
//100 con las 4; si la partida se queda a medias conserva los puntos que llevaba). Bloquea la
//fila de la partida para que dos respuestas a la vez no se pisen
export async function responderPregunta(
  idUser: string,
  idGame: string,
  index: number,
  respuesta: string,
): Promise<ResultadoRespuesta> {
  return await db.transaction(async (tx) => {
    const [partida] = await tx
      .select({ id_map: gameTable.id_map, solved: gameTable.solved, paused_at: gameTable.paused_at })
      .from(gameTable)
      .where(
        and(eq(gameTable.id_game, idGame), eq(gameTable.id_user, idUser), eq(gameTable.status, PARTIDA.in_progress)),
      )
      .for("update");
    if (!partida) return { estado: "no_encontrada" };
    if (partida.paused_at) return { estado: "pausa" };

    const [pregunta] = await tx
      .select({ solution: puzzlesTable.solution, digit: puzzlesTable.digit, digit_label: puzzlesTable.digit_label })
      .from(puzzlesTable)
      .where(and(eq(puzzlesTable.id_map, partida.id_map), eq(puzzlesTable.index1_4, index)));
    if (!pregunta) return { estado: "no_encontrada" };
    if (normalizar(respuesta) !== normalizar(pregunta.solution)) return { estado: "incorrecta" };

    const solved = partida.solved.includes(index) ? partida.solved : [...partida.solved, index].sort();
    const progress = solved.length * PUNTOS_POR_PREGUNTA;
    await tx.update(gameTable).set({ solved, progress, score: progress }).where(eq(gameTable.id_game, idGame));
    return { estado: "correcta", digit: pregunta.digit, digit_label: pregunta.digit_label, solved, progress };
  });
}

//La pista de una pregunta (1–4) de una partida en curso del usuario.
//null si la partida no es suya, no está en curso o la pregunta no existe
export async function pistaDePregunta(idUser: string, idGame: string, index: number) {
  const [fila] = await db
    .select({ hint: puzzlesTable.hint })
    .from(gameTable)
    .innerJoin(puzzlesTable, eq(puzzlesTable.id_map, gameTable.id_map))
    .where(
      and(
        eq(gameTable.id_game, idGame),
        eq(gameTable.id_user, idUser),
        eq(gameTable.status, PARTIDA.in_progress),
        eq(puzzlesTable.index1_4, index),
      ),
    );
  return fila ?? null;
}

interface PartidaParaCorte {
  id_game: string;
  id_map: string;
  id_user: string;
  id_reservations: string;
  started_at: Date;
}

//Corte de cada partida: la primera reserva activa de OTRO equipo en su sala
//posterior al inicio. A esa hora la sala es de quien reservó y la partida se corta.
//Las reservas del mismo jugador no cortan (su propia reserva se usa al empezar)
export async function cortesDePartidas(partidas: PartidaParaCorte[], exec: Exec = db) {
  const cortes = new Map<string, Date>();
  if (!partidas.length) return cortes;
  const desde = new Date(Math.min(...partidas.map((p) => p.started_at.getTime())));
  const reservas = await exec
    .select({
      id_reservations: reservations.id_reservations,
      id_map: reservations.id_map,
      id_user: reservations.id_user,
      reserve_at: reservations.reserve_at,
    })
    .from(reservations)
    .where(
      and(
        inArray(reservations.id_map, [...new Set(partidas.map((p) => p.id_map))]),
        inArray(reservations.status, RESERVAS_ACTIVAS),
        gt(reservations.reserve_at, desde),
      ),
    )
    .orderBy(reservations.reserve_at);

  for (const p of partidas) {
    const siguiente = reservas.find(
      (r) =>
        r.id_map === p.id_map &&
        r.id_user !== p.id_user &&
        r.id_reservations !== p.id_reservations &&
        r.reserve_at > p.started_at,
    );
    if (siguiente) cortes.set(p.id_game, siguiente.reserve_at);
  }
  return cortes;
}

//------------------------------------------------------------ ESCRITURA ----------------------------------------------------------\\

//Cierra la partida y deja su reserva como completada. Si estaba en pausa,
//la pausa termina con ella (se suma a paused_seconds)
async function cerrarPartida(exec: Exec, idGame: string, idReserva: string, status: string, endedAt: Date) {
  const [actual] = await exec
    .select({ paused_at: gameTable.paused_at, paused_seconds: gameTable.paused_seconds })
    .from(gameTable)
    .where(eq(gameTable.id_game, idGame));
  const pausa = actual?.paused_at
    ? Math.max(0, Math.round((endedAt.getTime() - actual.paused_at.getTime()) / 1000))
    : 0;
  await exec
    .update(gameTable)
    .set({ status, ended_at: endedAt, paused_at: null, paused_seconds: (actual?.paused_seconds ?? 0) + pausa })
    .where(eq(gameTable.id_game, idGame));
  await exec
    .update(reservations)
    .set({ status: RESERVAS.completed })
    .where(eq(reservations.id_reservations, idReserva));
}

export type ResultadoSalida =
  | { estado: "no_encontrada" }
  | { estado: "pausa" }
  | { estado: "incompleta"; faltan: number }
  | { estado: "codigo_incorrecto" }
  | { estado: "completada"; started_at: Date; ended_at: Date; paused_seconds: number };

//Puerta de salida: si la partida en curso del usuario tiene TODAS las preguntas de su
//sala resueltas y el código es el de sus dígitos en orden (index1_4), la partida
//pasa a `completed` (y su reserva también). Bloquea la fila de la partida
export async function salirDePartida(idUser: string, idGame: string, codigo: string, now: Date): Promise<ResultadoSalida> {
  return await db.transaction(async (tx) => {
    const [partida] = await tx
      .select({
        id_map: gameTable.id_map,
        id_reservations: gameTable.id_reservations,
        solved: gameTable.solved,
        paused_at: gameTable.paused_at,
        started_at: gameTable.started_at,
      })
      .from(gameTable)
      .where(
        and(eq(gameTable.id_game, idGame), eq(gameTable.id_user, idUser), eq(gameTable.status, PARTIDA.in_progress)),
      )
      .for("update");
    if (!partida) return { estado: "no_encontrada" };
    if (partida.paused_at) return { estado: "pausa" };

    const preguntas = await tx
      .select({ index: puzzlesTable.index1_4, digit: puzzlesTable.digit })
      .from(puzzlesTable)
      .where(eq(puzzlesTable.id_map, partida.id_map))
      .orderBy(puzzlesTable.index1_4);
    const faltan = preguntas.filter((p) => !partida.solved.includes(p.index)).length;
    if (faltan > 0) return { estado: "incompleta", faltan };
    if (codigo !== preguntas.map((p) => p.digit ?? "").join("")) return { estado: "codigo_incorrecto" };

    await cerrarPartida(tx, idGame, partida.id_reservations, PARTIDA.completed, now);
    const [cerrada] = await tx
      .select({ paused_seconds: gameTable.paused_seconds })
      .from(gameTable)
      .where(eq(gameTable.id_game, idGame));
    return { estado: "completada", started_at: partida.started_at, ended_at: now, paused_seconds: cerrada!.paused_seconds };
  });
}

//Cierra las partidas que ya tenían que haber terminado y libera la sala:
//- `timeout`: se acabó su tiempo límite (más las pausas);
//- `interrupted`: su sala tiene ya la reserva de otro equipo (la reserva manda,
//  también si la partida está en pausa). Termina a la hora de esa reserva.
export async function cerrarPartidasCaducadas(now: Date) {
  const partidas = await partidasEnCursoConLimite(db);
  const cortes = await cortesDePartidas(partidas);
  let cerradas = 0;
  for (const p of partidas) {
    const corte = cortes.get(p.id_game) ?? null;
    const fin = finEfectivo(p, corte, now);
    if (fin > now) continue;
    const status = corte && fin.getTime() === corte.getTime() ? PARTIDA.interrupted : PARTIDA.timeout;
    await db.transaction((tx) => cerrarPartida(tx, p.id_game, p.id_reservations, status, fin));
    cerradas++;
  }
  return cerradas;
}

//Resultado de una operación que puede chocar con otra reserva o partida
type Resultado<T> = { ok: true; data: T } | { ok: false; motivo: string };

//Bloquea la fila de la sala hasta el final de la transacción: dos jugadores
//que reservan o empiezan a la vez en la misma sala se atienden de uno en uno
async function bloquearSala(tx: Tx, idMap: string) {
  const [sala] = await tx.select().from(mapTable).where(eq(mapTable.id_map, idMap)).for("update");
  return sala ?? null;
}

//Reservas por jugar (activas y de hoy en adelante) que puede tener un jugador a la vez
export const MAX_RESERVAS_ACTIVAS = 3;

//Crear una reserva en un hueco libre, si el jugador no tiene ya MAX_RESERVAS_ACTIVAS por jugar
export async function crearReservaJugador(
  idUser: string,
  idMap: string,
  reserveAt: Date,
  team: string | null,
  now: Date,
): Promise<Resultado<typeof reservations.$inferSelect>> {
  return await db.transaction(async (tx) => {
    const sala = await bloquearSala(tx, idMap);
    if (!sala) return { ok: false, motivo: "Esa sala no existe." };
    if (!sala.is_active) return { ok: false, motivo: "La sala está cerrada y no admite reservas." };
    const [propias] = await tx
      .select({ total: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.id_user, idUser),
          inArray(reservations.status, RESERVAS_ACTIVAS),
          gt(reservations.reserve_at, now),
        ),
      );
    if ((propias?.total ?? 0) >= MAX_RESERVAS_ACTIVAS) {
      return {
        ok: false,
        motivo: `Ya tienes ${MAX_RESERVAS_ACTIVAS} reservas por jugar. Cancela una para reservar otra.`,
      };
    }
    if (await reservaQueChoca(tx, idMap, reserveAt, sala.time_limit)) {
      return { ok: false, motivo: "Esa hora ya está reservada. Escoge otra." };
    }
    const [reserva] = await tx
      .insert(reservations)
      .values({ id_map: idMap, id_user: idUser, reserve_at: reserveAt, status: RESERVAS.confirmed, team })
      .returning();
    return { ok: true, data: reserva! };
  });
}

//Jugar ahora: crea (o usa la reserva propia de esta hora) y empieza la partida.
//Mientras la partida esté en curso la sala queda bloqueada para los demás.
export async function empezarPartidaAhora(
  idUser: string,
  idMap: string,
  team: string | null,
  now: Date,
): Promise<Resultado<{ id_game: string }>> {
  return await db.transaction(async (tx) => {
    const sala = await bloquearSala(tx, idMap);
    if (!sala) return { ok: false, motivo: "Esa sala no existe." };
    if (!sala.is_active) return { ok: false, motivo: "La sala está cerrada." };

    //Una partida en pausa sigue ocupando la sala
    const vivas = (filtro: { idMap?: string; idUser?: string }) =>
      partidasEnCursoConLimite(tx, filtro).then((ps) => ps.filter((p) => finPorTiempo(p, now) > now));
    if ((await vivas({ idUser })).length) return { ok: false, motivo: "Ya tienes una partida en curso." };
    if ((await vivas({ idMap })).length) return { ok: false, motivo: "La sala está ocupada: hay una partida en curso." };

    const choque = await reservaQueChoca(tx, idMap, now, sala.time_limit);
    if (choque && choque.id_user !== idUser) {
      return { ok: false, motivo: "La sala tiene una reserva a esta hora." };
    }

    //Si la reserva que choca es tuya, la partida empieza con ella
    let idReserva = choque?.id_reservations;
    if (idReserva) {
      await tx
        .update(reservations)
        .set({ status: RESERVAS.confirmed, ...(team ? { team } : {}) })
        .where(eq(reservations.id_reservations, idReserva));
    } else {
      const [reserva] = await tx
        .insert(reservations)
        .values({ id_map: idMap, id_user: idUser, reserve_at: now, status: RESERVAS.confirmed, team })
        .returning({ id: reservations.id_reservations });
      idReserva = reserva!.id;
    }

    const [partida] = await tx
      .insert(gameTable)
      .values({
        id_reservations: idReserva,
        id_user: idUser,
        id_map: idMap,
        started_at: now,
        status: PARTIDA.in_progress,
      })
      .returning({ id_game: gameTable.id_game });
    return { ok: true, data: partida! };
  });
}

//Abandonar la partida propia en curso. Devuelve false si no es suya o ya acabó
export async function abandonarPartidaJugador(idUser: string, idGame: string, now: Date) {
  return await db.transaction(async (tx) => {
    const [partida] = await tx
      .select({ id_game: gameTable.id_game, id_reservations: gameTable.id_reservations })
      .from(gameTable)
      .where(
        and(eq(gameTable.id_game, idGame), eq(gameTable.id_user, idUser), eq(gameTable.status, PARTIDA.in_progress)),
      )
      .for("update");
    if (!partida) return false;
    await cerrarPartida(tx, partida.id_game, partida.id_reservations, PARTIDA.abandoned, now);
    return true;
  });
}

//Cancelar una reserva propia que aún no ha empezado ni tiene partida.
//Devuelve false si no es suya, ya pasó, ya se jugó o no está activa
export async function cancelarReservaJugador(idUser: string, idReserva: string, now: Date) {
  return await db.transaction(async (tx) => {
    const [reserva] = await tx
      .select({ id: reservations.id_reservations, game: gameTable.id_game })
      .from(reservations)
      .leftJoin(gameTable, eq(gameTable.id_reservations, reservations.id_reservations))
      .where(
        and(
          eq(reservations.id_reservations, idReserva),
          eq(reservations.id_user, idUser),
          inArray(reservations.status, RESERVAS_ACTIVAS),
          gt(reservations.reserve_at, now),
        ),
      )
      .for("update", { of: reservations });
    if (!reserva || reserva.game) return false;
    await tx
      .update(reservations)
      .set({ status: RESERVAS.cancelled })
      .where(eq(reservations.id_reservations, idReserva));
    return true;
  });
}
