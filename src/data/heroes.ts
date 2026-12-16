export type HeroId = 'hero_miko' | 'hero_ronin' | 'hero_kitsune';

export interface HeroPalette {
  primary: number; // 绯红
  secondary: number; // 白
  hair: number; // 深靛发色
  skin: number;
  accent: number; // 霓青灵力
  gold: number; // 金铃/饰带
  outline: number;
}

export interface HeroDefinition {
  id: HeroId;
  name: string;
  nameEn: string;
  title: string;
  titleEn: string;
  maxHp: number;
  moveSpeed: number; // px/s
  dashSpeed: number; // px/s
  dashDuration: number; // s
  dashCooldown: number; // s
  invulnDuration: number; // s (0.25s)
  accel: number; // px/s^2
  decel: number; // px/s^2
  palette: HeroPalette;
}

export const HERO_MIKO: HeroDefinition = {
  id: 'hero_miko',
  name: '绯音',
  nameEn: 'Feiyin',
  title: '霓夜阴阳巫女',
  titleEn: 'Neon Shrine Maiden',
  maxHp: 100,
  moveSpeed: 245,
  dashSpeed: 760,
  dashDuration: 0.16,
  dashCooldown: 1.1,
  invulnDuration: 0.25,
  accel: 1950,
  decel: 2200,
  palette: {
    primary: 0xff3d6e,
    secondary: 0xf7f8fc,
    hair: 0x1a152e,
    skin: 0xffe2d6,
    accent: 0x3df5ff,
    gold: 0xffd36b,
    outline: 0x0b0f1f,
  },
};

export const HEROES: Record<HeroId, HeroDefinition> = {
  hero_miko: HERO_MIKO,
  hero_ronin: {
    ...HERO_MIKO,
    id: 'hero_ronin',
    name: '夜刃',
    nameEn: 'Yoruha',
    title: '墨影浪人',
    titleEn: 'Inkshadow Ronin',
    moveSpeed: 265,
    palette: {
      primary: 0x2f5fff,
      secondary: 0xd9e4f5,
      hair: 0x111827,
      skin: 0xf8d9cc,
      accent: 0x5efce8,
      gold: 0xcbd5e1,
      outline: 0x0b0f1f,
    },
  },
  hero_kitsune: {
    ...HERO_MIKO,
    id: 'hero_kitsune',
    name: '青狐',
    nameEn: 'Aoko',
    title: '狐火咒师',
    titleEn: 'Foxfire Conjurer',
    moveSpeed: 250,
    palette: {
      primary: 0x9b5cff,
      secondary: 0xf5f3ff,
      hair: 0x2e1f4d,
      skin: 0xffe4dc,
      accent: 0x3df5ff,
      gold: 0xffd36b,
      outline: 0x0b0f1f,
    },
  },
};
