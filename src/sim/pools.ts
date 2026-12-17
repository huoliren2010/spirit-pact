/**
 * Structured TypedArray Object Pools for zero-GC-pressure simulation.
 */

export const MAX_ENEMIES = 1200;
export const MAX_PROJECTILES = 700;
export const MAX_GEMS = 1200;
export const MAX_DAMAGE_NUMBERS = 200;
export const MAX_DEATH_BURSTS = 200;
export const MAX_SHARDS = 360;
export const MAX_PICKUPS = 64;
export const MAX_BREAKABLES = 24;

export const PROJ_TALISMAN = 0;
export const PROJ_BLADE = 1;
export const PROJ_ENEMY_WATER = 2;
export const PROJ_BOSS_ORB = 3;

export type FxKind =
  | 'hit'
  | 'death'
  | 'pickup'
  | 'levelup'
  | 'fire_burst'
  | 'lightning'
  | 'dash';

export interface FxSpawnEvent {
  kind: FxKind;
  x: number;
  y: number;
  scale: number;
  flip: boolean;
}

export class EnemyPool {
  readonly capacity = MAX_ENEMIES;
  readonly active = new Uint8Array(MAX_ENEMIES);
  readonly kind = new Uint8Array(MAX_ENEMIES);
  readonly x = new Float32Array(MAX_ENEMIES);
  readonly y = new Float32Array(MAX_ENEMIES);
  readonly prevX = new Float32Array(MAX_ENEMIES);
  readonly prevY = new Float32Array(MAX_ENEMIES);
  readonly vx = new Float32Array(MAX_ENEMIES);
  readonly vy = new Float32Array(MAX_ENEMIES);
  readonly knockVx = new Float32Array(MAX_ENEMIES);
  readonly knockVy = new Float32Array(MAX_ENEMIES);
  readonly hp = new Float32Array(MAX_ENEMIES);
  readonly maxHp = new Float32Array(MAX_ENEMIES);
  readonly radius = new Float32Array(MAX_ENEMIES);
  readonly speed = new Float32Array(MAX_ENEMIES);
  readonly phase = new Float32Array(MAX_ENEMIES);
  readonly stateTimer = new Float32Array(MAX_ENEMIES);
  readonly flashTimer = new Float32Array(MAX_ENEMIES);
  readonly squashTimer = new Float32Array(MAX_ENEMIES);
  readonly foxHitCd = new Float32Array(MAX_ENEMIES);
  readonly orbitDir = new Int8Array(MAX_ENEMIES);
  readonly isElite = new Uint8Array(MAX_ENEMIES);
  readonly isMini = new Uint8Array(MAX_ENEMIES);
  readonly isCharmDropper = new Uint8Array(MAX_ENEMIES);
  readonly aiState = new Uint8Array(MAX_ENEMIES);
  readonly alpha = new Float32Array(MAX_ENEMIES);
  readonly targetX = new Float32Array(MAX_ENEMIES);
  readonly targetY = new Float32Array(MAX_ENEMIES);
  readonly eliteRingCd = new Float32Array(MAX_ENEMIES);
  readonly burnTimer = new Float32Array(MAX_ENEMIES);
  readonly burnTickCd = new Float32Array(MAX_ENEMIES);
  readonly detonateCd = new Float32Array(MAX_ENEMIES);

  readonly activeIds = new Int32Array(MAX_ENEMIES);
  private readonly slotToActivePos = new Int32Array(MAX_ENEMIES);
  private readonly freeStack = new Int32Array(MAX_ENEMIES);
  private freeTop = MAX_ENEMIES;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.burnTimer.fill(0);
    this.burnTickCd.fill(0);
    this.detonateCd.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_ENEMIES;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      this.freeStack[i] = MAX_ENEMIES - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    this.burnTimer[id] = 0;
    this.burnTickCd[id] = 0;
    this.detonateCd[id] = 0;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export const TRAIL_NODES = 7;

export class ProjectilePool {
  readonly capacity = MAX_PROJECTILES;
  readonly active = new Uint8Array(MAX_PROJECTILES);
  readonly kind = new Uint8Array(MAX_PROJECTILES);
  readonly level = new Uint8Array(MAX_PROJECTILES);
  readonly x = new Float32Array(MAX_PROJECTILES);
  readonly y = new Float32Array(MAX_PROJECTILES);
  readonly prevX = new Float32Array(MAX_PROJECTILES);
  readonly prevY = new Float32Array(MAX_PROJECTILES);
  readonly vx = new Float32Array(MAX_PROJECTILES);
  readonly vy = new Float32Array(MAX_PROJECTILES);
  readonly damage = new Float32Array(MAX_PROJECTILES);
  readonly radius = new Float32Array(MAX_PROJECTILES);
  readonly life = new Float32Array(MAX_PROJECTILES);
  readonly maxLife = new Float32Array(MAX_PROJECTILES);
  readonly speed = new Float32Array(MAX_PROJECTILES);
  readonly pierce = new Int16Array(MAX_PROJECTILES);
  readonly targetId = new Int32Array(MAX_PROJECTILES);
  readonly lastHitEnemy = new Int32Array(MAX_PROJECTILES);
  readonly spin = new Float32Array(MAX_PROJECTILES);
  readonly boomerangReturning = new Uint8Array(MAX_PROJECTILES);
  readonly evoTag = new Uint8Array(MAX_PROJECTILES); // 0=normal, 1=rain, 2=pierce, 3=gale_slash
  readonly trailX = new Float32Array(MAX_PROJECTILES * TRAIL_NODES);
  readonly trailY = new Float32Array(MAX_PROJECTILES * TRAIL_NODES);
  readonly trailHead = new Uint8Array(MAX_PROJECTILES);
  readonly trailCount = new Uint8Array(MAX_PROJECTILES);

  readonly activeIds = new Int32Array(MAX_PROJECTILES);
  private readonly slotToActivePos = new Int32Array(MAX_PROJECTILES);
  private readonly freeStack = new Int32Array(MAX_PROJECTILES);
  private freeTop = MAX_PROJECTILES;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.trailHead.fill(0);
    this.trailCount.fill(0);
    this.evoTag.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_PROJECTILES;
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.freeStack[i] = MAX_PROJECTILES - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    this.trailHead[id] = 0;
    this.trailCount[id] = 0;
    this.evoTag[id] = 0;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    this.trailHead[id] = 0;
    this.trailCount[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class GemPool {
  readonly capacity = MAX_GEMS;
  readonly active = new Uint8Array(MAX_GEMS);
  readonly x = new Float32Array(MAX_GEMS);
  readonly y = new Float32Array(MAX_GEMS);
  readonly prevX = new Float32Array(MAX_GEMS);
  readonly prevY = new Float32Array(MAX_GEMS);
  readonly value = new Int16Array(MAX_GEMS);
  readonly magnetized = new Uint8Array(MAX_GEMS);
  readonly phase = new Float32Array(MAX_GEMS);

  readonly activeIds = new Int32Array(MAX_GEMS);
  private readonly slotToActivePos = new Int32Array(MAX_GEMS);
  private readonly freeStack = new Int32Array(MAX_GEMS);
  private freeTop = MAX_GEMS;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_GEMS;
    for (let i = 0; i < MAX_GEMS; i++) {
      this.freeStack[i] = MAX_GEMS - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class DamageNumberPool {
  readonly capacity = MAX_DAMAGE_NUMBERS;
  readonly active = new Uint8Array(MAX_DAMAGE_NUMBERS);
  readonly x = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly y = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly vx = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly vy = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly value = new Int32Array(MAX_DAMAGE_NUMBERS);
  readonly life = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly maxLife = new Float32Array(MAX_DAMAGE_NUMBERS);
  readonly color = new Uint32Array(MAX_DAMAGE_NUMBERS);
  readonly isCrit = new Uint8Array(MAX_DAMAGE_NUMBERS);

  readonly activeIds = new Int32Array(MAX_DAMAGE_NUMBERS);
  private readonly slotToActivePos = new Int32Array(MAX_DAMAGE_NUMBERS);
  private readonly freeStack = new Int32Array(MAX_DAMAGE_NUMBERS);
  private freeTop = MAX_DAMAGE_NUMBERS;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_DAMAGE_NUMBERS;
    for (let i = 0; i < MAX_DAMAGE_NUMBERS; i++) {
      this.freeStack[i] = MAX_DAMAGE_NUMBERS - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class DeathBurstPool {
  readonly capacity = MAX_DEATH_BURSTS;
  readonly active = new Uint8Array(MAX_DEATH_BURSTS);
  readonly x = new Float32Array(MAX_DEATH_BURSTS);
  readonly y = new Float32Array(MAX_DEATH_BURSTS);
  readonly life = new Float32Array(MAX_DEATH_BURSTS);
  readonly maxLife = new Float32Array(MAX_DEATH_BURSTS);
  readonly color = new Uint32Array(MAX_DEATH_BURSTS);
  readonly scale = new Float32Array(MAX_DEATH_BURSTS);

  readonly activeIds = new Int32Array(MAX_DEATH_BURSTS);
  private readonly slotToActivePos = new Int32Array(MAX_DEATH_BURSTS);
  private readonly freeStack = new Int32Array(MAX_DEATH_BURSTS);
  private freeTop = MAX_DEATH_BURSTS;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_DEATH_BURSTS;
    for (let i = 0; i < MAX_DEATH_BURSTS; i++) {
      this.freeStack[i] = MAX_DEATH_BURSTS - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class ShardParticlePool {
  readonly capacity = MAX_SHARDS;
  readonly active = new Uint8Array(MAX_SHARDS);
  readonly x = new Float32Array(MAX_SHARDS);
  readonly y = new Float32Array(MAX_SHARDS);
  readonly vx = new Float32Array(MAX_SHARDS);
  readonly vy = new Float32Array(MAX_SHARDS);
  readonly life = new Float32Array(MAX_SHARDS);
  readonly maxLife = new Float32Array(MAX_SHARDS);
  readonly color = new Uint32Array(MAX_SHARDS);
  readonly scale = new Float32Array(MAX_SHARDS);

  readonly activeIds = new Int32Array(MAX_SHARDS);
  private readonly slotToActivePos = new Int32Array(MAX_SHARDS);
  private readonly freeStack = new Int32Array(MAX_SHARDS);
  private freeTop = MAX_SHARDS;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_SHARDS;
    for (let i = 0; i < MAX_SHARDS; i++) {
      this.freeStack[i] = MAX_SHARDS - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class PickupPool {
  readonly capacity = MAX_PICKUPS;
  readonly active = new Uint8Array(MAX_PICKUPS);
  readonly kind = new Uint8Array(MAX_PICKUPS);
  readonly x = new Float32Array(MAX_PICKUPS);
  readonly y = new Float32Array(MAX_PICKUPS);
  readonly phase = new Float32Array(MAX_PICKUPS);

  readonly activeIds = new Int32Array(MAX_PICKUPS);
  private readonly slotToActivePos = new Int32Array(MAX_PICKUPS);
  private readonly freeStack = new Int32Array(MAX_PICKUPS);
  private freeTop = MAX_PICKUPS;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_PICKUPS;
    for (let i = 0; i < MAX_PICKUPS; i++) {
      this.freeStack[i] = MAX_PICKUPS - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}

export class BreakablePool {
  readonly capacity = MAX_BREAKABLES;
  readonly active = new Uint8Array(MAX_BREAKABLES);
  readonly kind = new Uint8Array(MAX_BREAKABLES); // 0=crate, 1=small_lantern
  readonly x = new Float32Array(MAX_BREAKABLES);
  readonly y = new Float32Array(MAX_BREAKABLES);
  readonly hp = new Uint8Array(MAX_BREAKABLES);
  readonly flashTimer = new Float32Array(MAX_BREAKABLES);
  readonly phase = new Float32Array(MAX_BREAKABLES);

  readonly activeIds = new Int32Array(MAX_BREAKABLES);
  private readonly slotToActivePos = new Int32Array(MAX_BREAKABLES);
  private readonly freeStack = new Int32Array(MAX_BREAKABLES);
  private freeTop = MAX_BREAKABLES;
  activeCount = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.active.fill(0);
    this.activeCount = 0;
    this.freeTop = MAX_BREAKABLES;
    for (let i = 0; i < MAX_BREAKABLES; i++) {
      this.freeStack[i] = MAX_BREAKABLES - 1 - i;
      this.slotToActivePos[i] = -1;
    }
  }

  alloc(): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop]!;
    this.active[id] = 1;
    const pos = this.activeCount++;
    this.activeIds[pos] = id;
    this.slotToActivePos[id] = pos;
    return id;
  }

  free(id: number): void {
    if (this.active[id] === 0) return;
    this.active[id] = 0;
    const pos = this.slotToActivePos[id]!;
    const lastPos = --this.activeCount;
    if (pos !== lastPos) {
      const movedId = this.activeIds[lastPos]!;
      this.activeIds[pos] = movedId;
      this.slotToActivePos[movedId] = pos;
    }
    this.slotToActivePos[id] = -1;
    this.freeStack[this.freeTop++] = id;
  }
}
