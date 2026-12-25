/**
 * Color de cada sala por su número (1, 2, 3…), como en el panel de empresa.
 * Las salas se numeran en el orden de GET /play/maps (por nombre), el mismo
 * que usa el panel, así cada sala tiene el mismo color en las dos apps.
 */
import type { CSSProperties } from 'react';

export const zoneColor = (n: number) => (n >= 1 && n <= 3 ? `var(--zone-${n})` : 'var(--zone-extra)');

/** Variable --zone de la sala número n, para su recinto */
export const zoneStyle = (n: number) => ({ '--zone': zoneColor(n) }) as CSSProperties;
