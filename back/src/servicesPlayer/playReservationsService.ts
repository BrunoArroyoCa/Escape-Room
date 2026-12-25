import { DIAS_RESERVABLES, HORAS_SESION } from "../models/sesiones.ts";
import {
  cancelarReservaJugador,
  cerrarPartidasCaducadas,
  crearReservaJugador,
  reservasDeUsuario,
} from "../repositoryPlayer/repositoryPlayer.ts";
import { BadRequestError, ConflictError } from "../servicesCompany/errors.ts";

//Reservas del jugador

//Nombre del equipo: opcional, recortado y como mucho 255 caracteres (varchar)
export function nombreDeEquipo(team: unknown) {
  if (team === undefined || team === null) return null;
  if (typeof team !== "string") throw new BadRequestError("El nombre del equipo no es válido.");
  const limpio = team.trim();
  if (limpio.length > 255) throw new BadRequestError("El nombre del equipo es demasiado largo.");
  return limpio || null;
}

//POST /play/reservations: solo a la hora en punto de una sesión, en el futuro
//y como mucho DIAS_RESERVABLES días por delante
export async function reservarSala(idUser: string, idMap: string, reserveAt: Date, team: unknown) {
  const esSesion =
    (HORAS_SESION as readonly number[]).includes(reserveAt.getHours()) &&
    reserveAt.getMinutes() === 0 &&
    reserveAt.getSeconds() === 0 &&
    reserveAt.getMilliseconds() === 0;
  if (!esSesion) throw new BadRequestError("Las sesiones empiezan a las " + HORAS_SESION.join(", ") + " h.");

  const now = Date.now();
  if (reserveAt.getTime() <= now) throw new BadRequestError("Esa hora ya ha pasado.");
  if (reserveAt.getTime() > now + DIAS_RESERVABLES * 24 * 3_600_000) {
    throw new BadRequestError(`Solo se puede reservar con ${DIAS_RESERVABLES} días de antelación.`);
  }

  const resultado = await crearReservaJugador(idUser, idMap, reserveAt, nombreDeEquipo(team), new Date(now));
  if (!resultado.ok) throw new ConflictError(resultado.motivo);
  return resultado.data;
}

const MINUTO = 60_000;

//GET /play/reservations: las reservas del jugador por jugar, de la más próxima a la más lejana.
//can_start: ya es su hora (a menos del tiempo límite de la sala), así que se puede empezar
//la partida con "Jugar ahora" (el servidor lo vuelve a comprobar al empezar)
export async function misReservas(idUser: string) {
  const now = new Date();
  await cerrarPartidasCaducadas(now);
  const reservas = await reservasDeUsuario(idUser, now);
  return reservas.map((r) => ({
    id_reservations: r.id_reservations,
    id_map: r.id_map,
    name: r.name,
    reserve_at: r.reserve_at,
    team: r.team,
    status: r.status,
    time_limit: r.time_limit,
    can_start: r.is_active && Math.abs(r.reserve_at.getTime() - now.getTime()) < r.time_limit * MINUTO,
    can_cancel: r.reserve_at > now,
  }));
}

//DELETE /play/reservations/:id: la reserva pasa a `cancelled` y la sesión queda libre.
//null si no es tuya; 409 si ya empezó, ya se jugó o ya estaba cancelada
export async function cancelarMiReserva(idUser: string, idReserva: string) {
  if (await cancelarReservaJugador(idUser, idReserva, new Date())) return { ok: true };
  const propia = (await reservasDeUsuario(idUser, new Date(0))).some((r) => r.id_reservations === idReserva);
  if (!propia) return null;
  throw new ConflictError("Esa reserva ya no se puede cancelar: su hora ya ha llegado.");
}
