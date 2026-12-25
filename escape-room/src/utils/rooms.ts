import type { RoomStateNow } from '../types/models';

/** Estado de una sala ahora mismo, en palabras */
export const STATE_NOW_LABEL: Record<RoomStateNow, string> = {
  free: 'Libre ahora',
  playing: 'Partida en curso',
  reserved: 'Reservada a esta hora',
  mine: 'Tu reserva es ahora',
  closed: 'Cerrada',
};

/** Se puede empezar a jugar ya */
export const canPlayNow = (state: RoomStateNow) => state === 'free' || state === 'mine';
