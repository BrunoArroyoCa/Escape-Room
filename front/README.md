# Escape Room · Front (panel de empresa)

React 19 + Vite + TypeScript, con [Base UI](https://base-ui.com) para los componentes.

```bash
npm install
npm run dev     # http://localhost:5173
npm run build
npm run lint
```

## Un solo panel

Todo el lado empresa vive en una pantalla, dibujada como el plano del local:

- **Cifras**: partidas, puntuación media, ocupación y reservas de hoy. Al pulsar una cifra se abre su prueba (historial filtrado o agenda).
- **Planta**: las 3 salas con la partida en directo (reloj, 4 puzzles, puntos). Se refresca cada 3 s.
- **Agenda de hoy**: horario por sesión y sala.
- **Historial**: partidas finalizadas con filtros de sala, periodo y resultado.

Al pulsar una sala, una reserva o una partida se abre una hoja lateral para editarla o verla, sin cambiar de pantalla.

## Estructura

```
src/
├── config/theme.ts      ← COLORES del panel (edita aquí)
├── screens/AdminDashboard/   la pantalla única
├── components/
│   ├── ui/              Base UI personalizado: Button, SelectField, Segmented, Fields, Sheet, Toasts
│   ├── plan/            FloorPlan, PuzzleCells (la planta del local)
│   ├── dashboard/       TitleBlock, FiguresBand, AgendaMatrix, HistorySection
│   └── sheets/          editores de sala/puzzles y reserva, detalle de partida
├── services/            adminService (un endpoint por función), authService (login), http
├── screens/Login/       entrada al panel con una cuenta admin
├── hooks/  types/  utils/  styles/  assets/fonts/
```

## Conectar con el back

La UI solo llama a `services/adminService.ts`, que hace `fetch` a `/admin/*` del back (`back/index.ts`); el login va por `services/authService.ts` a Better Auth (`/api/auth/*`). En desarrollo, Vite reenvía `/admin` y `/api` a `http://localhost:3000` (`vite.config.ts`), así no hace falta CORS y la cookie de sesión funciona.

Para arrancarlo todo:

1. `docker compose up -d` (raíz): Postgres.
2. `cd back && bun run seed` (solo la primera vez, sobre la base vacía): salas, jugadores, reservas, partidas y la cuenta `admin@escaperoom.com` / `admin12345`.
3. `cd back && bun run dev`: API en el puerto 3000.
4. `cd front && npm run dev`: panel en http://localhost:5173 (Better Auth solo acepta ese origen; está en `back/src/lib/auth.ts`).
