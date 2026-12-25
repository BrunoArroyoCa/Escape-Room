const numberFormat = new Intl.NumberFormat('es-ES');

export const formatNumber = (n: number) => numberFormat.format(n);

/** "Sala 02" a partir del número de la sala */
export const roomCode = (n: number) => `Sala ${String(n).padStart(2, '0')}`;

/** Mensaje de un error para enseñarlo en pantalla */
export const errorText = (e: unknown) =>
  e instanceof Error && e.message ? e.message : 'No se ha podido conectar con el servidor.';

/** mm:ss a partir de segundos (como en el panel) */
export function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Puzzles resueltos según el progreso 0 – 100 */
export const puzzlesSolved = (progress: number) => Math.min(4, Math.floor(progress / 25));

/** "Viernes, 25 de diciembre" */
export function formatLongDate(date: Date) {
  const raw = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** YYYY-MM-DD en hora local (para los campos de fecha) */
export function toDateInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
