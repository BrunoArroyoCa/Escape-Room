/**
 * Datos iniciales: rellena una base VACÍA con las 3 salas del escape room, sus 12
 * puzzles (con el dígito de cada uno) y la cuenta de administración.
 *
 * Uso: bun run seed
 * No borra nada: si la base ya tiene usuarios o salas, no hace nada.
 * Para empezar de cero, vacía antes las tablas.
 */
import { db } from "../index.ts";
import { auth } from "../lib/auth.ts";
import { user } from "./auth-schema.ts";
import { mapTable, puzzlesTable } from "./schema.ts";
import { count, eq } from "drizzle-orm";

export const ADMIN = {
  name: "Administración",
  email: "admin@escaperoom.com",
  password: "admin12345",
};

//[título, pregunta, solución, pista, dígito, de dónde sale el dígito]
type Puzzle = [string, string, string, string, number, string];

//Contenido en doc/sprint4/backlog-puzzles.md §5. Cada sala vale 100 puntos (25 por puzzle)
const salas: { name: string; difficulty: number; time_limit: number; max_score: number; puzzles: Puzzle[] }[] = [
  {
    name: "El servidor caído",
    difficulty: 3,
    time_limit: 60,
    max_score: 100,
    puzzles: [
      [
        "Binario",
        "Solo se puede entrar por el puerto de SSH. Escríbelo en binario.",
        "00010110",
        "El puerto está entre el 20 y el 25. Suma los valores de los interruptores encendidos hasta llegar a él.",
        3,
        "Interruptores encendidos",
      ],
      [
        "Puertas lógicas",
        "La luz se enciende si están puestas las dos llaves, A y B, o si se usa la llave maestra C. Repara el circuito.",
        "AND,OR",
        "Lee la frase otra vez: las palabras 'y' y 'o' son chips.",
        5,
        "Combinaciones que encienden la luz",
      ],
      [
        "Camino más corto",
        "Envía el paquete de A a E en el menor tiempo posible.",
        "A-C-B-D-E",
        "Menos saltos no significa menos tiempo. Suma los milisegundos.",
        7,
        "Latencia total (ms)",
      ],
      [
        "Pila (stack)",
        "Saca los discos en este orden: 2, 4, 3, 1.",
        "2,4,3,1",
        "El último en entrar es el primero en salir. No hace falta meterlos todos antes de sacar uno.",
        3,
        "Máximo de discos a la vez en el tubo",
      ],
    ],
  },
  {
    name: "La estación perdida",
    difficulty: 2,
    time_limit: 60,
    max_score: 100,
    puzzles: [
      [
        "Sistema solar",
        "Devuelve cada planeta a su órbita.",
        "MERCURIO,VENUS,TIERRA,MARTE,JUPITER,SATURNO,URANO,NEPTUNO",
        "Primero van los cuatro rocosos. Entre los gigantes, el mayor va primero.",
        6,
        "Posición de Saturno",
      ],
      [
        "Eclipse solar",
        "Provoca un eclipse solar.",
        "4",
        "La sombra de la Luna debe caer sobre la Tierra.",
        4,
        "Posición de la Luna",
      ],
      [
        "Constelación",
        "Encuentra el Carro de la Osa Mayor.",
        "CARRO",
        "Las estrellas no se mueven. Muévete tú.",
        7,
        "Estrellas del Carro",
      ],
      [
        "Gravedad lunar",
        "Esta caja pesa 54 N en la Tierra. ¿Cuánto pesa en la Luna?",
        "9",
        "En la Luna pesas unas seis veces menos.",
        9,
        "Peso en la Luna (N)",
      ],
    ],
  },
  {
    name: "El laboratorio sellado",
    difficulty: 3,
    time_limit: 60,
    max_score: 100,
    puzzles: [
      [
        "Molécula",
        "Construye una molécula de metano.",
        "C1H4",
        "El metano solo tiene carbono e hidrógeno. El carbono siempre quiere 4 enlaces.",
        5,
        "Átomos",
      ],
      [
        "pH",
        "Uno es agua pura. Encuéntralo y marca su pH.",
        "AGUA:7",
        "El limón se vuelve rosa y el bicarbonato, azul verdoso. El agua no es ácida ni básica.",
        7,
        "pH",
      ],
      [
        "Color de la llama",
        "¿Qué muestra contiene cobre?",
        "2",
        "Piensa en el color de la Estatua de la Libertad: es de cobre.",
        2,
        "Muestra de cobre",
      ],
      [
        "Densidad",
        "Llena la probeta con capas separadas, sin que se mezclen.",
        "MIEL,AGUA,ACEITE",
        "Lo más denso va al fondo. El aceite flota en el agua.",
        3,
        "Capas",
      ],
    ],
  },
];

async function main() {
  /* 1. Solo sobre una base vacía: nunca pisa datos existentes */
  const [usuariosPrevios] = await db.select({ total: count() }).from(user);
  const [salasPrevias] = await db.select({ total: count() }).from(mapTable);
  if (usuariosPrevios!.total > 0 || salasPrevias!.total > 0) {
    console.log("La base ya tiene datos; el seed no hace nada. Vacía las tablas si quieres empezar de cero.");
    return;
  }

  /* 2. Administración, con contraseña (Better Auth) y rol admin */
  await auth.api.signUpEmail({ body: ADMIN });
  await db.update(user).set({ role: "admin" }).where(eq(user.email, ADMIN.email));

  /* 3. Salas y puzzles */
  for (const { puzzles, ...sala } of salas) {
    const [mapa] = await db
      .insert(mapTable)
      .values({ ...sala, is_active: true })
      .returning();
    await db.insert(puzzlesTable).values(
      puzzles.map(([title, message, solution, hint, digit, digit_label], i) => ({
        id_map: mapa!.id_map,
        index1_4: i + 1,
        title,
        message,
        solution,
        hint,
        digit,
        digit_label,
      })),
    );
  }

  console.log(`Seed listo: ${salas.length} salas con ${salas.length * 4} puzzles.`);
  console.log(`Entra al panel con ${ADMIN.email} / ${ADMIN.password}`);
}

await main();
process.exit(0);
