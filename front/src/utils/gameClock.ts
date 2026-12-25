import type { GameWithDetails } from '../types/models';

/**
 * Reloj de una partida en curso, con la misma regla que el back
 * (back/src/models/tiempoPartida.ts): se acaba con lo que llegue antes,
 * el tiempo límite más las pausas o la siguiente reserva de otro equipo.
 * En pausa, el tiempo límite no corre, pero la reserva sí.
 */
export function gameClock(game: GameWithDetails, now: number) {
  const started = Date.parse(game.started_at);
  const pausedAt = game.paused_at ? Date.parse(game.paused_at) : null;
  // Mientras está en pausa, el reloj se queda donde se paró
  const clockNow = pausedAt ?? now;
  const played = (clockNow - started) / 1000 - (game.paused_seconds ?? 0);
  const byLimit = game.map.time_limit * 60 - played;
  const byCut = game.cut_at ? (Date.parse(game.cut_at) - now) / 1000 : Infinity;
  return {
    /** Segundos que quedan */
    remaining: Math.min(byLimit, byCut),
    /** Segundos jugados (sin contar las pausas) */
    played,
    paused: pausedAt !== null,
    /** La partida se cortará por la siguiente reserva antes de agotar su tiempo */
    cutFirst: byCut < byLimit,
  };
}
