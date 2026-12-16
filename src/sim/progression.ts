import {
  PASSIVES,
  WEAPONS,
  type PassiveId,
  type PassiveLevels,
  type WeaponId,
  type WeaponLevels,
} from '../data/weapons.ts';

export type UpgradeKind = 'weapon' | 'passive';

export interface UpgradeOption {
  id: WeaponId | PassiveId;
  kind: UpgradeKind;
  name: string;
  currentLevel: number;
  nextLevel: number;
  maxLevel: number;
  isNew: boolean;
  tag: string;
  color: number;
  description: string;
}

export function xpToNextLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 10 + (safeLevel - 1) * 8 + Math.floor((safeLevel - 1) * (safeLevel - 1) * 1.4);
}

const WEAPON_IDS: WeaponId[] = ['w_talisman', 'w_blade', 'w_kitsune_ring'];
const PASSIVE_IDS: PassiveId[] = ['p_spirit', 'p_haste', 'p_magatama', 'p_bell', 'p_fan'];

export function buildAvailableUpgradePool(
  weapons: WeaponLevels,
  passives: PassiveLevels,
): UpgradeOption[] {
  const pool: UpgradeOption[] = [];

  for (const wid of WEAPON_IDS) {
    const def = WEAPONS[wid];
    const cur = weapons[wid] ?? 0;
    if (cur < def.maxLevel) {
      const next = cur + 1;
      const spec = def.levels[next - 1]!;
      pool.push({
        id: wid,
        kind: 'weapon',
        name: def.name,
        currentLevel: cur,
        nextLevel: next,
        maxLevel: def.maxLevel,
        isNew: cur === 0,
        tag: cur === 0 ? `新武器 · ${def.elementLabel}` : `Lv.${next} · ${def.elementLabel}`,
        color: def.color,
        description: spec.description,
      });
    }
  }

  for (const pid of PASSIVE_IDS) {
    const def = PASSIVES[pid];
    const cur = passives[pid] ?? 0;
    if (cur < def.maxLevel) {
      const next = cur + 1;
      pool.push({
        id: pid,
        kind: 'passive',
        name: def.name,
        currentLevel: cur,
        nextLevel: next,
        maxLevel: def.maxLevel,
        isNew: cur === 0,
        tag: cur === 0 ? '新被动' : `被动 Lv.${next}`,
        color: def.color,
        description: def.description,
      });
    }
  }

  return pool;
}

export function pickThreeUpgrades(
  weapons: WeaponLevels,
  passives: PassiveLevels,
  rng: () => number,
): UpgradeOption[] {
  const pool = buildAvailableUpgradePool(weapons, passives);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return pool.slice(0, 3);
}
