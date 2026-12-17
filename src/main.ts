import './ui/styles.css';
import { UPDATE_PRIORITY } from 'pixi.js';
import { AudioEngine } from './audio/audioEngine.ts';
import { ENEMIES } from './data/enemies.ts';
import { HEROES, type HeroId } from './data/heroes.ts';
import { I18N } from './data/i18n.ts';
import {
  loadSave,
  persistSave,
  purchaseShopUpgrade,
  type SaveData,
  type ShakeScale,
} from './data/save.ts';
import {
  EVOLUTIONS,
  SYNERGIES,
  type PassiveLevels,
  type SynergyId,
  type WeaponEvolutions,
  type WeaponLevels,
} from './data/weapons.ts';
import { GameRenderer } from './render/gameRenderer.ts';
import { loadGameAssets } from './render/mainAtlas.ts';
import { createPixiContext } from './render/pixiApp.ts';
import { FixedStepAccumulator } from './sim/fixedLoop.ts';
import { pickThreeUpgrades } from './sim/progression.ts';
import {
  claimChestReward,
  createWorldSim,
  damageHero,
  refreshActiveSynergies,
  resetWorldSim,
  rollPendingChestReward,
  selectUpgradeChoice,
  spawnBossSafely,
  stepWorldSim,
  switchPendingEvolutionWeapon,
  togglePause,
  triggerPerfectDodge,
  type DamageSourceId,
  type DeathRecap,
  type GamePhase,
  type HeroDamageSourceInfo,
  type PendingChestReward,
  type WorldSimState,
} from './sim/worldSim.ts';
import { HudAndInputController, type AppScreen } from './ui/hud.ts';

export interface DebugGameHandle {
  world: WorldSimState;
  debugKillHero: (source?: HeroDamageSourceInfo) => void;
  debugOpenChest: (fromBoss?: boolean) => void;
  debugTriggerPerfectDodge: () => void;
  debugDamageBoss: (amount: number) => void;
  debugGiveEvolveCharm: (count?: number) => void;
  debugTriggerLevelUp: () => void;
  debugRefreshSynergies: () => void;
  debugTriggerBossIntro: () => void;
  debugJumpToTime: (sec: number) => void;
  debugGetHeroScreenPos: () => { x: number; y: number };
  debugStepFrames: (count: number) => void;
  debugSetTickerPaused: (paused: boolean) => void;
  getSave: () => SaveData;
  getScreen: () => AppScreen;
  getPerfStats: () => {
    frames: number;
    avgWorkMs: number;
    p95WorkMs: number;
    maxWorkMs: number;
    lastWorkMs: number;
  };
  resetPerfStats: () => void;
  getState: () => {
    heroId: HeroId;
    screen: AppScreen;
    phase: GamePhase;
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: 1 | -1;
    hp: number;
    maxHp: number;
    level: number;
    xp: number;
    xpToNext: number;
    kills: number;
    elapsedSec: number;
    enemyCount: number;
    pickupCount: number;
    breakableCount: number;
    evolveCharms: number;
    pickupCombo: number;
    maxPickupCombo: number;
    spawnedKindMask: number;
    critCount: number;
    shakeScale: ShakeScale;
    ultCharge: number;
    bulletTimeRemaining: number;
    timeScale: number;
    perfectDodgeCount: number;
    boss: { active: boolean; hp: number; maxHp: number; phase: 1 | 2; aiState: string };
    weapons: WeaponLevels;
    passives: PassiveLevels;
    evolutions: WeaponEvolutions;
    activeSynergies: SynergyId[];
    afterimageCount: number;
    bossIntroTimer: number;
    victory: boolean;
    dashRemaining: number;
    deathRecap: DeathRecap | null;
    damageBySource: Record<DamageSourceId, number>;
    pendingChestReward: PendingChestReward | null;
    encirclementCount: number;
    dashCooldownRemaining: number;
    invulnRemaining: number;
    tickCount: number;
    zoom: number;
    viewport: { width: number; height: number; dpr: number; orientation: string };
  };
}

declare global {
  interface Window {
    __SPIRIT_PACT__?: DebugGameHandle;
  }
}

async function boot(): Promise<void> {
  const canvasMount = document.getElementById('canvas-mount');
  const hudRoot = document.getElementById('hud-root');
  if (!canvasMount || !hudRoot) {
    throw new Error('Missing #canvas-mount or #hud-root in index.html');
  }

  const params = new URLSearchParams(window.location.search);
  const stressParam = Number.parseInt(params.get('stress') ?? '0', 10);
  const stressCount = Number.isFinite(stressParam) && stressParam > 0 ? stressParam : 0;
  const forceBoss = params.get('boss') === '1';
  const juiceDemo = params.get('juice') === 'demo';
  const motionDemo = params.get('motion') === 'demo';
  const vfxDemo = params.get('vfx') === 'demo';
  const diffParam = params.get('difficulty');
  const heroParam = params.get('hero');
  const zoomParam = Number.parseFloat(params.get('zoom') ?? '1');
  const zoomMultiplier = Number.isFinite(zoomParam) && zoomParam > 0 ? zoomParam : 1;
  const autostart =
    params.get('autostart') === '1' ||
    stressCount > 0 ||
    forceBoss ||
    juiceDemo ||
    motionDemo ||
    vfxDemo;

  let save = loadSave();
  if (diffParam === 'shura' || diffParam === 'normal') {
    save = { ...save, difficulty: diffParam };
  }
  const initialHeroId: HeroId =
    heroParam === 'hero_ronin' || heroParam === 'hero_kitsune' || heroParam === 'hero_miko'
      ? heroParam
      : save.selectedHeroId;
  const initialScreen: AppScreen = autostart ? 'game' : 'title';

  const audio = new AudioEngine(save.muted);
  const [pixi, gameAssets] = await Promise.all([
    createPixiContext(canvasMount),
    loadGameAssets(initialHeroId),
  ]);
  pixi.app.ticker.minFPS = 4;
  const world = createWorldSim(HEROES[initialHeroId], {
    stressCount,
    forceBoss,
    juiceDemo,
    motionDemo,
    vfxDemo,
    difficulty: save.difficulty,
    shopLevels: save.shopLevels,
  });
  world.language = save.language;
  if (initialScreen !== 'game') {
    world.phase = 'paused';
  } else {
    audio.startBgm();
  }

  const loop = new FixedStepAccumulator();
  const renderer = new GameRenderer(pixi, world, gameAssets, zoomMultiplier);
  let gameOverRecorded = false;
  let frameStartMs = 0;
  let lastWorkMs = 0;
  const workSamples: number[] = [];

  const hud = new HudAndInputController(hudRoot, save, initialScreen, {
    onFirstGesture: () => audio.unlock(),
    onSelectHero: (heroId) => {
      save = { ...save, selectedHeroId: heroId };
      persistSave(save);
      void gameAssets.ensureHeroAtlas(heroId);
    },
    onStartRun: async (heroId) => {
      await gameAssets.ensureHeroAtlas(heroId);
      gameOverRecorded = false;
      save = { ...save, selectedHeroId: heroId };
      persistSave(save);
      hud.setSave(save);
      resetWorldSim(world, save.shopLevels, save.difficulty, undefined, HEROES[heroId]);
      renderer.setHero(world.heroDef);
      renderer.resetEffects();
      renderer.camera.snap(world.hero.x, world.hero.y);
      hud.setHero(heroId);
      hud.setScreen('game');
      audio.setBossMode(world.boss.active);
      audio.startBgm();
    },
    onBuyShopItem: (id) => {
      const res = purchaseShopUpgrade(save, id);
      if (res.ok) {
        save = res.save;
        persistSave(save);
        hud.setSave(save);
      }
    },
    onToggleMute: () => {
      save = { ...save, muted: !save.muted };
      audio.setMuted(save.muted);
      persistSave(save);
      hud.setSave(save);
    },
    onToggleLanguage: () => {
      save = { ...save, language: save.language === 'zh' ? 'en' : 'zh' };
      world.language = save.language;
      persistSave(save);
      hud.setSave(save);
    },
    onCycleShakeScale: () => {
      const next: ShakeScale = save.shakeScale === 1 ? 0.5 : save.shakeScale === 0.5 ? 0 : 1;
      save = { ...save, shakeScale: next };
      persistSave(save);
      hud.setSave(save);
    },
    onToggleDifficulty: () => {
      const next = save.difficulty === 'normal' ? 'shura' : 'normal';
      save = { ...save, difficulty: next };
      world.difficulty = next;
      persistSave(save);
      hud.setSave(save);
    },
    onTogglePause: () => {
      togglePause(world);
      hud.updateHud(world, pixi.metrics, 1 / 60);
    },
    onSelectUpgrade: (idx) => {
      selectUpgradeChoice(world, idx);
      hud.updateHud(world, pixi.metrics, 1 / 60);
    },
    onSwitchEvoWeapon: (wid) => {
      if (switchPendingEvolutionWeapon(world, wid)) {
        hud.refreshLevelUpModal(world);
      }
    },
    onClaimChest: () => {
      claimChestReward(world);
      hud.updateHud(world, pixi.metrics, 1 / 60);
    },
    onRestart: () => {
      gameOverRecorded = false;
      resetWorldSim(world, save.shopLevels, save.difficulty);
      renderer.resetEffects();
      renderer.camera.snap(world.hero.x, world.hero.y);
      audio.setBossMode(world.boss.active);
    },
    onReturnTitle: () => {
      audio.stopBgm();
      audio.setSuspended(true);
      world.phase = 'paused';
      renderer.resetEffects();
      hud.setScreen('title');
    },
    onOpenShopFromGameOver: () => {
      audio.stopBgm();
      audio.setSuspended(true);
      world.phase = 'paused';
      renderer.resetEffects();
      hud.setScreen('shop');
    },
  });

  hud.setHero(initialHeroId);
  let stepSimTick: (fixedDt: number) => void = () => {};

  window.__SPIRIT_PACT__ = {
    world,
    debugKillHero: (source?: HeroDamageSourceInfo) => {
      world.revivesRemaining = 0;
      world.hero.invulnRemaining = 0;
      world.hero.damageInvulnRemaining = 0;
      const src: HeroDamageSourceInfo = source ?? {
        key: 'e_tengu',
        x: world.hero.x + 88,
        y: world.hero.y - 24,
      };
      // Seed realistic recent hits if none recorded yet
      if (world.recentHits.length === 0) {
        damageHero(world, 18, src);
        world.hero.damageInvulnRemaining = 0;
      }
      damageHero(world, world.hero.hp + 999, src);
      renderer.render(world, 1, 1 / 60, save.shakeScale);
      hud.updateHud(world, pixi.metrics, 1 / 60);
      pixi.app.render();
    },
    debugOpenChest: (fromBoss = true) => {
      world.chest.active = false;
      world.chest.fromBoss = fromBoss;
      world.pendingChestReward = rollPendingChestReward(world);
      world.phase = 'chest';
      renderer.render(world, 1, 1 / 60, save.shakeScale);
      hud.updateHud(world, pixi.metrics, 1 / 60);
      pixi.app.render();
    },
    debugTriggerPerfectDodge: () => {
      triggerPerfectDodge(world);
      audio.playPerfectDodge();
      hud.showToast(I18N[save.language].perfectDodgeToast, 1.4);
    },
    debugDamageBoss: (amount: number) => {
      if (world.boss.active) {
        world.boss.hp = Math.max(1, world.boss.hp - amount);
        world.boss.flashTimer = 0.1;
      }
    },
    debugGiveEvolveCharm: (count = 1) => {
      world.evolveCharms += count;
      hud.showToast(I18N[save.language].evolveCharmToast, 1.8);
      hud.updateHud(world, pixi.metrics, 1 / 60);
    },
    debugTriggerLevelUp: () => {
      world.pendingUpgradeChoices = pickThreeUpgrades(
        world.weapons,
        world.passives,
        () => 0.37,
        world.evolutions,
        world.evolveCharms,
        save.language,
        world.selectedEvoWeapon ?? undefined,
        world.heroDef.id,
      );
      if (world.pendingUpgradeChoices.length > 0) {
        world.phase = 'levelup';
        hud.updateHud(world, pixi.metrics, 1 / 60);
      }
    },
    debugRefreshSynergies: () => {
      refreshActiveSynergies(world);
      if (world.events.unlockedSynergy) {
        const sDef = SYNERGIES[world.events.unlockedSynergy];
        const sName = save.language === 'en' ? sDef.nameEn : sDef.name;
        hud.showToast(`${I18N[save.language].synergyUnlockedPrefix}${sName}`, 2.2);
      }
      hud.updateHud(world, pixi.metrics, 1 / 60);
    },
    debugTriggerBossIntro: () => {
      world.elapsedSec = Math.max(world.elapsedSec, 300);
      world.bulletTimeRemaining = 0;
      world.timeScale = 1;
      spawnBossSafely(world, 0.35);
      world.shakeIntensity = 8;
      audio.playBossAlert();
      renderer.render(world, 1, 1 / 60, save.shakeScale);
      hud.updateHud(world, pixi.metrics, 1 / 60);
      pixi.app.render();
    },
    debugJumpToTime: (sec: number) => {
      world.elapsedSec = sec;
      stepWorldSim(world, { moveX: 0, moveY: 0, magnitude: 0, dash: false, ult: false }, 1 / 60);
      renderer.render(world, 1, 1 / 60, save.shakeScale);
      hud.updateHud(world, pixi.metrics, 1 / 60);
      pixi.app.render();
    },
    debugGetHeroScreenPos: () => {
      const scale = renderer.zoom;
      return {
        x: pixi.metrics.width * 0.5 + (world.hero.x - renderer.camera.x) * scale,
        y: pixi.metrics.height * 0.5 + (world.hero.y - renderer.camera.y) * scale,
      };
    },
    debugStepFrames: (count: number) => {
      const fixedStep = 1 / 60;
      for (let i = 0; i < count; i++) {
        stepSimTick(fixedStep);
        renderer.render(world, 1, fixedStep, save.shakeScale);
        if (world.phase !== 'playing') break;
      }
      hud.updateHud(world, pixi.metrics, fixedStep);
      pixi.app.render();
    },
    debugSetTickerPaused: (paused: boolean) => {
      if (paused) pixi.app.ticker.stop();
      else pixi.app.ticker.start();
    },
    getSave: () => save,
    getScreen: () => hud.getScreen(),
    resetPerfStats: () => {
      workSamples.length = 0;
    },
    getPerfStats: () => {
      if (workSamples.length === 0) {
        return { frames: 0, avgWorkMs: 0, p95WorkMs: 0, maxWorkMs: 0, lastWorkMs: 0 };
      }
      const sorted = [...workSamples].sort((a, b) => a - b);
      const sum = workSamples.reduce((acc, v) => acc + v, 0);
      return {
        frames: workSamples.length,
        avgWorkMs: Number((sum / workSamples.length).toFixed(2)),
        p95WorkMs: Number((sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(2)),
        maxWorkMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
        lastWorkMs: Number(lastWorkMs.toFixed(2)),
      };
    },
    getState: () => ({
      heroId: world.heroDef.id,
      screen: hud.getScreen(),
      phase: world.phase,
      x: world.hero.x,
      y: world.hero.y,
      vx: world.hero.vx,
      vy: world.hero.vy,
      facing: world.hero.facing,
      hp: world.hero.hp,
      maxHp: world.hero.maxHp,
      level: world.level,
      xp: world.xp,
      xpToNext: world.xpToNext,
      kills: world.kills,
      elapsedSec: world.elapsedSec,
      enemyCount: world.enemies.activeCount,
      pickupCount: world.pickups.activeCount,
      breakableCount: world.breakables.activeCount,
      evolveCharms: world.evolveCharms,
      pickupCombo: world.pickupCombo,
      maxPickupCombo: world.maxPickupCombo,
      spawnedKindMask: world.spawnedKindMask,
      critCount: world.critCount,
      shakeScale: save.shakeScale,
      ultCharge: world.ultCharge,
      bulletTimeRemaining: world.bulletTimeRemaining,
      timeScale: world.timeScale,
      perfectDodgeCount: world.perfectDodgeCount,
      boss: {
        active: world.boss.active,
        hp: world.boss.hp,
        maxHp: world.boss.maxHp,
        phase: world.boss.phase,
        aiState: world.boss.aiState,
      },
      weapons: { ...world.weapons },
      passives: { ...world.passives },
      evolutions: { ...world.evolutions },
      activeSynergies: [...world.activeSynergies],
      afterimageCount: world.afterimageClones.length,
      bossIntroTimer: world.bossIntroTimer,
      victory: world.victory,
      dashRemaining: world.hero.dashRemaining,
      deathRecap: world.deathRecap,
      damageBySource: { ...world.damageBySource },
      pendingChestReward: world.pendingChestReward,
      encirclementCount: world.encirclementRings.length,
      dashCooldownRemaining: world.hero.dashCooldownRemaining,
      invulnRemaining: world.hero.invulnRemaining,
      tickCount: world.tickCount,
      zoom: renderer.zoom,
      viewport: {
        width: pixi.metrics.width,
        height: pixi.metrics.height,
        dpr: pixi.metrics.dpr,
        orientation: pixi.metrics.orientation,
      },
    }),
  };

  pixi.app.ticker.add(
    () => {
      frameStartMs = performance.now();
    },
    undefined,
    UPDATE_PRIORITY.HIGH,
  );

  stepSimTick = (frameDt: number): void => {
    if (hud.getScreen() !== 'game') return;
    const input = hud.consumeInput();
    loop.advance(frameDt, (fixedDt) => {
      stepWorldSim(world, input, fixedDt);
      if (world.events.dashed) audio.playDash();
      if (world.events.fired) audio.playShoot();
      if (world.events.hit) audio.playHit();
      if (world.events.pickup) {
        audio.playPickup(world.pickupCombo);
        const pk = world.events.pickedKind;
        if (pk === 'heal_pill') hud.showToast(I18N[save.language].healPillToast, 1.4);
        else if (pk === 'magnet') hud.showToast(I18N[save.language].magnetToast, 1.6);
        else if (pk === 'talisman_bomb') hud.showToast(I18N[save.language].bombToast, 1.6);
        else if (pk === 'stardust_coin') hud.showToast(I18N[save.language].stardustToast, 1.3);
        else if (pk === 'evolve_charm') hud.showToast(I18N[save.language].evolveCharmToast, 2.0);
      }
      if (world.events.leveledUp) audio.playLevelUp();
      if (world.events.playerHurt) audio.playHurt();
      if (world.events.newEnemyKind) {
        const edef = ENEMIES[world.events.newEnemyKind];
        const ename = save.language === 'en' ? edef.nameEn : edef.name;
        hud.showToast(`${I18N[save.language].newEnemyPrefix}${ename}`, 2.2);
      }
      if (world.events.hordeAlert) {
        audio.playBossAlert();
        hud.showToast(I18N[save.language].hordeToast, 2.5);
      }
      if (world.events.bossAlert) {
        audio.playBossAlert();
        hud.showToast(I18N[save.language].bossName, 2.2);
      }
      if (world.events.perfectDodge) {
        audio.playPerfectDodge();
        hud.showToast(I18N[save.language].perfectDodgeToast, 1.4);
      }
      if (world.events.ultimate) {
        audio.playUltimate();
        hud.showToast(save.language === 'en' ? world.heroDef.ultToastEn : world.heroDef.ultToastZh, 1.5);
      }
      if (world.events.revived) {
        audio.playLevelUp();
        hud.showToast(I18N[save.language].reviveToast, 1.8);
      }
      if (world.events.unlockedSynergy) {
        const sDef = SYNERGIES[world.events.unlockedSynergy];
        const sName = save.language === 'en' ? sDef.nameEn : sDef.name;
        audio.playLevelUp();
        hud.showToast(`${I18N[save.language].synergyUnlockedPrefix}${sName}`, 2.2);
      }
      if (world.events.evolvedId) {
        const eDef = EVOLUTIONS[world.events.evolvedId];
        const eName = save.language === 'en' ? eDef.nameEn : eDef.name;
        audio.playLevelUp();
        hud.showToast(`${I18N[save.language].evolveSuccessPrefix}${eName}`, 2.2);
      }
      if (world.events.synergyTriggered === 'syn_afterimage_volley') {
        hud.showToast(I18N[save.language].afterimageToast, 1.4);
      } else if (world.events.synergyTriggered === 'syn_wind_thunder_pull') {
        hud.showToast(I18N[save.language].vortexToast, 1.4);
      } else if (world.events.synergyTriggered === 'syn_spirit_reflow') {
        hud.showToast(I18N[save.language].reflowToast, 1.4);
      } else if (world.events.synergyTriggered) {
        const sDef = SYNERGIES[world.events.synergyTriggered];
        hud.showToast(save.language === 'en' ? sDef.nameEn : sDef.name, 1.3);
      }
      if (world.events.breachAlert) {
        audio.playBossAlert();
        hud.showToast(I18N[save.language].breachAlertToast, 2.4);
      }
      if (world.events.breachDodge) {
        audio.playPerfectDodge();
        hud.showToast(I18N[save.language].breachDodgeToast, 1.8);
      }
      if (world.ultCharge >= 100 && !world.ultReadyNotified && world.phase === 'playing') {
        world.ultReadyNotified = true;
        const uName = save.language === 'en' ? world.heroDef.ultNameEn : world.heroDef.ultNameZh;
        hud.showToast(`${I18N[save.language].ultReadyToastPrefix}${uName}`, 2.0);
      }
      if (world.events.wispKingAlert) {
        audio.playBossAlert();
        hud.showToast(I18N[save.language].wispKingToast, 2.5);
      }
      if (world.events.victoryAlert) {
        audio.playLevelUp();
        hud.showToast(I18N[save.language].victoryToast, 2.2);
      }
    });

    audio.setBossMode(world.boss.active && world.phase === 'playing');

    if (world.phase === 'gameover' && !gameOverRecorded) {
      gameOverRecorded = true;
      save = {
        ...save,
        stardust: save.stardust + world.lastRunStardust,
        bestTimeSec: Math.max(save.bestTimeSec, world.elapsedSec),
        bestKills: Math.max(save.bestKills, world.kills),
      };
      persistSave(save);
      hud.setSave(save);
    }
  };

  pixi.app.ticker.add((ticker) => {
    const frameDt = Math.min(ticker.deltaMS / 1000, 0.25);
    const shouldSuspendBgm =
      (typeof document !== 'undefined' && document.hidden) ||
      hud.getScreen() !== 'game' ||
      world.phase !== 'playing';
    audio.setSuspended(shouldSuspendBgm);

    if (hud.getScreen() === 'game') {
      stepSimTick(frameDt);
      renderer.render(world, loop.alpha, frameDt, save.shakeScale);
      hud.updateHud(world, pixi.metrics, frameDt);
    } else {
      // Drifting night-market background with glowing lanterns on title/charselect/shop screens
      renderer.renderAmbientMenu(frameDt);
    }
  });

  pixi.app.ticker.add(
    () => {
      lastWorkMs = performance.now() - frameStartMs;
      workSamples.push(lastWorkMs);
      if (workSamples.length > 600) {
        workSamples.shift();
      }
    },
    undefined,
    UPDATE_PRIORITY.UTILITY,
  );

  const handleVisibilityChange = (): void => {
    const hidden = typeof document !== 'undefined' && document.hidden;
    audio.setSuspended(hidden || hud.getScreen() !== 'game' || world.phase !== 'playing');
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  window.addEventListener('beforeunload', () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    hud.destroy();
    renderer.destroy();
    gameAssets.destroy();
    pixi.destroy();
    audio.destroy();
  });
}

void boot();
