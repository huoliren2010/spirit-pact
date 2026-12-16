import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { HeroDefinition } from '../data/heroes.ts';
import { isHeroInvulnerable, type FootContactState, type HeroSimState } from '../sim/heroSim.ts';
import { clamp, lerp, moveToward, solveTwoBoneIK } from '../sim/math.ts';
import { SpringChain } from './springChain.ts';

interface AfterimageGhost {
  container: Container;
  life: number;
  maxLife: number;
}

const ART_SCALE = 0.5; // 2x atlas sprites rendered at 0.5x -> ~110px world height

/**
 * 绯音 (Feiyin) 12-part textured paper-doll puppet with M8 organic motion:
 * - Exponential smooth accel/decel & 180-deg turn brake squash
 * - World-locked 2-bone IK foot grounding (zero foot sliding)
 * - 4-8 deg forward lean, 2px gait bob, horizontal sway
 * - Head leads body rotation by ~60ms on direction flips
 * - Up/down motion depth cues (~0.97x up, downward ponytail sway)
 * - Differentiated springs: ponytail (slow/large), hakama (medium), sleeves (fast/small)
 * - 2-frame dash crouch windup -> 15 deg dash lean/stretch -> landing cushion
 */
export class HeroPuppet {
  readonly root = new Container();
  private readonly shadow: Sprite;
  private readonly invulnAura = new Graphics();

  // Separate secondary-motion springs per M8 spec
  private readonly hairChain = new SpringChain(3, 12, 135, 9, 170); // slow & large
  private readonly hemChain = new SpringChain(2, 7, 220, 13, 145); // medium
  private readonly sleeveChain = new SpringChain(2, 5, 340, 19, 110); // fast & small
  private springInitialized = false;

  private readonly bodyRig = new Container();
  private readonly ponytailSprite: Sprite;
  private readonly armBackUpper: Sprite;
  private readonly armBackFore: Sprite;
  private readonly legBack: Sprite;
  private readonly legFront: Sprite;
  private readonly hakamaSprite: Sprite;
  private readonly flapBack: Sprite;
  private readonly flapFront: Sprite;
  private readonly torsoSprite: Sprite;
  private readonly headSprite: Sprite;
  private readonly armFrontUpper: Sprite;
  private readonly armFrontTalisman: Sprite;

  private readonly afterimageLayer = new Container();
  private readonly ghosts: AfterimageGhost[] = [];
  private readonly textures: Record<string, Texture>;

  private headFacingScaleX = 1;
  private bodyFacingScaleX = 1;
  private facingDelayTimer = 0;
  private delayedTargetFacing: 1 | -1 = 1;
  private lastHeadTargetFacing: 1 | -1 = 1;

  private squashX = 1;
  private squashY = 1;
  private squashVelX = 0;
  private squashVelY = 0;
  private lastSquashId = 0;
  private invulnPulseTime = 0;
  private animTime = 0;

  private readonly def: HeroDefinition;

  constructor(
    def: HeroDefinition,
    textures: Record<string, Texture>,
    afterimageParent: Container,
  ) {
    this.def = def;
    this.textures = textures;
    afterimageParent.addChild(this.afterimageLayer);

    const tex = (name: string): Texture => {
      const t = textures[name];
      if (!t) throw new Error(`Missing hero texture: ${name}`);
      return t;
    };

    this.shadow = new Sprite(tex('soft_shadow'));
    this.shadow.anchor.set(0.5);
    this.shadow.scale.set(1.25, 0.9);
    this.shadow.position.set(0, 1);

    this.ponytailSprite = new Sprite(tex('hero_ponytail'));
    this.ponytailSprite.anchor.set(0.76, 0.16);
    this.ponytailSprite.scale.set(ART_SCALE);

    this.armBackUpper = new Sprite(tex('hero_arm_r_upper'));
    this.armBackUpper.anchor.set(0.7, 0.16);
    this.armBackUpper.scale.set(ART_SCALE);

    this.armBackFore = new Sprite(tex('hero_arm_r_fore'));
    this.armBackFore.anchor.set(0.78, 0.22);
    this.armBackFore.scale.set(ART_SCALE);

    this.legBack = new Sprite(tex('hero_leg_a'));
    this.legBack.anchor.set(0.5, 0.1);
    this.legBack.scale.set(ART_SCALE);

    this.legFront = new Sprite(tex('hero_leg_b'));
    this.legFront.anchor.set(0.42, 0.1);
    this.legFront.scale.set(ART_SCALE);

    this.hakamaSprite = new Sprite(tex('hero_hakama'));
    this.hakamaSprite.anchor.set(0.5, 0.08);
    this.hakamaSprite.scale.set(ART_SCALE);

    this.flapBack = new Sprite(tex('hero_flap_a'));
    this.flapBack.anchor.set(0.65, 0.08);
    this.flapBack.scale.set(ART_SCALE);

    this.flapFront = new Sprite(tex('hero_flap_b'));
    this.flapFront.anchor.set(0.45, 0.08);
    this.flapFront.scale.set(ART_SCALE);

    this.torsoSprite = new Sprite(tex('hero_torso'));
    this.torsoSprite.anchor.set(0.5, 0.85);
    this.torsoSprite.scale.set(ART_SCALE);

    this.headSprite = new Sprite(tex('hero_head'));
    this.headSprite.anchor.set(0.48, 0.86);
    this.headSprite.scale.set(ART_SCALE);

    this.armFrontUpper = new Sprite(tex('hero_arm_l_upper'));
    this.armFrontUpper.anchor.set(0.28, 0.18);
    this.armFrontUpper.scale.set(ART_SCALE);

    this.armFrontTalisman = new Sprite(tex('hero_arm_l_talisman'));
    this.armFrontTalisman.anchor.set(0.84, 0.56);
    this.armFrontTalisman.scale.set(-ART_SCALE, ART_SCALE);

    this.root.addChild(this.shadow);
    this.root.addChild(this.invulnAura);
    this.root.addChild(this.bodyRig);

    this.armBackUpper.addChild(this.armBackFore);
    this.armBackFore.position.set(-20, 32);

    this.armFrontUpper.addChild(this.armFrontTalisman);
    this.armFrontTalisman.position.set(13, 38);

    this.bodyRig.addChild(this.ponytailSprite);
    this.bodyRig.addChild(this.armBackUpper);
    this.bodyRig.addChild(this.legBack);
    this.bodyRig.addChild(this.legFront);
    this.bodyRig.addChild(this.flapBack);
    this.bodyRig.addChild(this.hakamaSprite);
    this.bodyRig.addChild(this.flapFront);
    this.bodyRig.addChild(this.torsoSprite);
    this.bodyRig.addChild(this.headSprite);
    this.bodyRig.addChild(this.armFrontUpper);
  }

  update(hero: HeroSimState, alpha: number, frameDt: number): void {
    this.animTime += frameDt;
    const renderX = lerp(hero.prevX, hero.x, alpha);
    const renderY = lerp(hero.prevY, hero.y, alpha);
    this.root.position.set(renderX, renderY);

    if (!this.springInitialized) {
      this.hairChain.reset(renderX, renderY - 96, -hero.facing);
      this.hemChain.reset(renderX, renderY - 56, -hero.facing);
      this.sleeveChain.reset(renderX, renderY - 72, -hero.facing);
      this.springInitialized = true;
    }

    // 1. Squash & stretch impulses (start, stop, turn_brake, dash_windup, dash, dash_land)
    if (hero.squashEventId !== this.lastSquashId) {
      this.lastSquashId = hero.squashEventId;
      switch (hero.lastSquashEvent) {
        case 'start':
          this.squashX = 1.09;
          this.squashY = 0.91;
          break;
        case 'stop':
          this.squashX = 1.13;
          this.squashY = 0.88;
          break;
        case 'turn_brake':
          this.squashX = 1.16;
          this.squashY = 0.84;
          break;
        case 'dash_windup':
          this.squashX = 1.26;
          this.squashY = 0.72;
          break;
        case 'dash':
          this.squashX = 1.28;
          this.squashY = 0.82;
          break;
        case 'dash_land':
          this.squashX = 1.18;
          this.squashY = 0.84;
          break;
        default:
          break;
      }
    }

    const sqStiff = 270;
    const sqDamp = 19;
    this.squashVelX += ((1 - this.squashX) * sqStiff - this.squashVelX * sqDamp) * frameDt;
    this.squashVelY += ((1 - this.squashY) * sqStiff - this.squashVelY * sqDamp) * frameDt;
    this.squashX = clamp(this.squashX + this.squashVelX * frameDt, 0.68, 1.4);
    this.squashY = clamp(this.squashY + this.squashVelY * frameDt, 0.68, 1.4);

    // 2. Head leads body by ~60ms on direction turn
    if (hero.facing !== this.lastHeadTargetFacing) {
      this.lastHeadTargetFacing = hero.facing;
      this.facingDelayTimer = 0.06;
    }
    if (this.facingDelayTimer > 0) {
      this.facingDelayTimer = Math.max(0, this.facingDelayTimer - frameDt);
      if (this.facingDelayTimer === 0) {
        this.delayedTargetFacing = this.lastHeadTargetFacing;
      }
    } else {
      this.delayedTargetFacing = this.lastHeadTargetFacing;
    }

    const headFlipRate = 2 / 0.055;
    const bodyFlipRate = 2 / 0.085;
    this.headFacingScaleX = moveToward(this.headFacingScaleX, hero.facing, headFlipRate * frameDt);
    this.bodyFacingScaleX = moveToward(
      this.bodyFacingScaleX,
      this.delayedTargetFacing,
      bodyFlipRate * frameDt,
    );

    // 3. Up/Down depth scale & motion lean (4-8 deg walk/run, 15 deg dash)
    const speedRatio = hero.speedRatio;
    const vertRatio = hero.speed > 18 ? clamp(hero.vy / 250, -1, 1) : 0;
    // Upward motion: slightly smaller (~0.97x); downward: slightly larger (~1.025x)
    const depthScale = vertRatio < 0 ? 1 + vertRatio * 0.03 : 1 + vertRatio * 0.025;

    const idleBreath = Math.sin(this.animTime * 3.0) * (1 - speedRatio * 0.75);
    const horizRatio = clamp(Math.abs(hero.vx) / 240, 0, 1);
    const gaitBob = Math.abs(Math.sin(hero.gaitPhase)) * (2.2 + 2.4 * horizRatio) * speedRatio;
    const sideSwayX = Math.sin(hero.gaitPhase) * 1.4 * horizRatio * speedRatio;
    const bodyBobY = -gaitBob + idleBreath * 1.4;

    const isDashing = hero.dashRemaining > 0 && hero.dashWindupRemaining <= 0;
    const dashTilt = isDashing ? 0.262 : 0; // 15 deg forward lean during dash
    const moveLean = (0.07 + 0.07 * speedRatio) * speedRatio; // 4-8 deg forward lean
    const runLean = isDashing ? dashTilt : moveLean;

    const displayBodyScaleX =
      (this.bodyFacingScaleX >= 0 ? 1 : -1) * Math.max(0.78, Math.abs(this.bodyFacingScaleX));
    const displayHeadScaleX =
      (this.headFacingScaleX >= 0 ? 1 : -1) * Math.max(0.78, Math.abs(this.headFacingScaleX));

    this.bodyRig.scale.set(
      displayBodyScaleX * this.squashX * depthScale,
      this.squashY * depthScale,
    );
    this.bodyRig.position.set(sideSwayX, bodyBobY);
    this.bodyRig.rotation = runLean;

    // Head turns slightly ahead (~60ms) relative to bodyFacingScaleX without bloating width
    const headSign = displayHeadScaleX >= 0 ? 1 : -1;
    const bodySign = displayBodyScaleX >= 0 ? 1 : -1;
    const headLocalFlip = headSign * bodySign;
    this.torsoSprite.position.set(0, -56 + idleBreath * 0.5);
    this.torsoSprite.rotation = Math.sin(hero.gaitPhase) * 0.032 * speedRatio;
    this.hakamaSprite.position.set(-2, -62);
    this.headSprite.position.set(1, -84 + idleBreath * 0.9);
    this.headSprite.scale.set(ART_SCALE * headLocalFlip, ART_SCALE);
    this.headSprite.rotation = -runLean * 0.45 + Math.sin(hero.gaitPhase) * 0.035 * speedRatio;

    // 4. Differentiated secondary-motion springs (hair slow/large, hem medium, sleeves fast/small)
    const windX = -hero.vx * 1.45 - hero.facing * 20;
    const windY = hero.vy < -15 ? Math.abs(hero.vy) * 1.35 : -hero.vy * 0.55;
    this.hairChain.update(
      renderX - hero.facing * 8,
      renderY - 96 + bodyBobY,
      windX * 1.45,
      windY,
      frameDt,
    );
    this.hemChain.update(
      renderX - hero.facing * 4,
      renderY - 58 + bodyBobY,
      windX * 0.95,
      windY * 0.7,
      frameDt,
    );
    this.sleeveChain.update(
      renderX + hero.facing * 4,
      renderY - 72 + bodyBobY,
      windX * 0.65,
      windY * 0.45,
      frameDt,
    );

    const hRoot = this.hairChain.nodes[0]!;
    const hTip = this.hairChain.nodes[this.hairChain.nodes.length - 1]!;
    const hairDeltaX = (hTip.x - hRoot.x) * hero.facing;
    const hairUpDrop = hero.vy < -15 ? clamp((-hero.vy / 250) * 0.22, 0, 0.22) : 0;
    const hairAngle = clamp(
      -hairDeltaX * 0.032 + Math.sin(this.animTime * 3.1) * 0.045 + hairUpDrop,
      -0.85,
      0.75,
    );
    this.ponytailSprite.position.set(-9 * headLocalFlip, -98 + idleBreath * 0.9);
    this.ponytailSprite.scale.set(ART_SCALE * headLocalFlip, ART_SCALE);
    this.ponytailSprite.rotation = hairAngle;

    const hemRoot = this.hemChain.nodes[0]!;
    const hemTip = this.hemChain.nodes[this.hemChain.nodes.length - 1]!;
    const hemSway = clamp(-(hemTip.x - hemRoot.x) * hero.facing * 0.016, -0.35, 0.35);
    this.flapBack.position.set(-6, -60);
    this.flapBack.rotation = hemSway + Math.sin(hero.gaitPhase) * 0.12 * speedRatio;
    this.flapFront.position.set(4, -59);
    this.flapFront.rotation = hemSway * 0.7 - Math.sin(hero.gaitPhase) * 0.1 * speedRatio;

    const slRoot = this.sleeveChain.nodes[0]!;
    const slTip = this.sleeveChain.nodes[this.sleeveChain.nodes.length - 1]!;
    const sleeveFlutter = clamp(-(slTip.x - slRoot.x) * hero.facing * 0.014, -0.2, 0.2);

    // 5. Arm counter-swing + fast/small sleeve secondary motion
    const armSwing = Math.sin(hero.gaitPhase) * (0.16 + 0.42 * speedRatio) * speedRatio;
    const idleArmSway = Math.sin(this.animTime * 3.0 + 0.6) * 0.045 * (1 - speedRatio);

    this.armBackUpper.position.set(-2, -80 + idleBreath * 0.5);
    this.armBackUpper.rotation = armSwing + 0.12 * speedRatio - idleArmSway + sleeveFlutter * 0.8;
    this.armBackFore.rotation = -0.18 - Math.max(0, armSwing) * 0.32 + sleeveFlutter;

    this.armFrontUpper.position.set(2, -79 + idleBreath * 0.5);
    this.armFrontUpper.rotation = -armSwing - 0.15 * speedRatio + idleArmSway - sleeveFlutter * 0.7;
    this.armFrontTalisman.rotation = 0.08 + Math.sin(this.animTime * 4.5) * 0.05 + sleeveFlutter * 0.5;

    // 6. World-locked 2-Bone IK foot-grounding (zero foot slip!)
    this.updatePlantedLegIK(
      this.legFront,
      hero.feet.front,
      hero.prevX,
      hero.prevY,
      hero.x,
      hero.y,
      alpha,
      bodyBobY,
      true,
    );
    this.updatePlantedLegIK(
      this.legBack,
      hero.feet.back,
      hero.prevX,
      hero.prevY,
      hero.x,
      hero.y,
      alpha,
      bodyBobY,
      false,
    );

    // 7. Shadow scales subtly with vertical lift & depth
    const shadowScale = (1 - clamp(gaitBob / 24, 0, 0.22)) * depthScale;
    this.shadow.scale.set(
      1.25 * shadowScale * (isDashing ? 1.18 : 1),
      0.9 * shadowScale,
    );

    // 8. Dash afterimages
    for (const ghost of hero.pendingAfterimages) {
      this.spawnAfterimage(ghost.x, ghost.y, ghost.facing);
    }
    this.updateAfterimages(frameDt);

    // 9. 0.25s Invulnerability aura & shimmer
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
    const tintColor = hero.damageFlashRemaining > 0 ? 0xff3d5a : 0xffffff;
    this.bodyRig.tint = tintColor;
  }

  private updatePlantedLegIK(
    legSprite: Sprite,
    foot: FootContactState,
    prevHeroX: number,
    prevHeroY: number,
    heroX: number,
    heroY: number,
    alpha: number,
    bodyBobY: number,
    isFrontLeg: boolean,
  ): void {
    const hipX = isFrontLeg ? 7 : -7;
    const hipY = -36;
    const len1 = 19;
    const len2 = 19;

    const renderHeroX = lerp(prevHeroX, heroX, alpha);
    const renderHeroY = lerp(prevHeroY, heroY, alpha);
    const footWorldX = lerp(foot.prevWorldX, foot.worldX, alpha);
    const footWorldY = lerp(foot.prevWorldY, foot.worldY, alpha);

    const flipSign = Math.abs(this.bodyFacingScaleX) > 0.25 ? Math.sign(this.bodyFacingScaleX) : 1;
    const localFootX = clamp((footWorldX - renderHeroX) * flipSign, -26, 26);
    const localFootY = -bodyBobY + (footWorldY - renderHeroY) * 0.35 - foot.lift;

    const ik = solveTwoBoneIK(hipX, hipY, localFootX, localFootY, len1, len2, -1);

    legSprite.position.set(ik.joint.x, ik.joint.y);
    const calfAngle = Math.atan2(ik.end.y - ik.joint.y, ik.end.x - ik.joint.x) - Math.PI * 0.5;
    legSprite.rotation = clamp(calfAngle, -0.75, 0.75);
  }

  private spawnAfterimage(worldX: number, worldY: number, facing: 1 | -1): void {
    const c = new Container();
    const head = new Sprite(this.textures['hero_head']);
    head.anchor.set(0.48, 0.86);
    head.scale.set(ART_SCALE);
    head.position.set(1, -84);

    const torso = new Sprite(this.textures['hero_torso']);
    torso.anchor.set(0.5, 0.85);
    torso.scale.set(ART_SCALE);
    torso.position.set(0, -56);

    const hakama = new Sprite(this.textures['hero_hakama']);
    hakama.anchor.set(0.5, 0.08);
    hakama.scale.set(ART_SCALE);
    hakama.position.set(-2, -62);

    c.addChild(hakama);
    c.addChild(torso);
    c.addChild(head);
    c.tint = this.def.palette.accent;
    c.alpha = 0.55;
    c.position.set(worldX, worldY);
    c.scale.set(facing * 1.05, 0.94);

    this.afterimageLayer.addChild(c);
    this.ghosts.push({ container: c, life: 0.22, maxLife: 0.22 });
  }

  private updateAfterimages(dt: number): void {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!;
      g.life -= dt;
      if (g.life <= 0) {
        g.container.destroy({ children: true });
        this.ghosts.splice(i, 1);
      } else {
        g.container.alpha = (g.life / g.maxLife) * 0.55;
      }
    }
  }

  resetVisualState(x = 0, y = 0, facing: 1 | -1 = 1): void {
    for (const g of this.ghosts) {
      g.container.destroy({ children: true });
    }
    this.ghosts.length = 0;
    this.springInitialized = false;
    this.squashX = 1;
    this.squashY = 1;
    this.squashVelX = 0;
    this.squashVelY = 0;
    this.lastSquashId = 0;
    this.invulnPulseTime = 0;
    this.headFacingScaleX = facing;
    this.bodyFacingScaleX = facing;
    this.delayedTargetFacing = facing;
    this.lastHeadTargetFacing = facing;
    this.facingDelayTimer = 0;
    this.invulnAura.clear();
    this.bodyRig.tint = 0xffffff;
    this.bodyRig.alpha = 1;
    this.bodyRig.position.set(0, 0);
    this.bodyRig.rotation = 0;
    this.bodyRig.scale.set(facing, 1);
    this.root.position.set(x, y);
  }

  destroy(): void {
    for (const g of this.ghosts) {
      g.container.destroy({ children: true });
    }
    this.ghosts.length = 0;
    this.afterimageLayer.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}
