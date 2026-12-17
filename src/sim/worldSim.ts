import { queryObstaclesAround, type ObstacleCircle } from '../data/obstacles.ts';
import { BOSS_ONI, BOSS_SPAWN_SEC } from '../data/boss.ts';
import {
  ENEMIES,
  ENEMY_LIST,
  computeKnockbackImpulse,
  type EnemyKind,
} from '../data/enemies.ts';
import { HERO_MIKO, type HeroDefinition } from '../data/heroes.ts';
import {
  BREAKABLE_DROP_CHANCE,
  BREAKABLE_MAX_ACTIVE,
  BREAKABLE_SPAWN_INTERVAL_SEC,
  ELITE_CHEST_CHARM_CHANCE,
  ELITE_CHEST_COOLDOWN_SEC,
  ELITE_CHEST_DROP_CHANCE,
  ELITE_HEAL_DROP_CHANCE,
  INDEX_TO_PICKUP_KIND,
  PICKUP_KIND_TO_INDEX,
  rollBreakableDrop,
  rollNormalEnemyHealDrop,
  type BreakableKind,
  type PickupKind,
} from '../data/pickups.ts';
import {
  computeStardustEarned,
  createDefaultSave,
  getDifficultyConfig,
  type DifficultyMode,
  type Language,
  type ShopLevels,
} from '../data/save.ts';
import {
  VICTORY_TIME_SEC,
  WISP_KING_TIME_SEC,
  getWavePhaseAt,
  isHordeWaveAt,
  pickWeightedEnemy,
  shouldSpawnElite,
} from '../data/waves.ts';
import {
  PASSIVE_HASTE_SPD_PCT,
  PASSIVE_MAGATAMA_RADIUS_PCT,
  WEAPON_IDS,
  canEvolveWeapon,
  computeWeaponStats,
  evaluateActiveSynergies,
  type EvolutionId,
  type PassiveId,
  type PassiveLevels,
  type SynergyId,
  type WeaponEvolutions,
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
  BreakablePool,
  DamageNumberPool,
  DeathBurstPool,
  EnemyPool,
  GemPool,
  PROJ_BLADE,
  PROJ_BOSS_ORB,
  PROJ_ENEMY_WATER,
  PROJ_TALISMAN,
  PickupPool,
  ProjectilePool,
  ShardParticlePool,
  TRAIL_NODES,
  type FxKind,
  type FxSpawnEvent,
} from './pools.ts';
import {
  buildEvolutionPairOptions,
  pickThreeUpgrades,
  xpToNextLevel,
  type UpgradeOption,
} from './progression.ts';
import { SpatialHash } from './spatialHash.ts';

export type GamePhase = 'playing' | 'paused' | 'levelup' | 'chest' | 'gameover';

export const PICKUP_COMBO_WINDOW_SEC = 0.6;
export const PICKUP_COMBO_MAX = 7;

export interface BossFireZone {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  tickCd: number;
}

export interface BaguaBurst {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: number;
}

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
  pickedKind: PickupKind | null;
  unlockedSynergy: SynergyId | null;
  evolvedId: EvolutionId | null;
  synergyTriggered: SynergyId | null;
  wispKingAlert: boolean;
  victoryAlert: boolean;
  breachAlert: boolean;
  breachDodge: boolean;
}

export type DamageSourceId = 'w_talisman' | 'w_blade' | 'w_kitsune_ring' | 'ultimate' | 'synergy';
export type DamageBreakdown = Record<DamageSourceId, number>;

export interface PendingChestReward {
  stardust: number;
  healAmount: number;
  weaponUpgrade: { weaponId: WeaponId; newLevel: number } | null;
  stardustInsteadOfWeapon: number;
  grantedCharm: boolean;
  fromBoss: boolean;
}

export interface HeroDamageSourceInfo {
  key: string;
  nameZh?: string;
  nameEn?: string;
  x?: number;
  y?: number;
}

export interface HeroHitRecord {
  sourceKey: string;
  nameZh: string;
  nameEn: string;
  amount: number;
  timestamp: number;
  x: number;
  y: number;
}

export interface DeathRecap {
  killerKey: string;
  killerNameZh: string;
  killerNameEn: string;
  fatalDamage: number;
  recent3sDamage: number;
  recent3sHits: number;
  killerX: number;
  killerY: number;
  tipZh: string;
  tipEn: string;
}

export interface EncirclementRing {
  x: number;
  y: number;
  radius: number;
  gapAngle: number;
  gapHalfRad: number;
  life: number;
  maxLife: number;
  rewardClaimed: boolean;
}

export interface PurgeRingVfx {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: number;
}

export interface AfterimageClone {
  x: number;
  y: number;
  facing: 1 | -1;
  life: number;
  maxLife: number;
}

export interface ChainLightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
}

export interface HeroBurnZone {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  tickCd: number;
  damage: number;
}

export interface UltSlashBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  width: number;
}

export interface UltMeteor {
  x: number;
  y: number;
  startY: number;
  life: number;
  maxLife: number;
  radius: number;
}

export interface WorldOptions {
  stressCount?: number;
  forceBoss?: boolean;
  juiceDemo?: boolean;
  motionDemo?: boolean;
  vfxDemo?: boolean;
  difficulty?: DifficultyMode;
  shopLevels?: ShopLevels;
  seed?: number;
}

function makeDynamicSeed(seedOverride?: number): number {
  if (typeof seedOverride === 'number' && Number.isFinite(seedOverride)) {
    return (seedOverride >>> 0) || 1;
  }
  const mixed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  return mixed || 1;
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
  perfectDodgeOriginX: number;
  perfectDodgeOriginY: number;

  difficulty: DifficultyMode;
  boss: BossSimState;
  bossIntroTimer: number;
  bossFireZones: BossFireZone[];
  wispKingSpawned: boolean;
  victorySlowMoTimer: number;
  victory: boolean;
  chest: ChestState;
  forceBoss: boolean;
  juiceDemo: boolean;
  motionDemo: boolean;
  vfxDemo: boolean;
  ultAnimTimer: number;
  ultOriginX: number;
  ultOriginY: number;
  baguaBursts: BaguaBurst[];
  heroBurnZones: HeroBurnZone[];
  ultSlashBeams: UltSlashBeam[];
  ultMeteors: UltMeteor[];
  chestStardustBonus: number;
  lastRunStardust: number;
  fallbackDamageBonus: number;

  weapons: WeaponLevels;
  passives: PassiveLevels;
  evolutions: WeaponEvolutions;
  activeSynergies: SynergyId[];
  windThunderPullTimer: number;
  vortexPulseTimer: number;
  bladeRingAngle: number;
  dashTrailTimer: number;
  afterimageClones: AfterimageClone[];
  chainLightningArcs: ChainLightningArc[];
  language: Language;
  weaponCooldowns: Record<WeaponId, number>;
  foxfireAngle: number;
  pendingUpgradeChoices: UpgradeOption[];
  selectedEvoWeapon: WeaponId | null;
  pendingChestReward: PendingChestReward | null;
  damageBySource: DamageBreakdown;
  recentHits: HeroHitRecord[];
  deathRecap: DeathRecap | null;
  talismanVolleyCount: number;
  encirclementStage: number;
  encirclementRings: EncirclementRing[];
  breachSpeedBoostTimer: number;
  purgeRings: PurgeRingVfx[];
  ultReadyNotified: boolean;

  enemies: EnemyPool;
  projectiles: ProjectilePool;
  gems: GemPool;
  damageNumbers: DamageNumberPool;
  deathBursts: DeathBurstPool;
  shards: ShardParticlePool;
  pickups: PickupPool;
  breakables: BreakablePool;
  breakableSpawnTimer: number;
  eliteChestCooldown: number;
  evolveCharms: number;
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
  const motionDemo = Boolean(opts.motionDemo);
  const vfxDemo = Boolean(opts.vfxDemo);
  const difficulty: DifficultyMode = opts.difficulty ?? 'normal';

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
    perfectDodgeOriginX: 0,
    perfectDodgeOriginY: 0,
    difficulty,
    boss: createBossState(),
    bossIntroTimer: 0,
    bossFireZones: [],
    wispKingSpawned: false,
    victorySlowMoTimer: 0,
    victory: false,
    chest: createChestState(),
    forceBoss,
    juiceDemo,
    motionDemo,
    vfxDemo,
    ultAnimTimer: 0,
    ultOriginX: 0,
    ultOriginY: 0,
    baguaBursts: [],
    heroBurnZones: [],
    ultSlashBeams: [],
    ultMeteors: [],
    chestStardustBonus: 0,
    lastRunStardust: 0,
    fallbackDamageBonus: 0,
    weapons: {
      w_talisman: heroDef.startingWeapon === 'w_talisman' ? 1 : 0,
      w_blade: heroDef.startingWeapon === 'w_blade' ? 1 : 0,
      w_kitsune_ring: heroDef.startingWeapon === 'w_kitsune_ring' ? 1 : 0,
    },
    passives: {
      p_spirit: 0,
      p_haste: 0,
      p_magatama: 0,
      p_bell: 0,
      p_fan: 0,
    },
    evolutions: { w_talisman: null, w_blade: null, w_kitsune_ring: null },
    activeSynergies: [],
    windThunderPullTimer: 6.0,
    vortexPulseTimer: 0,
    bladeRingAngle: 0,
    dashTrailTimer: 0,
    afterimageClones: [],
    chainLightningArcs: [],
    language: 'zh',
    weaponCooldowns: {
      w_talisman: heroDef.startingWeapon === 'w_talisman' ? 0.25 : 0,
      w_blade: heroDef.startingWeapon === 'w_blade' ? 0.25 : 0,
      w_kitsune_ring: heroDef.startingWeapon === 'w_kitsune_ring' ? 0.25 : 0,
    },
    foxfireAngle: 0,
    pendingUpgradeChoices: [],
    selectedEvoWeapon: null,
    pendingChestReward: null,
    damageBySource: {
      w_talisman: 0,
      w_blade: 0,
      w_kitsune_ring: 0,
      ultimate: 0,
      synergy: 0,
    },
    recentHits: [],
    deathRecap: null,
    talismanVolleyCount: 0,
    encirclementStage: 0,
    encirclementRings: [],
    breachSpeedBoostTimer: 0,
    purgeRings: [],
    ultReadyNotified: false,
    enemies: new EnemyPool(),
    projectiles: new ProjectilePool(),
    gems: new GemPool(),
    damageNumbers: new DamageNumberPool(),
    deathBursts: new DeathBurstPool(),
    shards: new ShardParticlePool(),
    pickups: new PickupPool(),
    breakables: new BreakablePool(),
    breakableSpawnTimer: BREAKABLE_SPAWN_INTERVAL_SEC,
    eliteChestCooldown: 0,
    evolveCharms: 0,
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
    rngState: makeDynamicSeed(opts.seed),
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
      pickedKind: null,
      unlockedSynergy: null,
      evolvedId: null,
      synergyTriggered: null,
      wispKingAlert: false,
      victoryAlert: false,
      breachAlert: false,
      breachDodge: false,
    },
  };

  if (stressCount > 0) {
    spawnStressWave(world, stressCount);
  }
  if (juiceDemo) {
    spawnJuiceDemoRoster(world);
  }
  if (vfxDemo) {
    setupVfxDemo(world);
  }
  if (forceBoss) {
    spawnBossSafely(world, 0.35);
    world.events.bossAlert = true;
  }
  if (stressCount === 0 && !juiceDemo && !motionDemo && !vfxDemo) {
    spawnBreakable(world, 'crate', 165, -75);
  }

  return world;
}

export function resetWorldSim(
  world: WorldSimState,
  shopLevels?: ShopLevels,
  difficulty?: DifficultyMode,
  seed?: number,
  heroDef?: HeroDefinition,
): void {
  if (heroDef) {
    world.heroDef = heroDef;
  }
  if (shopLevels) {
    world.shopLevels = { ...shopLevels };
  }
  if (difficulty) {
    world.difficulty = difficulty;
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
  world.perfectDodgeOriginX = 0;
  world.perfectDodgeOriginY = 0;
  world.boss = createBossState();
  world.bossIntroTimer = 0;
  world.bossFireZones.length = 0;
  world.wispKingSpawned = false;
  world.victorySlowMoTimer = 0;
  world.victory = false;
  world.chest = createChestState();
  world.chestStardustBonus = 0;
  world.lastRunStardust = 0;
  world.fallbackDamageBonus = 0;
  const startWeapon = world.heroDef.startingWeapon;
  world.weapons = {
    w_talisman: startWeapon === 'w_talisman' ? 1 : 0,
    w_blade: startWeapon === 'w_blade' ? 1 : 0,
    w_kitsune_ring: startWeapon === 'w_kitsune_ring' ? 1 : 0,
  };
  world.passives = { p_spirit: 0, p_haste: 0, p_magatama: 0, p_bell: 0, p_fan: 0 };
  world.evolutions = { w_talisman: null, w_blade: null, w_kitsune_ring: null };
  world.activeSynergies = [];
  world.windThunderPullTimer = 6.0;
  world.vortexPulseTimer = 0;
  world.bladeRingAngle = 0;
  world.dashTrailTimer = 0;
  world.afterimageClones.length = 0;
  world.chainLightningArcs.length = 0;
  world.baguaBursts.length = 0;
  world.heroBurnZones.length = 0;
  world.ultSlashBeams.length = 0;
  world.ultMeteors.length = 0;
  world.ultAnimTimer = 0;
  world.ultOriginX = 0;
  world.ultOriginY = 0;
  world.weaponCooldowns = {
    w_talisman: startWeapon === 'w_talisman' ? 0.25 : 0,
    w_blade: startWeapon === 'w_blade' ? 0.25 : 0,
    w_kitsune_ring: startWeapon === 'w_kitsune_ring' ? 0.25 : 0,
  };
  world.foxfireAngle = 0;
  world.pendingUpgradeChoices = [];
  world.selectedEvoWeapon = null;
  world.pendingChestReward = null;
  world.damageBySource = {
    w_talisman: 0,
    w_blade: 0,
    w_kitsune_ring: 0,
    ultimate: 0,
    synergy: 0,
  };
  world.recentHits.length = 0;
  world.deathRecap = null;
  world.talismanVolleyCount = 0;
  world.encirclementStage = 0;
  world.encirclementRings.length = 0;
  world.breachSpeedBoostTimer = 0;
  world.purgeRings.length = 0;
  world.ultReadyNotified = false;
  world.enemies.reset();
  world.projectiles.reset();
  world.gems.reset();
  world.damageNumbers.reset();
  world.deathBursts.reset();
  world.shards.reset();
  world.pickups.reset();
  world.breakables.reset();
  world.breakableSpawnTimer = BREAKABLE_SPAWN_INTERVAL_SEC;
  world.eliteChestCooldown = 0;
  world.evolveCharms = 0;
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
  world.rngState = makeDynamicSeed(seed);

  if (world.stressModeCount > 0) {
    spawnStressWave(world, world.stressModeCount);
  }
  if (world.juiceDemo) {
    spawnJuiceDemoRoster(world);
  }
  if (world.vfxDemo) {
    setupVfxDemo(world);
  }
  if (world.forceBoss) {
    spawnBossSafely(world, 0.35);
    world.events.bossAlert = true;
  }
  if (world.stressModeCount === 0 && !world.juiceDemo && !world.motionDemo && !world.vfxDemo) {
    spawnBreakable(world, 'crate', 165, -75);
  }
}

export function togglePause(world: WorldSimState): void {
  if (world.phase === 'playing') {
    world.phase = 'paused';
  } else if (world.phase === 'paused') {
    world.phase = 'playing';
  }
}

export function refreshActiveSynergies(world: WorldSimState): void {
  const next = evaluateActiveSynergies(world.weapons, world.passives, world.heroDef.id);
  for (const syn of next) {
    if (!world.activeSynergies.includes(syn)) {
      world.events.unlockedSynergy = syn;
      pushFx(world, 'levelup', world.hero.x, world.hero.y, 1.25, false);
    }
  }
  world.activeSynergies = next;
}

const OBSTACLE_SCRATCH: ObstacleCircle[] = [];

function resolveActorObstacles(
  x: number,
  y: number,
  actorRadius: number,
  obstacles: ObstacleCircle[],
): { x: number; y: number } {
  let rx = x;
  let ry = y;
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i]!;
    const dx = rx - ob.x;
    const dy = ry - ob.y;
    const minDist = actorRadius + ob.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-4) {
        const push = minDist - dist;
        rx += (dx / dist) * push;
        ry += (dy / dist) * push;
      } else {
        rx += minDist;
      }
    }
  }
  return { x: rx, y: ry };
}

/**
 * Post-modal safety buffer when returning from level-up or chest screens:
 * grants 0.45s invulnerability and gently pushes enemies within 110px away.
 */
export function applyPostModalBuffer(world: WorldSimState): void {
  world.hero.damageInvulnRemaining = Math.max(world.hero.damageInvulnRemaining, 0.45);
  const hx = world.hero.x;
  const hy = world.hero.y;
  const e = world.enemies;
  for (let i = 0; i < e.activeCount; i++) {
    const id = e.activeIds[i]!;
    const dx = e.x[id]! - hx;
    const dy = e.y[id]! - hy;
    const dist = Math.hypot(dx, dy);
    if (dist < 110) {
      const ang = dist > 1e-3 ? Math.atan2(dy, dx) : (id % 8) * (Math.PI / 4);
      const pushDist = 118;
      e.x[id] = hx + Math.cos(ang) * pushDist;
      e.y[id] = hy + Math.sin(ang) * pushDist;
      e.prevX[id] = e.x[id]!;
      e.prevY[id] = e.y[id]!;
    }
  }
}

export function switchPendingEvolutionWeapon(world: WorldSimState, wid: WeaponId): boolean {
  if (world.phase !== 'levelup') return false;
  if (!canEvolveWeapon(wid, world.weapons, world.evolutions, world.evolveCharms)) {
    return false;
  }
  const evoPair = buildEvolutionPairOptions(wid, world.language);
  const existingThird = world.pendingUpgradeChoices[2];
  if (existingThird && existingThird.kind !== 'evolution') {
    world.pendingUpgradeChoices = [evoPair[0]!, evoPair[1]!, existingThird];
  } else {
    const fresh = pickThreeUpgrades(
      world.weapons,
      world.passives,
      () => nextRand(world),
      world.evolutions,
      world.evolveCharms,
      world.language,
      wid,
      world.heroDef.id,
    );
    world.pendingUpgradeChoices = fresh;
  }
  world.selectedEvoWeapon = wid;
  return true;
}

export function selectUpgradeChoice(world: WorldSimState, index: number): boolean {
  if (world.phase !== 'levelup') return false;
  const choice = world.pendingUpgradeChoices[index];
  if (!choice) return false;

  if (choice.kind === 'evolution' && choice.weaponId) {
    const evoId = choice.id as EvolutionId;
    world.evolutions[choice.weaponId] = evoId;
    world.evolveCharms = Math.max(0, world.evolveCharms - 1);
    world.events.evolvedId = evoId;
    pushFx(world, 'levelup', world.hero.x, world.hero.y, 1.4, false);
  } else if (choice.kind === 'weapon') {
    const wid = choice.id as WeaponId;
    world.weapons[wid] = Math.min(choice.maxLevel, (world.weapons[wid] ?? 0) + 1);
  } else if (choice.kind === 'fallback') {
    if (choice.id === 'fallback_heal') {
      world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + Math.round(world.hero.maxHp * 0.3));
    } else if (choice.id === 'fallback_power') {
      world.fallbackDamageBonus += 1;
    } else if (choice.id === 'fallback_stardust') {
      world.chestStardustBonus += 30;
    }
  } else {
    const pid = choice.id as PassiveId;
    world.passives[pid] = Math.min(choice.maxLevel, (world.passives[pid] ?? 0) + 1);
  }

  refreshActiveSynergies(world);
  world.pendingUpgradeChoices = [];
  world.selectedEvoWeapon = null;
  world.phase = 'playing';
  applyPostModalBuffer(world);
  return true;
}

export function rollPendingChestReward(world: WorldSimState): PendingChestReward {
  const startWid = world.heroDef.startingWeapon;
  const order: WeaponId[] = [
    ...WEAPON_IDS.filter((w) => (world.weapons[w] ?? 0) === 0),
    startWid,
    ...WEAPON_IDS.filter((w) => w !== startWid),
  ];
  let weaponUpgrade: { weaponId: WeaponId; newLevel: number } | null = null;
  for (const wid of order) {
    const cur = world.weapons[wid] ?? 0;
    if (cur < 5) {
      weaponUpgrade = { weaponId: wid, newLevel: cur + 1 };
      break;
    }
  }
  const fromBoss = world.chest.fromBoss;
  const grantedCharm = fromBoss || nextRand(world) < ELITE_CHEST_CHARM_CHANCE;
  return {
    stardust: 50,
    healAmount: Math.round(world.hero.maxHp * 0.2),
    weaponUpgrade,
    stardustInsteadOfWeapon: weaponUpgrade ? 0 : 30,
    grantedCharm,
    fromBoss,
  };
}

export function claimChestReward(world: WorldSimState): void {
  if (world.phase !== 'chest') return;
  const reward = world.pendingChestReward ?? rollPendingChestReward(world);
  world.chestStardustBonus += reward.stardust + reward.stardustInsteadOfWeapon;
  world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + reward.healAmount);
  if (reward.weaponUpgrade) {
    world.weapons[reward.weaponUpgrade.weaponId] = reward.weaponUpgrade.newLevel;
  }
  if (reward.grantedCharm) {
    world.evolveCharms += 1;
  }
  world.pendingChestReward = null;
  refreshActiveSynergies(world);
  world.phase = 'playing';
  applyPostModalBuffer(world);
}

export function getDamageMultiplier(world: WorldSimState): number {
  return 1 + world.shopLevels.damage * 0.1 + world.fallbackDamageBonus * 0.08;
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
  // Synergy: 灵力回流 — combo reaching Lv.5 heals 1 HP and reduces dash cooldown by 0.5s
  if (
    world.pickupCombo === 5 &&
    world.activeSynergies.includes('syn_spirit_reflow')
  ) {
    world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + 1);
    world.hero.dashCooldownRemaining = Math.max(0, world.hero.dashCooldownRemaining - 0.5);
    world.events.synergyTriggered = 'syn_spirit_reflow';
    spawnDamageNumber(world, world.hero.x, world.hero.y - 28, 1, 0x76ff8f, false);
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

export function triggerMikoDivineSeal(world: WorldSimState): void {
  const hero = world.hero;
  const e = world.enemies;
  const p = world.projectiles;
  const purgeR = 135 * (1 + world.heroDef.aoeBonus);
  const clearProjR = 155 * (1 + world.heroDef.aoeBonus);
  for (let i = p.activeCount - 1; i >= 0; i--) {
    const pid = p.activeIds[i]!;
    const kind = p.kind[pid]!;
    if (kind !== PROJ_ENEMY_WATER && kind !== PROJ_BOSS_ORB) continue;
    if (Math.hypot(p.x[pid]! - hero.x, p.y[pid]! - hero.y) <= clearProjR) {
      p.free(pid);
    }
  }
  const sealDmg = Math.round(55 * getDamageMultiplier(world));
  for (let i = e.activeCount - 1; i >= 0; i--) {
    const eid = e.activeIds[i]!;
    const dx = e.x[eid]! - hero.x;
    const dy = e.y[eid]! - hero.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= purgeR + e.radius[eid]!) {
      const kx = dist > 1 ? dx / dist : 1;
      const ky = dist > 1 ? dy / dist : 0;
      hitEnemy(world, eid, sealDmg, kx, ky, 210, 0x3df5ff, false, 'fire_burst', false, true, 'synergy');
    }
  }
  if (world.boss.active && Math.hypot(world.boss.x - hero.x, world.boss.y - hero.y) <= purgeR + BOSS_ONI.radius) {
    hitBoss(world, sealDmg, 0x3df5ff, false, 'synergy');
  }
  world.purgeRings.push({ x: hero.x, y: hero.y - 12, radius: purgeR, life: 0.45, maxLife: 0.45, color: 0x3df5ff });
  if (world.purgeRings.length > 10) world.purgeRings.shift();
  world.events.synergyTriggered = 'syn_miko_divine_seal';
  pushFx(world, 'lightning', hero.x, hero.y - 14, 1.35, false);
}

export function triggerRoninIaidoRecall(world: WorldSimState): void {
  const p = world.projectiles;
  for (let i = 0; i < p.activeCount; i++) {
    const pid = p.activeIds[i]!;
    if (p.kind[pid] === PROJ_BLADE) {
      p.boomerangReturning[pid] = 1;
      p.evoTag[pid] = 4; // recalled blade: guaranteed CRIT + synergy DPS attribution
      p.lastHitEnemy[pid] = -1;
      p.life[pid] = Math.max(p.life[pid]!, 0.85);
      p.speed[pid] = Math.max(p.speed[pid]!, 460) * 1.15;
    }
  }
  world.weaponCooldowns.w_blade = Math.max(0, world.weaponCooldowns.w_blade - 0.45);
  world.purgeRings.push({ x: world.hero.x, y: world.hero.y - 12, radius: 96, life: 0.36, maxLife: 0.36, color: 0xffd36b });
  if (world.purgeRings.length > 10) world.purgeRings.shift();
  world.events.synergyTriggered = 'syn_ronin_iaido_recall';
}

export function triggerPerfectDodge(world: WorldSimState): void {
  world.bulletTimeRemaining = 0.6;
  world.timeScale = 0.25;
  const ultGain = Math.round(40 * (1 + world.heroDef.perfectDodgeUltBonus));
  world.ultCharge = Math.min(100, world.ultCharge + ultGain);
  world.perfectDodgeCount += 1;
  world.perfectDodgeTriggeredThisDash = true;
  world.perfectDodgeOriginX = world.hero.x;
  world.perfectDodgeOriginY = world.hero.y;
  world.events.perfectDodge = true;
  world.shakeIntensity = Math.max(world.shakeIntensity, 5.5);
  pushFx(world, 'lightning', world.hero.x, world.hero.y - 16, 1.35, false);

  // Encirclement breach bonus via Perfect Dodge
  for (const ring of world.encirclementRings) {
    if (!ring.rewardClaimed) {
      ring.rewardClaimed = true;
      world.ultCharge = Math.min(100, world.ultCharge + 25);
      world.breachSpeedBoostTimer = 1.2;
      world.events.breachDodge = true;
      break;
    }
  }

  // Synergy: 残影追击 — spawn afterimage clone at origin that fires primary weapon volley
  if (world.activeSynergies.includes('syn_afterimage_volley')) {
    const cx = world.hero.x;
    const cy = world.hero.y;
    world.afterimageClones.push({
      x: cx,
      y: cy,
      facing: world.hero.facing,
      life: 1.25,
      maxLife: 1.25,
    });
    fireTalismanVolleyFrom(world, cx, cy, 'synergy');
    world.events.synergyTriggered = 'syn_afterimage_volley';
  }
  if (world.activeSynergies.includes('syn_miko_divine_seal')) {
    triggerMikoDivineSeal(world);
  }
  if (world.activeSynergies.includes('syn_ronin_iaido_recall')) {
    triggerRoninIaidoRecall(world);
  }
}

export function checkPerfectDodgeOnDash(world: WorldSimState): boolean {
  if (world.perfectDodgeTriggeredThisDash) return false;
  const p = world.projectiles;
  const e = world.enemies;
  const hero = world.hero;
  const detectPad = 28;

  // 1. Enemy & Boss projectiles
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

  // 2. Any melee / elite / diving enemy within radius + 28px
  for (let i = 0; i < e.activeCount; i++) {
    const id = e.activeIds[i]!;
    const dx = e.x[id]! - hero.x;
    const dy = e.y[id]! - hero.y;
    const threshold = hero.radius + e.radius[id]! + detectPad;
    if (dx * dx + dy * dy <= threshold * threshold) {
      triggerPerfectDodge(world);
      return true;
    }
  }

  // 3. Boss body or Boss slam telegraph ring edge
  if (world.boss.active) {
    const bdx = world.boss.x - hero.x;
    const bdy = world.boss.y - hero.y;
    const bodyThresh = hero.radius + BOSS_ONI.radius + detectPad;
    if (bdx * bdx + bdy * bdy <= bodyThresh * bodyThresh) {
      triggerPerfectDodge(world);
      return true;
    }
    if (world.boss.aiState === 'slam_windup') {
      const sdx = world.boss.slamX - hero.x;
      const sdy = world.boss.slamY - hero.y;
      const slamThresh = world.boss.slamRadius + hero.radius + detectPad;
      if (sdx * sdx + sdy * sdy <= slamThresh * slamThresh) {
        triggerPerfectDodge(world);
        return true;
      }
    }
  }
  return false;
}

export function triggerUltimate(world: WorldSimState): boolean {
  if (world.phase !== 'playing' || world.ultCharge < 100) return false;
  world.ultCharge = 0;
  world.events.ultimate = true;
  world.shakeIntensity = Math.max(world.shakeIntensity, 16);
  world.hitStopRemaining = Math.max(world.hitStopRemaining, 0.12);
  world.ultOriginX = world.hero.x;
  world.ultOriginY = world.hero.y;

  const baseDmg = Math.round(180 * getDamageMultiplier(world) * (1 + world.passives.p_spirit * 0.18));
  const e = world.enemies;
  const hero = world.hero;

  // Clear enemy projectiles first for all 3 heroes
  for (let i = world.projectiles.activeCount - 1; i >= 0; i--) {
    const pid = world.projectiles.activeIds[i]!;
    const kind = world.projectiles.kind[pid]!;
    if (kind === PROJ_ENEMY_WATER || kind === PROJ_BOSS_ORB) {
      world.projectiles.free(pid);
    }
  }

  if (world.heroDef.id === 'hero_ronin') {
    world.ultAnimTimer = 0.95;
    hero.invulnRemaining = Math.max(hero.invulnRemaining, 0.65);
    const dmg = Math.round(baseDmg * 1.25);
    for (let i = e.activeCount - 1; i >= 0; i--) {
      const eid = e.activeIds[i]!;
      const dx = e.x[eid]! - hero.x;
      const dy = e.y[eid]! - hero.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 600) {
        const kx = dist > 1 ? dx / dist : 1;
        const ky = dist > 1 ? dy / dist : 0;
        hitEnemy(world, eid, dmg, kx, ky, 290, 0x5efce8, false, 'hit', true, true, 'ultimate');
      }
    }
    if (world.boss.active) {
      hitBoss(world, Math.round(baseDmg * 1.55), 0x5efce8, true, 'ultimate');
    }

    world.ultSlashBeams.length = 0;
    for (let k = 0; k < 12; k++) {
      const ang = (k / 12) * Math.PI + (k % 2 === 0 ? 0.18 : -0.22);
      const offX = ((k % 5) - 2) * 145 + (nextRand(world) - 0.5) * 90;
      const offY = ((Math.floor(k / 3) % 4) - 1.5) * 110 + (nextRand(world) - 0.5) * 70;
      const len = 340 + nextRand(world) * 180;
      const cx = hero.x + offX;
      const cy = hero.y + offY;
      world.ultSlashBeams.push({
        x1: cx - Math.cos(ang) * len,
        y1: cy - Math.sin(ang) * len,
        x2: cx + Math.cos(ang) * len,
        y2: cy + Math.sin(ang) * len,
        life: 0.75,
        maxLife: 0.75,
        width: 10 + (k % 3) * 4,
      });
    }
    pushFx(world, 'lightning', hero.x, hero.y - 20, 2.1, false);
    pushFx(world, 'lightning', hero.x + 110, hero.y - 40, 1.5, false);
    pushFx(world, 'lightning', hero.x - 110, hero.y + 30, 1.5, true);
    return true;
  }

  if (world.heroDef.id === 'hero_kitsune') {
    world.ultAnimTimer = 1.1;
    const dmg = Math.round(baseDmg * 0.95);
    for (let i = e.activeCount - 1; i >= 0; i--) {
      const eid = e.activeIds[i]!;
      const dx = e.x[eid]! - hero.x;
      const dy = e.y[eid]! - hero.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 580) {
        const kx = dist > 1 ? dx / dist : 1;
        const ky = dist > 1 ? dy / dist : 0;
        const killed = hitEnemy(world, eid, dmg, kx, ky, 220, 0x3df5ff, false, 'fire_burst', true, false, 'ultimate');
        if (!killed && e.active[eid] === 1) {
          e.burnTimer[eid] = Math.max(e.burnTimer[eid]!, 4.0);
          e.burnTickCd[eid] = Math.min(e.burnTickCd[eid]! > 0 ? e.burnTickCd[eid]! : 0.45, 0.45);
        }
      }
    }
    if (world.boss.active) {
      hitBoss(world, Math.round(baseDmg * 1.3), 0x3df5ff, true, 'ultimate');
    }

    world.ultMeteors.length = 0;
    for (let m = 0; m < 14; m++) {
      const ang = (m / 14) * Math.PI * 2 + nextRand(world) * 0.25;
      const dist = 75 + nextRand(world) * 280;
      const mx = hero.x + Math.cos(ang) * dist;
      const my = hero.y + Math.sin(ang) * dist * 0.8;
      const life = 0.55 + (m % 4) * 0.12;
      world.ultMeteors.push({
        x: mx,
        y: my,
        startY: my - (240 + nextRand(world) * 140),
        life,
        maxLife: life,
        radius: 26 + (m % 3) * 6,
      });
    }

    const zoneRadius = Math.round(105 * (1 + world.heroDef.aoeBonus));
    const zoneDmg = Math.round(22 * getDamageMultiplier(world));
    for (let z = 0; z < 3; z++) {
      const zAng = (z / 3) * Math.PI * 2 + 0.3;
      const zDist = 145;
      world.heroBurnZones.push({
        x: hero.x + Math.cos(zAng) * zDist,
        y: hero.y + Math.sin(zAng) * zDist,
        radius: zoneRadius,
        life: 3.5,
        maxLife: 3.5,
        tickCd: 0.15,
        damage: zoneDmg,
      });
    }
    if (world.heroBurnZones.length > 6) {
      world.heroBurnZones.splice(0, world.heroBurnZones.length - 6);
    }

    pushFx(world, 'fire_burst', hero.x, hero.y - 10, 2.3, false);
    pushFx(world, 'lightning', hero.x + 85, hero.y - 25, 1.4, false);
    return true;
  }

  // Default: hero_miko ("百鬼祓除")
  world.ultAnimTimer = 1.05;
  for (let i = e.activeCount - 1; i >= 0; i--) {
    const eid = e.activeIds[i]!;
    const dx = e.x[eid]! - hero.x;
    const dy = e.y[eid]! - hero.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 560) {
      const kx = dist > 1 ? dx / dist : 1;
      const ky = dist > 1 ? dy / dist : 0;
      hitEnemy(world, eid, baseDmg, kx, ky, 260, 0xffd36b, false, 'hit', true, true, 'ultimate');
    }
  }

  if (world.boss.active) {
    hitBoss(world, baseDmg * 1.4, 0xffd36b, true, 'ultimate');
  }

  pushFx(world, 'fire_burst', hero.x, hero.y - 10, 2.2, false);
  pushFx(world, 'lightning', hero.x + 70, hero.y - 20, 1.5, false);
  pushFx(world, 'lightning', hero.x - 70, hero.y - 20, 1.5, true);
  return true;
}

export function spawnBossSafely(world: WorldSimState, angle = 0.35): void {
  const diff = getDifficultyConfig(world.difficulty);
  spawnBossState(world.boss, world.hero.x, world.hero.y, angle, diff.bossHp);
  world.bossIntroTimer = 1.5;
  world.hero.damageInvulnRemaining = Math.max(world.hero.damageInvulnRemaining, 1.5);

  // Push any close-range mobs out to >= 200px so Boss intro never causes a spawn-on-face death
  const hx = world.hero.x;
  const hy = world.hero.y;
  const e = world.enemies;
  for (let i = 0; i < e.activeCount; i++) {
    const id = e.activeIds[i]!;
    const dx = e.x[id]! - hx;
    const dy = e.y[id]! - hy;
    const dist = Math.hypot(dx, dy);
    if (dist < 180) {
      const ang = dist > 1e-3 ? Math.atan2(dy, dx) : (id % 8) * (Math.PI / 4);
      e.x[id] = hx + Math.cos(ang) * 200;
      e.y[id] = hy + Math.sin(ang) * 200;
      e.prevX[id] = e.x[id]!;
      e.prevY[id] = e.y[id]!;
    }
  }
}

function resolveHeroDamageLabels(key: string): {
  nameZh: string;
  nameEn: string;
  tipZh: string;
  tipEn: string;
} {
  switch (key) {
    case 'boss_fire_zone':
      return {
        nameZh: '赤鬼·业火焚地阵',
        nameEn: 'Aka-Oni Fire Ring',
        tipZh: '赤鬼重锤留下的绯红业火圈会持续灼烧，看清红圈边界及时横向滑步脱离！',
        tipEn: 'Sidestep out of Aka-Oni crimson fire rings quickly to avoid burn ticks.',
      };
    case 'boss_slam':
      return {
        nameZh: '赤鬼·裂地重锤',
        nameEn: 'Aka-Oni Ground Slam',
        tipZh: '红圈蓄力缩满前使用 Space 冲刺穿过边缘，可触发完美闪避并反打！',
        tipEn: 'Dash through the slam telegraph edge right before impact for a Perfect Dodge.',
      };
    case 'boss_orb':
      return {
        nameZh: '赤鬼·鬼火连弹',
        nameEn: 'Aka-Oni Hellfire Volley',
        tipZh: '赤鬼散射弹幕间距较大，贴近横向绕圈或用奥义清屏即可化解。',
        tipEn: 'Strafe perpendicular to Aka-Oni volleys or clear bullets with your Ultimate.',
      };
    case 'e_noh_mask':
      return {
        nameZh: '素面妖·鬼影突袭',
        nameEn: 'Noh Phantom Ambush',
        tipZh: '留意前方地面红色缩环与幻影落点预兆，提前变向可避开伏击！',
        tipEn: 'Watch the crimson phantom landing telegraph ahead of your path and steer away.',
      };
    case 'e_tengu':
      return {
        nameZh: '赤焰天狗·俯冲猛袭',
        nameEn: 'Flame Tengu Dive',
        tipZh: '看到红色箭头连线预兆时立刻垂直于箭头方向冲刺！',
        tipEn: 'Dash perpendicular to the crimson chevron dive line when Flame Tengu locks on.',
      };
    case 'e_skeleton':
      return {
        nameZh: '白骨武士·重斩裂波',
        nameEn: 'Bone Samurai Cleave',
        tipZh: '白骨武士蓄力红圈前摇明显，保持中距离风筝或绕背输出。',
        tipEn: 'Kite outside Bone Samurai cleave circles during its windup.',
      };
    case 'enemy_proj':
      return {
        nameZh: '妖魔毒弹幕',
        nameEn: 'Yokai Venom Volley',
        tipZh: '河童与精英环弹均有紫红黑边高亮，利用 Space 擦弹可直接充能奥义！',
        tipEn: 'Graze highlighted dark-purple yokai orbs with Space to charge your Ultimate.',
      };
    default:
      return {
        nameZh: key === 'melee' ? '妖魔近身围攻' : '百鬼夜行合击',
        nameEn: key === 'melee' ? 'Yokai Melee Swarm' : 'Yokai Swarm Impact',
        tipZh: '尸潮围拢时留意脚下蓝金定位圈，保留 Space 冲刺朝包围缺口突围！',
        tipEn: 'Watch your foot locator ring and save Space dash to break out through swarm gaps.',
      };
  }
}

export function damageHero(
  world: WorldSimState,
  amount: number,
  source: HeroDamageSourceInfo = { key: 'unknown' },
): void {
  if (world.phase !== 'playing' || amount <= 0) return;
  if (isHeroInvulnerable(world.hero)) return;

  const diff = getDifficultyConfig(world.difficulty);
  const finalAmount = Math.max(1, Math.round(amount * diff.damageMult));

  const labels = resolveHeroDamageLabels(source.key);
  const nameZh = source.nameZh ?? labels.nameZh;
  const nameEn = source.nameEn ?? labels.nameEn;
  const srcX = source.x ?? world.hero.x;
  const srcY = source.y ?? world.hero.y;
  world.recentHits.push({
    sourceKey: source.key,
    nameZh,
    nameEn,
    amount: finalAmount,
    timestamp: world.elapsedSec,
    x: srcX,
    y: srcY,
  });
  const cutoff = world.elapsedSec - 3.0;
  while (world.recentHits.length > 0 && world.recentHits[0]!.timestamp < cutoff) {
    world.recentHits.shift();
  }

  world.hero.hp = Math.max(0, world.hero.hp - finalAmount);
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

    let recent3sDamage = 0;
    for (const h of world.recentHits) recent3sDamage += h.amount;
    world.deathRecap = {
      killerKey: source.key,
      killerNameZh: nameZh,
      killerNameEn: nameEn,
      fatalDamage: finalAmount,
      recent3sDamage,
      recent3sHits: world.recentHits.length,
      killerX: srcX,
      killerY: srcY,
      tipZh: labels.tipZh,
      tipEn: labels.tipEn,
    };

    world.lastRunStardust =
      computeStardustEarned(world.kills, world.elapsedSec, world.boss.defeated, world.difficulty) +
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
  opts?: { isElite?: boolean; isMini?: boolean; isCharmDropper?: boolean; speedScale?: number },
): number {
  const id = world.enemies.alloc();
  if (id === -1) return -1;
  const def = ENEMIES[kind];
  const e = world.enemies;
  const isElite = Boolean(opts?.isElite);
  const isMini = Boolean(opts?.isMini);
  const isCharmDropper = Boolean(opts?.isCharmDropper);
  const diff = getDifficultyConfig(world.difficulty);

  const hpMult = (isCharmDropper ? 5.5 : isElite ? 3.2 : isMini ? 0.45 : 1.0) * diff.hpMult;
  const spdMult = (isElite ? 1.14 : isMini ? 1.15 : 1.0) * (opts?.speedScale ?? 1) * diff.speedMult;
  const radMult = isCharmDropper ? 1.65 : isElite ? 1.3 : isMini ? 0.72 : 1.0;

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
  e.stateTimer[id] =
    kind === 'e_noh_mask'
      ? 2.2
      : kind === 'e_tengu'
        ? 1.7
        : kind === 'e_faceless'
          ? 2.4
          : 0.4 + nextRand(world) * 1.1;
  e.flashTimer[id] = 0;
  e.squashTimer[id] = 0;
  e.foxHitCd[id] = 0;
  e.orbitDir[id] = nextRand(world) > 0.5 ? 1 : -1;
  e.isElite[id] = isElite ? 1 : 0;
  e.isMini[id] = isMini ? 1 : 0;
  e.isCharmDropper[id] = isCharmDropper ? 1 : 0;
  e.aiState[id] = 0;
  e.alpha[id] = 1;
  e.targetX[id] = x;
  e.targetY[id] = y;
  e.eliteRingCd[id] = 2.4 + nextRand(world) * 1.4;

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

function setupVfxDemo(world: WorldSimState): void {
  world.weapons.w_talisman = 5;
  world.weapons.w_blade = 5;
  world.weapons.w_kitsune_ring = 5;
  world.evolutions.w_talisman = 'evo_talisman_rain';
  world.evolutions.w_blade = 'evo_blade_ring';
  world.evolutions.w_kitsune_ring = 'evo_kitsune_thunder';
  world.passives.p_fan = 1;
  world.passives.p_spirit = 2;
  world.ultCharge = 100;
  world.weaponCooldowns.w_talisman = 0;

  // Outer ring of yokai at 210..275px so inner Yin-Yang Taijitu, Wind Blade Ring, Talisman Rain & outer Thunder Kitsune chains stay crisp & unclogged
  const ringCount = 12;
  for (let i = 0; i < ringCount; i++) {
    const ang = (i / ringCount) * Math.PI * 2;
    const dist = i % 2 === 0 ? 215 : 275;
    const def = ENEMY_LIST[i % 4]!;
    spawnEnemy(world, def.kind, Math.cos(ang) * dist, Math.sin(ang) * dist, 18, {
      isElite: i % 4 === 0,
    });
  }
  world.ultAnimTimer = 0.88;
  world.ultOriginX = 0;
  world.ultOriginY = 0;
  world.chainLightningArcs.push(
    { x1: 145, y1: -35, x2: 235, y2: -115, life: 0.45 },
    { x1: 235, y1: -115, x2: 265, y2: 45, life: 0.45 },
    { x1: -145, y1: 35, x2: -245, y2: -85, life: 0.45 },
    { x1: -175, y1: -15, x2: -240, y2: 120, life: 0.45 },
  );
  world.baguaBursts.push(
    { x: 215, y: 0, life: 0.48, maxLife: 0.48, color: 0x3df5ff },
    { x: -215, y: 0, life: 0.48, maxLife: 0.48, color: 0x3df5ff },
  );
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
  damageSource: DamageSourceId = 'w_talisman',
): void {
  if (!world.boss.active) return;
  const critChance = 0.14 + world.heroDef.critBonus;
  const isCrit = forceCrit || nextRand(world) < critChance;
  const finalDmg = isCrit ? Math.round(damage * 1.75) : Math.round(damage);
  if (isCrit) world.critCount += 1;
  world.damageBySource[damageSource] += finalDmg;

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
    world.chest.fromBoss = true;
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
  allowBurn = true,
  damageSource: DamageSourceId = 'w_talisman',
): boolean {
  const e = world.enemies;
  if (e.active[enemyId] === 0) return false;

  const def = ENEMY_LIST[e.kind[enemyId]!]!;
  const isElite = e.isElite[enemyId] === 1;
  const critChance = 0.14 + world.heroDef.critBonus;
  const isCrit = forceCrit || nextRand(world) < critChance;
  const finalDmg = isCrit ? Math.round(damage * 1.75) : Math.round(damage);
  if (isCrit) world.critCount += 1;
  world.damageBySource[damageSource] += finalDmg;

  const knockImpulse = computeKnockbackImpulse(knockStrength, def, isElite);

  e.hp[enemyId] = e.hp[enemyId]! - finalDmg;
  e.flashTimer[enemyId] = 0.072; // 4 frames at 60Hz
  e.squashTimer[enemyId] = 0.16;
  e.knockVx[enemyId] = e.knockVx[enemyId]! + knockDirX * knockImpulse;
  e.knockVy[enemyId] = e.knockVy[enemyId]! + knockDirY * knockImpulse;

  if (
    allowBurn &&
    e.hp[enemyId]! > 0 &&
    world.heroDef.burnChance > 0 &&
    nextRand(world) < world.heroDef.burnChance
  ) {
    e.burnTimer[enemyId] = Math.max(e.burnTimer[enemyId]!, 3.0);
    e.burnTickCd[enemyId] =
      e.burnTickCd[enemyId]! > 0 ? Math.min(e.burnTickCd[enemyId]!, 0.5) : 0.5;
  }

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
    const wasCharmDropper = e.isCharmDropper[enemyId] === 1;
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

    // Drop Crimson Pill: 100% on Wisp King, 28% on normal elites, 0.4% on normal enemies
    if (wasCharmDropper) {
      spawnPickup(world, 'evolve_charm', ex - 16, ey);
      spawnPickup(world, 'heal_pill', ex + 14, ey);
    } else if (isElite) {
      if (nextRand(world) < ELITE_HEAL_DROP_CHANCE) {
        spawnPickup(world, 'heal_pill', ex + 14, ey);
      }
    } else if (rollNormalEnemyHealDrop(nextRand(world))) {
      spawnPickup(world, 'heal_pill', ex, ey);
    }

    // Ordinary elite chest: 12% chance with >= 45s cooldown
    if (
      isElite &&
      !world.chest.active &&
      world.eliteChestCooldown <= 0 &&
      nextRand(world) < ELITE_CHEST_DROP_CHANCE
    ) {
      world.chest.active = true;
      world.chest.fromBoss = false;
      world.chest.x = ex;
      world.chest.y = ey;
      world.chest.bobPhase = 0;
      world.eliteChestCooldown = ELITE_CHEST_COOLDOWN_SEC;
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
  world.events.pickedKind = null;
  world.events.unlockedSynergy = null;
  world.events.evolvedId = null;
  world.events.synergyTriggered = null;
  world.events.wispKingAlert = false;
  world.events.victoryAlert = false;
  world.events.breachAlert = false;
  world.events.breachDodge = false;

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

  if (world.victorySlowMoTimer > 0) {
    world.victorySlowMoTimer = Math.max(0, world.victorySlowMoTimer - dt);
    world.timeScale = 0.25;
    if (world.victorySlowMoTimer === 0) {
      world.victory = true;
      world.lastRunStardust =
        computeStardustEarned(world.kills, world.elapsedSec, true, world.difficulty) +
        world.chestStardustBonus +
        120;
      world.phase = 'gameover';
      return;
    }
  } else if (world.bossIntroTimer > 0) {
    world.bossIntroTimer = Math.max(0, world.bossIntroTimer - dt);
    world.timeScale = 0.35;
  } else if (world.bulletTimeRemaining > 0) {
    world.bulletTimeRemaining = Math.max(0, world.bulletTimeRemaining - dt);
    world.timeScale = world.bulletTimeRemaining > 0 ? 0.25 : 1;
  } else {
    world.timeScale = 1;
  }

  const enemyDt = dt * world.timeScale;

  if (world.breachSpeedBoostTimer > 0) {
    world.breachSpeedBoostTimer = Math.max(0, world.breachSpeedBoostTimer - dt);
  }
  const prevSquash = world.hero.squashEventId;
  const speedMult =
    (1 + world.passives.p_haste * (PASSIVE_HASTE_SPD_PCT / 100) + world.shopLevels.speed * 0.06) *
    (world.bulletTimeRemaining > 0 ? 1.15 : 1) *
    (world.breachSpeedBoostTimer > 0 ? 1.25 : 1);

  let effectiveInput = input;
  if (world.motionDemo) {
    // Choreographed figure-8 -> stop -> 180-deg reverse -> dash cycle (2.6s)
    const t = world.elapsedSec % 2.6;
    let mx = 0;
    let my = 0;
    let dash = false;
    if (t < 0.85) {
      const ang = (t / 0.85) * Math.PI * 2;
      mx = Math.cos(ang);
      my = Math.sin(ang * 2) * 0.75;
    } else if (t < 1.2) {
      mx = 0;
      my = 0;
    } else if (t < 1.55) {
      mx = 1;
      my = -0.18;
    } else if (t < 1.9) {
      mx = -1;
      my = 0.2;
    } else if (t < 2.25) {
      mx = 1;
      my = 0;
      if (t >= 1.92 && t < 1.96) dash = true;
    }
    const mag = Math.min(1, Math.hypot(mx, my));
    effectiveInput = {
      moveX: mag > 1e-4 ? mx / mag : 0,
      moveY: mag > 1e-4 ? my / mag : 0,
      magnitude: mag,
      dash,
      ult: false,
    };
  }

  stepHeroSim(world.hero, world.heroDef, effectiveInput, dt, speedMult);
  // Prop base collision: active when walking, bypassed cleanly while dashing
  if (!world.motionDemo && world.hero.dashRemaining <= 0) {
    queryObstaclesAround(world.hero.x, world.hero.y, 120, OBSTACLE_SCRATCH);
    const resolved = resolveActorObstacles(
      world.hero.x,
      world.hero.y,
      world.hero.radius,
      OBSTACLE_SCRATCH,
    );
    world.hero.x = resolved.x;
    world.hero.y = resolved.y;
  }
  if (
    world.hero.squashEventId !== prevSquash &&
    (world.hero.lastSquashEvent === 'dash' || world.hero.lastSquashEvent === 'dash_windup')
  ) {
    world.events.dashed = true;
    world.perfectDodgeWindowTimer = 0.22;
    world.perfectDodgeTriggeredThisDash = false;
    pushFx(world, 'dash', world.hero.x, world.hero.y - 10, 0.9, world.hero.facing < 0);
  }

  // Yoruha trait: spawn 1 piercing Inkshadow Crescent Slash when dash activates
  if (
    world.hero.squashEventId !== prevSquash &&
    world.hero.lastSquashEvent === 'dash' &&
    world.heroDef.dashSlash
  ) {
    const pid = world.projectiles.alloc();
    if (pid !== -1) {
      const p = world.projectiles;
      const dx = world.hero.dashDirX;
      const dy = world.hero.dashDirY;
      p.kind[pid] = PROJ_BLADE;
      p.level[pid] = 6;
      p.x[pid] = world.hero.x;
      p.y[pid] = world.hero.y - 14;
      p.prevX[pid] = world.hero.x;
      p.prevY[pid] = world.hero.y - 14;
      p.vx[pid] = dx * 620;
      p.vy[pid] = dy * 620;
      p.speed[pid] = 620;
      p.damage[pid] = Math.round(28 * getDamageMultiplier(world));
      p.radius[pid] = 26;
      p.life[pid] = 0.45;
      p.maxLife[pid] = 0.45;
      p.pierce[pid] = 8;
      p.targetId[pid] = -1;
      p.lastHitEnemy[pid] = -1;
      p.spin[pid] = Math.atan2(dy, dx);
      p.boomerangReturning[pid] = 0;
      p.evoTag[pid] = 3;
      world.events.fired = true;
    }
  }

  // Ronin synergy: dash landing recalls all boomerang blades
  if (
    world.hero.squashEventId !== prevSquash &&
    world.hero.lastSquashEvent === 'dash_land' &&
    world.activeSynergies.includes('syn_ronin_iaido_recall')
  ) {
    triggerRoninIaidoRecall(world);
  }

  // Encirclement Breach Gap dash check (crossing gap sector while dashing)
  if (world.hero.dashRemaining > 0 && world.encirclementRings.length > 0) {
    for (const ring of world.encirclementRings) {
      if (ring.rewardClaimed) continue;
      const dxR = world.hero.x - ring.x;
      const dyR = world.hero.y - ring.y;
      const distR = Math.hypot(dxR, dyR);
      if (distR >= ring.radius * 0.55) {
        let diffAng = Math.atan2(dyR, dxR) - ring.gapAngle;
        while (diffAng > Math.PI) diffAng -= Math.PI * 2;
        while (diffAng < -Math.PI) diffAng += Math.PI * 2;
        if (Math.abs(diffAng) <= ring.gapHalfRad + 0.16) {
          ring.rewardClaimed = true;
          world.ultCharge = Math.min(100, world.ultCharge + 25);
          world.breachSpeedBoostTimer = 1.2;
          world.events.breachDodge = true;
          pushFx(world, 'lightning', world.hero.x, world.hero.y - 12, 1.35, false);
          break;
        }
      }
    }
  }

  if (world.perfectDodgeWindowTimer > 0) {
    world.perfectDodgeWindowTimer = Math.max(0, world.perfectDodgeWindowTimer - dt);
    checkPerfectDodgeOnDash(world);
  }

  if (input.ult) {
    triggerUltimate(world);
  }

  if (world.motionDemo) {
    world.elapsedSec += dt;
    world.tickCount += 1;
    return;
  }

  // 2:00 Node: Guaranteed Elite "Crimson Wisp King" carrying Evolve Charm
  if (
    !world.wispKingSpawned &&
    world.elapsedSec >= WISP_KING_TIME_SEC &&
    world.stressModeCount === 0 &&
    !world.juiceDemo
  ) {
    world.wispKingSpawned = true;
    spawnEnemy(world, 'e_tengu', world.hero.x + 260, world.hero.y - 90, 1.4, {
      isElite: true,
      isCharmDropper: true,
    });
    world.events.wispKingAlert = true;
    world.shakeIntensity = Math.max(world.shakeIntensity, 5);
  }

  // 5:00 Node: Boss Aka-Oni with 1.5s cinematic intro & anti-spawn-camp protection
  if (!world.boss.spawned && world.elapsedSec >= BOSS_SPAWN_SEC && world.stressModeCount === 0 && !world.juiceDemo) {
    spawnBossSafely(world, 0.35);
    world.events.bossAlert = true;
    world.shakeIntensity = Math.max(world.shakeIntensity, 10);
  }

  // 9:00, 9:25, 9:40 Finale Encirclement Rings (52° Breach Gap)
  if (world.stressModeCount === 0 && !world.juiceDemo) {
    const thresholds = [540, 565, 580];
    while (
      world.encirclementStage < thresholds.length &&
      world.elapsedSec >= thresholds[world.encirclementStage]!
    ) {
      const stageIdx = world.encirclementStage++;
      const totalSlots = 18 + stageIdx * 2; // 18, 20, 22
      const ringRadius = 330;
      const gapAngle = nextRand(world) * Math.PI * 2;
      const gapHalfRad = (26 * Math.PI) / 180; // 52° breach gap
      const phase = getWavePhaseAt(world.elapsedSec);
      const ringKinds: EnemyKind[] = ['e_skeleton', 'e_noh_mask', 'e_tengu', 'e_faceless'];
      for (let k = 0; k < totalSlots; k++) {
        const ang = (k / totalSlots) * Math.PI * 2;
        let diffA = ang - gapAngle;
        while (diffA > Math.PI) diffA -= Math.PI * 2;
        while (diffA < -Math.PI) diffA += Math.PI * 2;
        if (Math.abs(diffA) < gapHalfRad) continue;
        const kind = ringKinds[k % ringKinds.length]!;
        spawnEnemy(
          world,
          kind,
          world.hero.x + Math.cos(ang) * ringRadius,
          world.hero.y + Math.sin(ang) * ringRadius,
          phase.hpScale,
          { isElite: k === 0, speedScale: phase.speedScale },
        );
      }
      world.encirclementRings.push({
        x: world.hero.x,
        y: world.hero.y,
        radius: ringRadius,
        gapAngle,
        gapHalfRad,
        life: 12,
        maxLife: 12,
        rewardClaimed: false,
      });
      if (world.encirclementRings.length > 3) world.encirclementRings.shift();
      world.events.breachAlert = true;
      world.shakeIntensity = Math.max(world.shakeIntensity, 6.5);
    }
  }

  // 10:00 Node: Victory Slow-Mo Purge -> Settlement
  if (
    world.victorySlowMoTimer <= 0 &&
    !world.victory &&
    world.elapsedSec >= VICTORY_TIME_SEC &&
    world.stressModeCount === 0 &&
    !world.juiceDemo
  ) {
    world.victorySlowMoTimer = 1.8;
    world.events.victoryAlert = true;
    world.shakeIntensity = Math.max(world.shakeIntensity, 8);
    pushFx(world, 'levelup', world.hero.x, world.hero.y, 2.2, false);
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
  stepBreakables(world, dt);
  stepPickups(world, dt);
  stepGems(world, dt);
  stepTransientVfx(world, dt);

  if (world.stressModeCount > 0) {
    stepWaveSpawning(world, dt);
  }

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
  const is8mHordeLeader = world.elapsedSec >= 480 && hordeActive;
  const eliteRoll = is8mHordeLeader || shouldSpawnElite(world.elapsedSec, nextRand(world));

  for (let i = 0; i < entry.clusterSize; i++) {
    if (world.enemies.activeCount >= maxActive) break;
    const jitterAngle = baseAngle + (i - entry.clusterSize * 0.5) * 0.18;
    const jitterDist = spawnDist + (nextRand(world) - 0.5) * 45;
    const sx = world.hero.x + Math.cos(jitterAngle) * jitterDist;
    const sy = world.hero.y + Math.sin(jitterAngle) * jitterDist;
    const isElite = i === 0 && eliteRoll;
    spawnEnemy(world, entry.kind, sx, sy, phase.hpScale, {
      isElite,
      speedScale: phase.speedScale,
    });
  }
}

function fireTalismanVolleyFrom(
  world: WorldSimState,
  originX: number,
  originY: number,
  damageSource: DamageSourceId = 'w_talisman',
): boolean {
  const wLv = Math.max(1, world.weapons.w_talisman);
  const evo = world.evolutions.w_talisman;
  const stats = computeWeaponStats('w_talisman', wLv, world.passives, evo);
  const dmgMult = getDamageMultiplier(world);
  const e = world.enemies;

  let targetX = 0;
  let targetY = 0;
  let targetEid = -1;
  let hasTarget = false;

  if (world.boss.active) {
    const bd = Math.hypot(world.boss.x - originX, world.boss.y - originY);
    if (bd < 580) {
      targetX = world.boss.x;
      targetY = world.boss.y;
      hasTarget = true;
    }
  }

  const nearest = world.enemyHash.findNearest(
    originX,
    originY,
    540,
    (id) => e.x[id]!,
    (id) => e.y[id]!,
  );
  if (nearest !== -1) {
    const nd = Math.hypot(e.x[nearest]! - originX, e.y[nearest]! - originY);
    if (!hasTarget || nd < Math.hypot(targetX - originX, targetY - originY)) {
      targetEid = nearest;
      targetX = e.x[nearest]!;
      targetY = e.y[nearest]!;
      hasTarget = true;
    }
  }

  if (!hasTarget) return false;

  const baseAngle = Math.atan2(targetY - originY, targetX - originX);
  const spreadStep = evo === 'evo_talisman_rain' ? 0.16 : 0.22;
  const evoTag =
    damageSource === 'synergy'
      ? 5
      : evo === 'evo_talisman_rain'
        ? 1
        : evo === 'evo_talisman_pierce'
          ? 2
          : 0;
  for (let i = 0; i < stats.count; i++) {
    const spread = (i - (stats.count - 1) * 0.5) * spreadStep;
    const ang = baseAngle + spread;
    const pid = world.projectiles.alloc();
    if (pid === -1) break;
    const p = world.projectiles;
    const spdScale = evoTag === 1 ? 0.85 + (i % 3) * 0.14 : 1.0;
    p.kind[pid] = PROJ_TALISMAN;
    p.level[pid] = evo ? 6 : wLv;
    p.x[pid] = originX + Math.cos(ang) * 14;
    p.y[pid] = originY - 16 + Math.sin(ang) * 14;
    p.prevX[pid] = p.x[pid]!;
    p.prevY[pid] = p.y[pid]!;
    p.vx[pid] = Math.cos(ang) * stats.speedOrRadius * spdScale;
    p.vy[pid] = Math.sin(ang) * stats.speedOrRadius * spdScale;
    p.speed[pid] = stats.speedOrRadius * spdScale;
    p.damage[pid] = Math.round(stats.damage * dmgMult);
    p.radius[pid] = (evo === 'evo_talisman_pierce' ? 15 : 9 + (wLv - 1) * 1.2);
    p.life[pid] = evo === 'evo_talisman_pierce' ? 1.85 : 1.6;
    p.maxLife[pid] = p.life[pid]!;
    p.pierce[pid] = stats.pierce;
    p.targetId[pid] = evoTag === 1 && i > 0 ? -1 : targetEid;
    p.lastHitEnemy[pid] = -1;
    p.spin[pid] = ang;
    p.boomerangReturning[pid] = 0;
    p.evoTag[pid] = evoTag;
  }
  return true;
}

function stepWeapons(world: WorldSimState, dt: number): void {
  const hero = world.hero;
  const e = world.enemies;
  const dmgMult = getDamageMultiplier(world);
  const cdMult = getCooldownMultiplier(world);

  // Synergy: 风雷聚妖 — pulls nearby enemies inward every 6s
  if (world.activeSynergies.includes('syn_wind_thunder_pull')) {
    world.windThunderPullTimer -= dt;
    if (world.windThunderPullTimer <= 0) {
      world.windThunderPullTimer = 6.0;
      world.vortexPulseTimer = 0.55;
      world.events.synergyTriggered = 'syn_wind_thunder_pull';
      pushFx(world, 'lightning', hero.x, hero.y - 12, 1.5, false);
      for (let i = 0; i < e.activeCount; i++) {
        const eid = e.activeIds[i]!;
        const dx = hero.x - e.x[eid]!;
        const dy = hero.y - e.y[eid]!;
        const dist = Math.hypot(dx, dy);
        if (dist > 45 && dist <= 360) {
          e.knockVx[eid] = e.knockVx[eid]! + (dx / dist) * 340;
          e.knockVy[eid] = e.knockVy[eid]! + (dy / dist) * 340;
        }
      }
    }
  }

  if (world.weapons.w_talisman > 0) {
    const wLv = world.weapons.w_talisman;
    const stats = computeWeaponStats('w_talisman', wLv, world.passives, world.evolutions.w_talisman);
    world.weaponCooldowns.w_talisman -= dt;
    if (world.weaponCooldowns.w_talisman <= 0) {
      if (fireTalismanVolleyFrom(world, hero.x, hero.y)) {
        world.weaponCooldowns.w_talisman = stats.cooldown * cdMult;
        world.events.fired = true;
        world.talismanVolleyCount += 1;
        if (
          world.activeSynergies.includes('syn_miko_divine_seal') &&
          world.talismanVolleyCount % 6 === 0
        ) {
          triggerMikoDivineSeal(world);
        }
      } else {
        world.weaponCooldowns.w_talisman = 0.1;
      }
    }
  }

  if (world.weapons.w_blade > 0) {
    const wLv = world.weapons.w_blade;
    const evoBlade = world.evolutions.w_blade;
    const stats = computeWeaponStats('w_blade', wLv, world.passives, evoBlade);

    if (evoBlade === 'evo_blade_ring') {
      // Evolution A: 风刃环 — permanent orbiting wind blades around hero
      const aoeMult = 1 + world.heroDef.aoeBonus;
      world.bladeRingAngle = (world.bladeRingAngle + 5.2 * dt) % (Math.PI * 2);
      const orbitR = stats.speedOrRadius * aoeMult;
      const hitR = 22 * aoeMult;
      const dmg = Math.round(stats.damage * dmgMult);
      for (let k = 0; k < stats.count; k++) {
        const ang = world.bladeRingAngle + (k / stats.count) * Math.PI * 2;
        const bx = hero.x + Math.cos(ang) * orbitR;
        const by = hero.y - 14 + Math.sin(ang) * orbitR;
        const hitCount = world.enemyHash.queryRadius(
          bx,
          by,
          Math.ceil(hitR + 14),
          (id) => e.x[id]!,
          (id) => e.y[id]!,
          QUERY_SCRATCH,
        );
        for (let h = 0; h < hitCount; h++) {
          const eid = QUERY_SCRATCH[h]!;
          if (e.foxHitCd[eid]! > 0) continue;
          const dx = e.x[eid]! - bx;
          const dy = e.y[eid]! - by;
          if (Math.hypot(dx, dy) <= hitR + e.radius[eid]!) {
            e.foxHitCd[eid] = 0.25 * cdMult;
            const bdist = Math.max(1, Math.hypot(e.x[eid]! - hero.x, e.y[eid]! - hero.y));
            hitEnemy(
              world,
              eid,
              dmg,
              (e.x[eid]! - hero.x) / bdist,
              (e.y[eid]! - hero.y) / bdist,
              150,
              0x3df5ff,
              true,
              'hit',
              false,
              true,
              'w_blade',
            );
          }
        }
        if (world.boss.active && world.boss.foxHitCd <= 0) {
          if (Math.hypot(world.boss.x - bx, world.boss.y - 14 - by) <= 22 + BOSS_ONI.radius) {
            world.boss.foxHitCd = 0.28 * cdMult;
            hitBoss(world, dmg, 0x3df5ff, false, 'w_blade');
          }
        }
      }
    } else {
      // Standard Boomerang or Evolution B: 疾风斩
      if (evoBlade === 'evo_blade_gale' && hero.dashRemaining > 0 && hero.dashWindupRemaining <= 0) {
        world.dashTrailTimer -= dt;
        if (world.dashTrailTimer <= 0) {
          world.dashTrailTimer = 0.045;
          const pid = world.projectiles.alloc();
          if (pid !== -1) {
            const p = world.projectiles;
            p.kind[pid] = PROJ_BLADE;
            p.level[pid] = 6;
            p.x[pid] = hero.x;
            p.y[pid] = hero.y - 14;
            p.prevX[pid] = hero.x;
            p.prevY[pid] = hero.y - 14;
            p.vx[pid] = hero.dashDirX * 140;
            p.vy[pid] = hero.dashDirY * 140;
            p.speed[pid] = 140;
            p.damage[pid] = Math.round(stats.damage * dmgMult * 1.15);
            p.radius[pid] = 32;
            p.life[pid] = 0.55;
            p.maxLife[pid] = 0.55;
            p.pierce[pid] = 99;
            p.targetId[pid] = -1;
            p.lastHitEnemy[pid] = -1;
            p.spin[pid] = Math.atan2(hero.dashDirY, hero.dashDirX);
            p.boomerangReturning[pid] = 0;
            p.evoTag[pid] = 3;
          }
        }
      }

      world.weaponCooldowns.w_blade -= dt;
      if (world.weaponCooldowns.w_blade <= 0) {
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
          p.level[pid] = evoBlade ? 6 : wLv;
          p.x[pid] = hero.x;
          p.y[pid] = hero.y - 14;
          p.prevX[pid] = hero.x;
          p.prevY[pid] = hero.y - 14;
          p.vx[pid] = Math.cos(ang) * stats.speedOrRadius;
          p.vy[pid] = Math.sin(ang) * stats.speedOrRadius;
          p.speed[pid] = stats.speedOrRadius;
          p.damage[pid] = Math.round(stats.damage * dmgMult);
          p.radius[pid] = (evoBlade === 'evo_blade_gale' ? 24 : 16 + (wLv - 1) * 2);
          p.life[pid] = 1.4;
          p.maxLife[pid] = 1.4;
          p.pierce[pid] = stats.pierce;
          p.targetId[pid] = -1;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = 0;
          p.boomerangReturning[pid] = 0;
          p.evoTag[pid] = evoBlade === 'evo_blade_gale' ? 3 : 0;
        }
        world.events.fired = true;
      }
    }
  }

  if (world.weapons.w_kitsune_ring > 0) {
    const wLv = world.weapons.w_kitsune_ring;
    const evoFox = world.evolutions.w_kitsune_ring;
    const stats = computeWeaponStats('w_kitsune_ring', wLv, world.passives, evoFox);
    const angularSpeed = 3.2 + wLv * 0.35 + (evoFox ? 0.8 : 0);
    world.foxfireAngle = (world.foxfireAngle + angularSpeed * dt) % (Math.PI * 2);

    const aoeMult = 1 + world.heroDef.aoeBonus;
    const orbitRadius = stats.speedOrRadius * aoeMult;
    const orbRadius = (evoFox === 'evo_kitsune_nine' ? 20 : 12 + (wLv - 1) * 1.5) * aoeMult;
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
          const ex = e.x[eid]!;
          const ey = e.y[eid]!;
          const bdist = Math.max(1, Math.hypot(ex - hero.x, ey - hero.y));
          const kx = (ex - hero.x) / bdist;
          const ky = (ey - hero.y) / bdist;
          hitEnemy(
            world,
            eid,
            dmg,
            kx,
            ky,
            140,
            evoFox === 'evo_kitsune_thunder' ? 0xc084fc : 0xffd36b,
            true,
            'lightning',
            (wLv === 5 || Boolean(evoFox)) && nextRand(world) < 0.25,
            true,
            'w_kitsune_ring',
          );

          // Hero synergy: 妖火·焚天爆 — Foxfire hitting burning foe triggers 95px cyan-gold detonation & spreads 2.5s burn
          if (
            world.activeSynergies.includes('syn_kitsune_foxfire_detonate') &&
            e.active[eid] === 1 &&
            e.burnTimer[eid]! > 0 &&
            e.detonateCd[eid]! <= 0
          ) {
            e.detonateCd[eid] = 0.9;
            const detRadius = 95 * (1 + world.heroDef.aoeBonus);
            const detDmg = Math.round(dmg * 1.15);
            world.purgeRings.push({
              x: ex,
              y: ey - 10,
              radius: detRadius,
              life: 0.36,
              maxLife: 0.36,
              color: 0xffd36b,
            });
            if (world.purgeRings.length > 10) world.purgeRings.shift();
            world.events.synergyTriggered = 'syn_kitsune_foxfire_detonate';
            const detCount = world.enemyHash.queryRadius(
              ex,
              ey,
              detRadius + 16,
              (nid) => e.x[nid]!,
              (nid) => e.y[nid]!,
              QUERY_SCRATCH,
            );
            for (let d = 0; d < detCount; d++) {
              const did = QUERY_SCRATCH[d]!;
              if (e.active[did] === 0) continue;
              if (Math.hypot(e.x[did]! - ex, e.y[did]! - ey) <= detRadius + e.radius[did]!) {
                const killedDet = hitEnemy(
                  world,
                  did,
                  detDmg,
                  0,
                  0,
                  45,
                  0x3df5ff,
                  false,
                  'fire_burst',
                  false,
                  false,
                  'synergy',
                );
                if (!killedDet && e.active[did] === 1) {
                  e.burnTimer[did] = Math.max(e.burnTimer[did]!, 2.5);
                  e.burnTickCd[did] =
                    e.burnTickCd[did]! > 0 ? Math.min(e.burnTickCd[did]!, 0.5) : 0.5;
                }
              }
            }
          }

          // Evolution B: 雷狐 — chain lightning jump to up to 3 nearby enemies
          if (evoFox === 'evo_kitsune_thunder') {
            let prevX = ex;
            let prevY = ey - 14;
            const chainCount = world.enemyHash.queryRadius(
              ex,
              ey,
              190,
              (nid) => e.x[nid]!,
              (nid) => e.y[nid]!,
              QUERY_SCRATCH,
            );
            let jumps = 0;
            for (let c = 0; c < chainCount && jumps < 3; c++) {
              const cid = QUERY_SCRATCH[c]!;
              if (cid === eid || e.active[cid] === 0) continue;
              const cx = e.x[cid]!;
              const cy = e.y[cid]!;
              world.chainLightningArcs.push({
                x1: prevX,
                y1: prevY,
                x2: cx,
                y2: cy - 14,
                life: 0.14,
              });
              hitEnemy(world, cid, Math.round(dmg * 0.75), 0, 0, 40, 0x3df5ff, false, 'lightning', false, true, 'w_kitsune_ring');
              prevX = cx;
              prevY = cy - 14;
              jumps++;
            }
          }
        }
      }

      if (world.boss.active && world.boss.foxHitCd <= 0) {
        const bdx = world.boss.x - ox;
        const bdy = world.boss.y - 14 - oy;
        if (Math.hypot(bdx, bdy) <= orbRadius + BOSS_ONI.radius) {
          world.boss.foxHitCd = stats.cooldown * cdMult;
          hitBoss(world, dmg, 0xffd36b, false, 'w_kitsune_ring');
        }
      }

      const bk = world.breakables;
      for (let bi = bk.activeCount - 1; bi >= 0; bi--) {
        const bid = bk.activeIds[bi]!;
        if (bk.flashTimer[bid]! > 0) continue;
        const bdx = bk.x[bid]! - ox;
        const bdy = bk.y[bid]! - 12 - oy;
        if (bdx * bdx + bdy * bdy <= (orbRadius + 18) * (orbRadius + 18)) {
          hitBreakable(world, bid, 1);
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
          const steer = Math.min(1, (p.evoTag[id] === 1 ? 2.4 : 9.5) * stepDt);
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

    if (!isEnemyProj) {
      const slot = p.trailHead[id]!;
      p.trailX[id * TRAIL_NODES + slot] = p.prevX[id]!;
      p.trailY[id * TRAIL_NODES + slot] = p.prevY[id]!;
      p.trailHead[id] = (slot + 1) % TRAIL_NODES;
      if (p.trailCount[id]! < TRAIL_NODES) {
        p.trailCount[id] = p.trailCount[id]! + 1;
      }
    }

    if (isEnemyProj) {
      const dx = p.x[id]! - hero.x;
      const dy = p.y[id]! - (hero.y - 14);
      const hitR = p.radius[id]! + hero.radius;
      if (dx * dx + dy * dy <= hitR * hitR) {
        damageHero(world, p.damage[id]!, {
          key: kind === PROJ_BOSS_ORB ? 'boss_orb' : 'enemy_proj',
          x: p.x[id]!,
          y: p.y[id]!,
        });
        p.free(id);
      }
      continue;
    }

    if (world.boss.active && p.lastHitEnemy[id] !== -999) {
      const bdx = world.boss.x - p.x[id]!;
      const bdy = world.boss.y - 18 - p.y[id]!;
      const br = p.radius[id]! + BOSS_ONI.radius;
      if (bdx * bdx + bdy * bdy <= br * br) {
        const bossMult = p.evoTag[id] === 2 ? 1.5 : 1.0; // Demonbreaker +50% vs Boss
        const isRecalled = kind === PROJ_BLADE && p.evoTag[id] === 4;
        const isAfterimage = kind === PROJ_TALISMAN && p.evoTag[id] === 5;
        const dmgSrc: DamageSourceId =
          isRecalled || isAfterimage
            ? 'synergy'
            : kind === PROJ_TALISMAN
              ? 'w_talisman'
              : 'w_blade';
        hitBoss(
          world,
          Math.round(p.damage[id]! * bossMult),
          kind === PROJ_TALISMAN ? 0xffd36b : 0x3df5ff,
          isRecalled,
          dmgSrc,
        );
        p.lastHitEnemy[id] = -999;
        p.pierce[id] = p.pierce[id]! - 1;
        if (p.pierce[id]! <= 0) {
          p.free(id);
          continue;
        }
      }
    }

    const pr = p.radius[id]!;
    let consumed = false;
    const bk = world.breakables;
    for (let bi = bk.activeCount - 1; bi >= 0; bi--) {
      const bid = bk.activeIds[bi]!;
      const bdx = bk.x[bid]! - p.x[id]!;
      const bdy = bk.y[bid]! - 12 - p.y[id]!;
      const brSum = pr + 18;
      if (bdx * bdx + bdy * bdy <= brSum * brSum) {
        hitBreakable(world, bid, 1);
        p.pierce[id] = p.pierce[id]! - 1;
        if (p.pierce[id]! <= 0) {
          p.free(id);
          consumed = true;
          break;
        }
      }
    }
    if (consumed) continue;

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
        const evoTag = p.evoTag[id]!;
        const isEliteTarget = e.isElite[eid] === 1;
        const dmgScale = evoTag === 2 && isEliteTarget ? 1.5 : 1.0; // Demonbreaker +50% vs Elite
        const isRecalled = kind === PROJ_BLADE && evoTag === 4;
        const isAfterimage = kind === PROJ_TALISMAN && evoTag === 5;
        const dmgSrc: DamageSourceId =
          isRecalled || isAfterimage
            ? 'synergy'
            : kind === PROJ_TALISMAN
              ? 'w_talisman'
              : 'w_blade';
        const color = evoTag === 2 || isRecalled ? 0xffd36b : kind === PROJ_TALISMAN ? 0xf3f6ff : 0x3df5ff;
        const fx: FxKind = kind === PROJ_TALISMAN ? 'fire_burst' : 'hit';
        hitEnemy(
          world,
          eid,
          Math.round(p.damage[id]! * dmgScale),
          kx,
          ky,
          165,
          color,
          true,
          fx,
          isRecalled,
          true,
          dmgSrc,
        );

        // Evolution A: 千符雨 — AoE burst + Bagua rune ring on hit
        if (evoTag === 1) {
          if (world.baguaBursts.length < 16) {
            world.baguaBursts.push({
              x: p.x[id]!,
              y: p.y[id]!,
              life: 0.42,
              maxLife: 0.42,
              color: 0x3df5ff,
            });
          }
          const splashCount = world.enemyHash.queryRadius(
            p.x[id]!,
            p.y[id]!,
            68 * (1 + world.heroDef.aoeBonus),
            (sid) => e.x[sid]!,
            (sid) => e.y[sid]!,
            QUERY_SCRATCH,
          );
          const splashDmg = Math.max(4, Math.round(p.damage[id]! * 0.65));
          for (let s = 0; s < splashCount; s++) {
            const sid = QUERY_SCRATCH[s]!;
            if (sid !== eid && e.active[sid] === 1) {
              hitEnemy(world, sid, splashDmg, kx, ky, 70, 0x3df5ff, false, 'fire_burst', false, true, dmgSrc);
            }
          }
        } else if (evoTag === 2 && world.baguaBursts.length < 16) {
          world.baguaBursts.push({
            x: p.x[id]!,
            y: p.y[id]!,
            life: 0.36,
            maxLife: 0.36,
            color: 0xffd36b,
          });
        }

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
  const highDensity = e.activeCount >= 220;
  if (!world.motionDemo) {
    queryObstaclesAround(hero.x, hero.y, 560, OBSTACLE_SCRATCH);
  } else {
    OBSTACLE_SCRATCH.length = 0;
  }

  for (let i = e.activeCount - 1; i >= 0; i--) {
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
    if (e.detonateCd[id]! > 0) {
      e.detonateCd[id] = Math.max(0, e.detonateCd[id]! - dt);
    }
    if (e.burnTimer[id]! > 0) {
      e.burnTimer[id] = Math.max(0, e.burnTimer[id]! - dt);
      e.burnTickCd[id] = e.burnTickCd[id]! - dt;
      if (e.burnTickCd[id]! <= 0) {
        e.burnTickCd[id] = 0.5;
        const burnDmg = Math.round((8 + world.level * 2) * getDamageMultiplier(world));
        const killed = hitEnemy(
          world,
          id,
          burnDmg,
          0,
          0,
          0,
          0x3df5ff,
          false,
          'fire_burst',
          false,
          false,
          world.heroDef.id === 'hero_kitsune' ? 'w_kitsune_ring' : 'ultimate',
        );
        if (killed || e.active[id] === 0) continue;
      }
    }

    const def = ENEMY_LIST[e.kind[id]!]!;
    e.phase[id] = (e.phase[id]! + 5.5 * dt) % (Math.PI * 2);

    const dx = hero.x - e.x[id]!;
    const dy = hero.y - e.y[id]!;
    const dist = Math.hypot(dx, dy) || 1;
    const dirX = dx / dist;
    const dirY = dy / dist;

    const diff = getDifficultyConfig(world.difficulty);

    // Elite periodic 8-direction slow ring barrage (10-direction in Shura)
    if (e.isElite[id] === 1) {
      e.eliteRingCd[id] = e.eliteRingCd[id]! - dt;
      if (e.eliteRingCd[id]! <= 0 && dist < 440) {
        e.eliteRingCd[id] = 4.2;
        const ringCount = 8 + diff.projectileBonus * 2;
        for (let rk = 0; rk < ringCount; rk++) {
          const rAng = (rk / ringCount) * Math.PI * 2;
          const pid = world.projectiles.alloc();
          if (pid === -1) break;
          const p = world.projectiles;
          p.kind[pid] = PROJ_ENEMY_WATER;
          p.level[pid] = 1;
          p.x[pid] = e.x[id]!;
          p.y[pid] = e.y[id]! - 12;
          p.prevX[pid] = e.x[id]!;
          p.prevY[pid] = e.y[id]! - 12;
          p.vx[pid] = Math.cos(rAng) * 145;
          p.vy[pid] = Math.sin(rAng) * 145;
          p.speed[pid] = 145;
          p.damage[pid] = 11;
          p.radius[pid] = 6.5;
          p.life[pid] = 2.8;
          p.maxLife[pid] = 2.8;
          p.pierce[pid] = 1;
          p.targetId[pid] = -1;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = rAng;
          p.boomerangReturning[pid] = 0;
        }
      }
    }

    if (def.behavior === 'chase') {
      e.vx[id] = dirX * e.speed[id]!;
      e.vy[id] = dirY * e.speed[id]!;
      e.alpha[id] = 1;
    } else if (def.behavior === 'heavy_chase') {
      // 白骨小鬼: heavy chase + 0.55s cleave warning ring when close
      e.alpha[id] = 1;
      if (e.aiState[id] === 0) {
        e.vx[id] = dirX * e.speed[id]!;
        e.vy[id] = dirY * e.speed[id]!;
        e.stateTimer[id] = Math.max(0, e.stateTimer[id]! - dt);
        if (dist < 85 && e.stateTimer[id]! <= 0) {
          e.aiState[id] = 1;
          e.stateTimer[id] = 0.55;
          e.targetX[id] = e.x[id]!;
          e.targetY[id] = e.y[id]!;
        }
      } else {
        e.vx[id] = 0;
        e.vy[id] = 0;
        e.stateTimer[id] = e.stateTimer[id]! - dt;
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 0;
          e.stateTimer[id] = 2.1;
          if (Math.hypot(hero.x - e.x[id]!, hero.y - e.y[id]!) <= 78 + hero.radius) {
            damageHero(world, def.contactDamage, {
              key: 'e_skeleton',
              nameZh: `${def.name}·重斩`,
              nameEn: `${def.nameEn} Cleave`,
              x: e.x[id]!,
              y: e.y[id]!,
            });
          }
          pushFx(world, 'hit', e.x[id]!, e.y[id]!, 1.35, false);
        }
      }
    } else if (def.behavior === 'split_chase') {
      // 毒河童: chases + spits periodic venom orb
      e.vx[id] = dirX * e.speed[id]!;
      e.vy[id] = dirY * e.speed[id]!;
      e.alpha[id] = 1;
      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.stateTimer[id]! <= 0 && dist < 350) {
        e.stateTimer[id] = 2.6;
        const pid = world.projectiles.alloc();
        if (pid !== -1) {
          const p = world.projectiles;
          p.kind[pid] = PROJ_ENEMY_WATER;
          p.level[pid] = 1;
          p.x[pid] = e.x[id]!;
          p.y[pid] = e.y[id]! - 12;
          p.prevX[pid] = e.x[id]!;
          p.prevY[pid] = e.y[id]! - 12;
          p.vx[pid] = dirX * 185;
          p.vy[pid] = dirY * 185;
          p.speed[pid] = 185;
          p.damage[pid] = 11;
          p.radius[pid] = 6.5;
          p.life[pid] = 2.4;
          p.maxLife[pid] = 2.4;
          p.pierce[pid] = 1;
          p.targetId[pid] = -1;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = 0;
          p.boomerangReturning[pid] = 0;
        }
      }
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
      if (e.stateTimer[id]! <= 0 && dist < 360) {
        e.stateTimer[id] = 2.15;
        // 3-way water orb fan (4-way in Shura)
        const baseAng = Math.atan2(dirY, dirX);
        const fanShots = 3 + diff.projectileBonus;
        const spreadStep = 0.24;
        for (let f = 0; f < fanShots; f++) {
          const ang = baseAng + (f - (fanShots - 1) * 0.5) * spreadStep;
          const pid = world.projectiles.alloc();
          if (pid === -1) break;
          const p = world.projectiles;
          p.kind[pid] = PROJ_ENEMY_WATER;
          p.level[pid] = 1;
          p.x[pid] = e.x[id]!;
          p.y[pid] = e.y[id]! - 12;
          p.prevX[pid] = e.x[id]!;
          p.prevY[pid] = e.y[id]! - 12;
          p.vx[pid] = Math.cos(ang) * 195;
          p.vy[pid] = Math.sin(ang) * 195;
          p.speed[pid] = 195;
          p.damage[pid] = 10;
          p.radius[pid] = 6;
          p.life[pid] = 2.4;
          p.maxLife[pid] = 2.4;
          p.pierce[pid] = 1;
          p.targetId[pid] = -1;
          p.lastHitEnemy[pid] = -1;
          p.spin[pid] = ang;
          p.boomerangReturning[pid] = 0;
        }
      }
    } else if (def.behavior === 'stealth_blink') {
      // 素伞妖: stealths & blinks 180px ahead of hero's movement path with 0.55s ground red-circle telegraph
      e.stateTimer[id] = e.stateTimer[id]! - dt;
      if (e.aiState[id] === 0) {
        e.alpha[id] = 1;
        e.vx[id] = dirX * e.speed[id]!;
        e.vy[id] = dirY * e.speed[id]!;
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 1;
          e.stateTimer[id] = 1.25;
          e.alpha[id] = 0.15;
        }
      } else if (e.aiState[id] === 1) {
        e.alpha[id] = 0.15;
        e.vx[id] = dirX * e.speed[id]! * 1.1;
        e.vy[id] = dirY * e.speed[id]! * 1.1;
        if (e.stateTimer[id]! <= 0.55) {
          const hSpd = Math.hypot(hero.vx, hero.vy);
          const fwdX = hSpd > 20 ? hero.vx / hSpd : hero.facing;
          const fwdY = hSpd > 20 ? hero.vy / hSpd : 0;
          e.targetX[id] = hero.x + fwdX * 180;
          e.targetY[id] = hero.y + fwdY * 180;
          e.stateTimer[id] = 0.55;
          e.aiState[id] = 2; // 0.55s blink warning circle ahead of hero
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
      // 赤焰鬼火: orbit -> 0.65s bold crimson telegraph line -> high-speed 450px/s dive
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
          e.aiState[id] = 1;
          e.stateTimer[id] = 0.65;
          e.targetX[id] = hero.x + dirX * 120;
          e.targetY[id] = hero.y + dirY * 120;
        }
      } else if (e.aiState[id] === 1) {
        e.vx[id] = 0;
        e.vy[id] = 0;
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 2;
          e.stateTimer[id] = 0.72;
          const ddx = e.targetX[id]! - e.x[id]!;
          const ddy = e.targetY[id]! - e.y[id]!;
          const dlen = Math.hypot(ddx, ddy) || 1;
          e.vx[id] = (ddx / dlen) * 450;
          e.vy[id] = (ddy / dlen) * 450;
        }
      } else {
        if (e.stateTimer[id]! <= 0) {
          e.aiState[id] = 0;
          e.stateTimer[id] = 1.9 + nextRand(world) * 0.7;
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

    if (
      OBSTACLE_SCRATCH.length > 0 &&
      def.behavior !== 'orbit_swarm' &&
      def.behavior !== 'swoop_dive' &&
      dist <= 520
    ) {
      const res = resolveActorObstacles(e.x[id]!, e.y[id]!, e.radius[id]!, OBSTACLE_SCRATCH);
      e.x[id] = res.x;
      e.y[id] = res.y;
    }

    if (e.aiState[id] !== 2 || def.behavior !== 'stealth_blink') {
      const contactR = e.radius[id]! + hero.radius - 2;
      const hdx = hero.x - e.x[id]!;
      const hdy = hero.y - e.y[id]!;
      if (hdx * hdx + hdy * hdy <= contactR * contactR) {
        const key =
          def.kind === 'e_noh_mask' || def.kind === 'e_tengu' || def.kind === 'e_skeleton'
            ? def.kind
            : 'melee';
        damageHero(world, def.contactDamage, {
          key,
          nameZh: `${def.name}近战`,
          nameEn: `${def.nameEn} Contact`,
          x: e.x[id]!,
          y: e.y[id]!,
        });
      }
    }
  }
}

function stepBoss(world: WorldSimState, dt: number): void {
  // Step persistent 4-second burning fire rings even if Boss moved/died
  for (let i = world.bossFireZones.length - 1; i >= 0; i--) {
    const fz = world.bossFireZones[i]!;
    fz.life -= dt;
    fz.tickCd -= dt;
    if (fz.life <= 0) {
      world.bossFireZones.splice(i, 1);
      continue;
    }
    if (fz.tickCd <= 0) {
      fz.tickCd = 0.65;
      const dist = Math.hypot(world.hero.x - fz.x, world.hero.y - fz.y);
      if (dist <= fz.radius + world.hero.radius * 0.5) {
        damageHero(world, 12, { key: 'boss_fire_zone', x: fz.x, y: fz.y });
      }
    }
  }

  if (!world.boss.active) return;
  if (world.bossIntroTimer > 0) return;

  const diff = getDifficultyConfig(world.difficulty);

  stepBossState(world.boss, world.hero.x, world.hero.y, dt, {
    onSlamImpact: (sx, sy, radius, damage) => {
      world.shakeIntensity = Math.max(world.shakeIntensity, 12);
      pushFx(world, 'fire_burst', sx, sy, 1.8, false);
      if (world.bossFireZones.length < 6) {
        world.bossFireZones.push({
          x: sx,
          y: sy,
          radius,
          life: 4.0,
          maxLife: 4.0,
          tickCd: 0.6,
        });
      }
      const dist = Math.hypot(world.hero.x - sx, world.hero.y - sy);
      if (dist <= radius + world.hero.radius * 0.5) {
        damageHero(world, damage, { key: 'boss_slam', x: sx, y: sy });
      }
    },
    onFireFan: (bx, by, tx, ty, count) => {
      const baseAngle = Math.atan2(ty - by, tx - bx);
      const totalCount = count + diff.projectileBonus * 2;
      const spread = world.boss.phase === 2 ? 1.48 : 1.25;
      for (let i = 0; i < totalCount; i++) {
        const ang =
          totalCount <= 1
            ? baseAngle
            : baseAngle - spread * 0.5 + (i / (totalCount - 1)) * spread;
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
    damageHero(world, BOSS_ONI.contactDamage, {
      key: 'boss_slam',
      nameZh: '赤鬼·躯体冲撞',
      nameEn: 'Aka-Oni Body Slam',
      x: world.boss.x,
      y: world.boss.y,
    });
  }
}

function stepChest(world: WorldSimState, dt: number): void {
  if (!world.chest.active) return;
  world.chest.bobPhase = (world.chest.bobPhase + 4 * dt) % (Math.PI * 2);
  const dx = world.hero.x - world.chest.x;
  const dy = world.hero.y - world.chest.y;
  if (dx * dx + dy * dy <= 34 * 34) {
    world.chest.active = false;
    world.pendingChestReward = rollPendingChestReward(world);
    world.phase = 'chest';
    world.events.leveledUp = true;
    pushFx(world, 'pickup', world.chest.x, world.chest.y, 1.5, false);
  }
}

function stepGems(world: WorldSimState, dt: number): void {
  const g = world.gems;
  const hero = world.hero;
  const magnetRadius =
    88 *
    (1 +
      world.passives.p_magatama * (PASSIVE_MAGATAMA_RADIUS_PCT / 100) +
      world.shopLevels.pickup * 0.2) *
    (1 + world.heroDef.pickupRangeBonus);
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
        const choices = pickThreeUpgrades(
          world.weapons,
          world.passives,
          () => nextRand(world),
          world.evolutions,
          world.evolveCharms,
          world.language,
          world.selectedEvoWeapon ?? undefined,
          world.heroDef.id,
        );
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
  if (world.ultAnimTimer > 0) {
    world.ultAnimTimer = Math.max(0, world.ultAnimTimer - dt);
  }
  for (let i = world.baguaBursts.length - 1; i >= 0; i--) {
    const b = world.baguaBursts[i]!;
    b.life -= dt;
    if (b.life <= 0) {
      world.baguaBursts.splice(i, 1);
    }
  }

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

  if (world.vortexPulseTimer > 0) {
    world.vortexPulseTimer = Math.max(0, world.vortexPulseTimer - dt);
  }
  for (let i = world.afterimageClones.length - 1; i >= 0; i--) {
    const c = world.afterimageClones[i]!;
    c.life -= dt;
    if (c.life <= 0) world.afterimageClones.splice(i, 1);
  }
  for (let i = world.chainLightningArcs.length - 1; i >= 0; i--) {
    const a = world.chainLightningArcs[i]!;
    a.life -= dt;
    if (a.life <= 0) world.chainLightningArcs.splice(i, 1);
  }

  for (let i = world.ultSlashBeams.length - 1; i >= 0; i--) {
    const b = world.ultSlashBeams[i]!;
    b.life -= dt;
    if (b.life <= 0) world.ultSlashBeams.splice(i, 1);
  }

  for (let i = world.ultMeteors.length - 1; i >= 0; i--) {
    const m = world.ultMeteors[i]!;
    m.life -= dt;
    if (m.life <= 0) world.ultMeteors.splice(i, 1);
  }

  const e = world.enemies;
  for (let i = world.heroBurnZones.length - 1; i >= 0; i--) {
    const fz = world.heroBurnZones[i]!;
    fz.life -= dt;
    fz.tickCd -= dt;
    if (fz.life <= 0) {
      world.heroBurnZones.splice(i, 1);
      continue;
    }
    if (fz.tickCd <= 0) {
      fz.tickCd = 0.35;
      const hitCount = world.enemyHash.queryRadius(
        fz.x,
        fz.y,
        fz.radius + 16,
        (eid) => e.x[eid]!,
        (eid) => e.y[eid]!,
        QUERY_SCRATCH,
      );
      for (let h = 0; h < hitCount; h++) {
        const eid = QUERY_SCRATCH[h]!;
        if (e.active[eid] === 0) continue;
        if (Math.hypot(e.x[eid]! - fz.x, e.y[eid]! - fz.y) <= fz.radius + e.radius[eid]!) {
          const killed = hitEnemy(
            world,
            eid,
            fz.damage,
            0,
            0,
            0,
            0x3df5ff,
            false,
            'fire_burst',
            false,
            false,
            'ultimate',
          );
          if (!killed && e.active[eid] === 1) {
            e.burnTimer[eid] = Math.max(e.burnTimer[eid]!, 3.0);
            e.burnTickCd[eid] =
              e.burnTickCd[eid]! > 0 ? Math.min(e.burnTickCd[eid]!, 0.5) : 0.5;
          }
        }
      }
      if (world.boss.active && Math.hypot(world.boss.x - fz.x, world.boss.y - fz.y) <= fz.radius + BOSS_ONI.radius) {
        hitBoss(world, fz.damage, 0x3df5ff, false, 'ultimate');
      }
    }
  }

  for (let i = world.purgeRings.length - 1; i >= 0; i--) {
    const pr = world.purgeRings[i]!;
    pr.life -= dt;
    if (pr.life <= 0) world.purgeRings.splice(i, 1);
  }

  for (let i = world.encirclementRings.length - 1; i >= 0; i--) {
    const ring = world.encirclementRings[i]!;
    ring.life -= dt;
    if (ring.life <= 0) world.encirclementRings.splice(i, 1);
  }
}

export function spawnPickup(
  world: WorldSimState,
  kind: PickupKind,
  x: number,
  y: number,
): number {
  const id = world.pickups.alloc();
  if (id === -1) return -1;
  world.pickups.kind[id] = PICKUP_KIND_TO_INDEX[kind];
  world.pickups.x[id] = x;
  world.pickups.y[id] = y;
  world.pickups.phase[id] = nextRand(world) * Math.PI * 2;
  return id;
}

export function spawnBreakable(
  world: WorldSimState,
  kind: BreakableKind,
  x: number,
  y: number,
): number {
  const id = world.breakables.alloc();
  if (id === -1) return -1;
  world.breakables.kind[id] = kind === 'crate' ? 0 : 1;
  world.breakables.x[id] = x;
  world.breakables.y[id] = y;
  world.breakables.hp[id] = 2;
  world.breakables.flashTimer[id] = 0;
  world.breakables.phase[id] = nextRand(world) * Math.PI * 2;
  return id;
}

export function hitBreakable(world: WorldSimState, bid: number, damage = 1): boolean {
  const b = world.breakables;
  if (b.active[bid] === 0) return false;
  const nextHp = Math.max(0, b.hp[bid]! - damage);
  b.hp[bid] = nextHp;
  b.flashTimer[bid] = 0.08;
  const bx = b.x[bid]!;
  const by = b.y[bid]!;
  const isCrate = b.kind[bid] === 0;
  pushFx(world, 'hit', bx, by - 12, 0.9, false);

  if (nextHp <= 0) {
    b.free(bid);
    spawnDeathBurst(world, bx, by, isCrate ? 0xc88a4b : 0xff9b4a, 0.9);
    spawnDeathShards(
      world,
      bx,
      by,
      isCrate ? 0xb7773e : 0xffb36b,
      isCrate ? 0x6f4320 : 0xff4c3b,
      false,
    );
    pushFx(world, 'death', bx, by - 8, 0.85, false);
    if (nextRand(world) < BREAKABLE_DROP_CHANCE) {
      const dropKind = rollBreakableDrop(nextRand(world));
      spawnPickup(world, dropKind, bx, by);
    }
    return true;
  }
  return false;
}

function stepBreakables(world: WorldSimState, dt: number): void {
  if (world.stressModeCount > 0 || world.juiceDemo || world.motionDemo) return;

  const b = world.breakables;
  for (let i = 0; i < b.activeCount; i++) {
    const id = b.activeIds[i]!;
    if (b.flashTimer[id]! > 0) {
      b.flashTimer[id] = Math.max(0, b.flashTimer[id]! - dt);
    }
    b.phase[id] = (b.phase[id]! + 3.2 * dt) % (Math.PI * 2);
  }

  world.breakableSpawnTimer -= dt;
  if (world.eliteChestCooldown > 0) {
    world.eliteChestCooldown = Math.max(0, world.eliteChestCooldown - dt);
  }
  if (world.breakableSpawnTimer <= 0) {
    world.breakableSpawnTimer = BREAKABLE_SPAWN_INTERVAL_SEC;
    if (b.activeCount < BREAKABLE_MAX_ACTIVE) {
      const ang = nextRand(world) * Math.PI * 2;
      const dist = 260 + nextRand(world) * 160;
      const kind: BreakableKind = nextRand(world) < 0.5 ? 'crate' : 'small_lantern';
      spawnBreakable(
        world,
        kind,
        world.hero.x + Math.cos(ang) * dist,
        world.hero.y + Math.sin(ang) * dist,
      );
    }
  }
}

function stepPickups(world: WorldSimState, dt: number): void {
  const pk = world.pickups;
  const hero = world.hero;
  const pickupSq = 30 * 30;

  for (let i = pk.activeCount - 1; i >= 0; i--) {
    const id = pk.activeIds[i]!;
    pk.phase[id] = (pk.phase[id]! + 4.5 * dt) % (Math.PI * 2);

    const dx = hero.x - pk.x[id]!;
    const dy = hero.y - 10 - pk.y[id]!;
    if (dx * dx + dy * dy <= pickupSq) {
      const kind = INDEX_TO_PICKUP_KIND[pk.kind[id]!] ?? 'heal_pill';
      const px = pk.x[id]!;
      const py = pk.y[id]!;
      pk.free(id);
      applyPickupEffect(world, kind, px, py);
    }
  }
}

export function applyPickupEffect(
  world: WorldSimState,
  kind: PickupKind,
  px = world.hero.x,
  py = world.hero.y,
): void {
  world.events.pickup = true;
  world.events.pickedKind = kind;
  pushFx(world, 'pickup', px, py, 1.15, false);

  if (kind === 'heal_pill') {
    const healAmt = Math.max(1, Math.round(world.hero.maxHp * 0.2));
    world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + healAmt);
    spawnDamageNumber(world, world.hero.x, world.hero.y - 24, healAmt, 0x76ff8f, false);
  } else if (kind === 'magnet') {
    const g = world.gems;
    for (let i = 0; i < g.activeCount; i++) {
      g.magnetized[g.activeIds[i]!] = 1;
    }
  } else if (kind === 'talisman_bomb') {
    const e = world.enemies;
    for (let i = e.activeCount - 1; i >= 0; i--) {
      const eid = e.activeIds[i]!;
      const dx = e.x[eid]! - world.hero.x;
      const dy = e.y[eid]! - world.hero.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 640) {
        const kx = dist > 1 ? dx / dist : 1;
        const ky = dist > 1 ? dy / dist : 0;
        hitEnemy(world, eid, 240, kx, ky, 220, 0xffaa44, false, 'fire_burst', true);
      }
    }
    if (world.boss.active) {
      hitBoss(world, 240, 0xffaa44, true);
    }
    world.shakeIntensity = Math.max(world.shakeIntensity, 9);
    pushFx(world, 'fire_burst', world.hero.x, world.hero.y - 10, 2.5, false);
  } else if (kind === 'stardust_coin') {
    world.chestStardustBonus += 18;
    spawnDamageNumber(world, world.hero.x, world.hero.y - 24, 18, 0xffe875, true);
  } else if (kind === 'evolve_charm') {
    world.evolveCharms += 1;
    pushFx(world, 'levelup', world.hero.x, world.hero.y, 1.1, false);
  }
}
