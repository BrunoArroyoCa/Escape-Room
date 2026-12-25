import type { ReactNode } from 'react';
import type { PlayMap } from '../types/models';
import { formatNumber } from '../utils/format';
import styles from './RoomFacts.module.css';

const DIFFICULTY = ['', 'Muy fácil', 'Fácil', 'Media', 'Difícil', 'Muy difícil'];

/** Dificultad, tiempo y puntos de una sala en una banda reglada de tres celdas */
export function RoomFacts({ map }: { map: PlayMap }) {
  return (
    <span className={styles.facts}>
      <Fact label="Dificultad">
        <Difficulty level={map.difficulty} />
      </Fact>
      <Fact label="Tiempo">{map.time_limit} min</Fact>
      <Fact label="Puntos">{formatNumber(map.max_score)}</Fact>
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className={styles.fact}>
      <span className="label">{label}</span>
      <span className={styles.value}>{children}</span>
    </span>
  );
}

/** Dificultad como cinco casillas, con el texto al lado (nunca solo el dibujo) */
function Difficulty({ level }: { level: number }) {
  const clamped = Math.min(5, Math.max(1, Math.round(level)));
  return (
    <span className={styles.difficulty}>
      <span className={styles.pips} aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={styles.pip} data-on={i <= clamped || undefined} />
        ))}
      </span>
      {DIFFICULTY[clamped]}
    </span>
  );
}
