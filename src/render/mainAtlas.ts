import { Assets, Spritesheet, type SpritesheetData, type Texture, type TextureSource } from 'pixi.js';
import floorTileUrl from '../../assets/atlas/floor-tile.webp?url';
import mainAtlasJson from '../../assets/atlas/main-atlas.json';
import mainAtlasWebpUrl from '../../assets/atlas/main-atlas.webp?url';

export interface LoadedGameAssets {
  sheet: Spritesheet;
  textures: Record<string, Texture>;
  animations: Record<string, Texture[]>;
  baseSource: TextureSource;
  floorTexture: Texture;
  destroy: () => void;
}

export async function loadGameAssets(): Promise<LoadedGameAssets> {
  const [atlasBaseTex, floorTex] = await Promise.all([
    Assets.load<Texture>(mainAtlasWebpUrl),
    Assets.load<Texture>(floorTileUrl),
  ]);

  atlasBaseTex.source.scaleMode = 'linear';
  floorTex.source.scaleMode = 'linear';
  floorTex.source.addressMode = 'repeat';

  const sheet = new Spritesheet(atlasBaseTex, mainAtlasJson as unknown as SpritesheetData);
  await sheet.parse();

  return {
    sheet,
    textures: sheet.textures,
    animations: sheet.animations,
    baseSource: atlasBaseTex.source,
    floorTexture: floorTex,
    destroy: () => {
      sheet.destroy(true);
      floorTex.destroy(true);
    },
  };
}
