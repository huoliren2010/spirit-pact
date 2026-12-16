import type { WeaponId } from './weapons.ts';

export type HeroId = 'hero_miko' | 'hero_ronin' | 'hero_kitsune';

export interface HeroPalette {
  primary: number;
  secondary: number;
  hair: number;
  skin: number;
  accent: number;
  gold: number;
  outline: number;
}

export interface HeroDefinition {
  id: HeroId;
  name: string;
  nameEn: string;
  title: string;
  titleEn: string;
  spritePrefix: string;
  startingWeapon: WeaponId;
  maxHp: number;
  moveSpeed: number; // px/s
  dashSpeed: number; // px/s
  dashDuration: number; // s
  dashCooldown: number; // s
  invulnDuration: number; // s
  accel: number; // px/s^2
  decel: number; // px/s^2
  critBonus: number;
  pickupRangeBonus: number;
  aoeBonus: number;
  perfectDodgeUltBonus: number;
  dashSlash: boolean;
  burnChance: number;
  traitNameZh: string;
  traitNameEn: string;
  traitDescZh: string;
  traitDescEn: string;
  ultNameZh: string;
  ultNameEn: string;
  ultDescZh: string;
  ultDescEn: string;
  ultToastZh: string;
  ultToastEn: string;
  palette: HeroPalette;
}

export const HERO_MIKO: HeroDefinition = {
  id: 'hero_miko',
  name: '绯音',
  nameEn: 'Feiyin',
  title: '霓夜阴阳巫女',
  titleEn: 'Neon Shrine Maiden',
  spritePrefix: 'hero_miko',
  startingWeapon: 'w_talisman',
  maxHp: 100,
  moveSpeed: 245,
  dashSpeed: 760,
  dashDuration: 0.16,
  dashCooldown: 1.1,
  invulnDuration: 0.25,
  accel: 1950,
  decel: 2200,
  critBonus: 0,
  pickupRangeBonus: 0,
  aoeBonus: 0,
  perfectDodgeUltBonus: 0.3,
  dashSlash: false,
  burnChance: 0,
  traitNameZh: '灵契共鸣',
  traitNameEn: 'Spirit Resonance',
  traitDescZh: '完美闪避额外 +30% 奥义充能（单次 52%）',
  traitDescEn: 'Perfect Dodge grants +30% extra Ult charge (52% total)',
  ultNameZh: '百鬼祓除',
  ultNameEn: 'Spirit Purge',
  ultDescZh: '清屏弹幕并展开旋转阴阳法阵与八道神光柱，清扫周围妖魔',
  ultDescEn: 'Clears enemy projectiles & unleashes a rotating Yin-Yang seal with 8 light pillars',
  ultToastZh: '奥义 · 百鬼祓除！',
  ultToastEn: 'Ultimate · Spirit Purge!',
  palette: {
    primary: 0xff3d6e,
    secondary: 0xf7f8fc,
    hair: 0x1a152e,
    skin: 0xffe2d6,
    accent: 0x3df5ff,
    gold: 0xffd36b,
    outline: 0x0b0f1f,
  },
};

export const HERO_RONIN: HeroDefinition = {
  id: 'hero_ronin',
  name: '夜刃',
  nameEn: 'Yoruha',
  title: '墨影浪人',
  titleEn: 'Inkshadow Ronin',
  spritePrefix: 'hero_ronin',
  startingWeapon: 'w_blade',
  maxHp: 90,
  moveSpeed: 270,
  dashSpeed: 840,
  dashDuration: 0.15,
  dashCooldown: 0.75,
  invulnDuration: 0.25,
  accel: 2150,
  decel: 2400,
  critBonus: 0.15,
  pickupRangeBonus: 0,
  aoeBonus: 0,
  perfectDodgeUltBonus: 0,
  dashSlash: true,
  burnChance: 0,
  traitNameZh: '疾影拔刀',
  traitNameEn: 'Shadow Draw',
  traitDescZh: '基础暴击 +15%，每次冲刺向前挥出穿透墨影剑气',
  traitDescEn: '+15% base Crit; every Dash fires a piercing Inkshadow Crescent Slash',
  ultNameZh: '居合·千影瞬斩',
  ultNameEn: 'Iaido: Thousand Cuts',
  ultDescZh: '0.65s 无敌并挥出 12 道交叉必暴居合光斩撕裂战场',
  ultDescEn: '0.65s invuln & 12 crisscrossing guaranteed-CRIT iaido beams across the screen',
  ultToastZh: '奥义 · 居合千影瞬斩！',
  ultToastEn: 'Ultimate · Iaido: Thousand Cuts!',
  palette: {
    primary: 0x2f5fff,
    secondary: 0xd9e4f5,
    hair: 0x111827,
    skin: 0xf8d9cc,
    accent: 0x5efce8,
    gold: 0xcbd5e1,
    outline: 0x0b0f1f,
  },
};

export const HERO_KITSUNE: HeroDefinition = {
  id: 'hero_kitsune',
  name: '青狐',
  nameEn: 'Aoko',
  title: '狐火咒师',
  titleEn: 'Foxfire Conjurer',
  spritePrefix: 'hero_kitsune',
  startingWeapon: 'w_kitsune_ring',
  maxHp: 95,
  moveSpeed: 250,
  dashSpeed: 760,
  dashDuration: 0.16,
  dashCooldown: 1.05,
  invulnDuration: 0.25,
  accel: 1950,
  decel: 2200,
  critBonus: 0,
  pickupRangeBonus: 0.25,
  aoeBonus: 0.2,
  perfectDodgeUltBonus: 0,
  dashSlash: false,
  burnChance: 0.35,
  traitNameZh: '青焰妖瞳',
  traitNameEn: 'Azure Foxfire',
  traitDescZh: '拾取范围 +25%、范围伤害半径 +20%，命中 35% 概率附加 3s 青焰灼烧',
  traitDescEn: '+25% Pickup Range, +20% AoE radius, 35% chance on hit to apply 3s cyan Burn DoT',
  ultNameZh: '九尾天火阵',
  ultNameEn: 'Nine-Tails Foxfire',
  ultDescZh: '降下 14 枚青焰流星并点燃 3 座持续 3.5s 的友好青金灼烧法阵',
  ultDescEn: 'Calls 14 Foxfire meteors & ignites 3 friendly cyan-gold burn zones for 3.5s',
  ultToastZh: '奥义 · 九尾天火阵！',
  ultToastEn: 'Ultimate · Nine-Tails Foxfire!',
  palette: {
    primary: 0x9b5cff,
    secondary: 0xf5f3ff,
    hair: 0x2e1f4d,
    skin: 0xffe4dc,
    accent: 0x3df5ff,
    gold: 0xffd36b,
    outline: 0x0b0f1f,
  },
};

export const HEROES: Record<HeroId, HeroDefinition> = {
  hero_miko: HERO_MIKO,
  hero_ronin: HERO_RONIN,
  hero_kitsune: HERO_KITSUNE,
};
