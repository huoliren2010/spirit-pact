export type EnemyKind =
  | 'e_lantern'
  | 'e_umbrella'
  | 'e_kappa'
  | 'e_wisp'
  | 'e_skeleton'
  | 'e_noh_mask'
  | 'e_tengu'
  | 'e_faceless';

export const ENEMY_KIND_TO_INDEX: Record<EnemyKind, number> = {
  e_lantern: 0,
  e_umbrella: 1,
  e_kappa: 2,
  e_wisp: 3,
  e_skeleton: 4,
  e_noh_mask: 5,
  e_tengu: 6,
  e_faceless: 7,
};

export const INDEX_TO_ENEMY_KIND: EnemyKind[] = [
  'e_lantern',
  'e_umbrella',
  'e_kappa',
  'e_wisp',
  'e_skeleton',
  'e_noh_mask',
  'e_tengu',
  'e_faceless',
];

export type EnemyBehavior =
  | 'chase'
  | 'hop_dash'
  | 'spitter'
  | 'orbit_swarm'
  | 'heavy_chase'
  | 'stealth_blink'
  | 'swoop_dive'
  | 'split_chase';

export interface EnemyDefinition {
  kind: EnemyKind;
  index: number;
  name: string;
  nameEn: string;
  behavior: EnemyBehavior;
  maxHp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  xpValue: number;
  knockbackScale: number;
  baseSpriteIndex: 0 | 1 | 2 | 3;
  sizeScale: number;
  tint: number;
  primaryColor: number;
  accentColor: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDefinition> = {
  e_lantern: {
    kind: 'e_lantern',
    index: 0,
    name: '提灯小鬼',
    nameEn: 'Lantern Imp',
    behavior: 'chase',
    maxHp: 20,
    speed: 78,
    radius: 13,
    contactDamage: 12,
    xpValue: 3,
    knockbackScale: 1.0,
    baseSpriteIndex: 0,
    sizeScale: 1.0,
    tint: 0xffffff,
    primaryColor: 0xff3d6e,
    accentColor: 0xffd36b,
  },
  e_umbrella: {
    kind: 'e_umbrella',
    index: 1,
    name: '唐伞妖',
    nameEn: 'Umbrella Yokai',
    behavior: 'hop_dash',
    maxHp: 32,
    speed: 115,
    radius: 15,
    contactDamage: 16,
    xpValue: 5,
    knockbackScale: 0.85,
    baseSpriteIndex: 1,
    sizeScale: 1.0,
    tint: 0xffffff,
    primaryColor: 0xa855f7,
    accentColor: 0xff3d6e,
  },
  e_kappa: {
    kind: 'e_kappa',
    index: 2,
    name: '河童',
    nameEn: 'Kappa',
    behavior: 'spitter',
    maxHp: 28,
    speed: 68,
    radius: 14,
    contactDamage: 12,
    xpValue: 5,
    knockbackScale: 0.85,
    baseSpriteIndex: 2,
    sizeScale: 1.0,
    tint: 0xffffff,
    primaryColor: 0x2dd4bf,
    accentColor: 0x3df5ff,
  },
  e_wisp: {
    kind: 'e_wisp',
    index: 3,
    name: '鬼火',
    nameEn: 'Fox Wisp',
    behavior: 'orbit_swarm',
    maxHp: 14,
    speed: 96,
    radius: 11,
    contactDamage: 10,
    xpValue: 2,
    knockbackScale: 1.35,
    baseSpriteIndex: 3,
    sizeScale: 1.0,
    tint: 0xffffff,
    primaryColor: 0x3df5ff,
    accentColor: 0x818cf8,
  },
  e_skeleton: {
    kind: 'e_skeleton',
    index: 4,
    name: '白骨武士',
    nameEn: 'Bone Samurai',
    behavior: 'heavy_chase',
    maxHp: 74,
    speed: 50,
    radius: 17,
    contactDamage: 20,
    xpValue: 9,
    knockbackScale: 0.22,
    baseSpriteIndex: 0,
    sizeScale: 1.3,
    tint: 0xffffff,
    primaryColor: 0xf1f5f9,
    accentColor: 0x94a3b8,
  },
  e_noh_mask: {
    kind: 'e_noh_mask',
    index: 5,
    name: '素面妖',
    nameEn: 'Noh Phantom',
    behavior: 'stealth_blink',
    maxHp: 36,
    speed: 84,
    radius: 14,
    contactDamage: 16,
    xpValue: 7,
    knockbackScale: 0.9,
    baseSpriteIndex: 1,
    sizeScale: 1.05,
    tint: 0xffffff,
    primaryColor: 0xd8b4fe,
    accentColor: 0x3df5ff,
  },
  e_tengu: {
    kind: 'e_tengu',
    index: 6,
    name: '赤焰天狗',
    nameEn: 'Flame Tengu',
    behavior: 'swoop_dive',
    maxHp: 34,
    speed: 104,
    radius: 14,
    contactDamage: 18,
    xpValue: 7,
    knockbackScale: 1.0,
    baseSpriteIndex: 3,
    sizeScale: 1.25,
    tint: 0xffffff,
    primaryColor: 0xfb7185,
    accentColor: 0xffd36b,
  },
  e_faceless: {
    kind: 'e_faceless',
    index: 7,
    name: '毒河童',
    nameEn: 'Venom Kappa',
    behavior: 'split_chase',
    maxHp: 44,
    speed: 74,
    radius: 15,
    contactDamage: 15,
    xpValue: 8,
    knockbackScale: 0.9,
    baseSpriteIndex: 2,
    sizeScale: 1.08,
    tint: 0xffffff,
    primaryColor: 0xa5b4fc,
    accentColor: 0xf472b6,
  },
};

export const ENEMY_LIST: EnemyDefinition[] = [
  ENEMIES.e_lantern,
  ENEMIES.e_umbrella,
  ENEMIES.e_kappa,
  ENEMIES.e_wisp,
  ENEMIES.e_skeleton,
  ENEMIES.e_noh_mask,
  ENEMIES.e_tengu,
  ENEMIES.e_faceless,
];

export function computeKnockbackImpulse(
  baseStrength: number,
  def: EnemyDefinition,
  isElite = false,
): number {
  return baseStrength * def.knockbackScale * (isElite ? 0.5 : 1);
}
