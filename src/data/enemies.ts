export type EnemyKind = 'e_lantern' | 'e_umbrella' | 'e_kappa' | 'e_wisp';

export const ENEMY_KIND_TO_INDEX: Record<EnemyKind, number> = {
  e_lantern: 0,
  e_umbrella: 1,
  e_kappa: 2,
  e_wisp: 3,
};

export const INDEX_TO_ENEMY_KIND: EnemyKind[] = [
  'e_lantern',
  'e_umbrella',
  'e_kappa',
  'e_wisp',
];

export interface EnemyDefinition {
  kind: EnemyKind;
  index: number;
  name: string;
  behavior: 'chase' | 'hop_dash' | 'spitter' | 'orbit_swarm';
  maxHp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  xpValue: number;
  primaryColor: number;
  accentColor: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDefinition> = {
  e_lantern: {
    kind: 'e_lantern',
    index: 0,
    name: '提灯小鬼',
    behavior: 'chase',
    maxHp: 20,
    speed: 78,
    radius: 13,
    contactDamage: 12,
    xpValue: 3,
    primaryColor: 0xff3d6e,
    accentColor: 0xffd36b,
  },
  e_umbrella: {
    kind: 'e_umbrella',
    index: 1,
    name: '唐伞妖',
    behavior: 'hop_dash',
    maxHp: 32,
    speed: 115,
    radius: 15,
    contactDamage: 16,
    xpValue: 5,
    primaryColor: 0xa855f7,
    accentColor: 0xff3d6e,
  },
  e_kappa: {
    kind: 'e_kappa',
    index: 2,
    name: '河童',
    behavior: 'spitter',
    maxHp: 28,
    speed: 68,
    radius: 14,
    contactDamage: 12,
    xpValue: 5,
    primaryColor: 0x2dd4bf,
    accentColor: 0x3df5ff,
  },
  e_wisp: {
    kind: 'e_wisp',
    index: 3,
    name: '鬼火',
    behavior: 'orbit_swarm',
    maxHp: 14,
    speed: 96,
    radius: 11,
    contactDamage: 10,
    xpValue: 2,
    primaryColor: 0x3df5ff,
    accentColor: 0x818cf8,
  },
};

export const ENEMY_LIST: EnemyDefinition[] = [
  ENEMIES.e_lantern,
  ENEMIES.e_umbrella,
  ENEMIES.e_kappa,
  ENEMIES.e_wisp,
];
