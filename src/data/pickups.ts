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

export const NORMAL_ENEMY_HEAL_DROP_CHANCE = 0.015; // 1.5%
export const BREAKABLE_MAX_ACTIVE = 8;
export const BREAKABLE_SPAWN_INTERVAL_SEC = 11.5; // ~5.2 per minute

export function rollNormalEnemyHealDrop(roll01: number): boolean {
  return roll01 < NORMAL_ENEMY_HEAL_DROP_CHANCE;
}

/**
 * Breakable drop table:
 * - heal_pill (红丹): 50%
 * - magnet (磁铁): 20%
 * - talisman_bomb (符咒炸弹): 15%
 * - stardust_coin (金币星尘): 15%
 */
export function rollBreakableDrop(roll01: number): PickupKind {
  if (roll01 < 0.5) return 'heal_pill';
  if (roll01 < 0.7) return 'magnet';
  if (roll01 < 0.85) return 'talisman_bomb';
  return 'stardust_coin';
}
