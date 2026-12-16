import { BOSS_ONI, BOSS_SPAWN_SEC } from '../data/boss.ts';
import {
  ENEMIES,
  ENEMY_LIST,
  computeKnockbackImpulse,
  type EnemyKind,
} from '../data/enemies.ts';
import { HERO_MIKO, type HeroDefinition } from '../data/heroes.ts';
import { computeStardustEarned, createDefaultSave, type ShopLevels } from '../data/save.ts';
import {
  getWavePhaseAt,
  isHordeWaveAt,
  pickWeightedEnemy,
  shouldSpawnElite,
} from '../data/waves.ts';
import {
  computeWeaponStats,
  type PassiveId,
  type PassiveLevels,
  type WeaponId,
  type WeaponLevels,
} from '../data/weapons.ts';
import {
  createBossState,
  createChestState,
  spawnBossState,
  stepBossState,
  type BossSimState,
  type ChestState,
} from './bossSim.ts';
import { createHeroSimState, isHeroInvulnerable, stepHeroSim, type HeroSimState } from './heroSim.ts';
import type { NormalizedInput } from './input.ts';
import { clamp } from './math.ts';
import {
  DamageNumberPool,
  DeathBurstPool,
  EnemyPool,
  GemPool,
  PROJ_BLADE,
  PROJ_BOSS_ORB,
  PROJ_ENEMY_WATER,
  PROJ_TALISMAN,
  ProjectilePool,
  ShardParticlePool,
  type FxKind,
  type FxSpawnEvent,
} from './pools.ts';
import { pickThreeUpgrades, xpToNextLevel, type UpgradeOption } from './progression.ts';
import { SpatialHash } from './spatialHash.ts';

export type GamePhase = 'playing' | 'paused' | 'levelup' | 'chest' | 'gameover';

export const PICKUP_COMBO_WINDOW_SEC = 0.6;
export const PICKUP_COMBO_MAX = 7;

export interface SimSoundEvents {
  dashed: boolean;
  fired: boolean;
  hit: boolean;
  killed: boolean;
  pickup: boolean;
  leveledUp: boolean;
  playerHurt: boolean;
  bossAlert: boolean;
  perfectDodge: boolean;
  ultimate: boolean;
  revived: boolean;
  hordeAlert: boolean;
  newEnemyKind: EnemyKind | null;
}

export interface WorldOptions {
  stressCount?: number;
  forceBoss?: boolean;
  juiceDemo?: boolean;
  shopLevels?: ShopLevels;
}

export interface WorldSimState {
  phase: GamePhase;
  heroDef: HeroDefinition;
  hero: HeroSimState;
  shopLevels: ShopLevels;
  revivesRemaining: number;
  elapsedSec: number;
  tickCount: number;
  kills: number;
  level: number;
  xp: number;
  xpToNext: number;

  pickupCombo: number;
  pickupComboTimer: number;
  pickupComboActive: boolean;
  maxPickupCombo: number;
  levelUpRingTimer: number;

  ultCharge: number;
  bulletTimeRemaining: number;
  timeScale: number;
  perfectDodgeCount: number;
  perfectDodgeWindowTimer: number;
  perfectDodgeTriggeredThisDash: boolean;

  boss: BossSimState;
  chest: ChestState;
  forceBoss: boolean;
  juiceDemo: boolean;
  chestStardustBonus: number;
  lastRunStardust: number;

  weapons: WeaponLevels;
  passives: PassiveLevels;
  weaponCooldowns: Record<WeaponId, number>;
  foxfireAngle: number;
  pendingUpgradeChoices: UpgradeOption[];

  enemies: EnemyPool;
  projectiles: ProjectilePool;
  gems: GemPool;
  damageNumbers: DamageNumberPool;
  deathBursts: DeathBurstPool;
  shards: ShardParticlePool;
  enemyHash: SpatialHash;
  pendingFx: FxSpawnEvent[];

  spawnedKindMask: number;
  announcedKindMask: number;
  wasHordeActive: boolean;
  critCount: number;

  spawnTimer: number;
  hitStopRemaining: number;
  hitStopCooldown: number;
  shakeIntensity: number;
  stressModeCount: number;
  rngState: number;
  events: SimSoundEvents;
}

const QUERY_SCRATCH: number[] = [];

function nextRand(world: WorldSimState): number {
  let x = world.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  world.rngState = x;
  return (x >>> 0) / 4294967296;
}

function pushFx(
  world: WorldSimState,
  kind: FxKind,
  x: number,
  y: number,
  scale = 1,
  flip = false,
): void {
  if (world.pendingFx.length >= 28) return;
  world.pendingFx.push({ kind, x, y, scale, flip });
}

export function createWorldSim(
  heroDef: HeroDefinition = HERO_MIKO,
  optionsOrStress: number | WorldOptions = 0,
): WorldSimState {
  const opts: WorldOptions =
    typeof optionsOrStress === 'number'
      ? { stressCount: optionsOrStress }
      : optionsOrStress;

  const shopLevels: ShopLevels = {
    ...createDefaultSave().shopLevels,
    ...(opts.shopLevels ?? {}),
  };
  const maxHp = heroDef.maxHp + shopLevels.hp * 20;
  const stressCount = opts.stressCount ?? 0;
  const forceBoss = Boolean(opts.forceBoss);
  const juiceDemo = Boolean(opts.juiceDemo);

  const world: WorldSimState = {
    phase: 'playing',
    heroDef,
    hero: createHeroSimState(0, 0, maxHp),
    shopLevels,
    revivesRemaining: shopLevels.revive,
    elapsedSec: 0,
    tickCount: 0,
    kills: 0,
    level: 1,
    xp: 0,
    xpToNext: xpToNextLevel(1),
    pickupCombo: 0,
    pickupComboTimer: 0,
    pickupComboActive: false,
    maxPickupCombo: 0,
    levelUpRingTimer: 0,
    ultCharge: 0,
    bulletTimeRemaining: 0,
    timeScale: 1,
    perfectDodgeCount: 0,
    perfectDodgeWindowTimer: 0,
    perfectDodgeTriggeredThisDash: false,
    boss: createBossState(),
    chest: createChestState(),
    forceBoss,
    juiceDemo,
    chestStardustBonus: 0,
    lastRunStardust: 0,
    weapons: {
      w_talisman: 1,
      w_blade: 0,
      w_kitsune_ring: 0,
    },
    passives: {
      p_spirit: 0,
      p_haste: 0,
      p_magatama: 0,
      p_bell: 0,
      p_fan: 0,
    },
    weaponCooldowns: {
      w_talisman: 0.25,
      w_blade: 0,
      w_kitsune_ring: 0,
    },
    foxfireAngle: 0,
    pendingUpgradeChoices: [],
    enemies: new EnemyPool(),
    projectiles: new ProjectilePool(),
    gems: new GemPool(),
    damageNumbers: new DamageNumberPool(),
    deathBursts: new DeathBurstPool(),
    shards: new ShardParticlePool(),
    enemyHash: new SpatialHash(64, 1500, 4096),
    pendingFx: [],
    spawnedKindMask: 0,
    announcedKindMask: 0b00001001, // starter e_lantern + e_wisp silent
    wasHordeActive: false,
    critCount: 0,
    spawnTimer: 0.2,
    hitStopRemaining: 0,
    hitStopCooldown: 0,
    shakeIntensity: 0,
    stressModeCount: stressCount,
    rngState: 2463534242,
    events: {
      dashed: false,
      fired: false,
      hit: false,
      killed: false,
      pickup: false,
      leveledUp: false,
      playerHurt: false,
      bossAlert: false,
      perfectDodge: false,
      ultimate: false,
      revived: false,
      hordeAlert: false,
      newEnemyKind: null,
    },
  };

  if (stressCount > 0) {
    spawnStressWave(world, stressCount);
  }
  if (juiceDemo) {
    spawnJuiceDemoRoster(world);
  }
  if (forceBoss) {
    spawnBossState(world.boss, world.hero.x, world.hero.y, 0.35);
    world.events.bossAlert = true;
  }

  return world;
}

export function resetWorldSim(world: WorldSimState, shopLevels?: ShopLevels): void {
  if (shopLevels) {
    world.shopLevels = { ...shopLevels };
  }
  const maxHp = world.heroDef.maxHp + world.shopLevels.hp * 20;
  world.phase = 'playing';
  world.hero = createHeroSimState(0, 0, maxHp);
  world.revivesRemaining = world.shopLevels.revive;
  world.elapsedSec = 0;
  world.tickCount = 0;
  world.kills = 0;
  world.level = 1;
  world.xp = 0;
  world.xpToNext = xpToNextLevel(1);
  world.pickupCombo = 0;
  world.pickupComboTimer = 0;
  world.pickupComboActive = false;
  world.maxPickupCombo = 0;
  world.levelUpRingTimer = 0;
  world.ultCharge = 0;
  world.bulletTimeRemaining = 0;
  world.timeScale = 1;
  world.perfectDodgeCount = 0;
  world.perfectDodgeWindowTimer = 0;
  world.perfectDodgeTriggeredThisDash = false;
  world.boss = createBossState();
  world.chest = createChestState();
  world.chestStardustBonus = 0;
  world.lastRunStardust = 0;
  world.weapons = { w_talisman: 1, w_blade: 0, w_kitsune_ring: 0 };
  world.passives = { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 };
  world.weaponCooldowns = { w_talisman: 0.25, w_blade: 0, w_kitsune_ring: 0 };
  world.foxfireAngle = 0;
  world.pendingUpgradeChoices = [];
  world.enemies.reset();
  world.projectiles.reset();
  world.gems.reset();
  world.damageNumbers.reset();
  world.deathBursts.reset();
  world.shards.reset();
  world.enemyHash.clear();
  world.pendingFx.length = 0;
  world.spawnedKindMask = 0;
  world.announcedKindMask = 0b00001001;
  world.wasHordeActive = false;
  world.critCount = 0;
  world.spawnTimer = 0.2;
  world.hitStopRemaining = 0;
  world.hitStopCooldown = 0;
  world.shakeIntensity = 0;
  world.rngState = 2463534242;

  if (world.stressModeCount > 0) {
    spawnStressWave(world, world.stressModeCount);
  }
  if (world.juiceDemo) {
    spawnJuiceDemoRoster(world);
  }
  if (world.forceBoss) {
    spawnBossState(world.boss, world.hero.x, world.hero.y, 0.35);
    world.events.bossAlert = true;
  }
}

export function togglePause(world: WorldSimState): void {
  if (world.phase === 'playing') {
    world.phase = 'paused';
  } else if (world.phase === 'paused') {
    world.phase = 'playing';
  }
}

export function selectUpgradeChoice(world: WorldSimState, index: number): boolean {
  if (world.phase !== 'levelup') return false;
  const choice = world.pendingUpgradeChoices[index];
  if (!choice) return false;

  if (choice.kind === 'weapon') {
    const wid = choice.id as WeaponId;
    world.weapons[wid] = Math.min(choice.maxLevel, (world.weapons[wid] ?? 0) + 1);
  } else {
    const pid = choice.id as PassiveId;
    world.passives[pid] = Math.min(choice.maxLevel, (world.passives[pid] ?? 0) + 1);
  }

  world.pendingUpgradeChoices = [];
  world.phase = 'playing';
  return true;
}

export function claimChestReward(world: WorldSimState): void {
  if (world.phase !== 'chest') return;
  world.chestStardustBonus += 50;
  world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + 45);
  if (world.weapons.w_blade === 0) {
    world.weapons.w_blade = 1;
  } else if (world.weapons.w_kitsune_ring === 0) {
    world.weapons.w_kitsune_ring = 1;
  } else if (world.weapons.w_talisman < 5) {
    world.weapons.w_talisman += 1;
  }
  world.phase = 'playing';
}

export function getDamageMultiplier(world: WorldSimState): number {
  return 1 + world.shopLevels.damage * 0.1;
}

export function getCooldownMultiplier(world: WorldSimState): number {
  return Math.max(0.55, 1 - world.shopLevels.cooldown * 0.06);
}

export function recordGemPickup(world: WorldSimState): number {
  if (world.pickupComboActive && world.pickupComboTimer > 0) {
    world.pickupCombo = Math.min(PICKUP_COMBO_MAX, world.pickupCombo + 1);
  } else {
    world.pickupCombo = 0;
  }
  world.pickupComboActive = true;
  world.pickupComboTimer = PICKUP_COMBO_WINDOW_SEC;
  if (world.pickupCombo > world.maxPickupCombo) {
    world.maxPickupCombo = world.pickupCombo;
  }
  return world.pickupCombo;
}

export function stepPickupCombo(world: WorldSimState, dt: number): void {
  if (!world.pickupComboActive) return;
  world.pickupComboTimer -= dt;
  if (world.pickupComboTimer <= 0) {
    world.pickupComboTimer = 0;
    world.pickupCombo = 0;
    world.pickupComboActive = false;
  }
}

export function triggerPerfectDodge(world: WorldSimState): void {
  world.bulletTimeRemaining = 0.6;
  world.timeScale = 0.25;
  world.ultCharge = Math.min(100, world.ultCharge + 40);
  world.perfectDodgeCount += 1;
  world.perfectDodgeTriggeredThisDash = true;
  world.events.perfectDodge = true;
  world.shakeIntensity = Math.max(world.shakeIntensity, 4.5);
  pushFx(world, 'lightning', world.hero.x, world.hero.y - 16, 1.35, false);
}

export function checkPerfectDodgeOnDash(world: WorldSimState): boolean {
  if (world.perfectDodgeTriggeredThisDash) return false;
  const p = world.projectiles;
  const hero = world.hero;
  const detectPad = 12;

  for (let i = 0; i < p.activeCount; i++) {
    const id = p.activeIds[i]!;
    const kind = p.kind[id]!;
    if (kind !== PROJ_ENEMY_WATER && kind !== PROJ_BOSS_ORB) continue;

    const dx = p.x[id]! - hero.x;
    const dy = p.y[id]! - (hero.y - 14);
    const threshold = hero.radius + p.radius[id]! + detectPad;
    if (dx * dx + dy * dy <= threshold * threshold) {
      triggerPerfectDodge(world);
      return true;
    }
  }
  return false;
}

export function triggerUltimate(world: WorldSimState): boolean {
  if (world.phase !== 'playing' || world.ultCharge < 100) return false;
  world.ultCharge = 0;
  world.events.ultimate = true;
  world.shakeIntensity = Math.max(world.shakeIntensity, 14);

  const dmg = Math.round(180 * getDamageMultiplier(world) * (1 + world.passives.p_spirit * 0.18));
  const e = world.enemies;
  const hero = world.hero;

  for (let i = world.projectiles.activeCount - 1; i >= 0; i--) {
    const pid = world.projectiles.activeIds[i]!;
    const kind = world.projectiles.kind[pid]!;
    if (kind === PROJ_ENEMY_WATER || kind === PROJ_BOSS_ORB) {
      world.projectiles.free(pid);
    }
  }

  for (let i = e.activeCount - 1; i >= 0; i--) {
    const eid = e.activeIds[i]!;
    const dx = e.x[eid]! - hero.x;
    const dy = e.y[eid]! - hero.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 560) {
      const kx = dist > 1 ? dx / dist : 1;
      const ky = dist > 1 ? dy / dist : 0;
      hitEnemy(world, eid, dmg, kx, ky, 260, 0xffd36b, false, 'hit', true);
    }
  }

  if (world.boss.active) {
    hitBoss(world, dmg * 1.4, 0xffd36b, true);
  }

  pushFx(world, 'fire_burst', hero.x, hero.y - 10, 2.2, false);
  pushFx(world, 'lightning', hero.x + 70, hero.y - 20, 1.5, false);
  pushFx(world, 'lightning', hero.x - 70, hero.y - 20, 1.5, true);
  return true;
}

export function damageHero(world: WorldSimState, amount: number): void {
  if (world.phase !== 'playing' || amount <= 0) return;
  if (isHeroInvulnerable(world.hero)) return;

  world.hero.hp = Math.max(0, world.hero.hp - amount);
  world.hero.damageInvulnRemaining = 0.55;
  world.hero.damageFlashRemaining = 0.18;
  world.shakeIntensity = Math.max(world.shakeIntensity, 5.5);
  world.events.playerHurt = true;

  if (world.hero.hp <= 0) {
    if (world.revivesRemaining > 0) {
      world.revivesRemaining -= 1;
      world.hero.hp = Math.round(world.hero.maxHp * 0.5);
      world.hero.damageInvulnRemaining = 1.6;
      world.events.revived = true;
      pushFx(world, 'levelup', world.hero.x, world.hero.y, 1.0, false);
      return;
    }

    world.lastRunStardust =
      computeStardustEarned(world.kills, world.elapsedSec, world.boss.defeated) +
      world.chestStardustBonus;
    world.phase = 'gameover';
  }
}

export function spawnEnemy(
  world: WorldSimState,
  kind: EnemyKind,
  x: number,
  y: number,
  hpScale = 1,
  opts?: { isElite?: boolean; isMini?: boolean },
): number {
  const id = world.enemies.alloc();
  if (id === -1) return -1;
  const def = ENEMIES[kind];
  const e = world.enemies;
  const isElite = Boolean(opts?.isElite);
  const isMini = Boolean(opts?.isMini);

  const hpMult = isElite ? 3.0 : isMini ? 0.45 : 1.0;
  const spdMult = isElite ? 1.12 : isMini ? 1.15 : 1.0;
  const radMult = isElite ? 1.3 : isMini ? 0.72 : 1.0;

  e.kind[id] = def.index;
  e.x[id] = x;
  e.y[id] = y;
  e.prevX[id] = x;
  e.prevY[id] = y;
  e.vx[id] = 0;
  e.vy[id] = 0;
  e.knockVx[id] = 0;
  e.knockVy[id] = 0;
  e.maxHp[id] = Math.max(6, Math.round(def.maxHp * hpScale * hpMult));
  e.hp[id] = e.maxHp[id]!;
  e.radius[id] = def.radius * radMult;
  e.speed[id] = def.speed * spdMult;
  e.phase[id] = nextRand(world) * Math.PI * 2;
  e.stateTimer[id] = kind === 'e_noh_mask' ? 2.2 : kind === 'e_tengu' ? 1.8 : 0.4 + nextRand(world) * 1.1;
  e.flashTimer[id] = 0;
  e.squashTimer[id] = 0;
  e.foxHitCd[id] = 0;
  e.orbitDir[id] = nextRand(world) > 0.5 ? 1 : -1;
  e.isElite[id] = isElite ? 1 : 0;
  e.isMini[id] = isMini ? 1 : 0;
  e.aiState[id] = 0;
  e.alpha[id] = 1;
  e.targetX[id] = x;
  e.targetY[id] = y;

  world.spawnedKindMask |= 1 << def.index;
  return id;
}

function spawnStressWave(world: WorldSimState, count: number): void {
  const kinds: EnemyKind[] = [
    'e_lantern',
    'e_umbrella',
    'e_kappa',
    'e_wisp',
    'e_skeleton',
    'e_noh_mask',
    'e_tengu',
    'e_faceless',
  ];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + nextRand(world) * 0.25;
    const dist = 160 + nextRand(world) * 340;
    const x = world.hero.x + Math.cos(angle) * dist;
    const y = world.hero.y + Math.sin(angle) * dist;
    spawnEnemy(world, kinds[i % kinds.length]!, x, y, 1);
  }
}

function spawnJuiceDemoRoster(world: WorldSimState): void {
  // Spawn all 8 enemy kinds x 2 in two clean formation rows around Feiyin
  for (let k = 0; k < ENEMY_LIST.length; k++) {
    const def = ENEMY_LIST[k]!;
    const colX = -320 + k * 90;
    spawnEnemy(world, def.kind, colX, -105, 1, { isElite: k === 4 });
    spawnEnemy(world, def.kind, colX, 118, 1);
  }
}

function spawnXpGem(world: WorldSimState, x: number, y: number, value: number): void {
  const id = world.gems.alloc();
  if (id === -1) return;
  world.gems.x[id] = x;
  world.gems.y[id] = y;
  world.gems.prevX[id] = x;
  world.gems.prevY[id] = y;
  world.gems.value[id] = value;
  world.gems.magnetized[id] = 0;
  world.gems.phase[id] = nextRand(world) * Math.PI * 2;
}

function spawnDamageNumber(
  world: WorldSimState,
  x: number,
  y: number,
  amount: number,
  color: number,
  isCrit = false,
): void {
  const id = world.damageNumbers.alloc();
  if (id === -1) return;
  world.damageNumbers.x[id] = x + (nextRand(world) - 0.5) * 14;
  world.damageNumbers.y[id] = y - 22;
  world.damageNumbers.vx[id] = (nextRand(world) - 0.5) * 44;
  world.damageNumbers.vy[id] = isCrit ? -135 : -105;
  world.damageNumbers.value[id] = Math.max(1, Math.round(amount));
  world.damageNumbers.life[id] = isCrit ? 0.68 : 0.5;
  world.damageNumbers.maxLife[id] = isCrit ? 0.68 : 0.5;
  world.damageNumbers.color[id] = isCrit ? 0xffe875 : color;
  world.damageNumbers.isCrit[id] = isCrit ? 1 : 0;
}

function spawnDeathBurst(
  world: WorldSimState,
  x: number,
  y: number,
  color: number,
  scale = 1,
): void {
  const id = world.deathBursts.alloc();
  if (id === -1) return;
  world.deathBursts.x[id] = x;
  world.deathBursts.y[id] = y;
  world.deathBursts.life[id] = 0.28;
  world.deathBursts.maxLife[id] = 0.28;
  world.deathBursts.color[id] = color;
  world.deathBursts.scale[id] = scale;
}

function spawnDeathShards(
  world: WorldSimState,
  x: number,
  y: number,
  primaryColor: number,
  accentColor: number,
  isElite = false,
): void {
  const baseCount = 6 + Math.floor(nextRand(world) * 5); // 6–10 debris shards
  const count = isElite ? baseCount * 2 : baseCount;
  for (let i = 0; i < count; i++) {
    const sid = world.shards.alloc();
    if (sid === -1) break;
    const ang = (i / count) * Math.PI * 2 + (nextRand(world) - 0.5) * 0.45;
    const spd = (240 + nextRand(world) * 190) * (isElite ? 1.25 : 1);
    world.shards.x[sid] = x + Math.cos(ang) * 10;
    world.shards.y[sid] = y - 20;
    world.shards.vx[sid] = Math.cos(ang) * spd;
    world.shards.vy[sid] = -320 - nextRand(world) * 180 + Math.sin(ang) * 60;
    const life = 0.38 + nextRand(world) * 0.22;
    world.shards.life[sid] = life;
    world.shards.maxLife[sid] = life;
    world.shards.color[sid] = i % 3 === 0 ? accentColor : primaryColor;
    world.shards.scale[sid] = (1.55 + nextRand(world) * 0.75) * (isElite ? 1.35 : 1);
  }
}

function hitBoss(
  world: WorldSimState,
  damage: number,
  numberColor: number,
  forceCrit = false,
): void {
  if (!world.boss.active) return;
  const isCrit = forceCrit || nextRand(world) < 0.14;
  const finalDmg = isCrit ? Math.round(damage * 1.75) : Math.round(damage);
  if (isCrit) world.critCount += 1;

  world.boss.hp = Math.max(0, world.boss.hp - finalDmg);
  world.boss.flashTimer = 0.06;
  spawnDamageNumber(world, world.boss.x, world.boss.y - 24, finalDmg, numberColor, isCrit);
  world.events.hit = true;
  pushFx(world, 'hit', world.boss.x, world.boss.y - 18, isCrit ? 1.5 : 1.15, false);

  if (isCrit) {
    world.shakeIntensity = Math.max(world.shakeIntensity, 2.6);
  }

  if (world.boss.hp <= 0) {
    world.boss.active = false;
    world.boss.defeated = true;
    world.kills += 1;
    world.events.killed = true;
    world.chest.active = true;
    world.chest.x = world.boss.x;
    world.chest.y = world.boss.y;
    world.chest.bobPhase = 0;
    pushFx(world, 'fire_burst', world.boss.x, world.boss.y, 1.8, false);
    pushFx(world, 'death', world.boss.x, world.boss.y, 1.5, false);
    world.shakeIntensity = Math.max(world.shakeIntensity, 12);
  }
}

export function hitEnemy(
  world: WorldSimState,
  enemyId: number,
  damage: number,
  knockDirX: number,
  knockDirY: number,
  knockStrength: number,
  numberColor: number,
  triggerHitStop = true,
  fxKind: FxKind = 'hit',
  forceCrit = false,
): boolean {
  const e = world.enemies;
  if (e.active[enemyId] === 0) return false;

  const def = ENEMY_LIST[e.kind[enemyId]!]!;
  const isElite = e.isElite[enemyId] === 1;
  const isCrit = forceCrit || nextRand(world) < 0.14;
  const finalDmg = isCrit ? Math.round(damage * 1.75) : Math.round(damage);
  if (isCrit) world.critCount += 1;

  const knockImpulse = computeKnockbackImpulse(knockStrength, def, isElite);

  e.hp[enemyId] = e.hp[enemyId]! - finalDmg;
  e.flashTimer[enemyId] = 0.072; // 4 frames at 60Hz
  e.squashTimer[enemyId] = 0.16;
  e.knockVx[enemyId] = e.knockVx[enemyId]! + knockDirX * knockImpulse;
  e.knockVy[enemyId] = e.knockVy[enemyId]! + knockDirY * knockImpulse;

  spawnDamageNumber(world, e.x[enemyId]!, e.y[enemyId]!, finalDmg, numberColor, isCrit);
  world.events.hit = true;
  pushFx(world, fxKind, e.x[enemyId]!, e.y[enemyId]! - 10, isCrit ? 1.15 : 0.85, knockDirX < 0);

  // Light shake ONLY on crit; normal hits do NOT shake screen
  if (isCrit) {
    world.shakeIntensity = Math.max(world.shakeIntensity, 2.6);
  }

  if (e.hp[enemyId]! <= 0) {
    const ex = e.x[enemyId]!;
    const ey = e.y[enemyId]!;
    const wasMini = e.isMini[enemyId] === 1;
    e.free(enemyId);
    world.kills += 1;
    world.ultCharge = Math.min(100, world.ultCharge + (isElite ? 10 : 2));
    world.events.killed = true;

    spawnXpGem(world, ex, ey, isElite ? 25 : wasMini ? 2 : def.xpValue);
    spawnDeathBurst(world, ex, ey, def.primaryColor, isElite ? 1.85 : 1.0);
    spawnDeathShards(world, ex, ey, def.primaryColor, def.accentColor, isElite);
    pushFx(world, 'death', ex, ey - 8, isElite ? 1.65 : 1.0, false);

    if (isElite) {
      world.shakeIntensity = Math.max(world.shakeIntensity, 4.2);
    }

    // 毒河童 (Venom Kappa) splits into 2 smaller clones on death
    if (def.kind === 'e_faceless' && !wasMini) {
      spawnEnemy(world, 'e_faceless', ex - 18, ey + 6, 1, { isMini: true });
      spawnEnemy(world, 'e_faceless', ex + 18, ey - 6, 1, { isMini: true });
    }

    // Elite drops chest if none is active
    if (isElite && !world.chest.active && nextRand(world) < 0.45) {
      world.chest.active = true;
      world.chest.x = ex;
      world.chest.y = ey;
      world.chest.bobPhase = 0;
    }

    // Micro 30ms hit-stop (max 2 per second -> 0.5s cooldown)
    if (triggerHitStop && world.hitStopCooldown <= 0) {
      world.hitStopRemaining = 0.03;
      world.hitStopCooldown = 0.5;
    }
    return true;
  }

  return false;
}

export function stepWorldSim(world: WorldSimState, input: NormalizedInput, dt: number): void {
  world.events.dashed = false;
  world.events.fired = false;
  world.events.hit = false;
  world.events.killed = false;
  world.events.pickup = false;
  world.events.leveledUp = false;
  world.events.playerHurt = false;
  world.events.bossAlert = false;
  world.events.perfectDodge = false;
  world.events.ultimate = false;
  world.events.revived = false;
  world.events.hordeAlert = false;
  world.events.newEnemyKind = null;

  if (world.shakeIntensity > 0) {
    world.shakeIntensity = Math.max(0, world.shakeIntensity - 26 * dt);
  }
  if (world.hitStopCooldown > 0) {
    world.hitStopCooldown = Math.max(0, world.hitStopCooldown - dt);
  }
  if (world.levelUpRingTimer > 0) {
    world.levelUpRingTimer = Math.max(0, world.levelUpRingTimer - dt);
  }

  if (world.phase !== 'playing') {
    return;
  }

  if (world.hitStopRemaining > 0) {
    world.hitStopRemaining = Math.max(0, world.hitStopRemaining - dt);
    return;
  }

  stepPickupCombo(world, dt);

  if (world.bulletTimeRemaining > 0) {
    world.bulletTimeRemaining = Math.max(0, world.bulletTimeRemaining - dt);
    world.timeScale = world.bulletTimeRemaining > 0 ? 0.25 : 1;
  } else {
    world.timeScale = 1;
  }

  const enemyDt = dt * world.timeScale;

  const prevSquash = world.hero.squashEventId;
  const speedMult =
    (1 + world.passives.p_haste * 0.12 + world.shopLevels.speed * 0.06) *
    (world.bulletTimeRemaining > 0 ? 1.15 : 1);

  stepHeroSim(world.hero, world.heroDef, input, dt, speedMult);
  if (world.hero.squashEventId !== prevSquash && world.hero.lastSquashEvent === 'dash') {
    world.events.dashed = true;
    world.perfectDodgeWindowTimer = 0.15;
    world.perfectDodgeTriggeredThisDash = false;
    pushFx(world, 'dash', world.hero.x, world.hero.y - 10, 0.9, world.hero.facing < 0);
  }

  if (world.perfectDodgeWindowTimer > 0) {
    world.perfectDodgeWindowTimer = Math.max(0, world.perfectDodgeWindowTimer - dt);
    checkPerfectDodgeOnDash(world);
  }

  if (input.ult) {
    triggerUltimate(world);
  }

  if (!world.boss.spawned && world.elapsedSec >= BOSS_SPAWN_SEC && world.stressModeCount === 0 && !world.juiceDemo) {
    spawnBossState(world.boss, world.hero.x, world.hero.y, 0.35);
    world.events.bossAlert = true;
    world.shakeIntensity = Math.max(world.shakeIntensity, 8);
  }

  stepWaveSpawning(world, enemyDt);

  const e = world.enemies;
  world.enemyHash.clear();
  for (let i = 0; i < e.activeCount; i++) {
    const id = e.activeIds[i]!;
    world.enemyHash.insert(id, e.x[id]!, e.y[id]!);
  }

  if (!world.juiceDemo) {
    stepWeapons(world, dt);
  }
  stepProjectiles(world, dt, enemyDt);
  if (!world.juiceDemo) {
    stepEnemies(world, enemyDt);
  } else {
    // Gently bob showcase roster in place during ?juice=demo
    for (let i = 0; i < e.activeCount; i++) {
      const id = e.activeIds[i]!;
      e.prevX[id] = e.x[id]!;
      e.prevY[id] = e.y[id]!;
      e.phase[id] = (e.phase[id]! + 4.5 * enemyDt) % (Math.PI * 2);
    }
  }
  stepBoss(world, enemyDt);
  stepChest(world, dt);
  stepGems(world, dt);
  stepTransientVfx(world, dt);

  world.elapsedSec += dt;
  world.tickCount += 1;
}

function stepWaveSpawning(world: WorldSimState, dt: number): void {
  if (world.juiceDemo) return;

  if (world.stressModeCount > 0) {
    while (world.enemies.activeCount < world.stressModeCount) {
      const angle = nextRand(world) * Math.PI * 2;
      const dist = 240 + nextRand(world) * 220;
      const kind = ENEMY_LIST[Math.floor(nextRand(world) * ENEMY_LIST.length)]!.kind;
      spawnEnemy(
        world,
        kind,
        world.hero.x + Math.cos(angle) * dist,
        world.hero.y + Math.sin(angle) * dist,
        1,
      );
    }
    return;
  }

  const phase = getWavePhaseAt(world.elapsedSec);
  if (phase.introduceKind) {
    const def = ENEMIES[phase.introduceKind];
    const bit = 1 << def.index;
    if ((world.announcedKindMask & bit) === 0) {
      world.announcedKindMask |= bit;
      world.events.newEnemyKind = phase.introduceKind;
    }
  }

  const hordeActive = isHordeWaveAt(world.elapsedSec);
  if (hordeActive && !world.wasHordeActive) {
    world.events.hordeAlert = true;
  }
  world.wasHordeActive = hordeActive;

  world.spawnTimer -= dt;
  if (world.spawnTimer > 0) return;

  world.spawnTimer = hordeActive ? phase.spawnIntervalSec * 0.35 : phase.spawnIntervalSec;
  const maxActive = hordeActive ? Math.round(phase.maxActive * 1.45) : phase.maxActive;
  if (world.enemies.activeCount >= maxActive) return;

  const entry = pickWeightedEnemy(phase, nextRand(world));
  const baseAngle = nextRand(world) * Math.PI * 2;
  const spawnDist = 420 + nextRand(world) * 80;
  const eliteRoll = shouldSpawnElite(world.elapsedSec, nextRand(world));

  for (let i = 0; i < entry.clusterSize; i++) {
    if (world.enemies.activeCount >= maxActive) break;
    const jitterAngle = baseAngle + (i - entry.clusterSize * 0.5) * 0.18;
    const jitterDist = spawnDist + (nextRand(world) - 0.5) * 45;
    const sx = world.hero.x + Math.cos(jitterAngle) * jitterDist;
    const sy = world.hero.y + Math.sin(jitterAngle) * jitterDist;
    const isElite = i === 0 && eliteRoll;
    spawnEnemy(world, entry.kind, sx, sy, phase.hpScale, { isElite });
  }
}

function stepWeapons(world: WorldSimState, dt: number): void {
  const hero = world.hero;
  const e = world.enemies;
  const dmgMult = getDamageMultiplier(world);
  const cdMult = getCooldownMultiplier(world);

  if (world.weapons.w_talisman > 0) {
    const wLv = world.weapons.w_talisman;
    world.weaponCooldowns.w_talisman -= dt;
    if (world.weaponCooldowns.w_talisman <= 0) {
      const stats = computeWeaponStats('w_talisman', wLv, world.passives);
      let targetX = 0;
      let targetY = 0;
      let targetEid = -1;
      let hasTarget = false;

      if (world.boss.active) {
        const bd = Math.hypot(world.boss.x - hero.x, world.boss.y - hero.y);
        if (bd < 540) {
          targetX = world.boss.x;
          targetY = world.boss.y;
          hasTarget = true;
        }
      }

      const nearest = world.enemyHash.findNearest(
        hero.x,
        hero.y,
        520,
        (id) => e.x[id]!,
        (id) => e.y[id]!,
      );
      if (nearest !== -1) {
        const nd = Math.hypot(e.x[nearest]! - hero.x, e.y[nearest]! - hero.y);
        if (!hasTarget || nd < Math.hypot(targetX - hero.x, targetY - hero.y)) {
          targetEid = nearest;
          targetX = e.x[nearest]!;
          targetY = e.y[nearest]!;
          hasTarget = true;
        }
      }

      if (hasTarget) {
        world.weaponCooldowns.w_talisman = stats.cooldown * cdMult;
        const baseAngle = Math.atan2(targetY - hero.y, targetX - hero.x);
        for (let i = 0; i < stats.count; i++) {
          const spread = (i - (stats.count - 1) * 0.5) * 0.22;
          const ang = baseAngle + spread;
          const pid = world.projectiles.alloc();
          if (pid === -1) break;
          const p = world.projectiles;
          p.kind[pid] = PROJ_TALISMAN;
          p.level[pid] = wLv;
          p.x[pid] = hero.x;
          p.y[pid] = hero.y - 16;
          p.prevX[pid] = hero.x;
          p.prevY[pid] = hero.y - 16;
          p.vx[pid] = Math.cos(ang) * stats.speedOrRadius;
          p.vy[pid] = Math.sin(ang) * stats.speedOrRadius;
          p.speed[pid] = stats.speedOrRadius;
          p.damage[pid] = Math.round(stats.damage * dmgMult);
          p.radius[pid] = 9 + (wLv - 1) * 1.2;
          p.life[pid] = 1.6;
          p.maxLife[pid] = 1.6;
          p.pierce[pid] = stats.pierce;
          p.targetId[pid] = targetEid;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = ang;
          p.boomerangReturning[pid] = 0;
        }
        world.events.fired = true;
      } else {
        world.weaponCooldowns.w_talisman = 0.1;
      }
    }
  }

  if (world.weapons.w_blade > 0) {
    const wLv = world.weapons.w_blade;
    world.weaponCooldowns.w_blade -= dt;
    if (world.weaponCooldowns.w_blade <= 0) {
      const stats = computeWeaponStats('w_blade', wLv, world.passives);
      world.weaponCooldowns.w_blade = stats.cooldown * cdMult;

      const nearest = world.enemyHash.findNearest(
        hero.x,
        hero.y,
        460,
        (id) => e.x[id]!,
        (id) => e.y[id]!,
      );
      const baseAngle =
        nearest !== -1
          ? Math.atan2(e.y[nearest]! - hero.y, e.x[nearest]! - hero.x)
          : world.boss.active
            ? Math.atan2(world.boss.y - hero.y, world.boss.x - hero.x)
            : hero.facing > 0
              ? 0
              : Math.PI;

      for (let i = 0; i < stats.count; i++) {
        const ang = baseAngle + (i / stats.count) * Math.PI * 2;
        const pid = world.projectiles.alloc();
        if (pid === -1) break;
        const p = world.projectiles;
        p.kind[pid] = PROJ_BLADE;
        p.level[pid] = wLv;
        p.x[pid] = hero.x;
        p.y[pid] = hero.y - 14;
        p.prevX[pid] = hero.x;
        p.prevY[pid] = hero.y - 14;
        p.vx[pid] = Math.cos(ang) * stats.speedOrRadius;
        p.vy[pid] = Math.sin(ang) * stats.speedOrRadius;
        p.speed[pid] = stats.speedOrRadius;
        p.damage[pid] = Math.round(stats.damage * dmgMult);
        p.radius[pid] = 16 + (wLv - 1) * 2;
        p.life[pid] = 1.4;
        p.maxLife[pid] = 1.4;
        p.pierce[pid] = stats.pierce;
        p.targetId[pid] = -1;
        p.lastHitEnemy[pid] = -1;
        p.spin[pid] = 0;
        p.boomerangReturning[pid] = 0;
      }
      world.events.fired = true;
    }
  }

  if (world.weapons.w_kitsune_ring > 0) {
    const wLv = world.weapons.w_kitsune_ring;
    const stats = computeWeaponStats('w_kitsune_ring', wLv, world.passives);
    const angularSpeed = 3.2 + wLv * 0.35;
    world.foxfireAngle = (world.foxfireAngle + angularSpeed * dt) % (Math.PI * 2);

    const orbitRadius = stats.speedOrRadius;
    const orbRadius = 12 + (wLv - 1) * 1.5;
    const dmg = Math.round(stats.damage * dmgMult);

    for (let k = 0; k < stats.count; k++) {
      const ang = world.foxfireAngle + (k / stats.count) * Math.PI * 2;
      const ox = hero.x + Math.cos(ang) * orbitRadius;
      const oy = hero.y - 14 + Math.sin(ang) * orbitRadius;

      const hitCount = world.enemyHash.queryRadius(
        ox,
        oy,
        orbRadius + 18,
        (id) => e.x[id]!,
        (id) => e.y[id]!,
        QUERY_SCRATCH,
      );

      for (let h = 0; h < hitCount; h++) {
        const eid = QUERY_SCRATCH[h]!;
        if (e.foxHitCd[eid]! > 0) continue;
        const dx = e.x[eid]! - ox;
        const dy = e.y[eid]! - oy;
        const dist = Math.hypot(dx, dy);
        if (dist <= orbRadius + e.radius[eid]!) {
          e.foxHitCd[eid] = stats.cooldown * cdMult;
          const bdist = Math.max(1, Math.hypot(e.x[eid]! - hero.x, e.y[eid]! - hero.y));
          const kx = (e.x[eid]! - hero.x) / bdist;
          const ky = (e.y[eid]! - hero.y) / bdist;
          hitEnemy(world, eid, dmg, kx, ky, 140, 0xffd36b, true, 'lightning', wLv === 5 && nextRand(world) < 0.25);
        }
      }

      if (world.boss.active && world.boss.foxHitCd <= 0) {
        const bdx = world.boss.x - ox;
        const bdy = world.boss.y - 14 - oy;
        if (Math.hypot(bdx, bdy) <= orbRadius + BOSS_ONI.radius) {
          world.boss.foxHitCd = stats.cooldown * cdMult;
          hitBoss(world, dmg, 0xffd36b);
        }
      }
    }
  }
}

function stepProjectiles(world: WorldSimState, playerDt: number, enemyDt: number): void {
  const p = world.projectiles;
  const e = world.enemies;
  const hero = world.hero;

  for (let i = p.activeCount - 1; i >= 0; i--) {
    const id = p.activeIds[i]!;
    const kind = p.kind[id]!;
    const isEnemyProj = kind === PROJ_ENEMY_WATER || kind === PROJ_BOSS_ORB;
    const stepDt = isEnemyProj ? enemyDt : playerDt;

    p.prevX[id] = p.x[id]!;
    p.prevY[id] = p.y[id]!;
    p.life[id] = p.life[id]! - stepDt;

    if (p.life[id]! <= 0) {
      p.free(id);
      continue;
    }

    if (kind === PROJ_TALISMAN) {
      let tx = 0;
      let ty = 0;
      let hasT = false;
      let tid = p.targetId[id]!;
      if (tid >= 0 && e.active[tid] === 1) {
        tx = e.x[tid]!;
        ty = e.y[tid]! - 12;
        hasT = true;
      } else {
        tid = world.enemyHash.findNearest(
          p.x[id]!,
          p.y[id]!,
          300,
          (eid) => e.x[eid]!,
          (eid) => e.y[eid]!,
        );
        p.targetId[id] = tid;
        if (tid >= 0) {
          tx = e.x[tid]!;
          ty = e.y[tid]! - 12;
          hasT = true;
        } else if (world.boss.active) {
          tx = world.boss.x;
          ty = world.boss.y - 16;
          hasT = true;
        }
      }

      if (hasT) {
        const dx = tx - p.x[id]!;
        const dy = ty - p.y[id]!;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-3) {
          const spd = p.speed[id]!;
          const desiredVx = (dx / dist) * spd;
          const desiredVy = (dy / dist) * spd;
          const steer = Math.min(1, 9.5 * stepDt);
          const nvx = p.vx[id]! + (desiredVx - p.vx[id]!) * steer;
          const nvy = p.vy[id]! + (desiredVy - p.vy[id]!) * steer;
          const nlen = Math.hypot(nvx, nvy) || 1;
          p.vx[id] = (nvx / nlen) * spd;
          p.vy[id] = (nvy / nlen) * spd;
        }
      }
      p.spin[id] = Math.atan2(p.vy[id]!, p.vx[id]!);
    } else if (kind === PROJ_BLADE) {
      p.spin[id] = p.spin[id]! + (16 + p.level[id]! * 2) * stepDt;
      const elapsedRatio = 1 - p.life[id]! / p.maxLife[id]!;
      if (elapsedRatio > 0.42) {
        p.boomerangReturning[id] = 1;
      }
      if (p.boomerangReturning[id] === 1) {
        const dx = hero.x - p.x[id]!;
        const dy = hero.y - 14 - p.y[id]!;
        const dist = Math.hypot(dx, dy);
        if (dist < 22) {
          p.free(id);
          continue;
        }
        const spd = p.speed[id]! * 1.15;
        p.vx[id] = (dx / dist) * spd;
        p.vy[id] = (dy / dist) * spd;
      } else {
        p.vx[id] = p.vx[id]! * (1 - 1.2 * stepDt);
        p.vy[id] = p.vy[id]! * (1 - 1.2 * stepDt);
      }
    }

    p.x[id] = p.x[id]! + p.vx[id]! * stepDt;
    p.y[id] = p.y[id]! + p.vy[id]! * stepDt;

    if (isEnemyProj) {
      const dx = p.x[id]! - hero.x;
      const dy = p.y[id]! - (hero.y - 14);
      const hitR = p.radius[id]! + hero.radius;
      if (dx * dx + dy * dy <= hitR * hitR) {
        damageHero(world, p.damage[id]!);
        p.free(id);
      }
      continue;
    }

    if (world.boss.active && p.lastHitEnemy[id] !== -999) {
      const bdx = world.boss.x - p.x[id]!;
      const bdy = world.boss.y - 18 - p.y[id]!;
      const br = p.radius[id]! + BOSS_ONI.radius;
      if (bdx * bdx + bdy * bdy <= br * br) {
        hitBoss(world, p.damage[id]!, kind === PROJ_TALISMAN ? 0xffd36b : 0x3df5ff);
        p.lastHitEnemy[id] = -999;
        p.pierce[id] = p.pierce[id]! - 1;
        if (p.pierce[id]! <= 0) {
          p.free(id);
          continue;
        }
      }
    }

    const pr = p.radius[id]!;
    const hitCount = world.enemyHash.queryRadius(
      p.x[id]!,
      p.y[id]!,
      pr + 20,
      (eid) => e.x[eid]!,
      (eid) => e.y[eid]!,
      QUERY_SCRATCH,
    );

    for (let h = 0; h < hitCount; h++) {
      const eid = QUERY_SCRATCH[h]!;
      if (e.active[eid] === 0 || eid === p.lastHitEnemy[id]!) continue;
      const dx = e.x[eid]! - p.x[id]!;
      const dy = e.y[eid]! - 12 - p.y[id]!;
      const rSum = pr + e.radius[eid]!;
      if (dx * dx + dy * dy <= rSum * rSum) {
        const vLen = Math.hypot(p.vx[id]!, p.vy[id]!) || 1;
        const kx = p.vx[id]! / vLen;
        const ky = p.vy[id]! / vLen;
        const color = kind === PROJ_TALISMAN ? 0xf3f6ff : 0x3df5ff;
        const fx: FxKind = kind === PROJ_TALISMAN ? 'fire_burst' : 'hit';
        hitEnemy(world, eid, p.damage[id]!, kx, ky, 165, color, true, fx);

        p.lastHitEnemy[id] = eid;
        p.pierce[id] = p.pierce[id]! - 1;
        if (p.pierce[id]! <= 0) {
          p.free(id);
          break;
        }
      }
    }
  }
}

function stepEnemies(world: WorldSimState, dt: number): void {
  const e = world.enemies;
  const hero = world.hero;
  const highDensity = e.activeCount > 240;

  for (let i = 0; i < e.activeCount; i++) {
    const id = e.activeIds[i]!;
    e.prevX[id] = e.x[id]!;
    e.prevY[id] = e.y[id]!;

    if (e.flashTimer[id]! > 0) {
      e.flashTimer[id] = Math.max(0, e.flashTimer[id]! - dt);
    }
    if (e.squashTimer[id]! > 0) {
      e.squashTimer[id] = Math.max(0, e.squashTimer[id]! - dt);
    }
    if (e.foxHitCd[id]! > 0) {
      e.foxHitCd[id] = Math.max(0, e.foxHitCd[id]! - dt);
    }

    const def = ENEMY_LIST[e.kind[id]!]!;
    e.phase[id] = (e.phase[id]! + 5.5 * dt) % (Math.PI * 2);

    const dx = hero.x - e.x[id]!;
    const dy = hero.y - e.y[id]!;
    const dist = Math.hypot(dx, dy) || 1;
    const dirX = dx / dist;
    const dirY = dy / dist;

    if (def.behavior === 'chase' || def.behavior === 'heavy_chase' || def.behavior === 'split_chase') {
      e.vx[id] = dirX * e.speed[id]!;
      e.vy[id] = dirY * e.speed[id]!;
      e.alpha[id] = 1;
    } else if (def.behavior === 'hop_dash') {
      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.stateTimer[id]! <= 0) {
        e.stateTimer[id] = 1.45;
      }
      const inDashWindow = e.stateTimer[id]! > 0.9;
      const spd = inDashWindow ? e.speed[id]! * 1.95 : e.speed[id]! * 0.25;
      e.vx[id] = dirX * spd;
      e.vy[id] = dirY * spd;
      e.alpha[id] = 1;
    } else if (def.behavior === 'spitter') {
      if (dist > 195) {
        e.vx[id] = dirX * e.speed[id]!;
        e.vy[id] = dirY * e.speed[id]!;
      } else if (dist < 130) {
        e.vx[id] = -dirX * e.speed[id]! * 0.6;
        e.vy[id] = -dirY * e.speed[id]! * 0.6;
      } else {
        e.vx[id] = -dirY * e.speed[id]! * 0.45 * e.orbitDir[id]!;
        e.vy[id] = dirX * e.speed[id]! * 0.45 * e.orbitDir[id]!;
      }
      e.alpha[id] = 1;

      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.stateTimer[id]! <= 0 && dist < 340) {
        e.stateTimer[id] = 2.2;
        const pid = world.projectiles.alloc();
        if (pid !== -1) {
          const p = world.projectiles;
          p.kind[pid] = PROJ_ENEMY_WATER;
          p.level[pid] = 1;
          p.x[pid] = e.x[id]!;
          p.y[pid] = e.y[id]! - 12;
          p.prevX[pid] = e.x[id]!;
          p.prevY[pid] = e.y[id]! - 12;
          p.vx[pid] = dirX * 190;
          p.vy[pid] = dirY * 190;
          p.speed[pid] = 190;
          p.damage[pid] = 10;
          p.radius[pid] = 6;
          p.life[pid] = 2.4;
          p.maxLife[pid] = 2.4;
          p.pierce[pid] = 1;
          p.targetId[pid] = -1;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = 0;
          p.boomerangReturning[pid] = 0;
        }
      }
    } else if (def.behavior === 'stealth_blink') {
      // 能面 (Noh Phantom): 0 = visible chase -> 1 = stealth (alpha 0.15) + 0.5s blink warning -> teleport
      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.aiState[id] === 0) {
        e.alpha[id] = 1;
        e.vx[id] = dirX * e.speed[id]!;
        e.vy[id] = dirY * e.speed[id]!;
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 1; // enter stealth
          e.stateTimer[id] = 1.25;
          e.alpha[id] = 0.15;
        }
      } else if (e.aiState[id] === 1) {
        e.alpha[id] = 0.15;
        e.vx[id] = dirX * e.speed[id]! * 1.1;
        e.vy[id] = dirY * e.speed[id]! * 1.1;
        if (e.stateTimer[id]! <= 0.5 && e.targetX[id] === e.x[id]!) {
          const ang = nextRand(world) * Math.PI * 2;
          e.targetX[id] = hero.x + Math.cos(ang) * 95;
          e.targetY[id] = hero.y + Math.sin(ang) * 95;
          e.aiState[id] = 2; // 0.5s blink warning circle at targetX, targetY
        }
      } else {
        e.alpha[id] = 0.15;
        e.vx[id] = 0;
        e.vy[id] = 0;
        if (e.stateTimer[id]! <= 0) {
          e.x[id] = e.targetX[id]!;
          e.y[id] = e.targetY[id]!;
          e.prevX[id] = e.x[id]!;
          e.prevY[id] = e.y[id]!;
          e.aiState[id] = 0;
          e.alpha[id] = 1;
          e.stateTimer[id] = 2.6;
          pushFx(world, 'death', e.x[id]!, e.y[id]!, 0.7, false);
        }
      }
    } else if (def.behavior === 'swoop_dive') {
      // 天狗鸦 (Tengu Crow): 0 = far orbit -> 1 = 0.65s ground telegraph line -> 2 = straight dive -> 0
      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.aiState[id] === 0) {
        e.alpha[id] = 1;
        const desiredDist = 270;
        const radial = dist > desiredDist + 30 ? 0.65 : dist < desiredDist - 30 ? -0.65 : 0;
        const perpX = -dirY * e.orbitDir[id]!;
        const perpY = dirX * e.orbitDir[id]!;
        e.vx[id] = (dirX * radial + perpX) * e.speed[id]!;
        e.vy[id] = (dirY * radial + perpY) * e.speed[id]!;
        if (e.stateTimer[id]! <= 0 && dist < 420) {
          e.aiState[id] = 1; // lock dive target & telegraph 0.65s
          e.stateTimer[id] = 0.65;
          e.targetX[id] = hero.x + dirX * 110;
          e.targetY[id] = hero.y + dirY * 110;
        }
      } else if (e.aiState[id] === 1) {
        e.vx[id] = 0;
        e.vy[id] = 0;
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 2; // fast straight dive
          e.stateTimer[id] = 0.75;
          const ddx = e.targetX[id]! - e.x[id]!;
          const ddy = e.targetY[id]! - e.y[id]!;
          const dlen = Math.hypot(ddx, ddy) || 1;
          e.vx[id] = (ddx / dlen) * 390;
          e.vy[id] = (ddy / dlen) * 390;
        }
      } else {
        // Keep diving straight along locked velocity
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 0;
          e.stateTimer[id] = 2.0 + nextRand(world) * 0.8;
        }
      }
    } else {
      // orbit_swarm
      e.alpha[id] = 1;
      const perpX = -dirY * e.orbitDir[id]!;
      const perpY = dirX * e.orbitDir[id]!;
      const swirl = clamp((dist - 50) / 140, 0.25, 0.9);
      const mvX = dirX * swirl + perpX * 0.72;
      const mvY = dirY * swirl + perpY * 0.72;
      const mLen = Math.hypot(mvX, mvY) || 1;
      e.vx[id] = (mvX / mLen) * e.speed[id]!;
      e.vy[id] = (mvY / mLen) * e.speed[id]!;
    }

    let sepX = 0;
    let sepY = 0;
    const sepStride = highDensity ? 3 : 1;
    if ((id + world.tickCount) % (sepStride + 1) === 0) {
      const neighborCount = world.enemyHash.queryRadius(
        e.x[id]!,
        e.y[id]!,
        28,
        (nid) => e.x[nid]!,
        (nid) => e.y[nid]!,
        QUERY_SCRATCH,
      );
      const maxChecks = Math.min(neighborCount, 4);
      for (let n = 0; n < maxChecks; n++) {
        const nid = QUERY_SCRATCH[n]!;
        if (nid === id) continue;
        const ndx = e.x[id]! - e.x[nid]!;
        const ndy = e.y[id]! - e.y[nid]!;
        const ndSq = ndx * ndx + ndy * ndy;
        if (ndSq > 0.01 && ndSq < 625) {
          const nd = Math.sqrt(ndSq);
          const push = (25 - nd) / 25;
          sepX += (ndx / nd) * push * 130;
          sepY += (ndy / nd) * push * 130;
        }
      }
    }

    e.knockVx[id] = e.knockVx[id]! * Math.exp(-10 * dt);
    e.knockVy[id] = e.knockVy[id]! * Math.exp(-10 * dt);

    e.x[id] = e.x[id]! + (e.vx[id]! + e.knockVx[id]! + sepX) * dt;
    e.y[id] = e.y[id]! + (e.vy[id]! + e.knockVy[id]! + sepY) * dt;

    if (e.aiState[id] !== 2 || def.behavior !== 'stealth_blink') {
      const contactR = e.radius[id]! + hero.radius - 2;
      const hdx = hero.x - e.x[id]!;
      const hdy = hero.y - e.y[id]!;
      if (hdx * hdx + hdy * hdy <= contactR * contactR) {
        damageHero(world, def.contactDamage);
      }
    }
  }
}

function stepBoss(world: WorldSimState, dt: number): void {
  if (!world.boss.active) return;

  stepBossState(world.boss, world.hero.x, world.hero.y, dt, {
    onSlamImpact: (sx, sy, radius, damage) => {
      world.shakeIntensity = Math.max(world.shakeIntensity, 12);
      pushFx(world, 'fire_burst', sx, sy, 1.8, false);
      const dist = Math.hypot(world.hero.x - sx, world.hero.y - sy);
      if (dist <= radius + world.hero.radius * 0.5) {
        damageHero(world, damage);
      }
    },
    onFireFan: (bx, by, tx, ty, count) => {
      const baseAngle = Math.atan2(ty - by, tx - bx);
      const spread = 1.15;
      for (let i = 0; i < count; i++) {
        const ang =
          count <= 1
            ? baseAngle
            : baseAngle - spread * 0.5 + (i / (count - 1)) * spread;
        const pid = world.projectiles.alloc();
        if (pid === -1) break;
        const p = world.projectiles;
        p.kind[pid] = PROJ_BOSS_ORB;
        p.level[pid] = 1;
        p.x[pid] = bx;
        p.y[pid] = by;
        p.prevX[pid] = bx;
        p.prevY[pid] = by;
        p.vx[pid] = Math.cos(ang) * 215;
        p.vy[pid] = Math.sin(ang) * 215;
        p.speed[pid] = 215;
        p.damage[pid] = 15;
        p.radius[pid] = 8;
        p.life[pid] = 2.8;
        p.maxLife[pid] = 2.8;
        p.pierce[pid] = 1;
        p.targetId[pid] = -1;
        p.lastHitEnemy[pid] = -1;
        p.spin[pid] = ang;
        p.boomerangReturning[pid] = 0;
      }
    },
    onSummonMinions: (bx, by, count) => {
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const kind: EnemyKind = i % 2 === 0 ? 'e_lantern' : 'e_wisp';
        spawnEnemy(world, kind, bx + Math.cos(ang) * 58, by + Math.sin(ang) * 58, 1);
      }
      pushFx(world, 'death', bx, by, 1.3, false);
    },
  });

  const dx = world.hero.x - world.boss.x;
  const dy = world.hero.y - world.boss.y;
  const cr = BOSS_ONI.radius + world.hero.radius - 4;
  if (dx * dx + dy * dy <= cr * cr) {
    damageHero(world, BOSS_ONI.contactDamage);
  }
}

function stepChest(world: WorldSimState, dt: number): void {
  if (!world.chest.active) return;
  world.chest.bobPhase = (world.chest.bobPhase + 4 * dt) % (Math.PI * 2);
  const dx = world.hero.x - world.chest.x;
  const dy = world.hero.y - world.chest.y;
  if (dx * dx + dy * dy <= 34 * 34) {
    world.chest.active = false;
    world.phase = 'chest';
    world.events.leveledUp = true;
    pushFx(world, 'pickup', world.chest.x, world.chest.y, 1.5, false);
  }
}

function stepGems(world: WorldSimState, dt: number): void {
  const g = world.gems;
  const hero = world.hero;
  const magnetRadius =
    88 * (1 + world.passives.p_magatama * 0.35 + world.shopLevels.pickup * 0.2);
  const magnetSq = magnetRadius * magnetRadius;
  const pickupSq = 22 * 22;

  for (let i = g.activeCount - 1; i >= 0; i--) {
    const id = g.activeIds[i]!;
    g.prevX[id] = g.x[id]!;
    g.prevY[id] = g.y[id]!;
    g.phase[id] = (g.phase[id]! + 5 * dt) % (Math.PI * 2);

    const dx = hero.x - g.x[id]!;
    const dy = hero.y - 10 - g.y[id]!;
    const distSq = dx * dx + dy * dy;

    if (distSq <= pickupSq) {
      const val = g.value[id]!;
      const gx = g.x[id]!;
      const gy = g.y[id]!;
      g.free(id);
      world.xp += val;
      recordGemPickup(world);
      world.events.pickup = true;
      pushFx(world, 'pickup', gx, gy, 0.75, false);

      if (world.xp >= world.xpToNext) {
        world.xp -= world.xpToNext;
        world.level += 1;
        world.xpToNext = xpToNextLevel(world.level);
        world.levelUpRingTimer = 0.65;
        pushFx(world, 'levelup', hero.x, hero.y, 1.0, false);
        const choices = pickThreeUpgrades(world.weapons, world.passives, () => nextRand(world));
        if (choices.length > 0) {
          world.pendingUpgradeChoices = choices;
          world.phase = 'levelup';
          world.events.leveledUp = true;
        }
      }
      continue;
    }

    if (g.magnetized[id] === 1 || distSq <= magnetSq) {
      g.magnetized[id] = 1;
      const dist = Math.sqrt(distSq) || 1;
      const pullSpeed = 420;
      g.x[id] = g.x[id]! + (dx / dist) * pullSpeed * dt;
      g.y[id] = g.y[id]! + (dy / dist) * pullSpeed * dt;
    }
  }
}

function stepTransientVfx(world: WorldSimState, dt: number): void {
  const dn = world.damageNumbers;
  for (let i = dn.activeCount - 1; i >= 0; i--) {
    const id = dn.activeIds[i]!;
    dn.life[id] = dn.life[id]! - dt;
    if (dn.life[id]! <= 0) {
      dn.free(id);
      continue;
    }
    dn.vy[id] = dn.vy[id]! + 195 * dt;
    dn.x[id] = dn.x[id]! + dn.vx[id]! * dt;
    dn.y[id] = dn.y[id]! + dn.vy[id]! * dt;
  }

  const db = world.deathBursts;
  for (let i = db.activeCount - 1; i >= 0; i--) {
    const id = db.activeIds[i]!;
    db.life[id] = db.life[id]! - dt;
    if (db.life[id]! <= 0) {
      db.free(id);
    }
  }

  const sh = world.shards;
  for (let i = sh.activeCount - 1; i >= 0; i--) {
    const id = sh.activeIds[i]!;
    sh.life[id] = sh.life[id]! - dt;
    if (sh.life[id]! <= 0) {
      sh.free(id);
      continue;
    }
    sh.vx[id] = sh.vx[id]! * Math.exp(-3.2 * dt);
    sh.vy[id] = sh.vy[id]! + 540 * dt;
    sh.x[id] = sh.x[id]! + sh.vx[id]! * dt;
    sh.y[id] = sh.y[id]! + sh.vy[id]! * dt;
  }
}
