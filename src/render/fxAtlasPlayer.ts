import { Container, Sprite, type Texture } from 'pixi.js';
import type { FxKind, FxSpawnEvent } from '../sim/pools.ts';

interface FxSlot {
  sprite: Sprite;
  active: boolean;
  frames: Texture[];
  frameCursor: number;
  fps: number;
}

const FX_FPS: Record<FxKind, number> = {
  hit: 24,
  death: 20,
  pickup: 22,
  levelup: 16,
  fire_burst: 18,
  lightning: 24,
  dash: 22,
};

export class FxAtlasPlayer {
  readonly container = new Container();
  private readonly animations: Record<string, Texture[]>;
  private readonly slots: FxSlot[] = [];

  constructor(animations: Record<string, Texture[]>, poolSize = 48) {
    this.animations = animations;
    for (let i = 0; i < poolSize; i++) {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.container.addChild(sprite);
      this.slots.push({
        sprite,
        active: false,
        frames: [],
        frameCursor: 0,
        fps: 18,
      });
    }
  }

  spawn(ev: FxSpawnEvent): void {
    const frames = this.animations[ev.kind];
    if (!frames || frames.length === 0) return;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (!slot.active) {
        slot.active = true;
        slot.frames = frames;
        slot.frameCursor = 0;
        slot.fps = FX_FPS[ev.kind] ?? 18;
        slot.sprite.texture = frames[0]!;
        slot.sprite.position.set(ev.x, ev.y);
        slot.sprite.scale.set(ev.flip ? -ev.scale : ev.scale, ev.scale);
        slot.sprite.visible = true;
        return;
      }
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (!slot.active) continue;

      slot.frameCursor += slot.fps * dt;
      const idx = Math.floor(slot.frameCursor);
      if (idx >= slot.frames.length) {
        slot.active = false;
        slot.sprite.visible = false;
      } else {
        slot.sprite.texture = slot.frames[idx]!;
      }
    }
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
      slot.sprite.visible = false;
    }
  }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
  }
}
