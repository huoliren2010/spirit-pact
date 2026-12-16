import type { EnemyKind } from './enemies.ts';

export interface WaveEntry {
  kind: EnemyKind;
  weight: number;
  clusterSize: number;
}

export interface WavePhase {
  phaseIndex: number;
  startSec: number;
  endSec: number;
  spawnIntervalSec: number;
  hpScale: number;
  speedScale: number;
  maxActive: number;
  introduceKind?: EnemyKind;
  entries: WaveEntry[];
}

export const ELITE_START_SEC = 60; // 1:00 elites begin appearing
export const WISP_KING_TIME_SEC = 120; // 2:00 赤焰鬼火王
export const HORDE_8M_SEC = 480; // 8:00 百鬼潮 (30s)
export const VICTORY_TIME_SEC = 600; // 10:00 通关
export const ELITE_SPAWN_CHANCE = 0.1;

export const HORDE_WINDOWS: ReadonlyArray<{ startSec: number; endSec: number }> = [
  { startSec: 150, endSec: 170 }, // 2:30 小百鬼潮 (20s)
  { startSec: 420, endSec: 440 }, // 7:00 前哨潮 (20s)
  { startSec: 480, endSec: 510 }, // 8:00 百鬼潮 (30s)
];

// 10-stage progressive 10-minute escalation (uncapped from 250s -> 600s)
export const WAVE_PHASES: WavePhase[] = [
  // Stage 1 (0:00 - 0:20): Starter wave
  {
    phaseIndex: 1,
    startSec: 0,
    endSec: 20,
    spawnIntervalSec: 0.48,
    hpScale: 1.0,
    speedScale: 1.0,
    maxActive: 56,
    entries: [
      { kind: 'e_lantern', weight: 0.68, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.32, clusterSize: 3 },
    ],
  },
  // Stage 2 (0:20 - 1:00): Umbrella, Kappa & Bone Imp pressure
  {
    phaseIndex: 2,
    startSec: 20,
    endSec: 60,
    spawnIntervalSec: 0.38,
    hpScale: 1.25,
    speedScale: 1.04,
    maxActive: 95,
    introduceKind: 'e_umbrella',
    entries: [
      { kind: 'e_lantern', weight: 0.26, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.22, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.18, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.17, clusterSize: 1 },
      { kind: 'e_skeleton', weight: 0.17, clusterSize: 1 },
    ],
  },
  // Stage 3 (1:00 - 2:00): Elites unlock + Heavy Bone Imp & Kappa fan pressure
  {
    phaseIndex: 3,
    startSec: 60,
    endSec: 120,
    spawnIntervalSec: 0.31,
    hpScale: 1.55,
    speedScale: 1.08,
    maxActive: 130,
    introduceKind: 'e_kappa',
    entries: [
      { kind: 'e_lantern', weight: 0.26, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.22, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.18, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.18, clusterSize: 1 },
      { kind: 'e_skeleton', weight: 0.16, clusterSize: 1 },
    ],
  },
  // Stage 4 (2:00 - 3:00): Post-Wisp-King escalation + Pale Umbrella ambushes
  {
    phaseIndex: 4,
    startSec: 120,
    endSec: 180,
    spawnIntervalSec: 0.27,
    hpScale: 1.9,
    speedScale: 1.12,
    maxActive: 165,
    introduceKind: 'e_noh_mask',
    entries: [
      { kind: 'e_lantern', weight: 0.2, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.2, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.16, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.14, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.15, clusterSize: 1 },
      { kind: 'e_noh_mask', weight: 0.15, clusterSize: 1 },
    ],
  },
  // Stage 5 (3:00 - 4:00): Crimson Wisp divers join
  {
    phaseIndex: 5,
    startSec: 180,
    endSec: 240,
    spawnIntervalSec: 0.24,
    hpScale: 2.3,
    speedScale: 1.15,
    maxActive: 195,
    introduceKind: 'e_tengu',
    entries: [
      { kind: 'e_lantern', weight: 0.16, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.17, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.15, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.13, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 1 },
      { kind: 'e_tengu', weight: 0.12, clusterSize: 1 },
    ],
  },
  // Stage 6 (4:00 - 5:00): Pre-Boss high pressure
  {
    phaseIndex: 6,
    startSec: 240,
    endSec: 300,
    spawnIntervalSec: 0.21,
    hpScale: 2.6,
    speedScale: 1.18,
    maxActive: 220,
    introduceKind: 'e_skeleton',
    entries: [
      { kind: 'e_lantern', weight: 0.14, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.16, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.14, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.13, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.15, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.14, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.14, clusterSize: 2 },
    ],
  },
  // Stage 7 (5:00 - 6:00): Boss Aka-Oni arrival + full roster (2.8x)
  {
    phaseIndex: 7,
    startSec: 300,
    endSec: 360,
    spawnIntervalSec: 0.19,
    hpScale: 2.8,
    speedScale: 1.2,
    maxActive: 245,
    introduceKind: 'e_faceless',
    entries: [
      { kind: 'e_lantern', weight: 0.12, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.14, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.12, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.12, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.12, clusterSize: 2 },
      { kind: 'e_faceless', weight: 0.12, clusterSize: 1 },
    ],
  },
  // Stage 8 (6:00 - 8:00): Armored night parade (3.6x)
  {
    phaseIndex: 8,
    startSec: 360,
    endSec: 480,
    spawnIntervalSec: 0.17,
    hpScale: 3.6,
    speedScale: 1.23,
    maxActive: 280,
    entries: [
      { kind: 'e_lantern', weight: 0.11, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.13, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.12, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.15, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.12, clusterSize: 2 },
      { kind: 'e_faceless', weight: 0.12, clusterSize: 2 },
    ],
  },
  // Stage 9 (8:00 - 9:20): Hundred-Yokai Surge w/ Elite Leaders (4.5x)
  {
    phaseIndex: 9,
    startSec: 480,
    endSec: 560,
    spawnIntervalSec: 0.15,
    hpScale: 4.5,
    speedScale: 1.26,
    maxActive: 315,
    entries: [
      { kind: 'e_lantern', weight: 0.1, clusterSize: 4 },
      { kind: 'e_wisp', weight: 0.12, clusterSize: 6 },
      { kind: 'e_umbrella', weight: 0.12, clusterSize: 3 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.16, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.13, clusterSize: 2 },
      { kind: 'e_faceless', weight: 0.12, clusterSize: 2 },
    ],
  },
  // Stage 10 (9:20 - 10:00): Final Climax Wave (6.0x HP, +28% speed)
  {
    phaseIndex: 10,
    startSec: 560,
    endSec: 600,
    spawnIntervalSec: 0.13,
    hpScale: 6.0,
    speedScale: 1.28,
    maxActive: 350,
    entries: [
      { kind: 'e_lantern', weight: 0.09, clusterSize: 4 },
      { kind: 'e_wisp', weight: 0.11, clusterSize: 6 },
      { kind: 'e_umbrella', weight: 0.12, clusterSize: 3 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 3 },
      { kind: 'e_skeleton', weight: 0.17, clusterSize: 3 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.13, clusterSize: 3 },
      { kind: 'e_faceless', weight: 0.13, clusterSize: 2 },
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
