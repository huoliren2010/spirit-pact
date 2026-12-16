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
  entries: WaveEntry[];
}

export const WAVE_PHASES: WavePhase[] = [
  {
    startSec: 0,
    endSec: 18,
    spawnIntervalSec: 0.55,
    hpScale: 0.9,
    maxActive: 45,
    entries: [
      { kind: 'e_lantern', weight: 0.75, clusterSize: 1 },
      { kind: 'e_wisp', weight: 0.25, clusterSize: 3 },
    ],
  },
  {
    startSec: 18,
    endSec: 40,
    spawnIntervalSec: 0.42,
    hpScale: 1.0,
    maxActive: 80,
    entries: [
      { kind: 'e_lantern', weight: 0.45, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.3, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.25, clusterSize: 1 },
    ],
  },
  {
    startSec: 40,
    endSec: 90,
    spawnIntervalSec: 0.32,
    hpScale: 1.25,
    maxActive: 130,
    entries: [
      { kind: 'e_lantern', weight: 0.32, clusterSize: 2 },
      { kind: 'e_wisp', weight: 0.28, clusterSize: 4 },
      { kind: 'e_umbrella', weight: 0.22, clusterSize: 1 },
      { kind: 'e_kappa', weight: 0.18, clusterSize: 1 },
    ],
  },
  {
    startSec: 90,
    endSec: 600,
    spawnIntervalSec: 0.22,
    hpScale: 1.55,
    maxActive: 220,
    entries: [
      { kind: 'e_lantern', weight: 0.25, clusterSize: 3 },
      { kind: 'e_wisp', weight: 0.28, clusterSize: 5 },
      { kind: 'e_umbrella', weight: 0.25, clusterSize: 2 },
      { kind: 'e_kappa', weight: 0.22, clusterSize: 1 },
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
