/**
 * Servicio del panel de administración: una función por endpoint del back
 * (back/index.ts), documentada con su ruta.
 *
 * Las mutaciones notifican a los suscriptores (`subscribe`) para que las
 * vistas abiertas vuelvan a pedir sus datos tras guardar.
 */
import type {
  DashboardSummary,
  GamesQuery,
  GameWithDetails,
  MapCreate,
  MapRoom,
  MapUpdate,
  MapWithPuzzles,
  Puzzle,
  PuzzleUpdate,
  Reservation,
  ReservationsQuery,
  ReservationUpdate,
  ReservationWithDetails,
} from '../types/models';
import { ApiError, request } from './http';

/** Horarios de sesión de cada sala (el back calcula los huecos con los mismos) */
export const SESSION_HOURS = [10, 12, 14, 16, 18, 20] as const;

/**
 * Número fijo de cada sala (para su color y su código "Sala 0N"). Se asigna
 * la primera vez que llega en GET /admin/maps y no cambia durante la sesión,
 * así ninguna sala cambia de color al crear o eliminar otra.
 */
const roomOrder = new Map<string, number>();
export const roomNumber = (id_map: string) => roomOrder.get(id_map) ?? 0;
function registerRooms(maps: MapRoom[]) {
  for (const m of maps) if (!roomOrder.has(m.id_map)) roomOrder.set(m.id_map, roomOrder.size + 1);
}

/* ───────────── Avisos de cambios ───────────── */

const listeners = new Set<() => void>();

/** Se llama tras cada cambio de datos. Devuelve la función para desuscribirse. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const notify = () => listeners.forEach((l) => l());

/** GET que devuelve null si el recurso no existe (404) */
async function getOrNull<T>(path: string): Promise<T | null> {
  try {
    return await request<T>('GET', path);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Mutación: tras guardar, las vistas vuelven a pedir los datos */
async function mutate<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const result = await request<T>(method, path, { body });
  notify();
  return result;
}

/* ───────────── Dashboard y partidas ───────────── */

/** GET /admin/dashboard?from=&to=  ("hoy" en la hora del navegador) */
export function getDashboard(): Promise<DashboardSummary> {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return request('GET', '/admin/dashboard', { query: { from: from.toISOString(), to: to.toISOString() } });
}

/** GET /admin/games?status=&map=&from=&to=  ('finished' = todas las terminadas · 'unfinished' = las terminadas sin salir) */
export function getGames(query: GamesQuery = {}): Promise<GameWithDetails[]> {
  return request('GET', '/admin/games', {
    query: { status: query.status, map: query.mapId, from: query.from, to: query.to },
  });
}

/** GET /admin/games/{id} */
export function getGameById(id: string): Promise<GameWithDetails | null> {
  return getOrNull(`/admin/games/${id}`);
}

/** POST /admin/games/{id}/pause: para el reloj de la partida */
export function pauseGame(id: string): Promise<GameWithDetails> {
  return mutate('POST', `/admin/games/${id}/pause`);
}

/** POST /admin/games/{id}/resume: el reloj vuelve a correr (la pausa no cuenta) */
export function resumeGame(id: string): Promise<GameWithDetails> {
  return mutate('POST', `/admin/games/${id}/resume`);
}

/** GET /admin/games/live (consumido por polling) */
export function getLiveGames(): Promise<GameWithDetails[]> {
  return request('GET', '/admin/games/live');
}

/* ───────────── Salas y puzzles ───────────── */

/** GET /admin/maps */
export async function getMaps(): Promise<MapRoom[]> {
  const maps = await request<MapRoom[]>('GET', '/admin/maps');
  registerRooms(maps);
  return maps;
}

/** GET /admin/maps/{id}: la sala, sus 4 puzzles y su uso (partidas y reservas) */
export function getMapById(id: string): Promise<MapWithPuzzles | null> {
  return getOrNull(`/admin/maps/${id}`);
}

/** POST /admin/maps: crea una sala con sus 4 puzzles */
export function createMap(data: MapCreate): Promise<MapRoom> {
  return mutate('POST', '/admin/maps', data);
}

/** DELETE /admin/maps/{id}. Una sala con partidas o reservas no se puede borrar (409). */
export async function deleteMap(id: string): Promise<void> {
  await mutate('DELETE', `/admin/maps/${id}`);
}

/** PUT /admin/maps/{id} */
export function updateMap(id: string, changes: MapUpdate): Promise<MapRoom> {
  return mutate('PUT', `/admin/maps/${id}`, changes);
}

/** PUT /admin/maps/{id}/puzzles/{index} */
export function updatePuzzle(mapId: string, index: number, changes: PuzzleUpdate): Promise<Puzzle> {
  return mutate('PUT', `/admin/maps/${mapId}/puzzles/${index}`, changes);
}

/* ───────────── Reservas ───────────── */

/** GET /admin/reservations?from=&to=&status=&map= */
export function getReservations(query: ReservationsQuery = {}): Promise<ReservationWithDetails[]> {
  return request('GET', '/admin/reservations', {
    query: { from: query.from, to: query.to, status: query.status, map: query.mapId },
  });
}

/** GET /admin/reservations/{id} (detalle para editar) */
export function getReservationById(id: string): Promise<ReservationWithDetails | null> {
  return getOrNull(`/admin/reservations/${id}`);
}

/** PUT /admin/reservations/{id}: cambia hora, sala, estado o equipo (409 si el hueco está ocupado) */
export function updateReservation(id: string, changes: ReservationUpdate): Promise<Reservation> {
  return mutate('PUT', `/admin/reservations/${id}`, changes);
}

/** DELETE /admin/reservations/{id}: cancela la reserva (se conserva como cancelada) */
export function cancelReservation(id: string): Promise<Reservation> {
  return mutate('DELETE', `/admin/reservations/${id}`);
}
