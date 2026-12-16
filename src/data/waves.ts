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

// 10-stage progressive 10-minute escalation:
// Every enemy kind's first appearance in `entries` strictly matches its `introduceKind` stage.
export const WAVE_PHASES: WavePhase[] = [
  // Stage 1 (0:00 - 0:20): Starter wave (e_lantern + e_wisp)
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
  // Stage 2 (0:20 - 0:50): Introduce e_umbrella
  {
    phaseIndex: 2,
    startSec: 20,
    endSec: 50,
    spawnIntervalSec: 0.38,
    hpScale: 1.22,
    speedScale: 1.03,
    maxActive: 90,
    introduceKind: 'e_umbrella',
    entries: [
      { kind: 'e_lantern', weight: 0.45, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.31, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.24, clusterSize: 2 },
    ],
  },
  // Stage 3 (0:50 - 1:25): Introduce e_kappa (ranged 3-way fan)
  {
    phaseIndex: 3,
    startSec: 50,
    endSec: 85,
    spawnIntervalSec: 0.33,
    hpScale: 1.5,
    speedScale: 1.06,
    maxActive: 120,
    introduceKind: 'e_kappa',
    entries: [
      { kind: 'e_lantern', weight: 0.32, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.25, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.22, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.21, clusterSize: 1 },
    ],
  },
  // Stage 4 (1:25 - 2:10): Introduce e_skeleton (heavy bone imp)
  {
    phaseIndex: 4,
    startSec: 85,
    endSec: 130,
    spawnIntervalSec: 0.29,
    hpScale: 1.85,
    speedScale: 1.1,
    maxActive: 155,
    introduceKind: 'e_skeleton',
    entries: [
      { kind: 'e_lantern', weight: 0.24, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.22, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.18, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.18, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.18, clusterSize: 1 },
    ],
  },
  // Stage 5 (2:10 - 3:00): Introduce e_noh_mask (pale stealth ambush)
  {
    phaseIndex: 5,
    startSec: 130,
    endSec: 180,
    spawnIntervalSec: 0.25,
    hpScale: 2.25,
    speedScale: 1.14,
    maxActive: 185,
    introduceKind: 'e_noh_mask',
    entries: [
      { kind: 'e_lantern', weight: 0.19, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.19, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.16, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.15, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.16, clusterSize: 1 },
      { kind: 'e_noh_mask', weight: 0.15, clusterSize: 1 },
    ],
  },
  // Stage 6 (3:00 - 4:00): Introduce e_tengu (crimson diving wisp)
  {
    phaseIndex: 6,
    startSec: 180,
    endSec: 240,
    spawnIntervalSec: 0.22,
    hpScale: 2.55,
    speedScale: 1.17,
    maxActive: 215,
    introduceKind: 'e_tengu',
    entries: [
      { kind: 'e_lantern', weight: 0.15, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.16, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.14, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.14, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.13, clusterSize: 1 },
      { kind: 'e_tengu', weight: 0.14, clusterSize: 2 },
    ],
  },
  // Stage 7 (4:00 - 5:00): Introduce e_faceless (venom kappa, full roster)
  {
    phaseIndex: 7,
    startSec: 240,
    endSec: 300,
    spawnIntervalSec: 0.2,
    hpScale: 2.8,
    speedScale: 1.2,
    maxActive: 240,
    introduceKind: 'e_faceless',
    entries: [
      { kind: 'e_lantern', weight: 0.13, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.14, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.13, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.12, clusterSize: 2 },
      { kind: 'e_skeleton', weight: 0.14, clusterSize: 2 },
      { kind: 'e_noh_mask', weight: 0.12, clusterSize: 2 },
      { kind: 'e_tengu', weight: 0.11, clusterSize: 2 },
      { kind: 'e_faceless', weight: 0.11, clusterSize: 1 },
    ],
  },
  // Stage 8 (5:00 - 7:00): Boss Aka-Oni era & armored escalation
  {
    phaseIndex: 8,
    startSec: 300,
    endSec: 420,
    spawnIntervalSec: 0.18,
    hpScale: 3.4,
    speedScale: 1.23,
    maxActive: 275,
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
  // Stage 9 (7:00 - 9:00): Hundred-Yokai Surge w/ Elite Leaders (4.5x)
  {
    phaseIndex: 9,
    startSec: 420,
    endSec: 540,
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
  // Stage 10 (9:00 - 10:00): Final Climax Wave (6.0x HP, +28% speed)
  {
    phaseIndex: 10,
    startSec: 540,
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
