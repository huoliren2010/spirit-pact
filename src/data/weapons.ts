export type ElementType = 'fire' | 'thunder' | 'water' | 'wind';
export type WeaponId = 'w_talisman' | 'w_blade' | 'w_kitsune_ring';
export type PassiveId = 'p_spirit' | 'p_haste' | 'p_magatama' | 'p_bell' | 'p_fan';

export interface WeaponLevelSpec {
  damage: number;
  cooldown: number;
  count: number;
  pierce: number;
  speedOrRadius: number;
  description: string;
}

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  element: ElementType;
  elementLabel: string;
  color: number;
  maxLevel: number;
  levels: [
    WeaponLevelSpec,
    WeaponLevelSpec,
    WeaponLevelSpec,
    WeaponLevelSpec,
    WeaponLevelSpec,
  ];
}

export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  w_talisman: {
    id: 'w_talisman',
    name: '追踪符咒',
    element: 'fire',
    elementLabel: '火',
    color: 0xff3d6e,
    maxLevel: 5,
    levels: [
      { damage: 18, cooldown: 0.72, count: 1, pierce: 1, speedOrRadius: 400, description: '发射 1 枚追踪火符' },
      { damage: 23, cooldown: 0.65, count: 1, pierce: 2, speedOrRadius: 430, description: '伤害提升，穿透 +1' },
      { damage: 27, cooldown: 0.6, count: 2, pierce: 2, speedOrRadius: 450, description: '符咒数量 +1' },
      { damage: 34, cooldown: 0.52, count: 2, pierce: 3, speedOrRadius: 480, description: '冷却缩短，穿透 +1' },
      { damage: 42, cooldown: 0.45, count: 3, pierce: 3, speedOrRadius: 520, description: '满级：3 枚高伤追踪火符' },
    ],
  },
  w_blade: {
    id: 'w_blade',
    name: '回旋刀光',
    element: 'wind',
    elementLabel: '风',
    color: 0x3df5ff,
    maxLevel: 5,
    levels: [
      { damage: 22, cooldown: 1.35, count: 1, pierce: 99, speedOrRadius: 360, description: '斩出 1 道回旋风刃' },
      { damage: 27, cooldown: 1.25, count: 2, pierce: 99, speedOrRadius: 380, description: '回旋风刃 +1' },
      { damage: 34, cooldown: 1.15, count: 2, pierce: 99, speedOrRadius: 410, description: '射程与伤害提升' },
      { damage: 40, cooldown: 1.0, count: 3, pierce: 99, speedOrRadius: 430, description: '风刃数量 +1，冷却缩短' },
      { damage: 50, cooldown: 0.88, count: 4, pierce: 99, speedOrRadius: 460, description: '满级：4 道狂风回旋斩' },
    ],
  },
  w_kitsune_ring: {
    id: 'w_kitsune_ring',
    name: '狐火环',
    element: 'thunder',
    elementLabel: '雷',
    color: 0xffd36b,
    maxLevel: 5,
    levels: [
      { damage: 15, cooldown: 0.35, count: 2, pierce: 99, speedOrRadius: 72, description: '召唤 2 颗环绕雷狐火' },
      { damage: 19, cooldown: 0.33, count: 3, pierce: 99, speedOrRadius: 78, description: '狐火数量 +1' },
      { damage: 24, cooldown: 0.3, count: 4, pierce: 99, speedOrRadius: 84, description: '环绕半径与伤害提升' },
      { damage: 30, cooldown: 0.28, count: 5, pierce: 99, speedOrRadius: 90, description: '狐火数量 +1，转速提升' },
      { damage: 38, cooldown: 0.24, count: 6, pierce: 99, speedOrRadius: 96, description: '满级：6 颗疾速雷火环' },
    ],
  },
};

export interface PassiveDefinition {
  id: PassiveId;
  name: string;
  maxLevel: number;
  color: number;
  description: string;
}

export const PASSIVES: Record<PassiveId, PassiveDefinition> = {
  p_spirit: {
    id: 'p_spirit',
    name: '灵力符印',
    maxLevel: 5,
    color: 0xff3d6e,
    description: '全武器伤害 +18%',
  },
  p_haste: {
    id: 'p_haste',
    name: '迅足御守',
    maxLevel: 5,
    color: 0x3df5ff,
    description: '移动速度 +12%',
  },
  p_magatama: {
    id: 'p_magatama',
    name: '勾玉',
    maxLevel: 5,
    color: 0x4ade80,
    description: '经验拾取磁吸范围 +35%',
  },
  p_bell: {
    id: 'p_bell',
    name: '神乐铃',
    maxLevel: 5,
    color: 0xffd36b,
    description: '武器冷却时间 -10%',
  },
  p_fan: {
    id: 'p_fan',
    name: '阴阳折扇',
    maxLevel: 3,
    color: 0xc084fc,
    description: '所有武器弹体 / 狐火数量 +1',
  },
};

export type PassiveLevels = Record<PassiveId, number>;
export type WeaponLevels = Record<WeaponId, number>;

export interface ComputedWeaponStats {
  damage: number;
  cooldown: number;
  count: number;
  pierce: number;
  speedOrRadius: number;
}

export function computeWeaponStats(
  id: WeaponId,
  level: number,
  passives: PassiveLevels,
): ComputedWeaponStats {
  const def = WEAPONS[id];
  const clampedIdx = Math.max(0, Math.min(def.maxLevel - 1, level - 1));
  const base = def.levels[clampedIdx]!;

  const dmgMult = 1 + (passives.p_spirit ?? 0) * 0.18;
  const cdMult = Math.max(0.45, Math.pow(0.9, passives.p_bell ?? 0));
  const bonusCount = passives.p_fan ?? 0;

  return {
    damage: Math.round(base.damage * dmgMult),
    cooldown: base.cooldown * cdMult,
    count: base.count + bonusCount,
    pierce: base.pierce,
    speedOrRadius: base.speedOrRadius,
  };
}
