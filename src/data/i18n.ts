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
  levelUpSubTouch: string;
  touchDragHint: string;
  stardustHudPrefix: string;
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
  perfectDodgeCalligraphy: string;
  reviveToast: string;
  ultToast: string;
  invulnTag: string;
  shakeLabel: string;
  newEnemyPrefix: string;
  hordeToast: string;
  healPillToast: string;
  magnetToast: string;
  bombToast: string;
  stardustToast: string;
  evolveCharmToast: string;
  synergyUnlockedPrefix: string;
  evolveSuccessPrefix: string;
  afterimageToast: string;
  vortexToast: string;
  reflowToast: string;
  wispKingToast: string;
  bossIntroTitle: string;
  bossIntroSub: string;
  victoryTitle: string;
  victorySub: string;
  victoryToast: string;
  difficultyNormal: string;
  difficultyShura: string;
  difficultyShuraHint: string;
  difficultyNormalHint: string;
  timelineNodes: [string, string, string, string];
  chestBossTitle: string;
  chestBossSub: string;
  chestEliteTitle: string;
  chestEliteSub: string;
  evoSwitchLabel: string;
  breachAlertToast: string;
  breachDodgeToast: string;
  ultReadyToastPrefix: string;
  shrineShopJump: string;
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
    selectHeroSub: '三名阴阳师已全部就绪 · 点击卡片预览或直接出战',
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
    levelUpSubTouch: '点击卡片选择强化',
    touchDragHint: '拖动任意处移动',
    stardustHudPrefix: '星尘',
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
    perfectDodgeCalligraphy: '完美闪避！',
    reviveToast: '替身纸人发动 · 复活！',
    ultToast: '百鬼封魔 · 全屏符咒爆发！',
    invulnTag: '无敌 0.25s',
    shakeLabel: '震屏强度',
    newEnemyPrefix: '新的妖魔出现：',
    hordeToast: '百鬼潮来袭！妖魔大量涌现！',
    healPillToast: '拾取红丹 · 回复 20% 生命！',
    magnetToast: '灵力磁铁 · 吸附全图经验！',
    bombToast: '符咒炸弹 · 净灭妖魔！',
    stardustToast: '星尘金币 +18',
    evolveCharmToast: '获得「进化符」· 满级武器可进化！',
    synergyUnlockedPrefix: '联动觉醒：',
    evolveSuccessPrefix: '武器进化：',
    afterimageToast: '残影追击 · 灵影释放齐射！',
    vortexToast: '风雷聚妖 · 聚拢附近妖魔！',
    reflowToast: '灵力回流 · +1 HP & 冲刺冷却-0.5s',
    wispKingToast: '精英降临：赤焰鬼火王（必掉进化符）！',
    bossIntroTitle: '百鬼大将 · 赤鬼',
    bossIntroSub: '血月裂地 · 灾厄降临',
    victoryTitle: '百鬼夜行 · 通关！',
    victorySub: '黎明破晓，夜市重归安宁',
    victoryToast: '夜行平定 · 百鬼退散！',
    difficultyNormal: '普通',
    difficultyShura: '修罗',
    difficultyNormalHint: '标准十阶段夜行难度',
    difficultyShuraHint: '敌血伤+35% · 弹幕加密 · 星尘+50%',
    timelineNodes: ['鬼火王', '赤鬼', '百鬼潮', '通关'],
    chestBossTitle: '赤鬼神赐宝箱',
    chestBossSub: '讨伐百鬼大将赤鬼，获赐神明秘宝！',
    chestEliteTitle: '百鬼精英秘匣',
    chestEliteSub: '斩破精英妖魔结界，开启幽冥秘匣！',
    evoSwitchLabel: '切换可进化武器',
    breachAlertToast: '百鬼合围！朝青金缺口冲刺突围！',
    breachDodgeToast: '成功突围！奥义 +25% · 移速暴涨！',
    ultReadyToastPrefix: '奥义就绪！按 Q 释放：',
    shrineShopJump: '前往神社供奉',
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
    selectHeroSub: 'All 3 Onmyoji unlocked · Select a card or deploy directly',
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
    levelUpSubTouch: 'Tap a card to choose',
    touchDragHint: 'Drag anywhere to move',
    stardustHudPrefix: 'Stardust',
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
    perfectDodgeCalligraphy: 'PERFECT DODGE!',
    reviveToast: 'Scapegoat Charm Triggered!',
    ultToast: 'Spirit Seal · Fullscreen Burst!',
    invulnTag: 'i-Frame 0.25s',
    shakeLabel: 'Screen Shake',
    newEnemyPrefix: 'New Yokai Spotted: ',
    hordeToast: 'Night Parade Surge!',
    healPillToast: 'Crimson Pill · +20% HP!',
    magnetToast: 'Spirit Magnet · Pulling All XP!',
    bombToast: 'Talisman Bomb · Area Purge!',
    stardustToast: 'Stardust Coin +18',
    evolveCharmToast: 'Evolve Charm Obtained!',
    synergyUnlockedPrefix: 'Synergy Active: ',
    evolveSuccessPrefix: 'Weapon Evolved: ',
    afterimageToast: 'Afterimage Volley Fired!',
    vortexToast: 'Wind-Thunder Pull!',
    reflowToast: 'Spirit Reflow: +1 HP & -0.5s Dash CD',
    wispKingToast: 'Elite: Crimson Wisp King (Drops Evolve Charm)!',
    bossIntroTitle: 'Oni Warlord · Aka-Oni',
    bossIntroSub: 'The Earth Splits Beneath Blood Moon',
    victoryTitle: 'Night Parade Cleared!',
    victorySub: 'Dawn breaks over the shrine market.',
    victoryToast: 'Night Parade Vanquished!',
    difficultyNormal: 'Normal',
    difficultyShura: 'Shura',
    difficultyNormalHint: 'Standard 10-stage escalation',
    difficultyShuraHint: 'Enemy HP/DMG +35% · Denser Barrages · +50% Stardust',
    timelineNodes: ['Wisp King', 'Aka-Oni', 'Surge', 'Clear'],
    chestBossTitle: 'Oni Warlord Treasure',
    chestBossSub: 'Divine spoils from vanquishing Aka-Oni!',
    chestEliteTitle: 'Elite Yokai Coffer',
    chestEliteSub: 'Claim relics sealed within the elite barrier!',
    evoSwitchLabel: 'Switch Evolvable Weapon',
    breachAlertToast: 'Yokai Encirclement! Dash through the cyan-gold gap!',
    breachDodgeToast: 'Breach Cleared! +25% Ult · Speed Surge!',
    ultReadyToastPrefix: 'ULT READY! Press Q: ',
    shrineShopJump: 'Visit Shrine Shop',
  },
};
