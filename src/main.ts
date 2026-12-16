import './ui/styles.css';
import { UPDATE_PRIORITY } from 'pixi.js';
import { AudioEngine } from './audio/audioEngine.ts';
import { HERO_MIKO } from './data/heroes.ts';
import { I18N } from './data/i18n.ts';
import {
  loadSave,
  persistSave,
  purchaseShopUpgrade,
  type SaveData,
} from './data/save.ts';
import type { PassiveLevels, WeaponLevels } from './data/weapons.ts';
import { GameRenderer } from './render/gameRenderer.ts';
import { loadGameAssets } from './render/mainAtlas.ts';
import { createPixiContext } from './render/pixiApp.ts';
import { FixedStepAccumulator } from './sim/fixedLoop.ts';
import {
  claimChestReward,
  createWorldSim,
  damageHero,
  resetWorldSim,
  selectUpgradeChoice,
  stepWorldSim,
  togglePause,
  triggerPerfectDodge,
  type GamePhase,
  type WorldSimState,
} from './sim/worldSim.ts';
import { HudAndInputController, type AppScreen } from './ui/hud.ts';

export interface DebugGameHandle {
  world: WorldSimState;
  debugKillHero: () => void;
  debugTriggerPerfectDodge: () => void;
  debugDamageBoss: (amount: number) => void;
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
    ultCharge: number;
    bulletTimeRemaining: number;
    timeScale: number;
    perfectDodgeCount: number;
    boss: { active: boolean; hp: number; maxHp: number; phase: 1 | 2; aiState: string };
    weapons: WeaponLevels;
    passives: PassiveLevels;
    dashRemaining: number;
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
  const autostart = params.get('autostart') === '1' || stressCount > 0 || forceBoss;

  let save = loadSave();
  const initialScreen: AppScreen = autostart ? 'game' : 'title';

  const audio = new AudioEngine(save.muted);
  const [pixi, gameAssets] = await Promise.all([
    createPixiContext(canvasMount),
    loadGameAssets(),
  ]);
  const world = createWorldSim(HERO_MIKO, {
    stressCount,
    forceBoss,
    shopLevels: save.shopLevels,
  });
  if (initialScreen !== 'game') {
    world.phase = 'paused';
  } else {
    audio.startBgm();
  }

  const loop = new FixedStepAccumulator();
  const renderer = new GameRenderer(pixi, world, gameAssets);
  let gameOverRecorded = false;
  let frameStartMs = 0;
  let lastWorkMs = 0;
  const workSamples: number[] = [];

  const hud = new HudAndInputController(hudRoot, save, initialScreen, {
    onFirstGesture: () => audio.unlock(),
    onStartRun: () => {
      gameOverRecorded = false;
      resetWorldSim(world, save.shopLevels);
      renderer.resetEffects();
      renderer.camera.snap(world.hero.x, world.hero.y);
      hud.setScreen('game');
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
      persistSave(save);
      hud.setSave(save);
    },
    onTogglePause: () => {
      togglePause(world);
    },
    onSelectUpgrade: (idx) => {
      selectUpgradeChoice(world, idx);
    },
    onClaimChest: () => {
      claimChestReward(world);
    },
    onRestart: () => {
      gameOverRecorded = false;
      resetWorldSim(world, save.shopLevels);
      renderer.resetEffects();
      renderer.camera.snap(world.hero.x, world.hero.y);
      audio.setBossMode(world.boss.active);
    },
    onReturnTitle: () => {
      audio.stopBgm();
      world.phase = 'paused';
      hud.setScreen('title');
    },
  });

  window.__SPIRIT_PACT__ = {
    world,
    debugKillHero: () => {
      world.revivesRemaining = 0;
      world.hero.invulnRemaining = 0;
      world.hero.damageInvulnRemaining = 0;
      damageHero(world, world.hero.hp + 999);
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
      dashRemaining: world.hero.dashRemaining,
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

  pixi.app.ticker.add((ticker) => {
    const frameDt = Math.min(ticker.deltaMS / 1000, 0.25);

    if (hud.getScreen() === 'game') {
      const input = hud.consumeInput();
      const { alpha } = loop.advance(frameDt, (fixedDt) => {
        stepWorldSim(world, input, fixedDt);
        if (world.events.dashed) audio.playDash();
        if (world.events.fired) audio.playShoot();
        if (world.events.hit) audio.playHit();
        if (world.events.pickup) audio.playPickup();
        if (world.events.leveledUp) audio.playLevelUp();
        if (world.events.playerHurt) audio.playHurt();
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
          hud.showToast(I18N[save.language].ultToast, 1.5);
        }
        if (world.events.revived) {
          audio.playLevelUp();
          hud.showToast(I18N[save.language].reviveToast, 1.8);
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

      renderer.render(world, alpha, frameDt);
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

  window.addEventListener('beforeunload', () => {
    hud.destroy();
    renderer.destroy();
    gameAssets.destroy();
    pixi.destroy();
    audio.destroy();
  });
}

void boot();
