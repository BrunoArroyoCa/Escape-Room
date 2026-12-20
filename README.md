# Escape Room

Aplicación para gestionar un escape room: salas, puzzles, reservas y partidas.

- `back/`: API con Express, Drizzle y PostgreSQL
- `front/`: panel de empresa con React y Vite
- `doc/`: requisitos, prototipo y backlog de cada sprint

## Requisitos

- [Docker](https://www.docker.com/)
- [Bun](https://bun.sh/)
- [Node.js](https://nodejs.org/)

## Puesta en marcha

### 1. Base de datos

Desde la raíz del proyecto:

```bash
docker compose up -d
```

### 2. Back

Copia `back/.env_example` como `back/.env` y rellena `DATABASE_URL` con los datos de `docker-compose.yaml`. Después:

```bash
cd back
bun install
bunx drizzle-kit migrate
bun index.ts
```

La API queda en http://localhost:3000.

### 3. Front

En otra terminal:

```bash
cd front
npm install
npm run dev
```

El panel queda en http://localhost:5173. De momento usa datos de ejemplo.

## Documentación

LINK TO THE DOC: https://docs.google.com/document/d/1jOvV4hVGEe3tvYpwH35vOwxbXAuVx9x5WGJuT-lyAVE/edit?usp=sharing



| Sección | Subsección | Qué se escribe / Ejemplo práctico |
| :--- | :--- | :--- |
| **1. Introducción** | 1.1 Propósito | Define el objetivo del documento y a quién va dirigido. |
| | 1.2 Alcance (Scope) | Qué hará y qué NO hará el software de forma explícita. |
| | 1.3 Glosario / Acrónimos | Definición de términos técnicos (ej: API, pasarela de pago, token). |
| | 1.4 Referencias | Enlaces a regulaciones, leyes de protección de datos o manuales externos. |
| **2. Descripción General** | 2.1 Perspectiva del producto | Si es un software independiente o si se integra con sistemas existentes. |
| | 2.2 Funciones del producto | Un resumen muy general de las capacidades principales del sistema. |
| | 2.3 Clases y características de usuarios | Perfiles o roles de quienes usarán el sistema (Admin, Cliente, Vendedor). |
| | 2.4 Restricciones generales | Limitaciones de presupuesto, hardware, políticas regulatorias o tiempos de entrega. |
| | 2.5 Suposiciones y dependencias | Factores externos que si fallan detienen el proyecto (ej: depender de la API de un tercero). |
| **3. Requisitos Específicos**<br>*(El núcleo del documento)* | 3.1 Interfaces Externas | Requisitos de la Interfaz de Usuario (UI), pantallas, hardware y comunicaciones. |
| | 3.2 Requisitos Funcionales | La lógica paso a paso. Se suele documentar con Casos de Uso o Historias de Usuario. |