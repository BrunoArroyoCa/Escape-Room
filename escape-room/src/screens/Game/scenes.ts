import { createLabRoom, LAB_ROOM_HOW_TO } from '../../three/labRoom';
import { createServerRoom, SERVER_ROOM_HOW_TO } from '../../three/serverRoom';
import { createSpaceStation, SPACE_STATION_HOW_TO } from '../../three/spaceStation';

/** Salas que ya tienen su escena 3D (por nombre en map_table) y cómo se maneja cada objeto */
export const SCENES = {
  'El servidor caído': { create: createServerRoom, howTo: SERVER_ROOM_HOW_TO },
  'La estación perdida': { create: createSpaceStation, howTo: SPACE_STATION_HOW_TO },
  'El laboratorio sellado': { create: createLabRoom, howTo: LAB_ROOM_HOW_TO },
} as const;

export function hasRoom3D(name: string): name is keyof typeof SCENES {
  return name in SCENES;
}
