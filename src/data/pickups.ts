export type PickupKind =
  | 'heal_pill'
  | 'magnet'
  | 'talisman_bomb'
  | 'stardust_coin'
  | 'evolve_charm';

export const PICKUP_KIND_TO_INDEX: Record<PickupKind, number> = {
  heal_pill: 0,
  magnet: 1,
  talisman_bomb: 2,
  stardust_coin: 3,
  evolve_charm: 4,
};

export const INDEX_TO_PICKUP_KIND: PickupKind[] = [
  'heal_pill',
  'magnet',
  'talisman_bomb',
  'stardust_coin',
  'evolve_charm',
];

export type BreakableKind = 'crate' | 'small_lantern';

export const NORMAL_ENEMY_HEAL_DROP_CHANCE = 0.004; // 0.4%
export const ELITE_HEAL_DROP_CHANCE = 0.28; // 28%
export const ELITE_CHEST_DROP_CHANCE = 0.12; // 12%
export const ELITE_CHEST_COOLDOWN_SEC = 45.0; // >= 45s cooldown between elite chests
export const ELITE_CHEST_CHARM_CHANCE = 0.35; // 35% evolve charm on elite chests (100% on Boss)
export const BREAKABLE_MAX_ACTIVE = 4;
export const BREAKABLE_SPAWN_INTERVAL_SEC = 22.0;
export const BREAKABLE_DROP_CHANCE = 0.55; // 55% drops item, 45% shards-only

export function rollNormalEnemyHealDrop(roll01: number): boolean {
  return roll01 < NORMAL_ENEMY_HEAL_DROP_CHANCE;
}

/**
 * Breakable drop table (rolled when BREAKABLE_DROP_CHANCE succeeds):
 * - heal_pill (红丹): 38%
 * - stardust_coin (金币星尘): 32%
 * - magnet (磁铁): 18%
 * - talisman_bomb (符咒炸弹): 12%
 */
export function rollBreakableDrop(roll01: number): PickupKind {
  if (roll01 < 0.38) return 'heal_pill';
  if (roll01 < 0.7) return 'stardust_coin';
  if (roll01 < 0.88) return 'magnet';
  return 'talisman_bomb';
}
