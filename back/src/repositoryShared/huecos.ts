import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { mapTable, reservations } from "../db/schema.ts";
import { db } from "../index.ts";
import { RESERVAS } from "../models/status.ts";

//Regla de hueco ocupado, la misma para la app del jugador y el panel de empresa.
//Una reserva ocupa la sala desde su hora hasta que acaba el tiempo límite de la sala,
//así que dos reservas de la misma sala chocan si están a menos de ese tiempo.
//Una partida de "Jugar ahora" tiene su reserva (a la hora en que empezó), así que también cuenta.

const MINUTO = 60_000;

//Reservas que ocupan la sala: las pendientes y las confirmadas
export const RESERVAS_ACTIVAS = [RESERVAS.pending, RESERVAS.confirmed];

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Exec = typeof db | Tx;

//La primera reserva activa de la sala que choca con una que empiece en `at`, o null.
//`excluir`: la reserva que se está editando (no choca consigo misma)
export async function reservaQueChoca(
  exec: Exec,
  idMap: string,
  at: Date,
  timeLimit: number,
  excluir?: string,
) {
  const margen = timeLimit * MINUTO;
  const [reserva] = await exec
    .select({
      id_reservations: reservations.id_reservations,
      id_user: reservations.id_user,
      reserve_at: reservations.reserve_at,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id_map, idMap),
        inArray(reservations.status, RESERVAS_ACTIVAS),
        gt(reservations.reserve_at, new Date(at.getTime() - margen)),
        lt(reservations.reserve_at, new Date(at.getTime() + margen)),
        excluir ? ne(reservations.id_reservations, excluir) : undefined,
      ),
    )
    .orderBy(reservations.reserve_at);
  return reserva ?? null;
}

//Para el panel: ¿la sala tiene ya una reserva que choca con una a la hora `at`?
//(sin contar la reserva que se está editando)
export async function huecoOcupado(idMap: string, at: Date, excluir: string) {
  const [sala] = await db.select({ time_limit: mapTable.time_limit }).from(mapTable).where(eq(mapTable.id_map, idMap));
  if (!sala) return false;
  return (await reservaQueChoca(db, idMap, at, sala.time_limit, excluir)) !== null;
}
