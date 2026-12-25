import {
  historialDePartidas,
  partidaPorID,
  partidasEnCurso,
  pausarPartida,
  reanudarPartida,
  type HistorialFilters,
} from "../repositoryCompany/repositoryComp.ts";
import {
  cerrarPartidasCaducadas,
  cortesDePartidas,
} from "../repositoryPlayer/repositoryPlayer.ts";
import { PARTIDA } from "../models/status.ts";
import { finEfectivo } from "../models/tiempoPartida.ts";
import { ConflictError } from "./errors.ts";

//Partidas con su sala y jugador anidados, como las espera el front (GameWithDetails)

//GET /admin/games
export async function listarPartidas(filters: HistorialFilters) {
  const rows = await historialDePartidas(filters);
  return rows.map((r) => ({
    id_game: r.id_game,
    id_reservations: r.id_reservations,
    id_map: r.id_map,
    id_user: r.id_user,
    score: r.score,
    progress: r.progress,
    status: r.status,
    started_at: r.startedAt,
    ended_at: r.endedAt,
    team: r.team,
    map: {
      id_map: r.id_map,
      name: r.nameMap,
      difficulty: r.dificulty,
      max_score: r.maxScore,
      time_limit: r.timeLimit,
    },
    user: { id: r.id_user, name: r.nameUser, email: r.email },
  }));
}

//GET /admin/games/live. Antes cierra las partidas que ya acabaron (por tiempo o
//porque llegó la reserva de otro equipo), así la planta nunca enseña una sala a 00:00
export async function listarPartidasEnCurso() {
  await cerrarPartidasCaducadas(new Date());
  const rows = await partidasEnCurso();
  const cortes = await cortesDePartidas(
    rows.map((r) => ({
      id_game: r.id_game,
      id_map: r.id_map,
      id_user: r.id_user,
      id_reservations: r.id_reserv,
      started_at: r.startAt,
    })),
  );
  return rows.map((r) => ({
    id_game: r.id_game,
    id_reservations: r.id_reserv,
    id_map: r.id_map,
    id_user: r.id_user,
    score: r.score,
    progress: r.progress,
    status: r.status,
    started_at: r.startAt,
    ended_at: null,
    //Pausa (null = el reloj corre) y segundos de pausas anteriores
    paused_at: r.pausedAt,
    paused_seconds: r.pausedSeconds,
    //Siguiente reserva de otro equipo en la sala: a esa hora la partida se corta
    cut_at: cortes.get(r.id_game) ?? null,
    team: r.team,
    map: {
      id_map: r.id_map,
      name: r.name,
      difficulty: r.dificulty,
      max_score: r.maxScore,
      time_limit: r.timeLimit,
    },
    user: { id: r.id_user, name: r.user_name, email: r.email },
  }));
}

//GET /admin/games/:id
export async function obtenerPartida(id: string) {
  const [r] = await partidaPorID(id);
  if (!r) return null;
  const corte =
    r.status === PARTIDA.in_progress
      ? ((await cortesDePartidas([{ ...r, started_at: r.startedAt }])).get(r.id_game) ?? null)
      : null;
  return {
    id_game: r.id_game,
    id_reservations: r.id_reservations,
    id_map: r.id_map,
    id_user: r.id_user,
    score: r.score,
    progress: r.progess,
    status: r.status,
    started_at: r.startedAt,
    ended_at: r.endedAt,
    paused_at: r.pausedAt,
    paused_seconds: r.pausedSeconds,
    cut_at: corte,
    team: r.team,
    map: {
      id_map: r.id_map,
      name: r.name_map,
      difficulty: r.dificulty,
      max_score: r.maxScore,
      time_limit: r.timeLimit,
    },
    user: { id: r.id_user, name: r.nameUser, email: r.email },
  };
}

//Comprueba que la partida existe y sigue en curso de verdad (no ha agotado su
//tiempo ni ha llegado la siguiente reserva). null si no existe
async function partidaJugandose(id: string, now: Date) {
  const partida = await obtenerPartida(id);
  if (!partida) return null;
  const fin =
    partida.status === PARTIDA.in_progress
      ? finEfectivo(
          {
            started_at: partida.started_at,
            time_limit: partida.map.time_limit,
            paused_at: partida.paused_at,
            paused_seconds: partida.paused_seconds,
          },
          partida.cut_at,
          now,
        )
      : null;
  if (!fin || fin <= now) throw new ConflictError("La partida ya ha terminado.");
  return partida;
}

//POST /admin/games/:id/pause: para el reloj de la partida
export async function pausarPartidaAdmin(id: string) {
  const now = new Date();
  const partida = await partidaJugandose(id, now);
  if (!partida) return null;
  if (partida.paused_at) throw new ConflictError("La partida ya está en pausa.");
  const [pausada] = await pausarPartida(id, now);
  if (!pausada) throw new ConflictError("La partida ya ha terminado o ya está en pausa.");
  return await obtenerPartida(id);
}

//POST /admin/games/:id/resume: el reloj vuelve a correr; el tiempo en pausa no cuenta
export async function reanudarPartidaAdmin(id: string) {
  const now = new Date();
  const partida = await partidaJugandose(id, now);
  if (!partida) return null;
  if (!partida.paused_at) throw new ConflictError("La partida no está en pausa.");
  const [reanudada] = await reanudarPartida(id, now);
  if (!reanudada) throw new ConflictError("La partida ya ha terminado o no está en pausa.");
  return await obtenerPartida(id);
}
