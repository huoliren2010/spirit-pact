import type { Language } from './save.ts';

export interface Translations {
  gameTitle: string;
  gameSubtitle: string;
  startRun: string;
  shrineShop: string;
  stardust: string;
  bestRecord: string;
  language: string;
  soundOn: string;
  soundOff: string;
  selectHeroTitle: string;
  selectHeroSub: string;
  confirmStart: string;
  locked: string;
  back: string;
  shopTitle: string;
  shopSub: string;
  buy: string;
  maxed: string;
  dash: string;
  ult: string;
  pauseTitle: string;
  resume: string;
  restart: string;
  mute: string;
  returnTitle: string;
  levelUpTitle: string;
  levelUpSub: string;
  chestTitle: string;
  chestSub: string;
  claimChest: string;
  gameOverTitle: string;
  gameOverSub: string;
  survivedTime: string;
  killsLabel: string;
  levelLabel: string;
  stardustEarned: string;
  oneClickRestart: string;
  bossName: string;
  bossPhase1: string;
  bossPhase2: string;
  perfectDodgeToast: string;
  reviveToast: string;
  ultToast: string;
  invulnTag: string;
  shakeLabel: string;
  newEnemyPrefix: string;
  hordeToast: string;
}

export const I18N: Record<Language, Translations> = {
  zh: {
    gameTitle: '灵契·百鬼夜行',
    gameSubtitle: '东方志怪 × 霓虹夜市 · 俯视角幸存者动作',
    startRun: '开始夜行',
    shrineShop: '神社供奉',
    stardust: '星尘',
    bestRecord: '最高记录',
    language: '语言: 中文',
    soundOn: '音效: 开',
    soundOff: '音效: 静音',
    selectHeroTitle: '选择阴阳师',
    selectHeroSub: '绯音已就绪，其余角色敬请期待',
    confirmStart: '出战',
    locked: '未解锁',
    back: '返回',
    shopTitle: '神社供奉',
    shopSub: '消耗星尘换取永久灵魂加护',
    buy: '供奉',
    maxed: '已满级',
    dash: '冲刺',
    ult: '奥义',
    pauseTitle: '夜行暂停',
    resume: '继续战斗',
    restart: '重新开始',
    mute: '静音切换',
    returnTitle: '返回标题',
    levelUpTitle: '灵契觉醒 · 升级三选一',
    levelUpSub: '点击卡片或按 1 / 2 / 3 选择强化',
    chestTitle: '赤鬼宝箱',
    chestSub: '讨伐 Boss 获得神明赏赐！',
    claimChest: '收下赏赐',
    gameOverTitle: '夜行陨落',
    gameOverSub: '百鬼夜行仍在继续，重整灵契再战！',
    survivedTime: '存活时间',
    killsLabel: '击杀妖魔',
    levelLabel: '最终等级',
    stardustEarned: '获得星尘',
    oneClickRestart: '一键重开',
    bossName: '赤鬼 · 灾厄降临',
    bossPhase1: '第一阶段',
    bossPhase2: '第二阶段 · 狂暴',
    perfectDodgeToast: '完美闪避！子弹时间 0.6s',
    reviveToast: '替身纸人发动 · 复活！',
    ultToast: '百鬼封魔 · 全屏符咒爆发！',
    invulnTag: '无敌 0.25s',
    shakeLabel: '震屏强度',
    newEnemyPrefix: '新的妖魔出现：',
    hordeToast: '百鬼潮来袭！妖魔大量涌现！',
  },
  en: {
    gameTitle: 'Spirit Pact: Night Parade',
    gameSubtitle: 'Eastern Yokai × Neon Night Market Survivor',
    startRun: 'Start Run',
    shrineShop: 'Shrine Shop',
    stardust: 'Stardust',
    bestRecord: 'Best Record',
    language: 'Lang: EN',
    soundOn: 'Audio: ON',
    soundOff: 'Audio: MUTED',
    selectHeroTitle: 'Choose Onmyoji',
    selectHeroSub: 'Feiyin is ready; other heroes unlock in later acts',
    confirmStart: 'Deploy',
    locked: 'Locked',
    back: 'Back',
    shopTitle: 'Shrine Offerings',
    shopSub: 'Spend Stardust for permanent blessings',
    buy: 'Upgrade',
    maxed: 'MAX',
    dash: 'DASH',
    ult: 'ULT',
    pauseTitle: 'Paused',
    resume: 'Resume',
    restart: 'Restart',
    mute: 'Toggle Mute',
    returnTitle: 'Title Screen',
    levelUpTitle: 'Spirit Awakening · Pick 1 of 3',
    levelUpSub: 'Click a card or press 1 / 2 / 3',
    chestTitle: 'Oni Treasure Chest',
    chestSub: 'Spoils from defeating Aka-Oni!',
    claimChest: 'Claim Reward',
    gameOverTitle: 'Fallen in the Night',
    gameOverSub: 'Reforge your pact and enter the parade again!',
    survivedTime: 'Time',
    killsLabel: 'Kills',
    levelLabel: 'Level',
    stardustEarned: 'Stardust',
    oneClickRestart: 'Restart',
    bossName: 'Aka-Oni · Crimson Calamity',
    bossPhase1: 'Phase I',
    bossPhase2: 'Phase II · Enraged',
    perfectDodgeToast: 'PERFECT DODGE! Bullet Time 0.6s',
    reviveToast: 'Scapegoat Charm Triggered!',
    ultToast: 'Spirit Seal · Fullscreen Burst!',
    invulnTag: 'i-Frame 0.25s',
    shakeLabel: 'Screen Shake',
    newEnemyPrefix: 'New Yokai Spotted: ',
    hordeToast: 'Night Parade Surge!',
  },
};
