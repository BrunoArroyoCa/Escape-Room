import { Door, RoomTag, Walls } from '../../components/plan/Plan';
import planStyles from '../../components/plan/Plan.module.css';
import { zoneStyle } from '../../utils/zones';
import { TitleBlock } from '../../components/TitleBlock';
import buttonStyles from '../../components/ui/Button.module.css';
import type { User } from '../../types/models';
import { roomCode } from '../../utils/format';
import styles from './WelcomeScreen.module.css';

interface WelcomeScreenProps {
  user: User | null;
  onSignOut: () => void;
}

const steps = [
  { title: 'Escoge una sala', note: 'Cada sala tiene su historia, su dificultad y su tiempo límite.' },
  { title: 'Reserva día y hora', note: 'Elige una sesión libre para tu equipo.' },
  { title: 'Resuelve y sal', note: 'Resuelve los cuatro enigmas antes de que se acabe el tiempo.' },
];

/** Enlace con aspecto de botón (navega entre pantallas) */
const linkClass = (variant: 'solid' | 'line') => `${buttonStyles.button} ${buttonStyles[variant]}`;

/** Bienvenida: qué es, cómo se juega y la entrada */
export function WelcomeScreen({ user, onSignOut }: WelcomeScreenProps) {
  return (
    <div className={styles.screen}>
      <TitleBlock drawing="Planta del local" caption="Cuatro enigmas en cada sala" user={user} onSignOut={onSignOut} />
      <main className={styles.sheet}>
        <section className={styles.intro} aria-labelledby="welcome-title">
          <div className={styles.copy}>
            <h1 id="welcome-title" className={styles.title}>
              Cuatro enigmas. Una puerta. Poco tiempo.
            </h1>
            <p className={styles.lead}>
              {user
                ? `Hola, ${user.name}. Escoge la sala que quieres jugar.`
                : 'Escoge una sala, reserva tu hora y sal antes de que se acabe el tiempo.'}
            </p>
            <div className={styles.actions}>
              {user ? (
                <a className={linkClass('solid')} href="#/salas">
                  Escoger sala
                </a>
              ) : (
                <>
                  <a className={linkClass('solid')} href="#/entrar">
                    Entrar
                  </a>
                  <a className={linkClass('line')} href="#/registro">
                    Crear cuenta
                  </a>
                </>
              )}
            </div>
          </div>
          <Sketch />
        </section>

        <section aria-label="Cómo se juega">
          <ol className={styles.stepList}>
            {steps.map((step, i) => (
              <li key={step.title} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className={styles.stepTitle}>{step.title}</span>
                <span className={styles.stepNote}>{step.note}</span>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}

/**
 * La planta dibujada: tres salas con sus cuatro enigmas. Es un esquema del
 * juego (decorativo), no enseña datos reales.
 */
function Sketch() {
  const solvedByRoom = [2, 1, 0];
  return (
    <figure className={styles.figure} aria-hidden>
      <Walls count={solvedByRoom.length}>
        {solvedByRoom.map((solved, i) => (
          <div key={i} className={`${planStyles.room} ${styles.sketchRoom}`} style={zoneStyle(i + 1)}>
            <span className={styles.sketchHead}>
              <RoomTag n={i + 1} />
              {roomCode(i + 1)}
            </span>
            <span className={styles.cells}>
              {[1, 2, 3, 4].map((n) => (
                <span key={n} className={styles.cell} data-solved={n <= solved || undefined}>
                  {n}
                </span>
              ))}
            </span>
            <Door />
          </div>
        ))}
      </Walls>
    </figure>
  );
}
