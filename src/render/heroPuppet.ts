import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { HeroDefinition } from '../data/heroes.ts';
import { isHeroInvulnerable, type HeroSimState } from '../sim/heroSim.ts';
import { clamp, lerp, moveToward } from '../sim/math.ts';

interface AfterimageGhost {
  sprite: Sprite;
  life: number;
  maxLife: number;
}

interface DustPuff {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
}

const ART_SCALE = 0.38; // 300px target HD atlas height * 0.38 => ~114px crisp world height
const MAX_DUST_PUFFS = 16;

/**
 * M12 300px HD 8-Frame Sprite Sheet Animator (Feiyin / Yoruha / Aoko):
 * - Distance-locked 6-frame run cycle (1 frame per 23px traveled), clean idle_0 & dash_0
 * - Per-frame torso-CoM anchorX & foot-baseline anchorY via tex.defaultAnchor
 * - Unified 65ms horizontal flip (no Exorcist head-vs-body split)
 * - Signed directional forward lean (moving/dashing left leans left, right leans right)
 * - Ground foot-locator ring + live flickering foxfire wisp for Aoko
 */
export class HeroPuppet {
  readonly root = new Container();
  private readonly shadow: Sprite;
  private readonly locatorGfx = new Graphics();
  private readonly dustGfx = new Graphics();
  private readonly invulnAura = new Graphics();
  private readonly bodyRig = new Container();
  private readonly heroSprite: Sprite;
  private readonly foxfireWispGfx = new Graphics();
  private readonly foxfireWispSprite: Sprite;

  private readonly afterimageLayer = new Container();
  private readonly ghosts: AfterimageGhost[] = [];
  private readonly dustPool: DustPuff[] = Array.from({ length: MAX_DUST_PUFFS }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 4,
    life: 0,
    maxLife: 0.3,
  }));
  private readonly textures: Record<string, Texture>;

  private facingScaleX = 1;
  private lean = 0;
  private runDist = 0;
  private lastContactFrame = -1;
  private squashX = 1;
  private squashY = 1;
  private squashVelX = 0;
  private squashVelY = 0;
  private lastSquashId = 0;
  private invulnPulseTime = 0;
  private animTime = 0;
  private currentFrameName = '';

  private def: HeroDefinition;

  constructor(
    def: HeroDefinition,
    textures: Record<string, Texture>,
    afterimageParent: Container,
  ) {
    this.def = def;
    this.textures = textures;
    afterimageParent.addChild(this.afterimageLayer);

    this.shadow = new Sprite(this.tex('soft_shadow'));
    this.shadow.anchor.set(0.5);
    this.shadow.scale.set(1.28, 0.88);
    this.shadow.position.set(0, 1);

    const idleTex = this.tex(`${def.spritePrefix}_idle_0`);
    this.heroSprite = new Sprite(idleTex);
    this.heroSprite.anchor.set(idleTex.defaultAnchor?.x ?? 0.5, idleTex.defaultAnchor?.y ?? 0.96);
    this.heroSprite.scale.set(ART_SCALE);
    this.currentFrameName = `${def.spritePrefix}_idle_0`;

    this.foxfireWispSprite = new Sprite(this.tex('proj_foxfire'));
    this.foxfireWispSprite.anchor.set(0.5);
    this.foxfireWispSprite.scale.set(0.42);
    this.foxfireWispSprite.tint = 0x7df9ff;
    this.foxfireWispSprite.visible = def.id === 'hero_kitsune';

    this.root.addChild(this.shadow);
    this.root.addChild(this.locatorGfx);
    this.root.addChild(this.dustGfx);
    this.root.addChild(this.invulnAura);
    this.root.addChild(this.bodyRig);
    this.bodyRig.addChild(this.heroSprite);
    this.root.addChild(this.foxfireWispGfx);
    this.root.addChild(this.foxfireWispSprite);
  }

  private tex(name: string): Texture {
    const t = this.textures[name];
    if (!t) throw new Error(`Missing hero texture: ${name}`);
    return t;
  }

  private applyFrame(frameName: string): void {
    if (this.currentFrameName === frameName) return;
    const t = this.tex(frameName);
    this.heroSprite.texture = t;
    this.heroSprite.anchor.set(t.defaultAnchor?.x ?? 0.5, t.defaultAnchor?.y ?? 0.96);
    this.currentFrameName = frameName;
  }

  setHero(def: HeroDefinition): void {
    this.def = def;
    this.currentFrameName = '';
    this.applyFrame(`${def.spritePrefix}_idle_0`);
    this.foxfireWispSprite.visible = def.id === 'hero_kitsune';
    if (def.id !== 'hero_kitsune') this.foxfireWispGfx.clear();
  }

  private spawnDust(worldX: number, worldY: number, dirX: number, scale = 1): void {
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i]!;
      if (p.active) continue;
      p.active = true;
      p.x = worldX + (Math.random() - 0.5) * 10;
      p.y = worldY + (Math.random() - 0.5) * 4;
      p.vx = -dirX * (22 + Math.random() * 24);
      p.vy = -12 - Math.random() * 14;
      p.radius = (4.2 + Math.random() * 2.5) * scale;
      p.maxLife = 0.28 + Math.random() * 0.1;
      p.life = p.maxLife;
      return;
    }
  }

  update(hero: HeroSimState, alpha: number, frameDt: number, enemyCount = 0): void {
    this.animTime += frameDt;
    const renderX = lerp(hero.prevX, hero.x, alpha);
    const renderY = lerp(hero.prevY, hero.y, alpha);
    this.root.position.set(renderX, renderY);

    // 1. Subtle squash & stretch impulses (1.06..1.14)
    if (hero.squashEventId !== this.lastSquashId) {
      this.lastSquashId = hero.squashEventId;
      switch (hero.lastSquashEvent) {
        case 'start':
          this.squashX = 1.07;
          this.squashY = 0.93;
          break;
        case 'stop':
          this.squashX = 1.09;
          this.squashY = 0.91;
          break;
        case 'turn_brake':
          this.squashX = 1.1;
          this.squashY = 0.9;
          break;
        case 'dash_windup':
          this.squashX = 1.13;
          this.squashY = 0.87;
          break;
        case 'dash':
          this.squashX = 1.14;
          this.squashY = 0.89;
          this.spawnDust(renderX, renderY, hero.dashDirX || hero.facing, 1.25);
          this.spawnDust(renderX, renderY, hero.dashDirX || hero.facing, 1.0);
          break;
        case 'dash_land':
          this.squashX = 1.11;
          this.squashY = 0.9;
          this.spawnDust(renderX, renderY, hero.facing, 1.1);
          break;
        default:
          break;
      }
    }

    const sqStiff = 280;
    const sqDamp = 21;
    this.squashVelX += ((1 - this.squashX) * sqStiff - this.squashVelX * sqDamp) * frameDt;
    this.squashVelY += ((1 - this.squashY) * sqStiff - this.squashVelY * sqDamp) * frameDt;
    this.squashX = clamp(this.squashX + this.squashVelX * frameDt, 0.84, 1.18);
    this.squashY = clamp(this.squashY + this.squashVelY * frameDt, 0.84, 1.18);

    // 2. Unified 65ms horizontal flip (no Exorcist head-vs-body split)
    this.facingScaleX = moveToward(this.facingScaleX, hero.facing, (2 / 0.065) * frameDt);
    const flipSign = this.facingScaleX >= 0 ? 1 : -1;
    const flipScale = flipSign * Math.max(0.18, Math.abs(this.facingScaleX));

    // 3. Frame selection: dash_0 -> distance-locked run_0..5 -> idle_0
    const isDashing = hero.dashWindupRemaining > 0 || hero.dashRemaining > 0;
    let breathScaleY = 1;
    if (isDashing) {
      this.applyFrame(`${this.def.spritePrefix}_dash_0`);
      this.lastContactFrame = -1;
    } else if (hero.speed > 18) {
      this.runDist += hero.speed * frameDt;
      const runFrame = Math.floor(this.runDist / 23) % 6;
      this.applyFrame(`${this.def.spritePrefix}_run_${runFrame}`);
      if ((runFrame === 0 || runFrame === 3) && runFrame !== this.lastContactFrame) {
        this.lastContactFrame = runFrame;
        this.spawnDust(renderX, renderY, hero.facing, 0.85);
      }
    } else {
      this.applyFrame(`${this.def.spritePrefix}_idle_0`);
      this.lastContactFrame = -1;
      breathScaleY = 1 + Math.sin(this.animTime * 3.0) * 0.016;
    }

    // 4. Signed directional forward lean (moving/dashing left leans left, right leans right)
    const targetLean = isDashing
      ? hero.facing * 0.14
      : hero.speed > 20
        ? clamp(hero.vx / this.def.moveSpeed, -1, 1) * 0.075
        : 0;
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-frameDt * 18));

    // 5. Up/down depth scale
    const vertRatio = hero.speed > 18 ? clamp(hero.vy / this.def.moveSpeed, -1, 1) : 0;
    const depthScale = vertRatio < 0 ? 1 + vertRatio * 0.025 : 1 + vertRatio * 0.025;

    this.bodyRig.scale.set(
      flipScale * this.squashX * depthScale,
      this.squashY * breathScaleY * depthScale,
    );
    this.bodyRig.position.set(0, 0);
    this.bodyRig.rotation = this.lean;

    // 6. Shadow & Ground Foot-Locator Ring (boosted visibility in dense waves >= 80 enemies)
    const shadowStretch = isDashing ? 1.16 : 1;
    this.shadow.scale.set(1.28 * depthScale * shadowStretch, 0.88 * depthScale);

    const locDensityT = clamp((enemyCount - 16) / 64, 0, 1);
    const locAlpha = 0.28 + locDensityT * 0.6;
    const locPulse = 1 + Math.sin(this.animTime * 6.5) * 0.04;
    const dirAng = hero.speed > 12 ? Math.atan2(hero.vy, hero.vx) : hero.facing >= 0 ? 0 : Math.PI;
    const tipX = Math.cos(dirAng) * 28;
    const tipY = Math.sin(dirAng) * 14 + 1;
    const perpX = -Math.sin(dirAng) * 6;
    const perpY = Math.cos(dirAng) * 3;
    this.locatorGfx
      .clear()
      .ellipse(0, 1, 21 * locPulse, 9.5 * locPulse)
      .stroke({ width: 2.2, color: 0x3df5ff, alpha: locAlpha })
      .ellipse(0, 1, 16.5 * locPulse, 7.2 * locPulse)
      .stroke({ width: 1.3, color: 0xffd36b, alpha: locAlpha * 0.82 })
      .moveTo(tipX - Math.cos(dirAng) * 6 + perpX, tipY - Math.sin(dirAng) * 3 + perpY)
      .lineTo(tipX, tipY)
      .lineTo(tipX - Math.cos(dirAng) * 6 - perpX, tipY - Math.sin(dirAng) * 3 - perpY)
      .stroke({ width: 2.2, color: 0xffd36b, alpha: locAlpha * 0.95 });

    // Live flickering spirit foxfire wisp beside Aoko's lead hand on ALL frames
    if (this.def.id === 'hero_kitsune') {
      const bob = Math.sin(this.animTime * 7.5) * 3.8;
      const wx = flipSign * 22;
      const wy = -60 + bob;
      const flick = 0.42 + Math.sin(this.animTime * 15) * 0.05;
      this.foxfireWispSprite.visible = true;
      this.foxfireWispSprite.position.set(wx, wy);
      this.foxfireWispSprite.scale.set(flick);
      this.foxfireWispSprite.rotation = Math.sin(this.animTime * 6) * 0.16;
      this.foxfireWispGfx
        .clear()
        .circle(wx, wy, 14 + Math.sin(this.animTime * 12) * 2)
        .fill({ color: 0x3df5ff, alpha: 0.2 })
        .circle(wx, wy, 7)
        .fill({ color: 0xffffff, alpha: 0.35 });
    } else {
      this.foxfireWispSprite.visible = false;
      this.foxfireWispGfx.clear();
    }

    // 7. Footstep dust puffs (drawn in local root coordinates)
    this.dustGfx.clear();
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i]!;
      if (!p.active) continue;
      p.life -= frameDt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * frameDt;
      p.y += p.vy * frameDt;
      const t = 1 - p.life / p.maxLife;
      const alphaPuff = (1 - t) * 0.45;
      this.dustGfx
        .circle(p.x - renderX, p.y - renderY, p.radius * (0.7 + t * 0.8))
        .fill({ color: 0xe2e8f0, alpha: alphaPuff });
    }

    // 8. Hero-specific dash afterimages
    for (const ghost of hero.pendingAfterimages) {
      this.spawnAfterimage(ghost.x, ghost.y, ghost.facing, this.lean);
    }
    this.updateAfterimages(frameDt);

    // 9. Invulnerability aura & shimmer
    const invuln = isHeroInvulnerable(hero);
    this.invulnAura.clear();
    if (invuln) {
      this.invulnPulseTime += frameDt;
      const ratio = clamp(hero.invulnRemaining / this.def.invulnDuration, 0, 1);
      const radius = 38 + Math.sin(this.invulnPulseTime * 36) * 3;
      this.invulnAura
        .circle(0, -48, radius)
        .stroke({ width: 2.8, color: this.def.palette.accent, alpha: 0.45 + 0.45 * ratio })
        .circle(0, -48, radius - 7)
        .fill({ color: this.def.palette.accent, alpha: 0.13 * ratio });
      this.bodyRig.alpha = Math.sin(this.invulnPulseTime * 48) > 0 ? 0.64 : 0.98;
    } else {
      this.invulnPulseTime = 0;
      this.bodyRig.alpha = 1;
    }

    // 10. Red hit flash
    this.heroSprite.tint = hero.damageFlashRemaining > 0 ? 0xff3d5a : 0xffffff;
  }

  private spawnAfterimage(worldX: number, worldY: number, facing: 1 | -1, lean: number): void {
    const tex = this.tex(`${this.def.spritePrefix}_dash_0`);
    const sp = new Sprite(tex);
    sp.anchor.set(tex.defaultAnchor?.x ?? 0.5, tex.defaultAnchor?.y ?? 0.96);
    sp.scale.set(facing * ART_SCALE, ART_SCALE);
    sp.rotation = lean;
    sp.tint = this.def.palette.accent;
    sp.alpha = 0.52;
    sp.position.set(worldX, worldY);
    this.afterimageLayer.addChild(sp);
    this.ghosts.push({ sprite: sp, life: 0.22, maxLife: 0.22 });
  }

  private updateAfterimages(dt: number): void {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!;
      g.life -= dt;
      if (g.life <= 0) {
        g.sprite.destroy();
        this.ghosts.splice(i, 1);
      } else {
        g.sprite.alpha = (g.life / g.maxLife) * 0.52;
      }
    }
  }

  resetVisualState(x = 0, y = 0, facing: 1 | -1 = 1): void {
    for (const g of this.ghosts) {
      g.sprite.destroy();
    }
    this.ghosts.length = 0;
    for (const p of this.dustPool) p.active = false;
    this.dustGfx.clear();
    this.squashX = 1;
    this.squashY = 1;
    this.squashVelX = 0;
    this.squashVelY = 0;
    this.lastSquashId = 0;
    this.invulnPulseTime = 0;
    this.facingScaleX = facing;
    this.lean = 0;
    this.runDist = 0;
    this.lastContactFrame = -1;
    this.invulnAura.clear();
    this.locatorGfx.clear();
    this.foxfireWispGfx.clear();
    this.heroSprite.tint = 0xffffff;
    this.bodyRig.alpha = 1;
    this.bodyRig.position.set(0, 0);
    this.bodyRig.rotation = 0;
    this.bodyRig.scale.set(facing, 1);
    this.root.position.set(x, y);
  }

  destroy(): void {
    for (const g of this.ghosts) {
      g.sprite.destroy();
    }
    this.ghosts.length = 0;
    this.afterimageLayer.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}
