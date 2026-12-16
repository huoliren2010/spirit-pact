import feiyinPortraitUrl from '../../assets/atlas/hero-feiyin-portrait.webp?url';
import feiyinStandUrl from '../../assets/atlas/hero-feiyin-stand.webp?url';
import yoruhaPortraitUrl from '../../assets/atlas/hero-yoruha-portrait.webp?url';
import yoruhaStandUrl from '../../assets/atlas/hero-yoruha-stand.webp?url';
import aokoPortraitUrl from '../../assets/atlas/hero-aoko-portrait.webp?url';
import aokoStandUrl from '../../assets/atlas/hero-aoko-stand.webp?url';
import type { HeroId } from '../data/heroes.ts';

export interface HeroUiAssetSet {
  portraitUrl: string;
  standUrl: string;
}

export const HERO_UI_ASSETS: Record<HeroId, HeroUiAssetSet> = {
  hero_miko: {
    portraitUrl: feiyinPortraitUrl,
    standUrl: feiyinStandUrl,
  },
  hero_ronin: {
    portraitUrl: yoruhaPortraitUrl,
    standUrl: yoruhaStandUrl,
  },
  hero_kitsune: {
    portraitUrl: aokoPortraitUrl,
    standUrl: aokoStandUrl,
  },
};
