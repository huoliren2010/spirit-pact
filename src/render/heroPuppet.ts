import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { HeroDefinition } from '../data/heroes.ts';
import { isHeroInvulnerable, type HeroSimState } from '../sim/heroSim.ts';
import { clamp, lerp, moveToward, solveTwoBoneIK } from '../sim/math.ts';
import { SpringChain } from './springChain.ts';

interface AfterimageGhost {
  container: Container;
  life: number;
  maxLife: number;
}

const ART_SCALE = 0.5; // 2x atlas sprites rendered at 0.5x -> ~110px world height

/**
 * 绯音 (Feiyin) 12-part textured paper-doll puppet driven by procedural animation:
 * - Idle breathing
 * - Speed-blended walk/run gait
 * - 2-bone analytical IK foot-grounding
 * - Spring-chain secondary motion for ponytail & hakama flaps
 * - Start / stop / dash squash & stretch
 * - Smooth 0.08s mirrored scaleX facing flip
 * - Textured dash afterimages + 0.25s invulnerability frame visual marker + red hit flash
 */
export class HeroPuppet {
  readonly root = new Container();
  private readonly shadow: Sprite;
  private readonly invulnAura = new Graphics();

  private readonly hairChain = new SpringChain(3, 10, 210, 14, 160);
  private readonly hemChain = new SpringChain(2, 7, 250, 16, 140);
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

  private facingScaleX = 1;
  private squashX = 1;
  private squashY = 1;
  private squashVelX = 0;
  private squashVelY = 0;
  private lastSquashId = 0;
  private invulnPulseTime = 0;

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

    // 12 extracted modular parts with aligned joint pivots (2x textures at ART_SCALE = 0.5)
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

    // Mirror talisman hand horizontally so wrist attaches at left and talisman extends forward (+X)
    this.armFrontTalisman = new Sprite(tex('hero_arm_l_talisman'));
    this.armFrontTalisman.anchor.set(0.84, 0.56);
    this.armFrontTalisman.scale.set(-ART_SCALE, ART_SCALE);

    // Assemble hierarchy with proper joint parenting
    this.root.addChild(this.shadow);
    this.root.addChild(this.invulnAura);
    this.root.addChild(this.bodyRig);

    this.armBackUpper.addChild(this.armBackFore);
    this.armBackFore.position.set(-28, 36); // local to unscaled armBackUpper (2x coordinates)

    this.armFrontUpper.addChild(this.armFrontTalisman);
    this.armFrontTalisman.position.set(16, 42); // cuff socket in 2x coordinates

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
    const renderX = lerp(hero.prevX, hero.x, alpha);
    const renderY = lerp(hero.prevY, hero.y, alpha);
    this.root.position.set(renderX, renderY);

    if (!this.springInitialized) {
      this.hairChain.reset(renderX, renderY - 96, -hero.facing);
      this.hemChain.reset(renderX, renderY - 56, -hero.facing);
      this.springInitialized = true;
    }

    // 1. Squash & stretch impulses
    if (hero.squashEventId !== this.lastSquashId) {
      this.lastSquashId = hero.squashEventId;
      switch (hero.lastSquashEvent) {
        case 'start':
          this.squashX = 1.12;
          this.squashY = 0.89;
          break;
        case 'stop':
          this.squashX = 1.16;
          this.squashY = 0.86;
          break;
        case 'dash':
          this.squashX = 1.3;
          this.squashY = 0.76;
          break;
        default:
          break;
      }
    }

    const sqStiff = 260;
    const sqDamp = 19;
    this.squashVelX += ((1 - this.squashX) * sqStiff - this.squashVelX * sqDamp) * frameDt;
    this.squashVelY += ((1 - this.squashY) * sqStiff - this.squashVelY * sqDamp) * frameDt;
    this.squashX = clamp(this.squashX + this.squashVelX * frameDt, 0.7, 1.4);
    this.squashY = clamp(this.squashY + this.squashVelY * frameDt, 0.7, 1.4);

    // 2. Smooth 0.08s mirrored facing flip
    const flipRate = 2 / 0.08;
    this.facingScaleX = moveToward(this.facingScaleX, hero.facing, flipRate * frameDt);

    // 3. Idle breathing + walk/run blend
    const nowSec = performance.now() * 0.001;
    const speedRatio = hero.speedRatio;
    const idleBreath = Math.sin(nowSec * 3.0) * (1 - speedRatio * 0.7);
    const gaitBob = Math.abs(Math.sin(hero.gaitPhase)) * 5.2 * speedRatio;
    const bodyBobY = -gaitBob + idleBreath * 1.6;
    const dashTilt = hero.dashRemaining > 0 ? 0.2 : 0;
    const runLean = 0.11 * speedRatio + dashTilt;

    this.bodyRig.scale.set(this.facingScaleX * this.squashX, this.squashY);
    this.bodyRig.position.set(0, bodyBobY);
    this.bodyRig.rotation = runLean;

    // Torso, hakama & head alignment (~110px total height)
    this.torsoSprite.position.set(0, -56 + idleBreath * 0.6);
    this.hakamaSprite.position.set(-2, -62);
    this.headSprite.position.set(1, -84 + idleBreath * 1.0);
    this.headSprite.rotation = -runLean * 0.45 + Math.sin(hero.gaitPhase) * 0.04 * speedRatio;

    // 4. Spring secondary motion -> ponytail & hakama flaps
    const windX = -hero.vx * 1.1 - hero.facing * 18;
    const windY = -hero.vy * 0.65;
    this.hairChain.update(renderX - hero.facing * 8, renderY - 96 + bodyBobY, windX, windY, frameDt);
    this.hemChain.update(renderX - hero.facing * 4, renderY - 58 + bodyBobY, windX * 0.85, windY, frameDt);

    const hRoot = this.hairChain.nodes[0]!;
    const hTip = this.hairChain.nodes[this.hairChain.nodes.length - 1]!;
    const hairDeltaX = (hTip.x - hRoot.x) * hero.facing;
    const hairAngle = clamp(-hairDeltaX * 0.018 + Math.sin(nowSec * 3.2) * 0.05, -0.55, 0.45);
    this.ponytailSprite.position.set(-9, -98 + idleBreath * 1.0);
    this.ponytailSprite.rotation = hairAngle;

    const hemRoot = this.hemChain.nodes[0]!;
    const hemTip = this.hemChain.nodes[this.hemChain.nodes.length - 1]!;
    const hemSway = clamp(-(hemTip.x - hemRoot.x) * hero.facing * 0.015, -0.35, 0.35);
    this.flapBack.position.set(-6, -60);
    this.flapBack.rotation = hemSway + Math.sin(hero.gaitPhase) * 0.14 * speedRatio;
    this.flapFront.position.set(4, -59);
    this.flapFront.rotation = hemSway * 0.7 - Math.sin(hero.gaitPhase) * 0.12 * speedRatio;

    // 5. Arm counter-swing (aligned to shoulder sockets)
    const armSwing = Math.sin(hero.gaitPhase) * (0.18 + 0.45 * speedRatio) * speedRatio;
    const idleArmSway = Math.sin(nowSec * 3.0 + 0.6) * 0.05 * (1 - speedRatio);

    this.armBackUpper.position.set(-6, -83 + idleBreath * 0.6);
    this.armBackUpper.rotation = armSwing + 0.14 * speedRatio - idleArmSway;
    this.armBackFore.rotation = -0.18 - Math.max(0, armSwing) * 0.35;

    this.armFrontUpper.position.set(6, -82 + idleBreath * 0.6);
    this.armFrontUpper.rotation = -armSwing - 0.18 * speedRatio + idleArmSway;
    this.armFrontTalisman.rotation = 0.08 + Math.sin(nowSec * 4.5) * 0.06;

    // 6. 2-Bone IK foot-grounding
    this.updateLegIK(this.legFront, hero.gaitPhase, speedRatio, -bodyBobY, true);
    this.updateLegIK(this.legBack, hero.gaitPhase + Math.PI, speedRatio, -bodyBobY, false);

    // 7. Shadow scales subtly with vertical lift
    const shadowScale = 1 - clamp(gaitBob / 24, 0, 0.25);
    this.shadow.scale.set(1.25 * shadowScale * (hero.dashRemaining > 0 ? 1.15 : 1), 0.9 * shadowScale);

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

  private updateLegIK(
    legSprite: Sprite,
    phase: number,
    speedRatio: number,
    groundLocalY: number,
    isFrontLeg: boolean,
  ): void {
    const hipX = isFrontLeg ? 7 : -7;
    const hipY = -36;
    const len1 = 18;
    const len2 = 18;

    const strideX = (6 + 15 * speedRatio) * speedRatio;
    const liftY = (3 + 10 * speedRatio) * speedRatio;
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);

    const idleStanceX = (1 - speedRatio) * (isFrontLeg ? 3.5 : -3.5);
    const footTargetX = hipX + idleStanceX + cosP * strideX;
    const footTargetY = groundLocalY - (sinP > 0 ? sinP * liftY : 0);

    const ik = solveTwoBoneIK(hipX, hipY, footTargetX, footTargetY, len1, len2, -1);

    // Place knee-down leg sprite at solved knee joint pointing toward planted foot
    legSprite.position.set(ik.joint.x, ik.joint.y);
    const calfAngle = Math.atan2(ik.end.y - ik.joint.y, ik.end.x - ik.joint.x) - Math.PI * 0.5;
    legSprite.rotation = clamp(calfAngle, -0.7, 0.7);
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

  destroy(): void {
    for (const g of this.ghosts) {
      g.container.destroy({ children: true });
    }
    this.ghosts.length = 0;
    this.afterimageLayer.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}
