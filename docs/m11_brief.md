# M11 Brief: Movement Animation Overhaul + Full 3-Hero Roster (Feiyin / Yoruha / Aoko)

**Context**: Orchestrator verified root causes of awkward character movement (head-vs-body Exorcist split on turns, always-positive backwards lean when running/dashing left, 0.25x double-scaled hands, knock-kneed IK legs, stacked skirt flaps) and generated/verified 5 new cel-shaded art assets already placed in `assets/src/art/`:
- `hero_yoruha_concept.jpg` (夜刃 Yoruha full-body standee)
- `hero_aoko_concept.jpg` (青狐 Aoko full-body standee)
- `hero_miko_sheet.jpg` (绯音 Feiyin 4x2 8-frame sprite sheet, facing right)
- `hero_yoruha_sheet.jpg` (夜刃 Yoruha 4x2 8-frame sprite sheet, facing right)
- `hero_aoko_sheet.jpg` (青狐 Aoko 4x2 8-frame sprite sheet, facing right)

Wait — inspect `delivery-quality-checklist/SKILL.md` first and follow it on all 3 commits below. Keep `dist <= 2.5 MB` and 500-enemy `avgWorkMs < 8 ms`.

---

## Commit 1: `feat(art): pack 3-hero 8-frame aligned sprite sheets, portraits, and standees`

Modify `tools/process-art.mjs`:
1. **3-Hero Portraits & Standees**:
   - Process `hero_feiyin_concept.jpg`, `hero_yoruha_concept.jpg`, `hero_aoko_concept.jpg` -> output:
     - `assets/atlas/hero-feiyin-portrait.webp` (256x256, dark indigo-crimson glow, WebP q88) & `assets/atlas/hero-feiyin-stand.webp` (maxDim 520, defringed + 1px dark outline, WebP q86)
     - `assets/atlas/hero-yoruha-portrait.webp` (256x256, deep navy-cyan glow, WebP q88) & `assets/atlas/hero-yoruha-stand.webp` (maxDim 520, defringed + 1px dark outline, WebP q86)
     - `assets/atlas/hero-aoko-portrait.webp` (256x256, deep violet-gold glow, WebP q88) & `assets/atlas/hero-aoko-stand.webp` (maxDim 520, defringed + 1px dark outline, WebP q86)
   - Use crop square centered cleanly on head/shoulders/signature accessory (Yoruha headband/face/katana hilt; Aoko fox ears/mask/face/fan).
2. **Replace Old 12-Part Hero Rig with 3-Hero 4×2 Sprite-Sheet Extractor**:
   - Remove the old `hero_feiyin_parts.jpg` extraction block (no longer emit `hero_head`, `hero_torso`, `hero_hakama`, `hero_ponytail`, `hero_arm_*`, `hero_flap_*`, `hero_leg_*`).
   - Extract 8 frames each from:
     - `hero_miko_sheet.jpg` -> prefix `hero_miko`
     - `hero_yoruha_sheet.jpg` -> prefix `hero_ronin`
     - `hero_aoko_sheet.jpg` -> prefix `hero_kitsune`
   - Cell order (`[row][col]` -> suffix):
     - Row 0 Col 0..3: `run_0`, `run_1`, `run_2`, `run_3`
     - Row 1 Col 0..3: `run_4`, `run_5`, `idle_0`, `dash_0`
   - **Valley-aware 4×2 grid splitting**: search within `±6%` around `[0.25, 0.50, 0.75]` horizontally and `[0.50]` vertically for the lowest opaque-pixel count row/column so minor AI drift never clips a katana tip, fox tail, or sandal.
   - **Safe cell cleanup**: remove isolated specks `< 40px` and any disconnected components whose bounding box comes within `3px` of an outer cut seam of that cell (bleed-in from neighbor). IMPORTANT: DO NOT delete valid floating orbs/accessories well inside the cell (e.g. Aoko's hovering cyan foxfire orb above her hand in `run_0` and `idle_0`!).
   - **Anti-jitter scale normalization**:
     - Trim each cell with `pad = 2`. Let `h_i` be trimmed heights of the 7 standing/running frames (`run_0..5`, `idle_0`). Let `medianH` be their median.
     - Target `TARGET_H = 188` (at `ART_SCALE = 0.54` => ~102px world height). Scale each of those 7 frames uniformly by `scale = TARGET_H / medianH`, and if a frame's resulting height would deviate `> 12%` from `TARGET_H`, clamp its scale so its height stays within `[0.92 * TARGET_H, 1.08 * TARGET_H]`.
     - For `dash_0`, scale by `TARGET_H / medianH` (clamping resulting height within `[0.72 * TARGET_H, 1.02 * TARGET_H]`).
     - Apply crisp 1px dark outline `addDarkOutline(..., 1, [8, 10, 22])`.
   - **Exact torso-CoM `anchorX` & foot-baseline `anchorY`**:
     - Compute `anchorX` as the horizontal center-of-mass of opaque pixels (`alpha > 20`) inside the upper-mid torso band `y ∈ [0.15 * h, 0.65 * h]`, divided by `w`, clamped to `[0.30, 0.70]`.
     - Compute `anchorY` as `(maxOpaqueY + 1) / h` where `maxOpaqueY` is the bottommost row containing `alpha > 20` pixels (`~0.96–0.98`).
     - Store `anchorX`, `anchorY` rounded to 4 decimals in `main-atlas.json`.
   - **Budget guard**: Pack `main-atlas.webp` at quality `86` (`alpha_quality: 94`) — keep `main-atlas.webp <= 1.20 MB` and total `dist <= 2.40 MB` (hard ceiling `2.5 MB`). If oversized, drop quality slightly (`84`) or lower `TARGET_H` to `168`.
   - **Diagnostic Contact Sheet**: Export `artifacts/m11-hero-frames.png` rendering all 24 frames (3 rows × 8 cols on a dark slate card) aligned by `(anchorX * w, anchorY * h)` onto a shared bright cyan ground baseline with crisp red crosshair markers at each anchor point + frame labels.
3. Run `node tools/process-art.mjs` and verify `artifacts/m11-hero-frames.png` + WebP sizes before committing Commit 1.

---

## Commit 2: `feat(heroes): overhaul HeroPuppet 8-frame motion + 3-hero traits & unique Ultimates`

1. **`src/data/heroes.ts`**:
   - Expand `HeroDefinition` with:
     - `spritePrefix: string`
     - `startingWeapon: WeaponId`
     - `critBonus: number`
     - `pickupRangeBonus: number`
     - `aoeBonus: number`
     - `perfectDodgeUltBonus: number`
     - `dashSlash: boolean`
     - `burnChance: number`
     - `traitNameZh: string`, `traitNameEn: string`, `traitDescZh: string`, `traitDescEn: string`
     - `ultNameZh: string`, `ultNameEn: string`, `ultDescZh: string`, `ultDescEn: string`
     - `ultToastZh: string`, `ultToastEn: string`
   - Define 3 distinct heroes:
     - `hero_miko` (绯音 / Feiyin · 霓夜阴阳巫女 / Neon Shrine Maiden): `maxHp: 100`, `moveSpeed: 245`, `dashSpeed: 760`, `dashDuration: 0.16`, `dashCooldown: 1.10`, `spritePrefix: hero_miko`, `startingWeapon: w_talisman`, `perfectDodgeUltBonus: 0.30`, Ult: 百鬼祓除 / Spirit Purge.
     - `hero_ronin` (夜刃 / Yoruha · 墨影浪人 / Inkshadow Ronin): `maxHp: 90`, `moveSpeed: 270`, `dashSpeed: 840`, `dashDuration: 0.15`, `dashCooldown: 0.75`, `spritePrefix: hero_ronin`, `startingWeapon: w_blade`, `critBonus: 0.15`, `dashSlash: true`, Ult: 居合·千影瞬斩 / Iaido: Thousand Cuts.
     - `hero_kitsune` (青狐 / Aoko · 狐火咒师 / Foxfire Conjurer): `maxHp: 95`, `moveSpeed: 250`, `dashSpeed: 760`, `dashDuration: 0.16`, `dashCooldown: 1.05`, `spritePrefix: hero_kitsune`, `startingWeapon: w_kitsune_ring`, `pickupRangeBonus: 0.25`, `aoeBonus: 0.20`, `burnChance: 0.35`, Ult: 九尾天火阵 / Nine-Tails Foxfire.
2. **`src/data/save.ts`**:
   - Add `selectedHeroId: HeroId` (default `hero_miko`), persisted and safely parsed in `loadSave`.
3. **`src/sim/pools.ts`**:
   - Add `burnTimer = new Float32Array(MAX_ENEMIES)` and `burnTickCd = new Float32Array(MAX_ENEMIES)` on `EnemyPool`, cleared in `reset()` and `alloc()`.
4. **`src/sim/worldSim.ts`**:
   - Add `heroBurnZones`, `ultSlashBeams`, `ultMeteors` arrays on `WorldSimState` (cleared in `resetWorldSim`).
   - Update `createWorldSim` & `resetWorldSim(world, shopLevels?, difficulty?, seed?, heroDef?)` to accept optional `heroDef`, set `world.heroDef`, compute `maxHp = world.heroDef.maxHp + world.shopLevels.hp * 20`, and grant ONLY `world.heroDef.startingWeapon` at Lv.1 (other 2 weapons Lv.0) with `0.25s` initial cooldown.
   - Implement passive traits:
     - **Feiyin**: `triggerPerfectDodge` grants `Math.round(40 * (1 + world.heroDef.perfectDodgeUltBonus))` ult charge (`52`).
     - **Yoruha**: crit chance in `hitEnemy`/`hitBoss` is `0.14 + world.heroDef.critBonus` (`0.29`). Whenever Yoruha transitions to `lastSquashEvent === 'dash'` (`world.heroDef.dashSlash`), spawn 1 piercing Inkshadow Crescent Slash (`PROJ_BLADE`, `evoTag: 3`, speed `620`, damage `Math.round(28 * getDamageMultiplier(world))`, radius `26`, life `0.45`, pierce `8`) along `(hero.dashDirX, hero.dashDirY)`.
     - **Aoko**:
       - Gem/pickup magnet radius scaled by `1 + world.heroDef.pickupRangeBonus` (`1.25x`).
       - AoE/orbit multiplier `aoeMult = 1 + world.heroDef.aoeBonus` (`1.20x`) applied to foxfire orbit radius/orbRadius, blade ring radius/hit-radius, and talisman rain splash radius.
       - Foxfire Burn: non-burn weapon hits (`allowBurn = true` in `hitEnemy`) have `world.heroDef.burnChance` (`35%`) chance to apply `e.burnTimer[id] = Math.max(e.burnTimer[id]!, 3.0)` & reset tick cooldown `<= 0.5`; in `stepEnemies`, tick active burn every `0.5s` dealing `Math.round((8 + world.level * 2) * getDamageMultiplier(world))` cyan DoT damage (`allowBurn = false`, `triggerHitStop = false`, color `0x3df5ff`).
   - Implement 3 distinct Ultimates in `triggerUltimate(world)`:
     - Clear enemy projectiles first for all heroes.
     - `hero_miko`: existing Yin-Yang AoE blast (`560px`) + Boss `1.4x`, `ultAnimTimer = 1.05`.
     - `hero_ronin`: grant `hero.invulnRemaining = Math.max(hero.invulnRemaining, 0.65)`; deal guaranteed CRIT (`forceCrit = true`) `1.25x` dmg within `600px` and `1.55x` to Boss; populate 12 crisscross `ultSlashBeams` across screen (`[-380..+380]` offsets from hero, `life = 0.75, maxLife = 0.75`); push lightning FX; `ultAnimTimer = 0.95`.
     - `hero_kitsune`: deal `0.95x` AoE blast (`580px`) + guaranteed `4.0s` Foxfire Burn on hit enemies, `1.3x` dmg to Boss; spawn 14 `ultMeteors` staggered around hero; create 3 friendly `heroBurnZones` (`radius = 105 * (1 + world.heroDef.aoeBonus)`, `life = 3.5`, `maxLife = 3.5`, `tickCd = 0.15`, `damage = Math.round(22 * getDamageMultiplier(world))`); step `heroBurnZones` in `stepWorldSim` ticking burn + cyan DoT every `0.35s`; `ultAnimTimer = 1.10`.
   - Step & expire `ultSlashBeams` and `ultMeteors` cleanly in `stepWorldSim`.
   - Preserve `heroSim.ts` foot-contact grounding invariants so `sim.test.ts` and `M8` `<1.5px` foot-slip checks continue passing!
5. **`src/render/heroPuppet.ts`** (Complete Overhaul):
   - Replace the 12-part cutout rig completely with an **8-Frame Sprite Sheet Animator** using `${def.spritePrefix}_idle_0`, `run_0..5`, `dash_0` (plus `soft_shadow`).
   - CRITICAL PixiJS v8 rule: Whenever updating `sprite.texture = tex`, ALSO call `sprite.anchor.set(tex.defaultAnchor?.x ?? 0.5, tex.defaultAnchor?.y ?? 0.96)` so each frame's baked torso-CoM `anchorX` and foot-baseline `anchorY` take effect! Same for dash afterimage sprites!
   - `ART_SCALE = 0.54`.
   - **Distance-locked run cycle**: accumulate `runDist += hero.speed * frameDt`, advance 1 frame per `23px` (`Math.floor(runDist / 23) % 6`); switch cleanly to `idle_0` when `hero.speed <= 18` (with subtle idle breath `1 + Math.sin(animTime * 3) * 0.016` on `scaleY`); show `dash_0` whenever `hero.dashWindupRemaining > 0 || hero.dashRemaining > 0`.
   - **Unified smooth flip**: single `facingScaleX = moveToward(facingScaleX, hero.facing, (2 / 0.065) * frameDt)` — full turn in 65ms, clamped min abs scale `0.18` across 0, applied to `bodyRig.scale.x` -> ZERO Exorcist head-vs-body split!
   - **Signed directional forward lean**: `targetLean = isDashing ? hero.facing * 0.14 : hero.speed > 20 ? clamp(hero.vx / this.def.moveSpeed, -1, 1) * 0.075 : 0`, smoothly damped via `1 - Math.exp(-frameDt * 18)` -> moving/dashing LEFT leans LEFT, moving/dashing RIGHT leans RIGHT!
   - **Subtle squash/stretch (`1.06..1.14`)**, up/down depth cue (`0.975x..1.025x`), ground shadow scaling, and lightweight pooled **footstep dust puffs** (`<= 16` puffs in `Graphics`) triggered on run contact frames (`0`, `3`) and `dash` / `dash_land`.
   - **Hero-specific dash afterimages**: spawn `${def.spritePrefix}_dash_0` sprite with matching anchor, `facing * ART_SCALE`, lean, and `def.palette.accent` tint.
   - Expose `setHero(def: HeroDefinition): void`.
6. **`src/render/gameRenderer.ts` & `src/render/combatRenderer.ts`**:
   - Add `GameRenderer.setHero(def: HeroDefinition)` and tint Ultimate edge vignette using `world.heroDef.palette.primary` & `accent`.
   - Update `CombatRenderer` to render all 3 Ultimates (`hero_miko` Taijitu + 8 pillars; `hero_ronin` additive crisscrossing ice-cyan/white/gold iaido slash beams + slash wave ring; `hero_kitsune` violet-gold 9-tailed fox seal + falling glowing meteors + friendly cyan-gold `heroBurnZones` visually distinct from Boss crimson rings), render cyan ember glow on burning enemies (`e.burnTimer[id] > 0`), and render `afterimageClones` using pooled sprites of `${world.heroDef.spritePrefix}_idle_0` tinted cyan (remove hardcoded Feiyin polygon silhouette!).
   - Verify ZERO stale references in `src/` to removed 12-part frame names (`hero_head`, `hero_torso`, `hero_hakama`, `hero_ponytail`, `hero_arm_`, `hero_flap_`, `hero_leg_`).

---

## Commit 3: `feat(ui): 3-hero selector, dynamic HUD/cardPreview, and full M11 test & visual suite`

1. **`src/ui/heroAssets.ts`**: map `HeroId -> { portraitUrl, standUrl }` for all 3 heroes (`hero-feiyin-*`, `hero-yoruha-*`, `hero-aoko-*`).
2. **`src/ui/cardPreview.ts`**: accept `heroId: HeroId = 'hero_miko'` on `drawUpgradePreviewFrame` (and update `hud.ts` to pass current hero ID); draw `HERO_UI_ASSETS[heroId]` standee or `${HEROES[heroId].spritePrefix}_idle_0` atlas frame.
3. **`src/ui/hud.ts`, `src/ui/styles.css`, `src/data/i18n.ts`**:
   - Unlock ALL 3 heroes (`hero_miko`, `hero_ronin`, `hero_kitsune`) in `#screen-charselect`.
   - Card layout shows avatar, name, title, HP/Spd/Dash stats, starting weapon, passive trait, and Ult name/desc in active language.
   - Clicking any card highlights it (`selected` styling) and updates the right-side showcase standee & details; ALSO keep a direct deploy button on each unlocked card with exact IDs `#btn-select-hero-miko`, `#btn-select-hero-ronin`, `#btn-select-hero-kitsune` (`data-hero-start="${hid}"`) so 1-click deploy works directly (preserving existing `#btn-select-hero-miko` test flow).
   - Title screen standee reflects `save.selectedHeroId`.
   - Add `hud.setHero(heroId: HeroId)` (plus initialize from `save.selectedHeroId` / `world.heroDef.id`) so `.hud-avatar` and `#hud-hero-name` always match the active hero!
   - Ultimate toast uses `lang === 'en' ? world.heroDef.ultToastEn : world.heroDef.ultToastZh`.
   - Ensure mobile portrait (`390x667`) `.charselect-panel` fits/scrolls cleanly with zero clipped/overlapping cards or buttons.
4. **`src/main.ts`**:
   - Support `?hero=hero_miko|hero_ronin|hero_kitsune` query param.
   - `onStartRun: (heroId: HeroId)` persists `save.selectedHeroId`, passes `HEROES[heroId]` to `resetWorldSim`, calls `renderer.setHero(world.heroDef)`, calls `hud.setHero(heroId)`, snaps camera, updates BGM.
   - Expose `heroId: world.heroDef.id` in `window.__SPIRIT_PACT__.getState()`.
5. **`tests/sim.test.ts` & `tests/smoke.spec.ts`**:
   - Add unit tests covering all 3 heroes' starting weapons/stats, Feiyin +30% perfect-dodge ult charge, Yoruha dash-slash + crit bonus + Ult beams/invuln, Aoko magnet + AoE + burn DoT + Ult meteors/burnZones, and `save.selectedHeroId` persistence.
   - Update Playwright `smoke.spec.ts`:
     - Update M6 charselect check for all 3 unlocked heroes; capture `artifacts/m11-charselect-all3.png` and `artifacts/m11-charselect-mobile.png` (`390x667`).
     - Add M11 6-panel close-up motion strips (`idle_right`, `run_right_a`, `run_right_b`, `turn_to_left`, `run_left`, `dash_left`) for ALL 3 heroes via deterministic `debugStepFrames` at `?zoom=2.2`:
       - `artifacts/m11-motion-strip-feiyin.png`
       - `artifacts/m11-motion-strip-yoruha.png`
       - `artifacts/m11-motion-strip-aoko.png`
     - Capture `artifacts/m11-ult-ronin.png` & `artifacts/m11-ult-kitsune.png`.
     - Ensure M8 foot-slip & stress tests still pass cleanly.
6. **Full Verification**:
   - `npx vitest run`
   - `npx tsc --noEmit`
   - `npm run build` (verify `du -sh dist` <= 2.5M)
   - `npx playwright test` (verify 0 errors, 500-enemy `avgWorkMs < 8ms`, all screenshots generated in `artifacts/`).
