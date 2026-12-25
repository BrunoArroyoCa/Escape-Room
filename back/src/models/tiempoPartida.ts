//Cuándo se acaba una partida. Lo usan la app del jugador y el panel, para que los
//dos relojes digan lo mismo.

const MINUTO = 60_000;

export interface TiempoDePartida {
  started_at: Date;
  //Minutos de la sala
  time_limit: number;
  //Inicio de la pausa actual (null = no está en pausa)
  paused_at: Date | null;
  //Segundos de pausas anteriores
  paused_seconds: number;
}

//Fin por tiempo límite contando las pausas. Si está en pausa, el reloj no corre:
//el fin se aleja tanto como dure la pausa
export function finPorTiempo(p: TiempoDePartida, now: Date) {
  const pausaActual = p.paused_at ? Math.max(0, now.getTime() - p.paused_at.getTime()) : 0;
  return new Date(p.started_at.getTime() + p.time_limit * MINUTO + p.paused_seconds * 1000 + pausaActual);
}

//Fin real: lo que llegue antes, el tiempo límite o la siguiente reserva de otro
//equipo en la sala (la reserva manda, también si la partida está en pausa)
export function finEfectivo(p: TiempoDePartida, corte: Date | null, now: Date) {
  const porTiempo = finPorTiempo(p, now);
  return corte && corte < porTiempo ? corte : porTiempo;
}
