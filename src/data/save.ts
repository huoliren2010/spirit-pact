import type { HeroId } from './heroes.ts';

export type ShopUpgradeId = 'hp' | 'damage' | 'speed' | 'pickup' | 'cooldown' | 'revive';
export type Language = 'zh' | 'en';
export type ShakeScale = 0 | 0.5 | 1;
export type DifficultyMode = 'normal' | 'shura';

export interface DifficultyConfig {
  id: DifficultyMode;
  hpMult: number;
  damageMult: number;
  speedMult: number;
  projectileBonus: number;
  stardustMult: number;
  bossHp: number;
}

export const DIFFICULTY_CONFIGS: Record<DifficultyMode, DifficultyConfig> = {
  normal: {
    id: 'normal',
    hpMult: 1.0,
    damageMult: 1.0,
    speedMult: 1.0,
    projectileBonus: 0,
    stardustMult: 1.0,
    bossHp: 3200,
  },
  shura: {
    id: 'shura',
    hpMult: 1.35,
    damageMult: 1.35,
    speedMult: 1.15,
    projectileBonus: 1,
    stardustMult: 1.5,
    bossHp: 4300,
  },
};

export function getDifficultyConfig(mode: DifficultyMode): DifficultyConfig {
  return DIFFICULTY_CONFIGS[mode] ?? DIFFICULTY_CONFIGS.normal;
}

export type ShopLevels = Record<ShopUpgradeId, number>;

export interface SaveData {
  version: 1;
  selectedHeroId: HeroId;
  stardust: number;
  bestTimeSec: number;
  bestKills: number;
  language: Language;
  muted: boolean;
  shakeScale: ShakeScale;
  difficulty: DifficultyMode;
  shopLevels: ShopLevels;
}

export interface ShopItemDefinition {
  id: ShopUpgradeId;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
}

export const SAVE_STORAGE_KEY = 'spirit_pact_save_v1';

export const SHOP_ITEMS: ShopItemDefinition[] = [
  {
    id: 'hp',
    maxLevel: 5,
    baseCost: 15,
    costStep: 15,
    nameZh: '灵体护元',
    nameEn: 'Vitality',
    descZh: '每级 +20 最大生命',
    descEn: '+20 Max HP per level',
  },
  {
    id: 'damage',
    maxLevel: 5,
    baseCost: 20,
    costStep: 20,
    nameZh: '阴阳增幅',
    nameEn: 'Spirit Power',
    descZh: '每级 +10% 伤害',
    descEn: '+10% Damage per level',
  },
  {
    id: 'speed',
    maxLevel: 5,
    baseCost: 18,
    costStep: 15,
    nameZh: '御风疾行',
    nameEn: 'Swiftness',
    descZh: '每级 +6% 移动速度',
    descEn: '+6% Move Speed per level',
  },
  {
    id: 'pickup',
    maxLevel: 5,
    baseCost: 15,
    costStep: 12,
    nameZh: '聚灵勾玉',
    nameEn: 'Magnetism',
    descZh: '每级 +20% 拾取范围',
    descEn: '+20% Pickup Range per level',
  },
  {
    id: 'cooldown',
    maxLevel: 5,
    baseCost: 22,
    costStep: 18,
    nameZh: '神乐迅咏',
    nameEn: 'Quick Chant',
    descZh: '每级 -6% 武器冷却',
    descEn: '-6% Cooldown per level',
  },
  {
    id: 'revive',
    maxLevel: 1,
    baseCost: 60,
    costStep: 0,
    nameZh: '替身纸人',
    nameEn: 'Scapegoat Charm',
    descZh: '每局获得 1 次复活机会',
    descEn: 'Revive once per run',
  },
];

export const SHOP_ITEM_MAP: Record<ShopUpgradeId, ShopItemDefinition> = {
  hp: SHOP_ITEMS[0]!,
  damage: SHOP_ITEMS[1]!,
  speed: SHOP_ITEMS[2]!,
  pickup: SHOP_ITEMS[3]!,
  cooldown: SHOP_ITEMS[4]!,
  revive: SHOP_ITEMS[5]!,
};

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    selectedHeroId: 'hero_miko',
    stardust: 0,
    bestTimeSec: 0,
    bestKills: 0,
    language: 'zh',
    muted: false,
    shakeScale: 1,
    difficulty: 'normal',
    shopLevels: {
      hp: 0,
      damage: 0,
      speed: 0,
      pickup: 0,
      cooldown: 0,
      revive: 0,
    },
  };
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function loadSave(storage?: StorageLike | null): SaveData {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const fallback = createDefaultSave();
  if (!store) return fallback;

  try {
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      version: 1,
      selectedHeroId:
        parsed.selectedHeroId === 'hero_ronin' || parsed.selectedHeroId === 'hero_kitsune'
          ? parsed.selectedHeroId
          : 'hero_miko',
      stardust: typeof parsed.stardust === 'number' && parsed.stardust >= 0 ? Math.floor(parsed.stardust) : 0,
      bestTimeSec: typeof parsed.bestTimeSec === 'number' && parsed.bestTimeSec >= 0 ? parsed.bestTimeSec : 0,
      bestKills: typeof parsed.bestKills === 'number' && parsed.bestKills >= 0 ? Math.floor(parsed.bestKills) : 0,
      language: parsed.language === 'en' ? 'en' : 'zh',
      muted: Boolean(parsed.muted),
      shakeScale:
        parsed.shakeScale === 0 || parsed.shakeScale === 0.5 || parsed.shakeScale === 1
          ? parsed.shakeScale
          : 1,
      difficulty: parsed.difficulty === 'shura' ? 'shura' : 'normal',
      shopLevels: {
        hp: clampLevel(parsed.shopLevels?.hp, 5),
        damage: clampLevel(parsed.shopLevels?.damage, 5),
        speed: clampLevel(parsed.shopLevels?.speed, 5),
        pickup: clampLevel(parsed.shopLevels?.pickup, 5),
        cooldown: clampLevel(parsed.shopLevels?.cooldown, 5),
        revive: clampLevel(parsed.shopLevels?.revive, 1),
      },
    };
  } catch {
    return fallback;
  }
}

function clampLevel(val: unknown, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(max, Math.floor(val)));
}

export function persistSave(data: SaveData, storage?: StorageLike | null): void {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!store) return;
  try {
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function getShopItemCost(id: ShopUpgradeId, currentLevel: number): number {
  const item = SHOP_ITEM_MAP[id];
  return item.baseCost + currentLevel * item.costStep;
}

export function purchaseShopUpgrade(
  data: SaveData,
  id: ShopUpgradeId,
): { ok: boolean; save: SaveData } {
  const item = SHOP_ITEM_MAP[id];
  const cur = data.shopLevels[id] ?? 0;
  if (cur >= item.maxLevel) {
    return { ok: false, save: data };
  }
  const cost = getShopItemCost(id, cur);
  if (data.stardust < cost) {
    return { ok: false, save: data };
  }

  const next: SaveData = {
    ...data,
    stardust: data.stardust - cost,
    shopLevels: {
      ...data.shopLevels,
      [id]: cur + 1,
    },
  };
  return { ok: true, save: next };
}

export function computeStardustEarned(
  kills: number,
  elapsedSec: number,
  bossDefeated: boolean,
  difficulty: DifficultyMode = 'normal',
): number {
  const base = Math.max(
    5,
    Math.floor(kills * 0.5 + elapsedSec * 0.25) + (bossDefeated ? 40 : 0),
  );
  return Math.round(base * getDifficultyConfig(difficulty).stardustMult);
}
