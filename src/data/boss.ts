export const BOSS_SPAWN_SEC = 300; // 5:00

export type BossAiState =
  | 'chase'
  | 'slam_windup'
  | 'slam_recover'
  | 'fan_cast'
  | 'summon'
  | 'counter_window';

export interface BossConfig {
  id: 'b_oni';
  nameZh: string;
  nameEn: string;
  maxHp: number;
  radius: number;
  speedPhase1: number;
  speedPhase2: number;
  slamRadius: number;
  slamWindupSec: number;
  slamDamage: number;
  contactDamage: number;
  fanCountPhase1: number;
  fanCountPhase2: number;
  summonCount: number;
}

export const BOSS_ONI: BossConfig = {
  id: 'b_oni',
  nameZh: '赤鬼',
  nameEn: 'Aka-Oni',
  maxHp: 1800,
  radius: 30,
  speedPhase1: 82,
  speedPhase2: 112,
  slamRadius: 120,
  slamWindupSec: 1.05,
  slamDamage: 26,
  contactDamage: 20,
  fanCountPhase1: 7,
  fanCountPhase2: 11,
  summonCount: 4,
};
