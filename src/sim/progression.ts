import type { HeroId } from '../data/heroes.ts';
import type { Language } from '../data/save.ts';
import {
  EVOLUTIONS,
  PASSIVES,
  PASSIVE_IDS,
  SYNERGIES,
  WEAPONS,
  WEAPON_IDS,
  getEvolvableWeapons,
  type EvolutionId,
  type PassiveId,
  type PassiveLevels,
  type SynergyId,
  type WeaponEvolutions,
  type WeaponId,
  type WeaponLevels,
} from '../data/weapons.ts';

export type FallbackUpgradeId = 'fallback_heal' | 'fallback_power' | 'fallback_stardust';

export interface UpgradeOption {
  kind: 'weapon' | 'passive' | 'evolution' | 'fallback';
  id: WeaponId | PassiveId | EvolutionId | FallbackUpgradeId;
  weaponId?: WeaponId;
  nextLevel: number;
  maxLevel: number;
  name: string;
  tag: string;
  description: string;
  goldBorder?: boolean;
  linkBadge?: string;
  lockoutHint?: string;
}

export function xpToNextLevel(level: number): number {
  const lv = Math.max(1, level);
  return Math.round(10 + (lv - 1) * 6 + Math.pow(lv - 1, 1.35) * 1.8);
}

function resolveLinkMetadata(
  kind: 'weapon' | 'passive',
  id: WeaponId | PassiveId,
  weapons: WeaponLevels,
  passives: PassiveLevels,
  lang: Language,
  heroId: HeroId,
): { goldBorder: boolean; linkBadge?: string } {
  const unlockPrefix = lang === 'en' ? 'Unlocks: ' : '选后解锁：';
  const needPrefix = lang === 'en' ? 'Needs: ' : '还差：';

  const checkPair = (
    synId: SynergyId,
    selfActive: boolean,
    partnerActive: boolean,
    partnerName: string,
  ): { goldBorder: boolean; linkBadge?: string } | null => {
    if (selfActive) return null; // already owns this piece
    const synName = lang === 'en' ? SYNERGIES[synId].nameEn : SYNERGIES[synId].name;
    if (partnerActive) {
      return { goldBorder: true, linkBadge: `${unlockPrefix}${synName}` };
    }
    return { goldBorder: false, linkBadge: `${needPrefix}${partnerName}` };
  };

  // Hero-exclusive awakening synergies (checked first so hero signature builds glow!)
  if (heroId === 'hero_miko') {
    if (kind === 'weapon' && id === 'w_talisman' && weapons.w_talisman < 3) {
      const res = checkPair(
        'syn_miko_divine_seal',
        false,
        weapons.w_talisman + 1 >= 3 && passives.p_bell >= 1,
        lang === 'en' ? PASSIVES.p_bell.nameEn : PASSIVES.p_bell.name,
      );
      if (res && (weapons.w_talisman + 1 >= 3 || passives.p_bell >= 1)) return res;
    }
    if (kind === 'passive' && id === 'p_bell') {
      const res = checkPair(
        'syn_miko_divine_seal',
        passives.p_bell > 0,
        weapons.w_talisman >= 3,
        lang === 'en' ? `${WEAPONS.w_talisman.nameEn} Lv.3` : `${WEAPONS.w_talisman.name} Lv.3`,
      );
      if (res && res.goldBorder) return res;
    }
  } else if (heroId === 'hero_ronin') {
    if (kind === 'weapon' && id === 'w_blade' && weapons.w_blade < 3) {
      const res = checkPair(
        'syn_ronin_iaido_recall',
        false,
        weapons.w_blade + 1 >= 3 && passives.p_haste >= 1,
        lang === 'en' ? PASSIVES.p_haste.nameEn : PASSIVES.p_haste.name,
      );
      if (res && (weapons.w_blade + 1 >= 3 || passives.p_haste >= 1)) return res;
    }
    if (kind === 'passive' && id === 'p_haste') {
      const res = checkPair(
        'syn_ronin_iaido_recall',
        passives.p_haste > 0,
        weapons.w_blade >= 3,
        lang === 'en' ? `${WEAPONS.w_blade.nameEn} Lv.3` : `${WEAPONS.w_blade.name} Lv.3`,
      );
      if (res && res.goldBorder) return res;
    }
  } else if (heroId === 'hero_kitsune') {
    if (kind === 'weapon' && id === 'w_kitsune_ring' && weapons.w_kitsune_ring < 3) {
      const res = checkPair(
        'syn_kitsune_foxfire_detonate',
        false,
        weapons.w_kitsune_ring + 1 >= 3 && passives.p_spirit >= 1,
        lang === 'en' ? PASSIVES.p_spirit.nameEn : PASSIVES.p_spirit.name,
      );
      if (res && (weapons.w_kitsune_ring + 1 >= 3 || passives.p_spirit >= 1)) return res;
    }
    if (kind === 'passive' && id === 'p_spirit') {
      const res = checkPair(
        'syn_kitsune_foxfire_detonate',
        passives.p_spirit > 0,
        weapons.w_kitsune_ring >= 3,
        lang === 'en'
          ? `${WEAPONS.w_kitsune_ring.nameEn} Lv.3`
          : `${WEAPONS.w_kitsune_ring.name} Lv.3`,
      );
      if (res && res.goldBorder) return res;
    }
  }

  if (kind === 'passive' && id === 'p_spirit') {
    const partner = lang === 'en' ? PASSIVES.p_haste.nameEn : PASSIVES.p_haste.name;
    const res = checkPair('syn_afterimage_volley', passives.p_spirit > 0, passives.p_haste > 0, partner);
    if (res) return res;
  }
  if (kind === 'passive' && id === 'p_haste') {
    const partner = lang === 'en' ? PASSIVES.p_spirit.nameEn : PASSIVES.p_spirit.name;
    const res = checkPair('syn_afterimage_volley', passives.p_haste > 0, passives.p_spirit > 0, partner);
    if (res) return res;
  }
  if (kind === 'weapon' && id === 'w_blade') {
    const partner = lang === 'en' ? WEAPONS.w_kitsune_ring.nameEn : WEAPONS.w_kitsune_ring.name;
    const res = checkPair('syn_wind_thunder_pull', weapons.w_blade > 0, weapons.w_kitsune_ring > 0, partner);
    if (res) return res;
  }
  if (kind === 'weapon' && id === 'w_kitsune_ring') {
    const partner = lang === 'en' ? WEAPONS.w_blade.nameEn : WEAPONS.w_blade.name;
    const res = checkPair('syn_wind_thunder_pull', weapons.w_kitsune_ring > 0, weapons.w_blade > 0, partner);
    if (res) return res;
  }
  if (kind === 'passive' && id === 'p_magatama') {
    const partner = lang === 'en' ? PASSIVES.p_bell.nameEn : PASSIVES.p_bell.name;
    const res = checkPair('syn_spirit_reflow', passives.p_magatama > 0, passives.p_bell > 0, partner);
    if (res) return res;
  }
  if (kind === 'passive' && id === 'p_bell') {
    const partner = lang === 'en' ? PASSIVES.p_magatama.nameEn : PASSIVES.p_magatama.name;
    const res = checkPair('syn_spirit_reflow', passives.p_bell > 0, passives.p_magatama > 0, partner);
    if (res) return res;
  }

  return { goldBorder: false };
}

export function buildEvolutionPairOptions(wid: WeaponId, lang: Language = 'zh'): UpgradeOption[] {
  const unlockPrefix = lang === 'en' ? 'Unlocks: ' : '选后解锁：';
  const wDef = WEAPONS[wid];
  const [evoA, evoB] = wDef.evoChoices;
  return wDef.evoChoices.map((evoId) => {
    const evo = EVOLUTIONS[evoId];
    const otherEvo = EVOLUTIONS[evoId === evoA ? evoB : evoA];
    const evoName = lang === 'en' ? evo.nameEn : evo.name;
    const otherName = lang === 'en' ? otherEvo.nameEn : otherEvo.name;
    return {
      kind: 'evolution',
      id: evoId,
      weaponId: wid,
      nextLevel: 6,
      maxLevel: 6,
      name: evoName,
      tag: lang === 'en' ? `EVO · ${evo.branch}` : `进化路线 ${evo.branch}`,
      description: lang === 'en' ? evo.descriptionEn : evo.description,
      goldBorder: true,
      linkBadge: `${unlockPrefix}${evoName}`,
      lockoutHint:
        lang === 'en'
          ? `Locks out: ${otherName}`
          : `选择后本局锁定，放弃「${otherName}」`,
    };
  });
}

export function pickThreeUpgrades(
  weapons: WeaponLevels,
  passives: PassiveLevels,
  rand: () => number,
  evolutions: WeaponEvolutions = { w_talisman: null, w_blade: null, w_kitsune_ring: null },
  evolveCharms = 0,
  lang: Language = 'zh',
  preferredEvoWeapon?: WeaponId,
  heroId: HeroId = 'hero_miko',
): UpgradeOption[] {
  const evolvable = getEvolvableWeapons(weapons, evolutions, evolveCharms);
  const activeEvoWid =
    preferredEvoWeapon && evolvable.includes(preferredEvoWeapon)
      ? preferredEvoWeapon
      : evolvable[0];
  const evoOptions: UpgradeOption[] = activeEvoWid ? buildEvolutionPairOptions(activeEvoWid, lang) : [];

  const pool: UpgradeOption[] = [];

  for (const wid of WEAPON_IDS) {
    const def = WEAPONS[wid];
    const cur = weapons[wid] ?? 0;
    if (cur < def.maxLevel) {
      const next = cur + 1;
      const meta = resolveLinkMetadata('weapon', wid, weapons, passives, lang, heroId);
      pool.push({
        kind: 'weapon',
        id: wid,
        nextLevel: next,
        maxLevel: def.maxLevel,
        name: lang === 'en' ? def.nameEn : def.name,
        tag: cur === 0 ? (lang === 'en' ? 'NEW' : '新武器') : `Lv.${cur} → Lv.${next}`,
        description: lang === 'en' ? def.descriptionEn : def.description,
        goldBorder: meta.goldBorder,
        linkBadge: meta.linkBadge,
      });
    }
  }

  for (const pid of PASSIVE_IDS) {
    const def = PASSIVES[pid];
    const cur = passives[pid] ?? 0;
    if (cur < def.maxLevel) {
      const next = cur + 1;
      const meta = resolveLinkMetadata('passive', pid, weapons, passives, lang, heroId);
      pool.push({
        kind: 'passive',
        id: pid,
        nextLevel: next,
        maxLevel: def.maxLevel,
        name: lang === 'en' ? def.nameEn : def.name,
        tag: cur === 0 ? (lang === 'en' ? 'PASSIVE' : '新被动') : `Lv.${cur} → Lv.${next}`,
        description: lang === 'en' ? def.descriptionEn : def.description,
        goldBorder: meta.goldBorder,
        linkBadge: meta.linkBadge,
      });
    }
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }

  if (evoOptions.length > 0) {
    const merged = [...evoOptions, ...pool];
    if (merged.length >= 3) return merged.slice(0, 3);
    return [...merged, ...buildFallbackOptions(lang)].slice(0, 3);
  }
  if (pool.length >= 3) {
    return pool.slice(0, 3);
  }
  return [...pool, ...buildFallbackOptions(lang)].slice(0, 3);
}

function buildFallbackOptions(lang: Language): UpgradeOption[] {
  return [
    {
      kind: 'fallback',
      id: 'fallback_heal',
      nextLevel: 1,
      maxLevel: 1,
      name: lang === 'en' ? 'Shrine Elixir' : '神龛灵泉',
      tag: lang === 'en' ? 'SUPPLY' : '满级补给',
      description: lang === 'en' ? 'Restore 30% max HP immediately.' : '立即恢复 30% 最大生命值',
      goldBorder: false,
    },
    {
      kind: 'fallback',
      id: 'fallback_power',
      nextLevel: 1,
      maxLevel: 1,
      name: lang === 'en' ? 'Overdrive Talisman' : '破界灵力',
      tag: lang === 'en' ? 'OVERDRIVE' : '界限突破',
      description: lang === 'en' ? 'All weapon damage +8% permanently for this run.' : '本局全武器伤害永久 +8%',
      goldBorder: false,
    },
    {
      kind: 'fallback',
      id: 'fallback_stardust',
      nextLevel: 1,
      maxLevel: 1,
      name: lang === 'en' ? 'Stardust Blessing' : '星尘赐福',
      tag: lang === 'en' ? 'BONUS' : '星尘加护',
      description: lang === 'en' ? 'Gain +30 Stardust immediately.' : '立即获得 +30 局内星尘',
      goldBorder: false,
    },
  ];
}
