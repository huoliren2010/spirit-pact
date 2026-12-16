import type { EnemyKind } from './enemies.ts';

export interface WaveEntry {
  kind: EnemyKind;
  weight: number;
  clusterSize: number;
}

export interface WavePhase {
  startSec: number;
  endSec: number;
  spawnIntervalSec: number;
  hpScale: number;
  maxActive: number;
  introduceKind?: EnemyKind;
  entries: WaveEntry[];
}

export const ELITE_START_SEC = 90; // 1:30
export const WISP_KING_TIME_SEC = 120; // 2:00 赤焰鬼火王
export const HORDE_8M_SEC = 480; // 8:00 百鬼潮 (30s)
export const VICTORY_TIME_SEC = 600; // 10:00 通关
export const ELITE_SPAWN_CHANCE = 0.085;

export const HORDE_WINDOWS: ReadonlyArray<{ startSec: number; endSec: number }> = [
  { startSec: 150, endSec: 170 }, // 2:30 百鬼潮 (20s)
  { startSec: 420, endSec: 440 }, // 7:00 百鬼潮 (20s)
  { startSec: 480, endSec: 510 }, // 8:00 百鬼潮 (30s)
];

export const WAVE_PHASES: WavePhase[] = [
  {
    startSec: 0,
    endSec: 18,
    spawnIntervalSec: 0.52,
    hpScale: 0.9,
    maxActive: 48,
    entries: [
      { kind: 'e_lantern', weight: 0.72, clusterSize: 1 },
      { kind: 'e_wisp', weight: 0.28, clusterSize: 3 },
    ],
  },
  {
    startSec: 18,
    endSec: 40,
    spawnIntervalSec: 0.4,
    hpScale: 1.0,
    maxActive: 84,
    introduceKind: 'e_umbrella',
    entries: [
      { kind: 'e_lantern', weight: 0.45, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.3, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.25, clusterSize: 1 },
    ],
  },
  {
    startSec: 36,
    endSec: 50,
    spawnIntervalSec: 0.34,
    hpScale: 1.15,
    maxActive: 115,
    introduceKind: 'e_kappa',
    entries: [
      { kind: 'e_lantern', weight: 0.32, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.28, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.22, clusterSize: 1 },
      { kind: 'e_kappa', weight: 0.18, clusterSize: 1 },
    ],
  },
  {
    startSec: 50,
    endSec: 115,
    spawnIntervalSec: 0.29,
    hpScale: 1.3,
    maxActive: 150,
    introduceKind: 'e_skeleton',
    entries: [
      { kind: 'e_lantern', weight: 0.24, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.24, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.18, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.14, clusterSize: 1 },
      { kind: 'e_skeleton', weight: 0.2, clusterSize: 1 },
    ],
  },
  {
    startSec: 115,
    endSec: 185,
    spawnIntervalSec: 0.25,
    hpScale: 1.5,
    maxActive: 190,
    introduceKind: 'e_noh_mask',
    entries: [
      { kind: 'e_lantern', weight: 0.2, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.22, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.16, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 1 },
      { kind: 'e_skeleton', weight: 0.15, clusterSize: 1 },
      { kind: 'e_noh_mask', weight: 0.15, clusterSize: 1 },
    ],
  },
  {
    startSec: 185,
    endSec: 250,
    spawnIntervalSec: 0.22,
    hpScale: 1.75,
    maxActive: 225,
    introduceKind: 'e_tengu',
    entries: [
      { kind: 'e_lantern', weight: 0.16, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.18, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.14, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 1 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 1 },
      { kind: 'e_tengu', weight: 0.13, clusterSize: 1 },
    ],
  },
  {
    startSec: 250,
    endSec: 600,
    spawnIntervalSec: 0.19,
    hpScale: 2.0,
    maxActive: 260,
    introduceKind: 'e_faceless',
    entries: [
      { kind: 'e_lantern', weight: 0.13, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.15, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.12, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.11, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.12, clusterSize: 1 },
      { kind: 'e_tengu', weight: 0.11, clusterSize: 2 },
      { kind: 'e_faceless', weight: 0.12, clusterSize: 1 },
    ],
  },
];

export function getWavePhaseAt(elapsedSec: number): WavePhase {
  for (let i = WAVE_PHASES.length - 1; i >= 0; i--) {
    const phase = WAVE_PHASES[i]!;
    if (elapsedSec >= phase.startSec) {
      return phase;
    }
  }
  return WAVE_PHASES[0]!;
}

export function isHordeWaveAt(elapsedSec: number): boolean {
  for (const w of HORDE_WINDOWS) {
    if (elapsedSec >= w.startSec && elapsedSec < w.endSec) {
      return true;
    }
  }
  return false;
}

export function shouldSpawnElite(elapsedSec: number, roll01: number): boolean {
  if (elapsedSec < ELITE_START_SEC) return false;
  return roll01 < ELITE_SPAWN_CHANCE;
}

export function pickWeightedEnemy(phase: WavePhase, roll01: number): WaveEntry {
  let total = 0;
  for (const e of phase.entries) {
    total += e.weight;
  }
  let cursor = roll01 * total;
  for (const e of phase.entries) {
    cursor -= e.weight;
    if (cursor <= 0) {
      return e;
    }
  }
  return phase.entries[phase.entries.length - 1]!;
}
