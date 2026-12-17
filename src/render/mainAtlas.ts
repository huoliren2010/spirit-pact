import { Assets, Spritesheet, type SpritesheetData, type Texture, type TextureSource } from 'pixi.js';
import floorTileUrl from '../../assets/atlas/floor-tile.webp?url';
import heroAokoAtlasJson from '../../assets/atlas/hero-aoko-atlas.json';
import heroAokoAtlasUrl from '../../assets/atlas/hero-aoko-atlas.webp?url';
import heroMikoAtlasJson from '../../assets/atlas/hero-miko-atlas.json';
import heroMikoAtlasUrl from '../../assets/atlas/hero-miko-atlas.webp?url';
import heroRoninAtlasJson from '../../assets/atlas/hero-ronin-atlas.json';
import heroRoninAtlasUrl from '../../assets/atlas/hero-ronin-atlas.webp?url';
import mainAtlasJson from '../../assets/atlas/main-atlas.json';
import mainAtlasWebpUrl from '../../assets/atlas/main-atlas.webp?url';
import type { HeroId } from '../data/heroes.ts';

const HERO_ATLAS_SOURCES: Record<HeroId, { url: string; json: SpritesheetData }> = {
  hero_miko: {
    url: heroMikoAtlasUrl,
    json: heroMikoAtlasJson as unknown as SpritesheetData,
  },
  hero_ronin: {
    url: heroRoninAtlasUrl,
    json: heroRoninAtlasJson as unknown as SpritesheetData,
  },
  hero_kitsune: {
    url: heroAokoAtlasUrl,
    json: heroAokoAtlasJson as unknown as SpritesheetData,
  },
};

export interface LoadedGameAssets {
  sheet: Spritesheet;
  textures: Record<string, Texture>;
  animations: Record<string, Texture[]>;
  baseSource: TextureSource;
  floorTexture: Texture;
  ensureHeroAtlas: (heroId: HeroId) => Promise<void>;
  destroy: () => void;
}

export async function loadGameAssets(initialHeroId: HeroId = 'hero_miko'): Promise<LoadedGameAssets> {
  const heroSheets = new Map<HeroId, Spritesheet>();
  const heroInflight = new Map<HeroId, Promise<void>>();
  const textures: Record<string, Texture> = {};

  const ensureHeroAtlas = async (heroId: HeroId): Promise<void> => {
    if (heroSheets.has(heroId)) return;
    const existing = heroInflight.get(heroId);
    if (existing) return existing;

    const loadPromise = (async () => {
      const spec = HERO_ATLAS_SOURCES[heroId];
      const baseTex = await Assets.load<Texture>(spec.url);
      baseTex.source.scaleMode = 'linear';
      const hSheet = new Spritesheet(baseTex, spec.json);
      await hSheet.parse();
      Object.assign(textures, hSheet.textures);
      heroSheets.set(heroId, hSheet);
    })().finally(() => {
      heroInflight.delete(heroId);
    });

    heroInflight.set(heroId, loadPromise);
    return loadPromise;
  };

  const [atlasBaseTex, floorTex] = await Promise.all([
    Assets.load<Texture>(mainAtlasWebpUrl),
    Assets.load<Texture>(floorTileUrl),
    ensureHeroAtlas(initialHeroId),
  ]);

  atlasBaseTex.source.scaleMode = 'linear';
  floorTex.source.scaleMode = 'linear';
  floorTex.source.addressMode = 'repeat';

  const sheet = new Spritesheet(atlasBaseTex, mainAtlasJson as unknown as SpritesheetData);
  await sheet.parse();
  Object.assign(textures, sheet.textures);

  return {
    sheet,
    textures,
    animations: sheet.animations,
    baseSource: atlasBaseTex.source,
    floorTexture: floorTex,
    ensureHeroAtlas,
    destroy: () => {
      sheet.destroy(true);
      for (const hs of heroSheets.values()) {
        hs.destroy(true);
      }
      heroSheets.clear();
      floorTex.destroy(true);
    },
  };
}
