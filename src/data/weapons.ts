import type { HeroId } from './heroes.ts';

export type WeaponId = 'w_talisman' | 'w_blade' | 'w_kitsune_ring';
export type PassiveId = 'p_spirit' | 'p_haste' | 'p_magatama' | 'p_bell' | 'p_fan';

export type EvolutionId =
  | 'evo_talisman_rain'
  | 'evo_talisman_pierce'
  | 'evo_blade_ring'
  | 'evo_blade_gale'
  | 'evo_kitsune_nine'
  | 'evo_kitsune_thunder';

export type SynergyId =
  | 'syn_afterimage_volley'
  | 'syn_wind_thunder_pull'
  | 'syn_spirit_reflow'
  | 'syn_miko_divine_seal'
  | 'syn_ronin_iaido_recall'
  | 'syn_kitsune_foxfire_detonate';

export type WeaponLevels = Record<WeaponId, number>;
export type PassiveLevels = Record<PassiveId, number>;
export type WeaponEvolutions = Record<WeaponId, EvolutionId | null>;

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  maxLevel: number;
  baseDamage: number;
  damagePerLevel: number;
  baseCooldown: number;
  cooldownDecayPerLevel: number;
  baseCount: number;
  speedOrRadius: number;
  evoChoices: [EvolutionId, EvolutionId];
}

export interface EvolutionDefinition {
  id: EvolutionId;
  weaponId: WeaponId;
  branch: 'A' | 'B';
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
}

export interface SynergyDefinition {
  id: SynergyId;
  heroId?: HeroId;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  reqLabelsZh: [string, string];
  reqLabelsEn: [string, string];
}

export interface PassiveDefinition {
  id: PassiveId;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  maxLevel: number;
}

export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  w_talisman: {
    id: 'w_talisman',
    name: '追踪符咒',
    nameEn: 'Homing Talisman',
    description: '发射自动追踪妖魔的灵符，升级增加伤害与连发数',
    descriptionEn: 'Fires homing spirit talismans; upgrades add count & damage.',
    maxLevel: 5,
    baseDamage: 18,
    damagePerLevel: 7,
    baseCooldown: 0.72,
    cooldownDecayPerLevel: 0.06,
    baseCount: 1,
    speedOrRadius: 430,
    evoChoices: ['evo_talisman_rain', 'evo_talisman_pierce'],
  },
  w_blade: {
    id: 'w_blade',
    name: '回旋刀光',
    nameEn: 'Boomerang Blade',
    description: '朝最近妖魔掷出穿透刀光并飞回身边',
    descriptionEn: 'Throws piercing crescent blades that return to Feiyin.',
    maxLevel: 5,
    baseDamage: 24,
    damagePerLevel: 9,
    baseCooldown: 1.55,
    cooldownDecayPerLevel: 0.12,
    baseCount: 1,
    speedOrRadius: 360,
    evoChoices: ['evo_blade_ring', 'evo_blade_gale'],
  },
  w_kitsune_ring: {
    id: 'w_kitsune_ring',
    name: '狐火环',
    nameEn: 'Foxfire Ring',
    description: '召唤绕身旋转的狐火玉，持续灼烧近身妖魔',
    descriptionEn: 'Orbiting foxfire orbs burn nearby yokai.',
    maxLevel: 5,
    baseDamage: 15,
    damagePerLevel: 6,
    baseCooldown: 0.45,
    cooldownDecayPerLevel: 0.04,
    baseCount: 2,
    speedOrRadius: 88,
    evoChoices: ['evo_kitsune_nine', 'evo_kitsune_thunder'],
  },
};

export const EVOLUTIONS: Record<EvolutionId, EvolutionDefinition> = {
  evo_talisman_rain: {
    id: 'evo_talisman_rain',
    weaponId: 'w_talisman',
    branch: 'A',
    name: '千符雨',
    nameEn: 'Thousand Talisman Rain',
    description: '【进化A】追踪符数量 ×3 并附带范围爆裂伤害',
    descriptionEn: '[Evo A] Fires 3x talismans that burst for AoE damage.',
  },
  evo_talisman_pierce: {
    id: 'evo_talisman_pierce',
    weaponId: 'w_talisman',
    branch: 'B',
    name: '破魔符',
    nameEn: 'Demonbreaker Seal',
    description: '【进化B】单体高伤且穿透 4 名敌人，对精英与 Boss 伤害 +50%',
    descriptionEn: '[Evo B] Heavy piercing seal (4 pierce), +50% vs Elites & Boss.',
  },
  evo_blade_ring: {
    id: 'evo_blade_ring',
    weaponId: 'w_blade',
    branch: 'A',
    name: '风刃环',
    nameEn: 'Gale Blade Ring',
    description: '【进化A】化作 4 道常驻环绕风刃，高速切碎近身妖魔',
    descriptionEn: '[Evo A] 4 permanent orbiting wind blades shred nearby foes.',
  },
  evo_blade_gale: {
    id: 'evo_blade_gale',
    weaponId: 'w_blade',
    branch: 'B',
    name: '疾风斩',
    nameEn: 'Tempest Dash Slash',
    description: '【进化B】刀光强化，并在冲刺路径上留下斩击剑气',
    descriptionEn: '[Evo B] Empowered blades + leaves slashing waves along dash paths.',
  },
  evo_kitsune_nine: {
    id: 'evo_kitsune_nine',
    weaponId: 'w_kitsune_ring',
    branch: 'A',
    name: '九尾狐火',
    nameEn: 'Nine-Tail Foxfire',
    description: '【进化A】狐火数量 +4（共 9 团），火球更大且灼烧更痛',
    descriptionEn: '[Evo A] +4 massive foxfire orbs (9 total) with amplified burn.',
  },
  evo_kitsune_thunder: {
    id: 'evo_kitsune_thunder',
    weaponId: 'w_kitsune_ring',
    branch: 'B',
    name: '雷狐',
    nameEn: 'Thunder Kitsune',
    description: '【进化B】狐火命中妖魔时迸发最多 3 跳连锁闪电',
    descriptionEn: '[Evo B] Foxfire hits trigger chain lightning across 3 enemies.',
  },
};

export const SYNERGIES: Record<SynergyId, SynergyDefinition> = {
  syn_afterimage_volley: {
    id: 'syn_afterimage_volley',
    name: '残影追击',
    nameEn: 'Afterimage Volley',
    description: '聚灵符 + 急行脚绊：完美闪避后留下残影，自动释放一次当前主武器',
    descriptionEn: 'Spirit Charm + Swift Tabi: Perfect Dodge spawns a firing clone.',
    reqLabelsZh: ['聚灵符', '急行脚绊'],
    reqLabelsEn: ['Spirit Charm', 'Swift Tabi'],
  },
  syn_wind_thunder_pull: {
    id: 'syn_wind_thunder_pull',
    name: '风雷聚妖',
    nameEn: 'Wind-Thunder Vortex',
    description: '回旋刀光 + 狐火环：每 6 秒将周围小怪聚拢至身边',
    descriptionEn: 'Boomerang Blade + Foxfire Ring: Pulls nearby yokai every 6s.',
    reqLabelsZh: ['回旋刀光', '狐火环'],
    reqLabelsEn: ['Boomerang Blade', 'Foxfire Ring'],
  },
  syn_spirit_reflow: {
    id: 'syn_spirit_reflow',
    name: '灵力回流',
    nameEn: 'Spirit Reflow',
    description: '招财勾玉 + 巫女银铃：拾取连击达 5 级时回血 1 点并减冲刺冷却 0.5s',
    descriptionEn: 'Fortune Magatama + Shrine Bell: Combo Lv.5 heals 1 HP & -0.5s dash CD.',
    reqLabelsZh: ['招财勾玉', '巫女银铃'],
    reqLabelsEn: ['Fortune Magatama', 'Shrine Bell'],
  },
  syn_miko_divine_seal: {
    id: 'syn_miko_divine_seal',
    heroId: 'hero_miko',
    name: '神乐净世印',
    nameEn: 'Kagura Purge Seal',
    description: '绯音专属（追踪符咒 Lv.3 + 巫女银铃）：完美闪避或每 6 次发符释放 135px 净世印，清除 155px 敌弹并爆破妖魔',
    descriptionEn: 'Feiyin (Talisman Lv.3 + Bell): Perfect Dodge or every 6th volley unleashes a 135px purge seal clearing bullets in 155px.',
    reqLabelsZh: ['追踪符咒Lv.3', '巫女银铃'],
    reqLabelsEn: ['Talisman Lv.3', 'Shrine Bell'],
  },
  syn_ronin_iaido_recall: {
    id: 'syn_ronin_iaido_recall',
    heroId: 'hero_ronin',
    name: '残心·万刃归鞘',
    nameEn: 'Zanshin Blade Recall',
    description: '夜刃专属（回旋刀光 Lv.3 + 急行脚绊）：完美闪避或冲刺落地召回全部刀光折返必暴，并 -0.45s 刀光冷却',
    descriptionEn: 'Yoruha (Blade Lv.3 + Tabi): Perfect Dodge or dash landing recalls all blades with guaranteed CRIT & -0.45s blade CD.',
    reqLabelsZh: ['回旋刀光Lv.3', '急行脚绊'],
    reqLabelsEn: ['Blade Lv.3', 'Swift Tabi'],
  },
  syn_kitsune_foxfire_detonate: {
    id: 'syn_kitsune_foxfire_detonate',
    heroId: 'hero_kitsune',
    name: '妖火·焚天爆',
    nameEn: 'Foxfire Detonation',
    description: '青狐专属（狐火环 Lv.3 + 聚灵符）：狐火命中灼烧敌人触发 95px 青金爆破（0.9s 冷却）并扩散 2.5s 灼烧',
    descriptionEn: 'Aoko (Foxfire Lv.3 + Spirit Charm): Hitting a burning foe triggers a 95px cyan-gold blast (0.9s CD) & spreads 2.5s burn.',
    reqLabelsZh: ['狐火环Lv.3', '聚灵符'],
    reqLabelsEn: ['Foxfire Lv.3', 'Spirit Charm'],
  },
};

export const PASSIVE_SPIRIT_DMG_PCT = 18;
export const PASSIVE_HASTE_SPD_PCT = 12;
export const PASSIVE_MAGATAMA_RADIUS_PCT = 35;
export const PASSIVE_BELL_CD_PCT = 10;

export const PASSIVES: Record<PassiveId, PassiveDefinition> = {
  p_spirit: {
    id: 'p_spirit',
    name: '聚灵符',
    nameEn: 'Spirit Charm',
    description: `全武器伤害 +${PASSIVE_SPIRIT_DMG_PCT}%（可与急行脚绊触发「残影追击」）`,
    descriptionEn: `+${PASSIVE_SPIRIT_DMG_PCT}% all weapon damage (synergizes w/ Swift Tabi).`,
    maxLevel: 5,
  },
  p_haste: {
    id: 'p_haste',
    name: '急行脚绊',
    nameEn: 'Swift Tabi',
    description: `移动速度 +${PASSIVE_HASTE_SPD_PCT}%（可与聚灵符触发「残影追击」）`,
    descriptionEn: `+${PASSIVE_HASTE_SPD_PCT}% move speed (synergizes w/ Spirit Charm).`,
    maxLevel: 5,
  },
  p_magatama: {
    id: 'p_magatama',
    name: '招财勾玉',
    nameEn: 'Fortune Magatama',
    description: `经验磁吸范围 +${PASSIVE_MAGATAMA_RADIUS_PCT}%（可与巫女银铃触发「灵力回流」）`,
    descriptionEn: `+${PASSIVE_MAGATAMA_RADIUS_PCT}% pickup radius (synergizes w/ Shrine Bell).`,
    maxLevel: 5,
  },
  p_bell: {
    id: 'p_bell',
    name: '巫女银铃',
    nameEn: 'Shrine Bell',
    description: `全武器攻击冷却缩短 ${PASSIVE_BELL_CD_PCT}%（可与招财勾玉触发「灵力回流」）`,
    descriptionEn: `-${PASSIVE_BELL_CD_PCT}% weapon cooldown (synergizes w/ Magatama).`,
    maxLevel: 5,
  },
  p_fan: {
    id: 'p_fan',
    name: '天狗折扇',
    nameEn: 'Tengu Fan',
    description: '全武器发射数量 +1（环绕与投射均生效）',
    descriptionEn: '+1 projectile / orb count.',
    maxLevel: 2,
  },
};

export const WEAPON_IDS: WeaponId[] = ['w_talisman', 'w_blade', 'w_kitsune_ring'];
export const PASSIVE_IDS: PassiveId[] = ['p_spirit', 'p_haste', 'p_magatama', 'p_bell', 'p_fan'];
export const SYNERGY_IDS: SynergyId[] = [
  'syn_afterimage_volley',
  'syn_wind_thunder_pull',
  'syn_spirit_reflow',
  'syn_miko_divine_seal',
  'syn_ronin_iaido_recall',
  'syn_kitsune_foxfire_detonate',
];

export function evaluateActiveSynergies(
  weapons: WeaponLevels,
  passives: PassiveLevels,
  heroId: HeroId = 'hero_miko',
): SynergyId[] {
  const out: SynergyId[] = [];
  if (passives.p_spirit >= 1 && passives.p_haste >= 1) {
    out.push('syn_afterimage_volley');
  }
  if (weapons.w_blade >= 1 && weapons.w_kitsune_ring >= 1) {
    out.push('syn_wind_thunder_pull');
  }
  if (passives.p_magatama >= 1 && passives.p_bell >= 1) {
    out.push('syn_spirit_reflow');
  }
  if (heroId === 'hero_miko' && weapons.w_talisman >= 3 && passives.p_bell >= 1) {
    out.push('syn_miko_divine_seal');
  }
  if (heroId === 'hero_ronin' && weapons.w_blade >= 3 && passives.p_haste >= 1) {
    out.push('syn_ronin_iaido_recall');
  }
  if (heroId === 'hero_kitsune' && weapons.w_kitsune_ring >= 3 && passives.p_spirit >= 1) {
    out.push('syn_kitsune_foxfire_detonate');
  }
  return out;
}

export function getEvolvableWeapons(
  weapons: WeaponLevels,
  evolutions: WeaponEvolutions,
  evolveCharms: number,
): WeaponId[] {
  return WEAPON_IDS.filter((wid) => canEvolveWeapon(wid, weapons, evolutions, evolveCharms));
}

export function canEvolveWeapon(
  wid: WeaponId,
  weapons: WeaponLevels,
  evolutions: WeaponEvolutions,
  evolveCharms: number,
): boolean {
  return weapons[wid] >= WEAPONS[wid].maxLevel && !evolutions[wid] && evolveCharms > 0;
}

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
  evolution: EvolutionId | null = null,
): ComputedWeaponStats {
  const def = WEAPONS[id];
  const lv = Math.max(1, Math.min(def.maxLevel, level));
  const dmgMult = 1 + passives.p_spirit * (PASSIVE_SPIRIT_DMG_PCT / 100);
  const cdMult = Math.max(0.45, 1 - passives.p_bell * (PASSIVE_BELL_CD_PCT / 100));
  const bonusCount = passives.p_fan;

  let extraCount = 0;
  let pierce = 1;
  if (id === 'w_talisman') {
    extraCount = lv >= 4 ? 2 : lv >= 2 ? 1 : 0;
    pierce = lv >= 5 ? 2 : 1;
  } else if (id === 'w_blade') {
    extraCount = lv >= 5 ? 2 : lv >= 3 ? 1 : 0;
    pierce = 99;
  } else if (id === 'w_kitsune_ring') {
    extraCount = lv - 1;
    pierce = 99;
  }

  let damage = Math.round((def.baseDamage + (lv - 1) * def.damagePerLevel) * dmgMult);
  let cooldown = Math.max(0.22, (def.baseCooldown - (lv - 1) * def.cooldownDecayPerLevel) * cdMult);
  let count = def.baseCount + extraCount + bonusCount;
  let speedOrRadius = def.speedOrRadius + (lv - 1) * 10;

  if (evolution === 'evo_talisman_rain') {
    count = count * 3;
    damage = Math.round(damage * 0.88);
    cooldown = Math.max(0.2, cooldown * 0.85);
  } else if (evolution === 'evo_talisman_pierce') {
    count = Math.max(1, Math.ceil(count * 0.6));
    damage = Math.round(damage * 2.55);
    pierce = 4;
    speedOrRadius = speedOrRadius * 1.25;
  } else if (evolution === 'evo_blade_ring') {
    count = 4 + bonusCount;
    damage = Math.round(damage * 0.95);
    speedOrRadius = 116;
  } else if (evolution === 'evo_blade_gale') {
    damage = Math.round(damage * 1.35);
    cooldown = Math.max(0.32, cooldown * 0.82);
  } else if (evolution === 'evo_kitsune_nine') {
    count = 9 + bonusCount;
    damage = Math.round(damage * 1.45);
    speedOrRadius = speedOrRadius + 18;
  } else if (evolution === 'evo_kitsune_thunder') {
    damage = Math.round(damage * 1.25);
  }

  return { damage, cooldown, count, pierce, speedOrRadius };
}
