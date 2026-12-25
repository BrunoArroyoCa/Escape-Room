import type { CSSProperties, ReactNode } from 'react';
import styles from './Plan.module.css';

/** Muros exteriores de la planta con las salas dentro, en fila (apiladas en móvil) */
export function Walls({ count, children }: { count: number; children: ReactNode }) {
  return (
    <div className={styles.walls} style={{ '--rooms': Math.max(1, count) } as CSSProperties}>
      {children}
    </div>
  );
}

/** Número de recinto en su recuadro, como el código de sala de un plano */
export function RoomTag({ n }: { n: number }) {
  return (
    <span className={styles.tag} aria-hidden>
      {String(n).padStart(2, '0')}
    </span>
  );
}

/** Puerta: hueco en el muro inferior con su abatimiento */
export function Door() {
  return (
    <svg className={styles.door} viewBox="0 0 48 30" aria-hidden focusable="false">
      <rect className={styles.doorGap} x="0" y="24" width="48" height="6" />
      <path className={styles.doorLeaf} d="M2 27 L2 3" />
      <path className={styles.doorSwing} d="M2 3 A24 24 0 0 1 26 27" />
    </svg>
  );
}
