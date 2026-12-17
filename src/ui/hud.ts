import { HEROES, type HeroId } from '../data/heroes.ts';
import { I18N, type Translations } from '../data/i18n.ts';
import {
  SHOP_ITEMS,
  computeStardustEarned,
  getShopItemCost,
  type Language,
  type SaveData,
  type ShopUpgradeId,
} from '../data/save.ts';
import {
  EVOLUTIONS,
  PASSIVES,
  SYNERGIES,
  WEAPONS,
  getEvolvableWeapons,
  type PassiveId,
  type WeaponId,
} from '../data/weapons.ts';
import type { ViewportMetrics } from '../render/pixiApp.ts';
import { isHeroInvulnerable } from '../sim/heroSim.ts';
import { combineInputAxes, type NormalizedInput, type RawInputAxes } from '../sim/input.ts';
import type { UpgradeOption } from '../sim/progression.ts';
import {
  rollPendingChestReward,
  type DamageSourceId,
  type GamePhase,
  type PendingChestReward,
  type WorldSimState,
} from '../sim/worldSim.ts';
import {
  drawAtlasIconPreview,
  drawChestHeroPreviewFrame,
  drawUpgradePreviewFrame,
  preloadCardPreviewAssets,
} from './cardPreview.ts';
import { HERO_UI_ASSETS } from './heroAssets.ts';

export type AppScreen = 'title' | 'charselect' | 'shop' | 'game';

const JOYSTICK_MAX_RADIUS = 52;
const JOYSTICK_DEADZONE = 5;

export interface HudCallbacks {
  onFirstGesture?: () => void;
  onStartRun: (heroId: HeroId) => void | Promise<void>;
  onSelectHero?: (heroId: HeroId) => void;
  onBuyShopItem: (id: ShopUpgradeId) => void;
  onToggleMute: () => void;
  onToggleLanguage: () => void;
  onCycleShakeScale: () => void;
  onToggleDifficulty: () => void;
  onTogglePause: () => void;
  onSelectUpgrade: (index: number) => void;
  onSwitchEvoWeapon: (wid: WeaponId) => void;
  onClaimChest: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onOpenShopFromGameOver: () => void;
}

export class HudAndInputController {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private screen: AppScreen;
  private save: SaveData;

  private readonly screenTitle: HTMLElement;
  private readonly screenCharSelect: HTMLElement;
  private readonly screenShop: HTMLElement;
  private readonly gameHud: HTMLElement;

  private readonly xpFillEl: HTMLElement;
  private readonly timelineFillEl: HTMLElement;
  private readonly timelineNodeEls: HTMLElement[] = [];
  private readonly timelineLabelEls: HTMLElement[] = [];
  private readonly bossIntroBanner: HTMLElement;
  private readonly bossIntroTitleEl: HTMLElement;
  private readonly bossIntroSubEl: HTMLElement;
  private readonly perfectDodgeBanner: HTMLElement;
  private readonly bossBarWrap: HTMLElement;
  private readonly bossBarName: HTMLElement;
  private readonly bossBarPhase: HTMLElement;
  private readonly bossBarFill: HTMLElement;
  private readonly hudAvatarEl: HTMLImageElement;
  private readonly hudHeroNameEl: HTMLElement;
  private readonly levelPillEl: HTMLElement;
  private readonly diffPillEl: HTMLElement;
  private readonly invulnTag: HTMLElement;
  private readonly hpFillEl: HTMLElement;
  private readonly hpTextEl: HTMLElement;
  private readonly loadoutEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly telemetryEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly ultBtn: HTMLButtonElement;
  private readonly ultSubEl: HTMLElement;
  private readonly dashBtn: HTMLButtonElement;
  private readonly dashSubEl: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly muteHudBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;

  private readonly pauseModal: HTMLElement;
  private readonly levelUpModal: HTMLElement;
  private readonly evoWeaponTabs: HTMLElement;
  private readonly upgradeGrid: HTMLElement;
  private readonly chestModal: HTMLElement;
  private readonly chestLootGrid: HTMLElement;
  private readonly chestHeroCanvas: HTMLCanvasElement;
  private readonly gameOverModal: HTMLElement;
  private readonly finalTimeEl: HTMLElement;
  private readonly finalKillsEl: HTMLElement;
  private readonly finalLevelEl: HTMLElement;
  private readonly finalStardustEl: HTMLElement;
  private readonly gameOverRecapBox: HTMLElement;
  private readonly gameOverDpsList: HTMLElement;
  private readonly gameOverShrineGoal: HTMLElement;

  private readonly keysDown = new Set<string>();
  private dashQueued = false;
  private ultQueued = false;
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyX = 0;
  private joyY = 0;

  private gestureUnlocked = false;
  private readonly isTouchPrimary: boolean;
  private readonly debugMode: boolean;
  private touchHintDismissed = false;
  private touchHintTimer = 5.0;
  private readonly touchDragHintEl: HTMLElement;
  private lastPhase: GamePhase = 'playing';
  private toastTimer = 0;

  private cachedXpPct = '';
  private cachedHpPct = '';
  private cachedHpText = '';
  private cachedLevel = -1;
  private cachedInvuln = false;
  private cachedTimer = '';
  private cachedTelemetry = '';
  private cachedLoadout = '';
  private cachedDashCd = '';
  private cachedUltText = '';
  private cachedUltReady = false;
  private cachedBossVisible = false;
  private cachedBossPct = '';
  private cachedBossPhase = 1;
  private lastTelemetryAt = 0;
  private previewRafId: number | null = null;
  private chestRafId: number | null = null;
  private renderedChestRewardRef: PendingChestReward | null = null;
  private previewCanvases: Array<{ canvas: HTMLCanvasElement; opt: UpgradeOption }> = [];
  private activeHeroId: HeroId = 'hero_miko';

  constructor(
    root: HTMLElement,
    initialSave: SaveData,
    initialScreen: AppScreen,
    callbacks: HudCallbacks,
  ) {
    this.root = root;
    this.save = initialSave;
    this.activeHeroId = initialSave.selectedHeroId;
    this.screen = initialScreen;
    this.callbacks = callbacks;
    this.isTouchPrimary =
      typeof window !== 'undefined' &&
      (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0));
    this.debugMode =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('debug') === '1';

    this.root.innerHTML = `
      <div class="screen-overlay" id="screen-title"></div>
      <div class="screen-overlay hidden" id="screen-charselect"></div>
      <div class="screen-overlay hidden" id="screen-shop"></div>

      <div id="game-hud" class="hidden">
        <div class="hud-top-area">
          <div class="xp-bar-wrap">
            <div class="xp-bar-fill" id="xp-bar-fill"></div>
          </div>
          <div class="timeline-wrap" id="timeline-wrap">
            <div class="timeline-track">
              <div class="timeline-fill" id="timeline-fill"></div>
              <div class="timeline-node" data-sec="120" style="left:20%"><span class="tl-dot"></span><span class="tl-lbl" id="tl-lbl-0">2:00 鬼火王</span></div>
              <div class="timeline-node" data-sec="300" style="left:50%"><span class="tl-dot"></span><span class="tl-lbl" id="tl-lbl-1">5:00 赤鬼</span></div>
              <div class="timeline-node" data-sec="480" style="left:80%"><span class="tl-dot"></span><span class="tl-lbl" id="tl-lbl-2">8:00 百鬼潮</span></div>
              <div class="timeline-node" data-sec="600" style="left:100%"><span class="tl-dot"></span><span class="tl-lbl" id="tl-lbl-3">10:00 通关</span></div>
            </div>
          </div>
          <div class="boss-bar-wrap hidden" id="boss-bar-wrap">
            <div class="boss-bar-head">
              <span id="boss-bar-name">赤鬼</span>
              <span id="boss-bar-phase">第一阶段</span>
            </div>
            <div class="boss-bar-track">
              <div class="boss-bar-fill" id="boss-bar-fill"></div>
            </div>
          </div>
          <div class="hud-top">
            <div class="hud-badge">
              <div class="hud-badge-head">
                <img src="${HERO_UI_ASSETS[initialSave.selectedHeroId].portraitUrl}" alt="Hero" class="hud-avatar" id="hud-avatar" />
                <div class="hud-badge-info">
                  <div class="hud-title-row">
                    <span class="hud-hero-name" id="hud-hero-name">绯音</span>
                    <span class="hud-level-pill" id="hud-level">Lv.1</span>
                    <span class="hud-diff-pill" id="hud-diff-pill">普通</span>
                    <span class="hud-invuln-tag" id="invuln-tag">无敌 0.25s</span>
                  </div>
                  <div class="hp-bar-track">
                    <div class="hp-bar-fill" id="hp-bar-fill"></div>
                    <div class="hp-bar-text" id="hp-bar-text">100 / 100</div>
                  </div>
                </div>
              </div>
              <div class="hud-loadout" id="hud-loadout"></div>
            </div>

            <div class="hud-right-col">
              <div class="hud-stats-box">
                <div class="hud-timer" id="hud-timer">00:00</div>
                <div class="hud-telemetry" id="hud-telemetry">击杀妖魔 0 · 星尘 0</div>
              </div>
              <div class="hud-top-buttons">
                <button type="button" class="hud-icon-btn" id="hud-mute-btn">🔊</button>
                <button type="button" class="hud-icon-btn" id="hud-pause-btn">⏸</button>
              </div>
            </div>
          </div>
          <div class="hud-toast" id="hud-toast"></div>
        </div>

        <div class="touch-drag-hint ${this.isTouchPrimary ? '' : 'hidden'}" id="touch-drag-hint">
          <div class="touch-drag-ring"></div>
          <span id="touch-drag-hint-text">拖动任意处移动</span>
        </div>

        <div class="perfect-dodge-banner hidden" id="perfect-dodge-banner">完美闪避！</div>

        <div class="boss-intro-banner hidden" id="boss-intro-banner">
          <div class="boss-intro-seal">鬼</div>
          <div class="boss-intro-title" id="boss-intro-title">百鬼大将 · 赤鬼</div>
          <div class="boss-intro-sub" id="boss-intro-sub">血月裂地 · 灾厄降临</div>
        </div>

        <div class="hud-bottom">
          <div class="hud-hint-mini">WASD · Space 冲刺 · Q 奥义 · Esc 暂停</div>
          <div class="action-buttons-wrap">
            <button type="button" class="ult-button" id="ult-btn" aria-label="Ultimate Q">
              <span id="ult-label">奥义</span>
              <span class="dash-sub" id="ult-sub">0%</span>
            </button>
            <button type="button" class="dash-button" id="dash-btn" aria-label="Dash">
              <span id="dash-label">冲刺</span>
              <span class="dash-sub" id="dash-sub">${this.isTouchPrimary ? '⚡' : 'SPACE'}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="joystick-base" id="joystick-base">
        <div class="joystick-knob" id="joystick-knob"></div>
      </div>

      <div class="modal-backdrop" id="pause-modal" role="dialog" aria-modal="true">
        <div class="modal-panel pause-modal-panel">
          <div class="modal-header">
            <h2 class="modal-title" id="pause-title">夜行暂停</h2>
          </div>
          <div class="title-actions">
            <button type="button" class="btn-primary" id="btn-pause-resume">继续战斗</button>
            <button type="button" class="btn-secondary" id="btn-pause-restart">重新开始</button>
            <div class="btn-row">
              <button type="button" class="btn-secondary" id="btn-pause-mute">静音切换</button>
              <button type="button" class="btn-secondary" id="btn-pause-lang">语言</button>
              <button type="button" class="btn-secondary" id="btn-pause-shake">震屏强度</button>
            </div>
            <button type="button" class="btn-secondary" id="btn-pause-title">返回标题</button>
          </div>
        </div>
      </div>

      <div class="modal-backdrop" id="levelup-modal" role="dialog" aria-modal="true">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 class="modal-title" id="levelup-title">灵契觉醒 · 升级三选一</h2>
            <p class="modal-subtitle" id="levelup-sub">点击卡片或按 1 / 2 / 3 选择强化</p>
          </div>
          <div class="evo-weapon-tabs hidden" id="evo-weapon-tabs"></div>
          <div class="upgrade-grid" id="upgrade-grid"></div>
        </div>
      </div>

      <div class="modal-backdrop" id="chest-modal" role="dialog" aria-modal="true">
        <div class="modal-panel chest-modal-panel">
          <div class="chest-hero-stage">
            <canvas id="chest-hero-canvas" width="132" height="106"></canvas>
          </div>
          <div class="modal-header">
            <h2 class="modal-title" id="chest-title">赤鬼神赐宝箱</h2>
            <p class="modal-subtitle" id="chest-sub">讨伐 Boss 获得神明赏赐！</p>
          </div>
          <div class="chest-loot-grid" id="chest-loot-grid"></div>
          <button type="button" class="btn-primary chest-claim-btn" id="btn-claim-chest">收下赏赐</button>
        </div>
      </div>

      <div class="modal-backdrop" id="gameover-modal" role="dialog" aria-modal="true">
        <div class="modal-panel gameover-panel">
          <div class="modal-header">
            <h2 class="modal-title" id="gameover-title" style="color: #ff3d6e;">夜行陨落</h2>
            <p class="modal-subtitle" id="gameover-sub">百鬼夜行仍在继续，重整灵契再战！</p>
          </div>
          <div class="gameover-recap-box hidden" id="gameover-recap-box"></div>
          <div class="gameover-stats">
            <div class="stat-cell">
              <div class="stat-label" id="lbl-survived">存活时间</div>
              <div class="stat-value" id="final-time">00:00</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label" id="lbl-kills">击杀妖魔</div>
              <div class="stat-value" id="final-kills">0</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label" id="lbl-level">最终等级</div>
              <div class="stat-value" id="final-level">Lv.1</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label" id="lbl-stardust">获得星尘</div>
              <div class="stat-value" id="final-stardust" style="color: #ffd36b;">+0</div>
            </div>
          </div>
          <div class="gameover-dps-wrap" id="gameover-dps-wrap">
            <div class="gameover-dps-list" id="gameover-dps-list"></div>
          </div>
          <div class="gameover-shrine-goal" id="gameover-shrine-goal"></div>
          <div class="gameover-actions">
            <button type="button" class="btn-primary" id="restart-btn">一键重开</button>
            <div class="gameover-sub-actions">
              <button type="button" class="btn-secondary" id="btn-gameover-shop">前往神社供奉</button>
              <button type="button" class="btn-secondary" id="btn-gameover-title">返回标题</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.screenTitle = this.requireEl('#screen-title');
    this.screenCharSelect = this.requireEl('#screen-charselect');
    this.screenShop = this.requireEl('#screen-shop');
    this.gameHud = this.requireEl('#game-hud');

    this.xpFillEl = this.requireEl('#xp-bar-fill');
    this.timelineFillEl = this.requireEl('#timeline-fill');
    this.root.querySelectorAll<HTMLElement>('.timeline-node').forEach((el) => {
      this.timelineNodeEls.push(el);
    });
    for (let i = 0; i < 4; i++) {
      this.timelineLabelEls.push(this.requireEl(`#tl-lbl-${i}`));
    }
    this.bossIntroBanner = this.requireEl('#boss-intro-banner');
    this.bossIntroTitleEl = this.requireEl('#boss-intro-title');
    this.bossIntroSubEl = this.requireEl('#boss-intro-sub');
    this.perfectDodgeBanner = this.requireEl('#perfect-dodge-banner');
    this.bossBarWrap = this.requireEl('#boss-bar-wrap');
    this.bossBarName = this.requireEl('#boss-bar-name');
    this.bossBarPhase = this.requireEl('#boss-bar-phase');
    this.bossBarFill = this.requireEl('#boss-bar-fill');
    this.hudAvatarEl = this.requireEl('#hud-avatar') as HTMLImageElement;
    this.hudHeroNameEl = this.requireEl('#hud-hero-name');
    this.levelPillEl = this.requireEl('#hud-level');
    this.diffPillEl = this.requireEl('#hud-diff-pill');
    this.invulnTag = this.requireEl('#invuln-tag');
    this.hpFillEl = this.requireEl('#hp-bar-fill');
    this.hpTextEl = this.requireEl('#hp-bar-text');
    this.loadoutEl = this.requireEl('#hud-loadout');
    this.timerEl = this.requireEl('#hud-timer');
    this.telemetryEl = this.requireEl('#hud-telemetry');
    this.toastEl = this.requireEl('#hud-toast');
    this.touchDragHintEl = this.requireEl('#touch-drag-hint');
    this.ultBtn = this.requireEl('#ult-btn') as HTMLButtonElement;
    this.ultSubEl = this.requireEl('#ult-sub');
    this.dashBtn = this.requireEl('#dash-btn') as HTMLButtonElement;
    this.dashSubEl = this.requireEl('#dash-sub');
    this.joyBase = this.requireEl('#joystick-base');
    this.joyKnob = this.requireEl('#joystick-knob');
    this.muteHudBtn = this.requireEl('#hud-mute-btn') as HTMLButtonElement;
    this.pauseBtn = this.requireEl('#hud-pause-btn') as HTMLButtonElement;

    this.pauseModal = this.requireEl('#pause-modal');
    this.levelUpModal = this.requireEl('#levelup-modal');
    this.evoWeaponTabs = this.requireEl('#evo-weapon-tabs');
    this.upgradeGrid = this.requireEl('#upgrade-grid');
    this.chestModal = this.requireEl('#chest-modal');
    this.chestLootGrid = this.requireEl('#chest-loot-grid');
    this.chestHeroCanvas = this.requireEl('#chest-hero-canvas') as HTMLCanvasElement;
    this.gameOverModal = this.requireEl('#gameover-modal');
    this.finalTimeEl = this.requireEl('#final-time');
    this.finalKillsEl = this.requireEl('#final-kills');
    this.finalLevelEl = this.requireEl('#final-level');
    this.finalStardustEl = this.requireEl('#final-stardust');
    this.gameOverRecapBox = this.requireEl('#gameover-recap-box');
    this.gameOverDpsList = this.requireEl('#gameover-dps-list');
    this.gameOverShrineGoal = this.requireEl('#gameover-shrine-goal');

    this.bindEvents();
    preloadCardPreviewAssets();
    this.renderFrontEndScreens();
    this.applyScreenVisibility();
    this.applyTranslations();
  }

  private t(): Translations {
    return I18N[this.save.language];
  }

  private requireEl(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing HUD element: ${selector}`);
    return el;
  }

  setSave(save: SaveData): void {
    this.save = save;
    this.renderFrontEndScreens();
    this.applyTranslations();
  }

  setHero(heroId: HeroId): void {
    this.activeHeroId = heroId;
    const h = HEROES[heroId];
    const ui = HERO_UI_ASSETS[heroId];
    this.hudAvatarEl.src = ui.portraitUrl;
    this.hudAvatarEl.alt = this.save.language === 'en' ? h.nameEn : h.name;
    this.hudHeroNameEl.textContent = this.save.language === 'en' ? h.nameEn : h.name;
  }

  setScreen(next: AppScreen): void {
    this.screen = next;
    if (next !== 'game') {
      this.releaseJoystick();
      this.keysDown.clear();
      this.pauseModal.classList.remove('open');
      this.levelUpModal.classList.remove('open');
      this.chestModal.classList.remove('open');
      this.gameOverModal.classList.remove('open');
    }
    this.renderFrontEndScreens();
    this.applyScreenVisibility();
  }

  getScreen(): AppScreen {
    return this.screen;
  }

  showToast(text: string, duration = 1.6): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('visible');
    this.toastTimer = duration;
  }

  private applyScreenVisibility(): void {
    this.screenTitle.classList.toggle('hidden', this.screen !== 'title');
    this.screenCharSelect.classList.toggle('hidden', this.screen !== 'charselect');
    this.screenShop.classList.toggle('hidden', this.screen !== 'shop');
    this.gameHud.classList.toggle('hidden', this.screen !== 'game');
  }

  private renderFrontEndScreens(): void {
    const t = this.t();
    const lang: Language = this.save.language;

    const isShura = this.save.difficulty === 'shura';
    const diffName = isShura ? t.difficultyShura : t.difficultyNormal;
    const diffHint = isShura ? t.difficultyShuraHint : t.difficultyNormalHint;

    this.screenTitle.innerHTML = `
      <div class="title-showcase">
        <div class="screen-card glass-panel title-panel">
          <div class="title-hero-banner">
            <h1 class="title-logo">${t.gameTitle}</h1>
            <p class="title-sub">${t.gameSubtitle}</p>
          </div>
          <div class="title-meta-row">
            <span class="meta-pill" id="title-stardust">${t.stardust}: ${this.save.stardust}</span>
            <span class="meta-pill">${t.bestRecord}: ${this.formatTime(this.save.bestTimeSec)} · ${this.save.bestKills}</span>
          </div>
          <div class="title-actions">
            <button type="button" class="btn-primary" id="btn-start-run">${t.startRun}</button>
            <button type="button" class="btn-secondary difficulty-toggle ${isShura ? 'shura' : ''}" id="btn-title-diff">
              ${lang === 'en' ? 'Difficulty' : '难度'}: ${diffName} · ${diffHint}
            </button>
            <button type="button" class="btn-secondary" id="btn-open-shop">${t.shrineShop}</button>
            <div class="btn-row">
              <button type="button" class="btn-secondary" id="btn-title-lang">${t.language}</button>
              <button type="button" class="btn-secondary" id="btn-title-mute">${this.save.muted ? t.soundOff : t.soundOn}</button>
              <button type="button" class="btn-secondary" id="btn-title-shake">${t.shakeLabel}: ${Math.round(this.save.shakeScale * 100)}%</button>
            </div>
          </div>
        </div>
        <div class="standee-wrap">
          <img src="${HERO_UI_ASSETS[this.save.selectedHeroId].standUrl}" alt="${lang === 'en' ? HEROES[this.save.selectedHeroId].nameEn : HEROES[this.save.selectedHeroId].name}" class="hero-standee" />
        </div>
      </div>
    `;

    this.screenTitle.querySelector('#btn-start-run')?.addEventListener('click', () => {
      this.unlockAudioOnce();
      this.setScreen('charselect');
    });
    this.screenTitle.querySelector('#btn-title-diff')?.addEventListener('click', () => {
      this.callbacks.onToggleDifficulty();
    });
    this.screenTitle.querySelector('#btn-open-shop')?.addEventListener('click', () => {
      this.unlockAudioOnce();
      this.setScreen('shop');
    });
    this.screenTitle.querySelector('#btn-title-lang')?.addEventListener('click', () => {
      this.callbacks.onToggleLanguage();
    });
    this.screenTitle.querySelector('#btn-title-mute')?.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });
    this.screenTitle.querySelector('#btn-title-shake')?.addEventListener('click', () => {
      this.callbacks.onCycleShakeScale();
    });

    const heroOrder: HeroId[] = ['hero_miko', 'hero_ronin', 'hero_kitsune'];
    const heroBtnIdMap: Record<HeroId, string> = {
      hero_miko: 'btn-select-hero-miko',
      hero_ronin: 'btn-select-hero-ronin',
      hero_kitsune: 'btn-select-hero-kitsune',
    };
    const selectedHid: HeroId = this.save.selectedHeroId;
    const selHero = HEROES[selectedHid];
    const selName = lang === 'en' ? selHero.nameEn : selHero.name;
    const selTitle = lang === 'en' ? selHero.titleEn : selHero.title;
    const selUltName = lang === 'en' ? selHero.ultNameEn : selHero.ultNameZh;
    const selUltDesc = lang === 'en' ? selHero.ultDescEn : selHero.ultDescZh;

    this.screenCharSelect.innerHTML = `
      <div class="screen-card glass-panel charselect-panel">
        <div class="modal-header charselect-header">
          <h2 class="modal-title">${t.selectHeroTitle}</h2>
          <p class="modal-subtitle">${t.selectHeroSub}</p>
        </div>
        <div class="mobile-hero-tabs" id="mobile-hero-tabs">
          ${heroOrder
            .map((hid) => {
              const h = HEROES[hid];
              const hName = lang === 'en' ? h.nameEn : h.name;
              const isSel = hid === selectedHid;
              return `
                <button type="button" class="mobile-hero-tab ${isSel ? 'selected' : ''}" data-mobile-hero-tab="${hid}">
                  <img src="${HERO_UI_ASSETS[hid].portraitUrl}" alt="${hName}" class="mobile-hero-tab-avatar" />
                  <span>${hName}</span>
                </button>
              `;
            })
            .join('')}
        </div>
        <div class="charselect-body">
          <div class="hero-grid">
            ${heroOrder
              .map((hid) => {
                const h = HEROES[hid];
                const hName = lang === 'en' ? h.nameEn : h.name;
                const hTitle = lang === 'en' ? h.titleEn : h.title;
                const wDef = WEAPONS[h.startingWeapon];
                const wName = lang === 'en' ? wDef.nameEn : wDef.name;
                const traitName = lang === 'en' ? h.traitNameEn : h.traitNameZh;
                const traitDesc = lang === 'en' ? h.traitDescEn : h.traitDescZh;
                const ultName = lang === 'en' ? h.ultNameEn : h.ultNameZh;
                const isSel = hid === selectedHid;
                return `
                  <div class="hero-select-card ${isSel ? 'selected' : ''}" data-hero-card="${hid}">
                    <div class="hero-card-top">
                      <img src="${HERO_UI_ASSETS[hid].portraitUrl}" alt="${hName}" class="hero-select-avatar" />
                      <div>
                        <div class="upgrade-tag">${wName}</div>
                        <div class="upgrade-name">${hName}</div>
                        <div class="hero-card-title">${hTitle}</div>
                      </div>
                    </div>
                    <div class="hero-stat-row">
                      <span>HP ${h.maxHp}</span>
                      <span>${lang === 'en' ? 'SPD' : '移速'} ${h.moveSpeed}</span>
                      <span>${lang === 'en' ? 'DASH' : '冲刺'} ${h.dashCooldown.toFixed(2)}s</span>
                    </div>
                    <div class="hero-trait-box">
                      <div class="hero-trait-name">✦ ${traitName}</div>
                      <div class="upgrade-desc">${traitDesc}</div>
                    </div>
                    <div class="hero-ult-line">
                      <strong>${lang === 'en' ? 'ULT' : '奥义'}:</strong> ${ultName}
                    </div>
                    <button
                      type="button"
                      class="btn-primary hero-deploy-btn"
                      id="${heroBtnIdMap[hid]}"
                      data-hero-start="${hid}"
                    >${t.confirmStart}</button>
                  </div>
                `;
              })
              .join('')}
          </div>
          <div class="charselect-standee-wrap">
            <img src="${HERO_UI_ASSETS[selectedHid].standUrl}" alt="${selName}" class="charselect-standee" id="charselect-standee-img" />
            <div class="charselect-showcase-meta">
              <div class="upgrade-name" id="charselect-showcase-name">${selName} · ${selTitle}</div>
              <div class="upgrade-desc" id="charselect-showcase-ult">${selUltName}: ${selUltDesc}</div>
            </div>
          </div>
        </div>
        <div class="btn-row charselect-footer">
          <button type="button" class="btn-secondary difficulty-toggle ${isShura ? 'shura' : ''}" id="btn-char-diff">${lang === 'en' ? 'Difficulty' : '难度'}: ${diffName}</button>
          <button type="button" class="btn-secondary" id="btn-char-back">${t.back}</button>
        </div>
      </div>
    `;

    const selectHeroPreview = (hid: HeroId): void => {
      this.save = { ...this.save, selectedHeroId: hid };
      this.callbacks.onSelectHero?.(hid);
      this.screenCharSelect
        .querySelectorAll('[data-hero-card]')
        .forEach((el) => el.classList.toggle('selected', (el as HTMLElement).dataset.heroCard === hid));
      this.screenCharSelect
        .querySelectorAll('[data-mobile-hero-tab]')
        .forEach((el) => el.classList.toggle('selected', (el as HTMLElement).dataset.mobileHeroTab === hid));
      const h = HEROES[hid];
      const standImg = this.screenCharSelect.querySelector<HTMLImageElement>('#charselect-standee-img');
      const nameEl = this.screenCharSelect.querySelector('#charselect-showcase-name');
      const ultEl = this.screenCharSelect.querySelector('#charselect-showcase-ult');
      const hName = lang === 'en' ? h.nameEn : h.name;
      const hTitle = lang === 'en' ? h.titleEn : h.title;
      if (standImg) {
        standImg.src = HERO_UI_ASSETS[hid].standUrl;
        standImg.alt = hName;
      }
      if (nameEl) nameEl.textContent = `${hName} · ${hTitle}`;
      if (ultEl) {
        ultEl.textContent = `${lang === 'en' ? h.ultNameEn : h.ultNameZh}: ${lang === 'en' ? h.ultDescEn : h.ultDescZh}`;
      }
    };

    this.screenCharSelect.querySelectorAll<HTMLElement>('[data-mobile-hero-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const hid = tab.dataset.mobileHeroTab as HeroId | undefined;
        if (hid) selectHeroPreview(hid);
      });
    });

    this.screenCharSelect.querySelectorAll<HTMLElement>('[data-hero-card]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement | null)?.closest('[data-hero-start]')) return;
        const hid = card.dataset.heroCard as HeroId | undefined;
        if (hid) selectHeroPreview(hid);
      });
    });

    this.screenCharSelect.querySelectorAll<HTMLButtonElement>('[data-hero-start]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const hid = btn.dataset.heroStart as HeroId | undefined;
        if (!hid) return;
        this.unlockAudioOnce();
        this.callbacks.onStartRun(hid);
      });
    });
    this.screenCharSelect.querySelector('#btn-char-diff')?.addEventListener('click', () => {
      this.callbacks.onToggleDifficulty();
    });
    this.screenCharSelect.querySelector('#btn-char-back')?.addEventListener('click', () => {
      this.setScreen('title');
    });

    this.screenShop.innerHTML = `
      <div class="screen-card">
        <div class="modal-header">
          <h2 class="modal-title">${t.shopTitle}</h2>
          <p class="modal-subtitle">${t.shopSub} · <strong id="shop-stardust" style="color:#ffd36b;">${t.stardust}: ${this.save.stardust}</strong></p>
        </div>
        <div class="shop-grid">
          ${SHOP_ITEMS.map((item) => {
            const lv = this.save.shopLevels[item.id] ?? 0;
            const maxed = lv >= item.maxLevel;
            const cost = getShopItemCost(item.id, lv);
            const canBuy = !maxed && this.save.stardust >= cost;
            const name = lang === 'en' ? item.nameEn : item.nameZh;
            const desc = lang === 'en' ? item.descEn : item.descZh;
            return `
              <div class="shop-card">
                <div class="upgrade-tag">Lv.${lv}/${item.maxLevel}</div>
                <div class="upgrade-name" style="font-size:14px;">${name}</div>
                <div class="upgrade-desc" style="font-size:11px;">${desc}</div>
                <button
                  type="button"
                  class="shop-buy-btn"
                  data-shop-id="${item.id}"
                  data-testid="shop-buy-${item.id}"
                  ${canBuy ? '' : 'disabled'}
                >
                  ${maxed ? t.maxed : `${t.buy} (${cost})`}
                </button>
              </div>
            `;
          }).join('')}
        </div>
        <div class="btn-row">
          <button type="button" class="btn-secondary" id="btn-shop-back">${t.back}</button>
        </div>
      </div>
    `;

    this.screenShop.querySelectorAll<HTMLButtonElement>('[data-shop-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.shopId as ShopUpgradeId | undefined;
        if (id) this.callbacks.onBuyShopItem(id);
      });
    });
    this.screenShop.querySelector('#btn-shop-back')?.addEventListener('click', () => {
      this.setScreen('title');
    });
  }

  private applyTranslations(): void {
    const t = this.t();
    const curHero = HEROES[this.activeHeroId];
    this.hudHeroNameEl.textContent =
      this.save.language === 'en' ? curHero.nameEn : curHero.name;
    this.hudAvatarEl.src = HERO_UI_ASSETS[this.activeHeroId].portraitUrl;
    this.hudAvatarEl.alt = this.hudHeroNameEl.textContent;
    this.invulnTag.textContent = t.invulnTag;
    this.requireEl('#dash-label').textContent = t.dash;
    this.requireEl('#ult-label').textContent = t.ult;
    this.muteHudBtn.textContent = this.save.muted ? '🔇' : '🔊';

    const shakePct = `${Math.round(this.save.shakeScale * 100)}%`;
    this.requireEl('#pause-title').textContent = t.pauseTitle;
    this.requireEl('#btn-pause-resume').textContent = t.resume;
    this.requireEl('#btn-pause-restart').textContent = t.restart;
    this.requireEl('#btn-pause-mute').textContent = this.save.muted ? t.soundOff : t.soundOn;
    this.requireEl('#btn-pause-lang').textContent = t.language;
    this.requireEl('#btn-pause-shake').textContent = `${t.shakeLabel}: ${shakePct}`;
    this.requireEl('#btn-pause-title').textContent = t.returnTitle;

    const isCompactMobile =
      this.isTouchPrimary || (typeof window !== 'undefined' && window.innerWidth <= 620);
    const isNarrowPortrait = typeof window !== 'undefined' && window.innerWidth <= 480;

    this.requireEl('#levelup-title').textContent = t.levelUpTitle;
    this.requireEl('#levelup-sub').textContent = isCompactMobile ? t.levelUpSubTouch : t.levelUpSub;
    this.requireEl('#touch-drag-hint-text').textContent = t.touchDragHint;
    this.requireEl('#chest-title').textContent = t.chestTitle;
    this.requireEl('#chest-sub').textContent = t.chestSub;
    this.requireEl('#btn-claim-chest').textContent = t.claimChest;

    this.requireEl('#gameover-title').textContent = t.gameOverTitle;
    this.requireEl('#gameover-sub').textContent = t.gameOverSub;
    this.requireEl('#lbl-survived').textContent = t.survivedTime;
    this.requireEl('#lbl-kills').textContent = t.killsLabel;
    this.requireEl('#lbl-level').textContent = t.levelLabel;
    this.requireEl('#lbl-stardust').textContent = t.stardustEarned;
    this.requireEl('#restart-btn').textContent = t.oneClickRestart;
    this.requireEl('#btn-gameover-shop').textContent = t.shrineShopJump;
    this.requireEl('#btn-gameover-title').textContent = t.returnTitle;
    this.bossBarName.textContent = t.bossName;
    this.bossIntroTitleEl.textContent = t.bossIntroTitle;
    this.bossIntroSubEl.textContent = t.bossIntroSub;
    this.perfectDodgeBanner.textContent = t.perfectDodgeCalligraphy;
    const nodeTimes = isNarrowPortrait ? ['2m', '5m', '8m', '10m'] : ['2:00', '5:00', '8:00', '10:00'];
    const compactNamesZh = ['鬼火王', '赤鬼', '潮', '通关'];
    const compactNamesEn = ['Wisp', 'Oni', 'Surge', 'Clear'];
    for (let i = 0; i < 4; i++) {
      if (this.timelineLabelEls[i]) {
        const lbl = isNarrowPortrait
          ? (this.save.language === 'en' ? compactNamesEn[i]! : compactNamesZh[i]!)
          : t.timelineNodes[i]!;
        this.timelineLabelEls[i]!.textContent = `${nodeTimes[i]} ${lbl}`;
      }
    }
  }

  private unlockAudioOnce(): void {
    if (!this.gestureUnlocked) {
      this.gestureUnlocked = true;
      this.callbacks.onFirstGesture?.();
    }
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    this.unlockAudioOnce();
    if (this.screen !== 'game') return;

    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat && (this.lastPhase === 'playing' || this.lastPhase === 'paused')) {
        this.callbacks.onTogglePause();
      }
      return;
    }

    if (this.lastPhase === 'levelup') {
      if (e.code === 'Digit1') this.callbacks.onSelectUpgrade(0);
      if (e.code === 'Digit2') this.callbacks.onSelectUpgrade(1);
      if (e.code === 'Digit3') this.callbacks.onSelectUpgrade(2);
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) this.dashQueued = true;
      return;
    }
    if (e.code === 'KeyQ') {
      e.preventDefault();
      if (!e.repeat) this.ultQueued = true;
      return;
    }
    this.keysDown.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.keysDown.clear();
    this.releaseJoystick();
  };

  private readonly handleDashPointerDown = (e: PointerEvent): void => {
    e.stopPropagation();
    e.preventDefault();
    this.unlockAudioOnce();
    this.dashQueued = true;
    this.dashBtn.classList.add('pressed');
  };

  private readonly handleDashPointerUp = (): void => {
    this.dashBtn.classList.remove('pressed');
  };

  private readonly handleUltPointerDown = (e: PointerEvent): void => {
    e.stopPropagation();
    e.preventDefault();
    this.unlockAudioOnce();
    this.ultQueued = true;
  };

  private readonly handleRootPointerDown = (e: PointerEvent): void => {
    if (this.screen !== 'game' || this.lastPhase !== 'playing') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.joyPointerId !== null) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '#dash-btn, #ult-btn, #hud-mute-btn, #hud-pause-btn, .modal-backdrop, .screen-overlay',
      )
    ) {
      return;
    }

    this.unlockAudioOnce();
    if (!this.touchHintDismissed) {
      this.touchHintDismissed = true;
      this.touchDragHintEl.classList.add('hidden');
    }
    this.joyPointerId = e.pointerId;
    this.joyOriginX = e.clientX;
    this.joyOriginY = e.clientY;
    this.joyX = 0;
    this.joyY = 0;

    this.joyBase.style.left = `${this.joyOriginX}px`;
    this.joyBase.style.top = `${this.joyOriginY}px`;
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.joyBase.classList.add('visible');
  };

  private readonly handleWindowPointerMove = (e: PointerEvent): void => {
    if (this.joyPointerId !== e.pointerId) return;
    const dx = e.clientX - this.joyOriginX;
    const dy = e.clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);

    if (dist <= JOYSTICK_DEADZONE) {
      this.joyX = 0;
      this.joyY = 0;
      this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
      return;
    }

    const clampedDist = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const offsetX = (dx / dist) * clampedDist;
    const offsetY = (dy / dist) * clampedDist;
    this.joyX = offsetX / JOYSTICK_MAX_RADIUS;
    this.joyY = offsetY / JOYSTICK_MAX_RADIUS;
    this.joyKnob.style.transform = `translate3d(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px, 0)`;
  };

  private readonly handleWindowPointerUp = (e: PointerEvent): void => {
    if (this.joyPointerId === e.pointerId) {
      this.releaseJoystick();
    }
  };

  private releaseJoystick(): void {
    this.joyPointerId = null;
    this.joyX = 0;
    this.joyY = 0;
    this.joyBase.classList.remove('visible');
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);

    this.dashBtn.addEventListener('pointerdown', this.handleDashPointerDown);
    window.addEventListener('pointerup', this.handleDashPointerUp);
    window.addEventListener('pointercancel', this.handleDashPointerUp);
    this.ultBtn.addEventListener('pointerdown', this.handleUltPointerDown);

    this.root.addEventListener('pointerdown', this.handleRootPointerDown);
    window.addEventListener('pointermove', this.handleWindowPointerMove);
    window.addEventListener('pointerup', this.handleWindowPointerUp);
    window.addEventListener('pointercancel', this.handleWindowPointerUp);

    this.muteHudBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleMute();
    });
    this.pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTogglePause();
    });

    this.requireEl('#btn-pause-resume').addEventListener('click', () => {
      this.callbacks.onTogglePause();
    });
    this.requireEl('#btn-pause-restart').addEventListener('click', () => {
      this.callbacks.onRestart();
    });
    this.requireEl('#btn-pause-mute').addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });
    this.requireEl('#btn-pause-lang').addEventListener('click', () => {
      this.callbacks.onToggleLanguage();
    });
    this.requireEl('#btn-pause-shake').addEventListener('click', () => {
      this.callbacks.onCycleShakeScale();
    });
    this.requireEl('#btn-pause-title').addEventListener('click', () => {
      this.callbacks.onReturnTitle();
    });

    this.requireEl('#btn-claim-chest').addEventListener('click', () => {
      this.callbacks.onClaimChest();
    });
    this.requireEl('#restart-btn').addEventListener('click', () => {
      this.callbacks.onRestart();
    });
    this.requireEl('#btn-gameover-shop').addEventListener('click', () => {
      this.callbacks.onOpenShopFromGameOver();
    });
    this.requireEl('#btn-gameover-title').addEventListener('click', () => {
      this.callbacks.onReturnTitle();
    });

    this.pauseModal.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.levelUpModal.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.chestModal.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.gameOverModal.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  consumeInput(): NormalizedInput {
    const raw: RawInputAxes = {
      up: this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp'),
      down: this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown'),
      left: this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft'),
      right: this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight'),
      joyX: this.joyX,
      joyY: this.joyY,
      dashPressed: this.dashQueued,
      ultPressed: this.ultQueued,
    };
    this.dashQueued = false;
    this.ultQueued = false;
    return combineInputAxes(raw);
  }

  private formatTime(sec: number): string {
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  private stopCardPreviews(): void {
    if (this.previewRafId !== null) {
      cancelAnimationFrame(this.previewRafId);
      this.previewRafId = null;
    }
    this.previewCanvases = [];
  }

  private stopChestPreview(): void {
    if (this.chestRafId !== null) {
      cancelAnimationFrame(this.chestRafId);
      this.chestRafId = null;
    }
  }

  refreshLevelUpModal(world: WorldSimState): void {
    const t = this.t();
    const lang = this.save.language;
    const evolvable = getEvolvableWeapons(world.weapons, world.evolutions, world.evolveCharms);
    if (evolvable.length >= 2) {
      const currentWid = world.pendingUpgradeChoices[0]?.weaponId ?? evolvable[0]!;
      this.evoWeaponTabs.classList.remove('hidden');
      this.evoWeaponTabs.innerHTML = `
        <span class="evo-tabs-label">${t.evoSwitchLabel}:</span>
        ${evolvable
          .map((wid) => {
            const wName = lang === 'en' ? WEAPONS[wid].nameEn : WEAPONS[wid].name;
            return `<button type="button" class="evo-weapon-tab ${wid === currentWid ? 'active' : ''}" data-evo-wid="${wid}">${wName}</button>`;
          })
          .join('')}
      `;
      this.evoWeaponTabs.querySelectorAll<HTMLButtonElement>('[data-evo-wid]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const wid = btn.dataset.evoWid as WeaponId | undefined;
          if (wid) this.callbacks.onSwitchEvoWeapon(wid);
        });
      });
    } else {
      this.evoWeaponTabs.classList.add('hidden');
      this.evoWeaponTabs.innerHTML = '';
    }
    this.renderUpgradeCards(world.pendingUpgradeChoices);
  }

  private renderChestModal(world: WorldSimState): void {
    this.stopChestPreview();
    const t = this.t();
    const lang = this.save.language;
    const reward = world.pendingChestReward ?? rollPendingChestReward(world);
    this.renderedChestRewardRef = world.pendingChestReward;

    this.requireEl('#chest-title').textContent = reward.fromBoss ? t.chestBossTitle : t.chestEliteTitle;
    this.requireEl('#chest-sub').textContent = reward.fromBoss ? t.chestBossSub : t.chestEliteSub;

    const totalStardust = reward.stardust + reward.stardustInsteadOfWeapon;
    const cards: Array<{ icon: string; badge: string; title: string; rare?: boolean }> = [
      {
        icon: 'pickup_stardust',
        badge: lang === 'en' ? 'CURRENCY' : '灵尘馈赠',
        title: `+${totalStardust} ${t.stardust}`,
      },
      {
        icon: 'pickup_heal_pill',
        badge: lang === 'en' ? 'RECOVERY' : '朱砂灵丹',
        title: `+${reward.healAmount} HP`,
      },
    ];

    if (reward.weaponUpgrade) {
      const wDef = WEAPONS[reward.weaponUpgrade.weaponId];
      const wName = lang === 'en' ? wDef.nameEn : wDef.name;
      const iconMap: Record<WeaponId, string> = {
        w_talisman: 'proj_talisman',
        w_blade: 'proj_blade',
        w_kitsune_ring: 'proj_foxfire',
      };
      cards.push({
        icon: iconMap[reward.weaponUpgrade.weaponId],
        badge: lang === 'en' ? 'WEAPON UP' : '神兵进阶',
        title: `${wName} → Lv.${reward.weaponUpgrade.newLevel}`,
      });
    }

    if (reward.grantedCharm) {
      cards.push({
        icon: 'pickup_evolve_charm',
        badge: lang === 'en' ? '★ RARE' : '★ 珍稀',
        title: lang === 'en' ? 'Evolve Charm +1' : '进化符 +1',
        rare: true,
      });
    }

    this.chestLootGrid.innerHTML = cards
      .map(
        (c, i) => `
        <div class="chest-loot-card ${c.rare ? 'rare' : ''}">
          <canvas class="chest-loot-icon" width="48" height="48" data-chest-icon-idx="${i}"></canvas>
          <span class="chest-loot-badge">${c.badge}</span>
          <div class="chest-loot-title">${c.title}</div>
        </div>
      `,
      )
      .join('');

    cards.forEach((c, i) => {
      const cv = this.chestLootGrid.querySelector<HTMLCanvasElement>(`[data-chest-icon-idx="${i}"]`);
      const ctx = cv?.getContext('2d');
      if (ctx) drawAtlasIconPreview(ctx, c.icon, 48, 48);
    });

    const startMs = performance.now();
    const tickChest = (now: number): void => {
      if (!this.chestModal.classList.contains('open')) return;
      const ctx = this.chestHeroCanvas.getContext('2d');
      if (ctx) drawChestHeroPreviewFrame(ctx, (now - startMs) / 1000, 132, 106);
      this.chestRafId = requestAnimationFrame(tickChest);
    };
    const initCtx = this.chestHeroCanvas.getContext('2d');
    if (initCtx) drawChestHeroPreviewFrame(initCtx, 0, 132, 106);
    this.chestRafId = requestAnimationFrame(tickChest);
  }

  private renderGameOverExtras(world: WorldSimState): void {
    const lang = this.save.language;
    // 1. Death Recap (hidden on victory)
    if (!world.victory && world.deathRecap) {
      const r = world.deathRecap;
      const killer = lang === 'en' ? r.killerNameEn : r.killerNameZh;
      const tip = lang === 'en' ? r.tipEn : r.tipZh;
      const hitLine =
        lang === 'en'
          ? `Last 3s: ${r.recent3sHits} hits (${r.recent3sDamage} dmg) · Fatal -${r.fatalDamage}`
          : `近 3 秒承伤 ${r.recent3sHits} 次（共 ${r.recent3sDamage} 点）· 致命一击 -${r.fatalDamage}`;
      this.gameOverRecapBox.classList.remove('hidden');
      this.gameOverRecapBox.innerHTML = `
        <div class="recap-killer-row">
          <span class="recap-badge">${lang === 'en' ? 'FATAL SOURCE' : '致命来源'}</span>
          <strong>${killer}</strong>
        </div>
        <div class="recap-hits-line">${hitLine}</div>
        <div class="recap-tip-line">💡 ${tip}</div>
      `;
    } else {
      this.gameOverRecapBox.classList.add('hidden');
      this.gameOverRecapBox.innerHTML = '';
    }

    // 2. DPS Breakdown Bars
    const sourceMeta: Array<{ id: DamageSourceId; zh: string; en: string; color: string }> = [
      { id: 'w_talisman', zh: '追踪符咒', en: 'Talisman', color: '#3df5ff' },
      { id: 'w_blade', zh: '回旋刀光', en: 'Blade', color: '#7df9ff' },
      { id: 'w_kitsune_ring', zh: '狐火环', en: 'Foxfire', color: '#ffd36b' },
      { id: 'ultimate', zh: '奥义爆发', en: 'Ultimate', color: '#c084fc' },
      { id: 'synergy', zh: '灵契联动', en: 'Synergy', color: '#ff7a99' },
    ];
    const entries = sourceMeta
      .map((m) => ({ ...m, dmg: Math.round(world.damageBySource[m.id] ?? 0) }))
      .filter((e) => e.dmg > 0)
      .sort((a, b) => b.dmg - a.dmg);
    const totalDmg = Math.max(1, entries.reduce((acc, e) => acc + e.dmg, 0));
    if (entries.length === 0) {
      this.gameOverDpsList.innerHTML = `<div class="dps-empty">${lang === 'en' ? 'Damage Breakdown: 0' : '本局输出占比：暂无伤害记录'}</div>`;
    } else {
      this.gameOverDpsList.innerHTML = entries
        .map((e) => {
          const pct = Math.max(2, Math.round((e.dmg / totalDmg) * 100));
          const lbl = lang === 'en' ? e.en : e.zh;
          return `
            <div class="dps-row">
              <span class="dps-label">${lbl}</span>
              <div class="dps-bar-track"><div class="dps-bar-fill" style="width:${pct}%;background:${e.color};"></div></div>
              <span class="dps-val">${e.dmg} (${pct}%)</span>
            </div>
          `;
        })
        .join('');
    }

    // 3. Next Shrine Offering Goal
    let bestTarget: { name: string; cost: number } | null = null;
    for (const item of SHOP_ITEMS) {
      const lv = this.save.shopLevels[item.id] ?? 0;
      if (lv >= item.maxLevel) continue;
      const cost = getShopItemCost(item.id, lv);
      const name = lang === 'en' ? item.nameEn : item.nameZh;
      if (!bestTarget || cost < bestTarget.cost) {
        bestTarget = { name, cost };
      }
    }
    if (!bestTarget) {
      this.gameOverShrineGoal.textContent =
        lang === 'en' ? 'All Shrine Offerings Maxed!' : '✦ 神社供奉已全部满级！';
    } else if (this.save.stardust >= bestTarget.cost) {
      this.gameOverShrineGoal.textContent =
        lang === 'en'
          ? `Ready to offer "${bestTarget.name}" (${bestTarget.cost} Stardust)!`
          : `✦ 星尘已够供奉「${bestTarget.name}」（${bestTarget.cost} 星尘）！`;
    } else {
      const need = bestTarget.cost - this.save.stardust;
      this.gameOverShrineGoal.textContent =
        lang === 'en'
          ? `Next Offering "${bestTarget.name}": need ${need} more Stardust`
          : `距下次供奉「${bestTarget.name}」还差 ${need} 星尘`;
    }
  }

  private renderUpgradeCards(choices: UpgradeOption[]): void {
    this.stopCardPreviews();
    this.upgradeGrid.innerHTML = '';
    const t = this.t();
    const isCompactMobile =
      this.isTouchPrimary || (typeof window !== 'undefined' && window.innerWidth <= 620);
    this.requireEl('#levelup-sub').textContent = isCompactMobile ? t.levelUpSubTouch : t.levelUpSub;

    choices.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `upgrade-card${opt.goldBorder ? ' gold-highlight' : ''}`;
      btn.id = `upgrade-card-${idx}`;
      btn.setAttribute('data-testid', `upgrade-card-${idx}`);
      const badgeClass = opt.goldBorder ? 'upgrade-link-badge' : 'upgrade-link-badge muted';
      btn.innerHTML = `
        <canvas class="upgrade-preview-canvas" width="220" height="74"></canvas>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="upgrade-tag">${opt.tag}</span>
          ${opt.linkBadge ? `<span class="${badgeClass}">${opt.linkBadge}</span>` : ''}
        </div>
        <div class="upgrade-name">${opt.name}</div>
        <div class="upgrade-desc">${opt.description}</div>
        ${opt.lockoutHint ? `<div class="upgrade-lockout-hint">${opt.lockoutHint}</div>` : ''}
      `;
      const canvas = btn.querySelector('canvas');
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) drawUpgradePreviewFrame(ctx, opt, 0.4, 220, 74, this.activeHeroId);
        this.previewCanvases.push({ canvas, opt });
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onSelectUpgrade(idx);
      });
      this.upgradeGrid.appendChild(btn);
    });

    const startMs = performance.now();
    const tickPreview = (now: number): void => {
      if (this.previewCanvases.length === 0) return;
      const tSec = (now - startMs) / 1000;
      for (const item of this.previewCanvases) {
        const ctx = item.canvas.getContext('2d');
        if (ctx) drawUpgradePreviewFrame(ctx, item.opt, tSec, 220, 74, this.activeHeroId);
      }
      this.previewRafId = requestAnimationFrame(tickPreview);
    };
    this.previewRafId = requestAnimationFrame(tickPreview);
  }

  updateHud(world: WorldSimState, _metrics: ViewportMetrics, frameDt: number): void {
    if (this.screen !== 'game') return;

    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - frameDt);
      if (this.toastTimer === 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    if (this.isTouchPrimary && !this.touchHintDismissed && world.phase === 'playing') {
      this.touchHintTimer = Math.max(0, this.touchHintTimer - frameDt);
      if (this.touchHintTimer === 0) {
        this.touchHintDismissed = true;
        this.touchDragHintEl.classList.add('hidden');
      }
    }

    const hero = world.hero;
    const invuln = isHeroInvulnerable(hero);
    if (invuln !== this.cachedInvuln) {
      this.cachedInvuln = invuln;
      this.invulnTag.classList.toggle('active', invuln);
    }

    const xpRatio = Math.max(0, Math.min(1, world.xp / Math.max(1, world.xpToNext)));
    const xpPct = `${(xpRatio * 100).toFixed(1)}%`;
    if (xpPct !== this.cachedXpPct) {
      this.cachedXpPct = xpPct;
      this.xpFillEl.style.width = xpPct;
    }

    if (world.level !== this.cachedLevel) {
      this.cachedLevel = world.level;
      this.levelPillEl.textContent = `Lv.${world.level}`;
    }

    const hpPct = `${Math.max(0, Math.min(100, (hero.hp / Math.max(1, hero.maxHp)) * 100)).toFixed(1)}%`;
    if (hpPct !== this.cachedHpPct) {
      this.cachedHpPct = hpPct;
      this.hpFillEl.style.width = hpPct;
    }
    const hpText = `${Math.ceil(hero.hp)} / ${hero.maxHp}`;
    if (hpText !== this.cachedHpText) {
      this.cachedHpText = hpText;
      this.hpTextEl.textContent = hpText;
    }

    if (world.boss.active !== this.cachedBossVisible) {
      this.cachedBossVisible = world.boss.active;
      this.bossBarWrap.classList.toggle('hidden', !world.boss.active);
    }
    if (world.boss.active) {
      const bPct = `${Math.max(0, Math.min(100, (world.boss.hp / world.boss.maxHp) * 100)).toFixed(1)}%`;
      if (bPct !== this.cachedBossPct) {
        this.cachedBossPct = bPct;
        this.bossBarFill.style.width = bPct;
      }
      if (world.boss.phase !== this.cachedBossPhase) {
        this.cachedBossPhase = world.boss.phase;
        this.bossBarPhase.textContent =
          world.boss.phase === 2 ? this.t().bossPhase2 : this.t().bossPhase1;
      }
    }

    const timeText = this.formatTime(world.elapsedSec);
    if (timeText !== this.cachedTimer) {
      this.cachedTimer = timeText;
      this.timerEl.textContent = timeText;
      const tlPct = `${Math.max(0, Math.min(100, (world.elapsedSec / 600) * 100)).toFixed(1)}%`;
      this.timelineFillEl.style.width = tlPct;
      for (const node of this.timelineNodeEls) {
        const sec = Number.parseFloat(node.dataset.sec ?? '0');
        node.classList.toggle('reached', world.elapsedSec >= sec);
      }
    }

    this.bossIntroBanner.classList.toggle('hidden', world.bossIntroTimer <= 0);
    this.perfectDodgeBanner.classList.toggle('hidden', world.bulletTimeRemaining <= 0);

    const t = this.t();
    const diffLabel = world.difficulty === 'shura' ? t.difficultyShura : t.difficultyNormal;
    if (this.diffPillEl.textContent !== diffLabel) {
      this.diffPillEl.textContent = diffLabel;
      this.diffPillEl.classList.toggle('shura', world.difficulty === 'shura');
    }

    const now = performance.now();
    if (now - this.lastTelemetryAt > 125) {
      this.lastTelemetryAt = now;
      const runStardust =
        computeStardustEarned(world.kills, world.elapsedSec, world.boss.defeated, world.difficulty) +
        world.chestStardustBonus;
      const baseTele = `${t.killsLabel} ${world.kills} · ${t.stardustHudPrefix} ${runStardust}`;
      const tele = this.debugMode
        ? `${baseTele} · ${world.enemies.activeCount}<br>X:${Math.round(hero.x)} Y:${Math.round(hero.y)}`
        : baseTele;
      if (tele !== this.cachedTelemetry) {
        this.cachedTelemetry = tele;
        this.telemetryEl.innerHTML = tele;
      }
    }

    const evoKey = `${world.evolutions.w_talisman ?? ''}-${world.evolutions.w_blade ?? ''}-${world.evolutions.w_kitsune_ring ?? ''}`;
    const synKey = world.activeSynergies.join(',');
    const loadoutKey = `${world.weapons.w_talisman}-${world.weapons.w_blade}-${world.weapons.w_kitsune_ring}-${world.passives.p_spirit}-${world.passives.p_haste}-${world.passives.p_magatama}-${world.passives.p_bell}-${world.passives.p_fan}-${evoKey}-${synKey}-${world.evolveCharms}-${this.save.language}`;
    if (loadoutKey !== this.cachedLoadout) {
      this.cachedLoadout = loadoutKey;
      const lang = this.save.language;
      const wIds: WeaponId[] = ['w_talisman', 'w_blade', 'w_kitsune_ring'];
      const pIds: PassiveId[] = ['p_spirit', 'p_haste', 'p_magatama', 'p_bell', 'p_fan'];
      const wHtml = wIds
        .filter((wid) => world.weapons[wid] > 0)
        .map((wid) => {
          const evoId = world.evolutions[wid];
          if (evoId) {
            const evoName = lang === 'en' ? EVOLUTIONS[evoId].nameEn : EVOLUTIONS[evoId].name;
            return `<span class="loadout-chip evolved">★ ${evoName}</span>`;
          }
          const wName = lang === 'en' ? WEAPONS[wid].nameEn : WEAPONS[wid].name;
          return `<span class="loadout-chip">${wName} Lv.${world.weapons[wid]}</span>`;
        })
        .join('');
      const pHtml = pIds
        .filter((pid) => world.passives[pid] > 0)
        .map((pid) => {
          const pName = lang === 'en' ? PASSIVES[pid].nameEn : PASSIVES[pid].name;
          return `<span class="loadout-chip passive">${pName} Lv.${world.passives[pid]}</span>`;
        })
        .join('');
      const sHtml = world.activeSynergies
        .map((sid) => {
          const sName = lang === 'en' ? SYNERGIES[sid].nameEn : SYNERGIES[sid].name;
          return `<span class="loadout-chip synergy">✦ ${sName}</span>`;
        })
        .join('');
      const cHtml =
        world.evolveCharms > 0
          ? `<span class="loadout-chip synergy">◈ ${lang === 'en' ? 'Charm' : '进化符'} ×${world.evolveCharms}</span>`
          : '';
      this.loadoutEl.innerHTML = wHtml + pHtml + sHtml + cHtml;
    }

    const dashReadyLabel = this.isTouchPrimary ? '⚡' : 'SPACE';
    const dashCd =
      hero.dashCooldownRemaining > 0 ? `${hero.dashCooldownRemaining.toFixed(1)}s` : dashReadyLabel;
    if (dashCd !== this.cachedDashCd) {
      this.cachedDashCd = dashCd;
      this.dashBtn.classList.toggle('on-cooldown', hero.dashCooldownRemaining > 0);
      this.dashSubEl.textContent = dashCd;
    }

    const ultReady = world.ultCharge >= 100;
    const ultReadyLabel = this.isTouchPrimary ? 'MAX' : 'Q!';
    const ultText = ultReady ? ultReadyLabel : `${Math.floor(world.ultCharge)}%`;
    if (ultReady !== this.cachedUltReady || ultText !== this.cachedUltText) {
      this.cachedUltReady = ultReady;
      this.cachedUltText = ultText;
      this.ultBtn.classList.toggle('ready', ultReady);
      this.ultSubEl.textContent = ultText;
    }

    if (world.phase !== this.lastPhase) {
      this.lastPhase = world.phase;
      if (world.phase !== 'playing') {
        this.releaseJoystick();
        this.keysDown.clear();
      }
      this.pauseModal.classList.toggle('open', world.phase === 'paused');
      if (world.phase === 'levelup') {
        this.refreshLevelUpModal(world);
        this.levelUpModal.classList.add('open');
      } else {
        this.stopCardPreviews();
        this.levelUpModal.classList.remove('open');
      }
      if (world.phase === 'chest') {
        this.chestModal.classList.add('open');
        if (this.renderedChestRewardRef !== world.pendingChestReward || !this.chestModal.classList.contains('open')) {
          this.renderChestModal(world);
        }
      } else {
        this.stopChestPreview();
        this.renderedChestRewardRef = null;
        this.chestModal.classList.remove('open');
      }
      if (world.phase === 'gameover') {
        const t = this.t();
        const goTitle = this.requireEl('#gameover-title');
        const goSub = this.requireEl('#gameover-sub');
        goTitle.textContent = world.victory ? t.victoryTitle : t.gameOverTitle;
        goTitle.style.color = world.victory ? '#ffd36b' : '#ff3d6e';
        goSub.textContent = world.victory ? t.victorySub : t.gameOverSub;
        this.finalTimeEl.textContent = timeText;
        this.finalKillsEl.textContent = String(world.kills);
        this.finalLevelEl.textContent = `Lv.${world.level}`;
        this.finalStardustEl.textContent = `+${world.lastRunStardust}`;
        this.renderGameOverExtras(world);
        this.gameOverModal.classList.add('open');
      } else {
        this.gameOverModal.classList.remove('open');
      }
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.dashBtn.removeEventListener('pointerdown', this.handleDashPointerDown);
    window.removeEventListener('pointerup', this.handleDashPointerUp);
    window.removeEventListener('pointercancel', this.handleDashPointerUp);
    this.ultBtn.removeEventListener('pointerdown', this.handleUltPointerDown);
    this.root.removeEventListener('pointerdown', this.handleRootPointerDown);
    window.removeEventListener('pointermove', this.handleWindowPointerMove);
    window.removeEventListener('pointerup', this.handleWindowPointerUp);
    window.removeEventListener('pointercancel', this.handleWindowPointerUp);
  }
}
