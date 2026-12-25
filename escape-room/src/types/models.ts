/** Tipos de lo que devuelve la API (back/index.ts), con fechas como texto ISO */

export type UserRole = 'player' | 'admin';

/** Usuario de Better Auth (GET /api/auth/get-session) */
export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

/** Sala vista por el jugador (GET /play/maps): sin puzzles ni soluciones */
export interface PlayMap {
  id_map: string;
  name: string;
  /** 1 (fácil) – 5 (muy difícil) */
  difficulty: number;
  /** Minutos */
  time_limit: number;
  max_score: number;
  /** Cerrada = no admite reservas */
  is_active: boolean;
  /** Estado en este momento, para "Jugar ahora" */
  state_now: RoomStateNow;
}

/**
 * free: libre · playing: partida en curso · reserved: reservada por otro a esta hora
 * mine: tu reserva es a esta hora (puedes empezar) · closed: cerrada
 */
export type RoomStateNow = 'free' | 'playing' | 'reserved' | 'mine' | 'closed';

/** Una sesión de un día (GET /play/maps/:id/slots) */
export interface Slot {
  hour: number;
  /** ISO de la hora de inicio */
  reserve_at: string;
  state: 'free' | 'taken' | 'past';
}

export interface DaySlots {
  /** YYYY-MM-DD */
  date: string;
  is_active: boolean;
  slots: Slot[];
}

/** Reserva recién creada (POST /play/reservations) */
export interface Reservation {
  id_reservations: string;
  id_map: string;
  reserve_at: string;
  status: string;
  team: string | null;
}

/** Una reserva mía por jugar (GET /play/reservations) */
export interface MyReservation {
  id_reservations: string;
  id_map: string;
  /** Nombre de la sala */
  name: string;
  reserve_at: string;
  team: string | null;
  status: 'pending' | 'confirmed';
  /** Minutos */
  time_limit: number;
  /** Ya es su hora: se puede empezar la partida */
  can_start: boolean;
  /** Aún no ha empezado: se puede cancelar */
  can_cancel: boolean;
}

/** Partida en curso del jugador (GET /play/games/current) */
export interface CurrentGame {
  id_game: string;
  id_map: string;
  name: string;
  team: string | null;
  /** Minutos */
  time_limit: number;
  /** 0 – 100 */
  progress: number;
  started_at: string;
  /** Pausa puesta desde el panel (null = el reloj corre) */
  paused_at: string | null;
  /** Segundos de pausas anteriores: alargan el tiempo límite */
  paused_seconds: number;
  /** Siguiente reserva de otro equipo en la sala: a esa hora la partida se corta */
  cut_at: string | null;
  /** Fin real cuando respondió el servidor */
  ends_at: string;
  /** Hora del servidor al responder (para no depender del reloj del navegador) */
  server_time: string;
}

/** Partida en curso con la diferencia entre el reloj del servidor y el del navegador */
export interface LiveGame extends CurrentGame {
  /** ms que hay que sumar a Date.now() para tener la hora del servidor */
  clockOffset: number;
}

/** Una pregunta de la sala (GET /play/games/:id/puzzles): sin solución ni pista */
export interface Puzzle {
  /** 1 – 4: el objeto de la sala al que pertenece */
  index: number;
  title: string;
  /** El enunciado que ve el jugador */
  message: string;
  has_hint: boolean;
  solved: boolean;
  /** Dígito del código de salida y de dónde sale: solo si ya está resuelta */
  digit: number | null;
  digit_label: string | null;
}

/** POST /play/games/:id/puzzles/:index/answer */
export type AnswerResult =
  | { index: number; correct: false }
  | { index: number; correct: true; digit: number | null; digit_label: string | null; solved: number[]; progress: number };

/** POST /play/games/:id/puzzles/:index/hint */
export interface Hint {
  index: number;
  hint: string;
}

/** POST /play/games/:id/exit: la puerta de salida */
export type ExitResult = { completed: false } | { completed: true; ended_at: string; played_seconds: number };
