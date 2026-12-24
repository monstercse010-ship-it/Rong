import type { RoomTheme } from '@rong/shared';

export interface RoomThemeMeta {
  id: RoomTheme;
  name: string;
  subtitle: string;
  swatchColors: readonly [string, string, string];
}

export const ROOM_THEME_OPTIONS: readonly RoomThemeMeta[] = [
  {
    id: 'default',
    name: 'Default',
    subtitle: 'Classic Royal Neon',
    swatchColors: ['#14103a', '#38bdf8', '#f5b942'],
  },
  {
    id: 'cosmic',
    name: 'Cosmic Galaxy',
    subtitle: 'Nebula & Starlight',
    swatchColors: ['#1e114a', '#a855f7', '#fbbf24'],
  },
  {
    id: 'noir',
    name: 'Shadow Noir',
    subtitle: 'Monochrome Spotlight',
    swatchColors: ['#14171c', '#cbd5e1', '#f5b942'],
  },
  {
    id: 'cyber',
    name: 'Cyber Mandala',
    subtitle: 'Cyan & Magenta Plasma',
    swatchColors: ['#171347', '#38bdf8', '#e879f9'],
  },
  {
    id: 'toxic',
    name: 'Toxic Green',
    subtitle: 'Emerald Biohazard Mist',
    swatchColors: ['#091d14', '#22c55e', '#86efac'],
  },
] as const;

export function getRoomThemeMeta(theme?: RoomTheme): RoomThemeMeta {
  return (
    ROOM_THEME_OPTIONS.find((item) => item.id === theme) ??
    ROOM_THEME_OPTIONS[0]
  );
}
