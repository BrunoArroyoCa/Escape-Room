import { HORAS_SESION } from "../models/sesiones.ts";
import {
  cerrarPartidasCaducadas,
  reservasDeSalaEntre,
  salaPorId,
  salasYOcupacion,
} from "../repositoryPlayer/repositoryPlayer.ts";

//Salas vistas por el jugador: sin puzzles ni soluciones

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;

//Estado de una sala en este momento, para "Jugar ahora"
//free: libre · playing: partida en curso · reserved: reservada por otro a esta hora
//mine: tu reserva es a esta hora (puedes empezar) · closed: cerrada
export type EstadoAhora = "free" | "playing" | "reserved" | "mine" | "closed";

//GET /play/maps: todas las salas (las cerradas también, para que la numeración
//coincida con el panel de empresa), ordenadas por nombre, con su estado ahora
export async function listarSalasJugador(idUser: string) {
  const now = new Date();
  await cerrarPartidasCaducadas(now);
  const { salas, partidas, reservasCerca } = await salasYOcupacion(now);

  return salas.map((s) => {
    const margen = s.time_limit * MINUTO;
    //Las partidas que ya acabaron se acaban de cerrar: las que quedan ocupan la sala (también en pausa)
    const jugando = partidas.some((p) => p.id_map === s.id_map);
    const reserva = reservasCerca.find(
      (r) => r.id_map === s.id_map && Math.abs(r.reserve_at.getTime() - now.getTime()) < margen,
    );
    const state_now: EstadoAhora = !s.is_active
      ? "closed"
      : jugando
        ? "playing"
        : reserva
          ? reserva.id_user === idUser
            ? "mine"
            : "reserved"
          : "free";

    return {
      id_map: s.id_map,
      name: s.name,
      difficulty: s.difficulty,
      time_limit: s.time_limit,
      max_score: s.max_score,
      is_active: s.is_active,
      state_now,
    };
  });
}

//GET /play/maps/:id/slots?date=YYYY-MM-DD: las sesiones de ese día con su estado
//free: se puede reservar · taken: reservada · past: ya pasó
export async function huecosDeSala(idMap: string, fecha: string) {
  const sala = await salaPorId(idMap);
  if (!sala) return null;

  const [y, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const inicioDia = new Date(y, m - 1, d);
  const margen = sala.time_limit * MINUTO;
  const reservas = await reservasDeSalaEntre(
    idMap,
    new Date(inicioDia.getTime() - margen),
    new Date(inicioDia.getTime() + DIA + margen),
  );

  const now = Date.now();
  return {
    date: fecha,
    is_active: sala.is_active,
    slots: HORAS_SESION.map((hour) => {
      const at = new Date(y, m - 1, d, hour);
      const ocupada = reservas.some((r) => Math.abs(r.reserve_at.getTime() - at.getTime()) < margen);
      return {
        hour,
        reserve_at: at.toISOString(),
        state: at.getTime() <= now ? "past" : ocupada ? "taken" : "free",
      };
    }),
  };
}
