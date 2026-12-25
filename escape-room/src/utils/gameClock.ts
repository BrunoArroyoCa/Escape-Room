import type { LiveGame } from '../types/models';

/**
 * Reloj de la partida, con la misma regla que el back (back/src/models/tiempoPartida.ts)
 * y el panel: se acaba con lo que llegue antes, el tiempo límite más las pausas o la
 * siguiente reserva de otro equipo. En pausa, el tiempo límite no corre, pero la reserva sí.
 * `now` es la hora del navegador; se corrige con la del servidor.
 */
export function gameClock(game: LiveGame, now: number) {
  const serverNow = now + game.clockOffset;
  const started = Date.parse(game.started_at);
  const pausedAt = game.paused_at ? Date.parse(game.paused_at) : null;
  const played = ((pausedAt ?? serverNow) - started) / 1000 - game.paused_seconds;
  const byLimit = game.time_limit * 60 - played;
  const byCut = game.cut_at ? (Date.parse(game.cut_at) - serverNow) / 1000 : Infinity;
  return {
    /** Segundos que quedan */
    remaining: Math.min(byLimit, byCut),
    paused: pausedAt !== null,
    /** Se cortará por la siguiente reserva antes de agotar el tiempo */
    cutFirst: byCut < byLimit,
  };
}
