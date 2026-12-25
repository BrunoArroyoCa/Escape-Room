import type { User } from '../types/models';
import { formatLongDate } from '../utils/format';
import styles from './TitleBlock.module.css';

interface TitleBlockProps {
  /** Título del plano, p. ej. "Escoger sala" */
  drawing: string;
  /** Línea bajo el título del plano */
  caption?: string;
  /** Usuario con sesión: celda "Sesión" con su enlace "Salir" */
  user?: User | null;
  onSignOut?: () => void;
}

/** Cabecera como cajetín de plano, igual que en el panel de empresa */
export function TitleBlock({ drawing, caption, user, onSignOut }: TitleBlockProps) {
  const date = formatLongDate(new Date());

  return (
    <header className={styles.block}>
      <a className={styles.brand} href="#/">
        <span className={styles.brandName}>Escape Room</span>
        <span className={styles.brandSub}>Reserva y juega</span>
      </a>
      <div className={styles.drawing}>
        <p className={styles.drawingTitle}>{drawing}</p>
        {caption && <p className={styles.caption}>{caption}</p>}
      </div>
      <dl className={styles.cells}>
        <div className={styles.dateCell}>
          <dt className="label">Fecha</dt>
          <dd>{date}</dd>
        </div>
        {user && (
          <div className={styles.session}>
            <dt className="label">Sesión</dt>
            <dd>
              <span className={styles.user}>{user.name}</span>
              <button type="button" className={styles.signOut} onClick={onSignOut}>
                Salir
              </button>
            </dd>
          </div>
        )}
      </dl>
    </header>
  );
}
