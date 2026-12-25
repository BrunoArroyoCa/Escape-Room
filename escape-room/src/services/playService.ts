/**
 * API del jugador (/play en back/index.ts). Exige sesión: un 401 devuelve al login.
 */
import type {
  AnswerResult,
  CurrentGame,
  ExitResult,
  DaySlots,
  Hint,
  LiveGame,
  MyReservation,
  PlayMap,
  Puzzle,
  Reservation,
} from '../types/models';
import { request } from './http';

/** GET /play/maps: las salas, ordenadas por nombre, con su estado ahora */
export function getMaps(): Promise<PlayMap[]> {
  return request('GET', '/play/maps');
}

/** GET /play/maps/:id/slots: las sesiones de un día (YYYY-MM-DD) */
export function getSlots(idMap: string, date: string): Promise<DaySlots> {
  return request('GET', `/play/maps/${idMap}/slots?date=${date}`);
}

/** POST /play/reservations: reservar una sesión */
export function reserve(input: { id_map: string; reserve_at: string; team: string }): Promise<Reservation> {
  return request('POST', '/play/reservations', input);
}

/** GET /play/reservations: mis reservas por jugar, de la más próxima a la más lejana */
export function getMyReservations(): Promise<MyReservation[]> {
  return request('GET', '/play/reservations');
}

/** DELETE /play/reservations/:id: cancelar una reserva propia que aún no ha empezado */
export function cancelReservation(idReservation: string): Promise<{ ok: true }> {
  return request('DELETE', `/play/reservations/${idReservation}`);
}

/** La cuenta atrás se calcula con la hora del servidor, no con la del navegador */
const withOffset = (game: CurrentGame): LiveGame => ({
  ...game,
  clockOffset: Date.parse(game.server_time) - Date.now(),
});

/** GET /play/games/current: la partida en curso del jugador, o null */
export async function getCurrentGame(): Promise<LiveGame | null> {
  const game = await request<CurrentGame | null>('GET', '/play/games/current');
  return game && withOffset(game);
}

/** POST /play/games: jugar ahora. Bloquea la sala y empieza la cuenta atrás */
export async function playNow(input: { id_map: string; team: string }): Promise<LiveGame> {
  return withOffset(await request<CurrentGame>('POST', '/play/games', input));
}

/** POST /play/games/:id/abandon: abandonar la partida (libera la sala) */
export function abandonGame(idGame: string): Promise<{ ok: true }> {
  return request('POST', `/play/games/${idGame}/abandon`, {});
}

/** GET /play/games/:id/puzzles: las 4 preguntas de la sala (sin soluciones ni pistas) */
export function getPuzzles(idGame: string): Promise<Puzzle[]> {
  return request('GET', `/play/games/${idGame}/puzzles`);
}

/** POST /play/games/:id/puzzles/:index/hint: pedir la pista de una pregunta */
export function getHint(idGame: string, index: number): Promise<Hint> {
  return request('POST', `/play/games/${idGame}/puzzles/${index}/hint`, {});
}

/** POST /play/games/:id/puzzles/:index/answer: el servidor comprueba la respuesta */
export function answerPuzzle(idGame: string, index: number, answer: string): Promise<AnswerResult> {
  return request('POST', `/play/games/${idGame}/puzzles/${index}/answer`, { answer });
}

/** POST /play/games/:id/exit: el servidor comprueba que estén todas resueltas y el código; si vale, la partida termina */
export function exitGame(idGame: string, code: string): Promise<ExitResult> {
  return request('POST', `/play/games/${idGame}/exit`, { code });
}
