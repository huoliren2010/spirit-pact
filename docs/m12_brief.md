# M12 Brief: HD Hero Split Atlases + 4 V2 Yokai Art + Chest UI + All Game 主理人 P0/P1 Upgrades

Read `~/.hermes/profiles/game-developer/skills/workflows/delivery-quality-checklist/SKILL.md` (Sections 1–10) first!
Hard guardrails:
- `dist <= 2.5 MB`
- 500-enemy stress `avgWorkMs < 8 ms`
- `artifacts/` MUST remain gitignored (never `git add artifacts/`)

Note on new source art already uploaded at `assets/src/art/enemies_v2_sheet.jpg`:
- The 4 new yokai (`e_skeleton`, `e_noh_mask`, `e_tengu`, `e_faceless`) are 100% separate connected components on `#00FF00` green screen, **but their horizontal bounding boxes overlap slightly** (cleaver / sleeve / wide flame wings). Therefore:
- **CRITICAL**: Do NOT use vertical `splitByValleys` on `enemies_v2_sheet.jpg`! Extract by **connected components** (`area >= 5000` gives the 4 main sprites left-to-right; attach smaller `35 <= area < 5000` islands like flame wisps to the nearest major component bounding-box center).

Execute in **4 clean sequential commits**:

---

## Commit 1: `feat(m12-art): split 300px HD per-hero lazy atlases, pack 4 hand-drawn v2 enemies & dense-combat clarity`

1. **`tools/process-art.mjs`**:
   - **Remove all 24 hero frames** (`hero_miko_*`, `hero_ronin_*`, `hero_kitsune_*`) from `main-atlas.webp` / `main-atlas.json`.
   - **Generate 3 standalone HD hero atlases** in `assets/atlas/`:
     - `hero-miko-atlas.webp` + `hero-miko-atlas.json` (from `hero_miko_sheet.jpg`, prefix `hero_miko`)
     - `hero-ronin-atlas.webp` + `hero-ronin-atlas.json` (from `hero_yoruha_sheet.jpg`, prefix `hero_ronin`)
     - `hero-aoko-atlas.webp` + `hero-aoko-atlas.json` (from `hero_aoko_sheet.jpg`, prefix `hero_kitsune`)
   - Set hero `TARGET_H = 300` (with median-height normalization across `run_0..5` + `idle_0`, `dash_0` clamped `[0.72*TARGET_H, 1.02*TARGET_H]`).
   - Apply a crisp **3x3 interior-only unsharp mask** (`amount = 0.35`, ONLY touching pixels whose own alpha > 235 AND all 4 cardinal neighbors have alpha > 235, RGB only) before 1px dark outline `[8, 10, 22]`.
   - Compute torso-CoM `anchorX` (`y in [0.15h, 0.65h]`) & foot-baseline `anchorY`, store in each hero atlas JSON (with `meta.image` matching that hero's `.webp`). Encode WebP at q86 (`alpha_quality: 94`).
   - **4 New V2 Yokai from `enemies_v2_sheet.jpg`**:
     - Remove `VARIANT_SPECS` recolored clones completely!
     - Extract `enemy_skeleton`, `enemy_noh_mask`, `enemy_tengu`, `enemy_faceless` via **connected components** (`area >= 5000`, sorted left-to-right, plus small nearby islands). Scale `enemy_tengu` maxDim = `152` (wide wingspan!) and the other 3 maxDim = `136`, add 2px dark outline `[8, 10, 22]`, `anchorX: 0.5, anchorY: 0.85`, plus generate 4 dedicated white flash silhouettes (`enemy_skeleton_flash`, `enemy_noh_mask_flash`, `enemy_tengu_flash`, `enemy_faceless_flash`) into `main-atlas.webp`.
   - **Budget guard**: Assert `main-atlas.webp + 3 hero atlases <= 1300 KB` (auto-tune WebP quality down to `82` if needed so final `dist <= 2.45 MB`).
   - Export visual verification sheets into gitignored `artifacts/`:
     - `artifacts/m12-enemies-v2.png` (all 8 enemies + 8 white flashes)
     - `artifacts/m12-hero-hd-300.png` (all 24 300px HD frames on ground baseline)
   - Run `node tools/process-art.mjs` and inspect both diagnostic images.

2. **`src/render/mainAtlas.ts` & `src/main.ts`**:
   - Import the 3 hero atlas JSONs & `?url` WebPs.
   - `loadGameAssets(initialHeroId: HeroId = 'hero_miko')` loads `main-atlas`, `floor-tile`, and `ensureHeroAtlas(initialHeroId)` in parallel.
   - Expose `ensureHeroAtlas(heroId: HeroId): Promise<void>` on `LoadedGameAssets`, caching loaded `Spritesheet`s and deduplicating concurrent calls, merging parsed frames into `gameAssets.textures`. Destroy all loaded hero sheets in `destroy()`.
   - Call `await gameAssets.ensureHeroAtlas(heroId)` before starting a run (`onStartRun`) and fire preloading when selecting a hero card/tab in charselect.

3. **`src/render/heroPuppet.ts`**:
   - Set `ART_SCALE = 0.38` (`300 * 0.38 = 114px` crisp HD world height).
   - Add **Hero Ground Foot-Locator Ring** (`locatorGfx` beneath `mainSprite`, above `shadow`): clean cyan-gold ground ellipse + tiny forward chevron whose alpha scales smoothly from `0.28` (calm) to `0.88` when `enemyCount >= 80` (pass `enemyCount` into `update(hero, alpha, frameDt, enemyCount = 0)`).
   - For Aoko (`def.id === 'hero_kitsune'`): render a **live flickering spirit foxfire wisp** (`foxfireWispGfx` or Sprite using `proj_foxfire`) hovering/bobbing beside Aoko's lead hand (`x = facing * 22, y = -60 + bob`) across EVERY run/idle/dash frame so flame never pops in/out!

4. **`src/data/enemies.ts` & `src/render/combatRenderer.ts`**:
   - Rename `e_noh_mask` display labels to `素面妖` / `Noh Phantom` (matching its Noh-mask phantom art); set `tint: 0xffffff` cleanly for all 8 enemies.
   - Update `ENEMY_TEX_SPECS` to point to `enemy_skeleton_flash`, `enemy_noh_mask_flash`, `enemy_tengu_flash`, `enemy_faceless_flash` and tune `e_tengu` render scale (`~0.68`) so its winged torso matches other enemies cleanly.
   - **P1-1 Dense-Combat Clarity**:
     - `e_noh_mask` (`aiState === 2`): render translucent ghostly `enemy_noh_mask` phantom landing silhouette + converging crimson seal ring at `(targetX, targetY)` (pooled sprites, capped at 12).
     - `e_tengu` (`aiState === 1`): draw 3 crisp directional dive chevrons (`>>>`) along its crimson telegraph line toward `(targetX, targetY)`.
     - When `world.enemies.activeCount >= 100`: dim friendly additive VFX within `95px` of hero (`0.55x` alpha factor on trails/auras/glows near hero) while keeping ALL enemy telegraphs, danger rings, and enemy bullets at full `1.0` contrast!

---

## Commit 2: `feat(m12-sim): evo weapon switcher, pre-rolled chest, death recap/DPS, 9m encirclement & 3 hero synergies`

1. **`src/data/weapons.ts` & `src/sim/progression.ts`**:
   - Export `getEvolvableWeapons(weapons, evolutions, evolveCharms): WeaponId[]`.
   - Extend `SynergyId` & `SYNERGIES` with **3 Hero-Exclusive Awakening Synergies**:
     - `syn_miko_divine_seal`: **神乐净世印 / Kagura Purge Seal** (`hero_miko`, requires `w_talisman >= 3 && p_bell >= 1`) — Perfect Dodge or every 6th talisman volley unleashes a `135px` purge ring clearing enemy projectiles inside `155px` & blasting enemies.
     - `syn_ronin_iaido_recall`: **残心·万刃归鞘 / Zanshin Blade Recall** (`hero_ronin`, requires `w_blade >= 3 && p_haste >= 1`) — Perfect Dodge or dash landing recalls all active `PROJ_BLADE` blades swiftly back through enemies with guaranteed CRIT & `-0.45s` blade cooldown.
     - `syn_kitsune_foxfire_detonate`: **妖火·焚天爆 / Foxfire Detonation** (`hero_kitsune`, requires `w_kitsune_ring >= 3 && p_spirit >= 1`) — Foxfire hitting a burning enemy triggers a `95px` cyan-gold explosion (`0.9s` per-enemy detonate cooldown) & spreads `2.5s` burn nearby.
   - Update `evaluateActiveSynergies(weapons, passives, heroId: HeroId = 'hero_miko')` so hero-exclusive synergies only evaluate/unlock for their matching `heroId`.
   - Update `pickThreeUpgrades(weapons, passives, rand, evolutions, evolveCharms, lang, preferredEvoWeapon?: WeaponId, heroId: HeroId = 'hero_miko')`:
     - Pick `preferredEvoWeapon` when evolvable (else first evolvable weapon).
     - Add `lockoutHint?: string` to `UpgradeOption` on evolution cards naming the sibling route being locked out (`选择后本局锁定，放弃「...」` / `Locks out: ...`).
     - Include hero-exclusive synergy badges/gold highlights in `resolveLinkMetadata` for `heroId`.

2. **`src/sim/pools.ts`**:
   - Add `detonateCd = new Float32Array(MAX_ENEMIES)` cleared in `reset()` and `alloc()`.

3. **`src/sim/worldSim.ts`**:
   - **`switchPendingEvolutionWeapon(world, wid)`**: switches the 2 A/B evolution cards in `world.pendingUpgradeChoices` to `wid` while keeping the exact existing 3rd normal option intact (prevents free reroll exploits!).
   - **Pre-rolled `pendingChestReward`**: when entering `phase = 'chest'`, compute exact reward object (`stardust`, `healAmount`, optional smart `weaponUpgrade: { weaponId, newLevel }` or `stardustInsteadOfWeapon: 30` when all 3 weapons Lv.5, `grantedCharm`, `fromBoss`), display in Chest modal, and apply identically in `claimChestReward`.
   - **Damage Breakdown (`damageBySource`) + 3s Hit Window (`recentHits`) + `deathRecap`**:
     - Track cumulative damage dealt by `w_talisman`, `w_blade`, `w_kitsune_ring`, `ultimate`, `synergy` across `hitEnemy` & `hitBoss`.
     - Record every hit to hero in `recentHits` (`<= 3s` rolling window) and populate `deathRecap` on fatal `damageHero` (`killerKey`, `killerNameZh`, `killerNameEn`, `fatalDamage`, `recent3sDamage`, `recent3sHits`, `killerX`, `killerY`, `tipZh`, `tipEn` tailored for `boss_fire_zone`, `boss_slam`, `boss_orb`, `e_noh_mask`, `e_tengu`, `e_skeleton`, enemy projectiles, contact melee, or fallback).
     - In `combatRenderer.ts`, when `world.phase === 'gameover' && !world.victory && world.deathRecap`, draw a crisp crimson-gold **Killer Spotlight Reticle** pulsing at `(killerX, killerY)`!
   - **Hero-Exclusive Synergies**: implement all 3 (`syn_miko_divine_seal`, `syn_ronin_iaido_recall`, `syn_kitsune_foxfire_detonate`) with VFX rings & damage attribution under `synergy`.
   - **P0-4 Finale Encirclement (`9:00–10:00`)**:
     - Track `encirclementStage` (`0..3`, reset in `resetWorldSim`), `encirclementRings`, and `breachSpeedBoostTimer` (+25% move speed for `1.2s`).
     - At `540s` (9:00), `565s` (9:25), and `580s` (9:40 climax warning), spawn structured encirclement rings (`radius = 330px`, 18–22 yokai) leaving a clean `52°` **Breach Gap (`gapAngle`)**; mark `events.breachAlert = true`.
     - Dashing through the Breach Gap sector or triggering Perfect Dodge while an encirclement ring is active awards **`+25` Ult Charge** + **`1.2s` +25% speed burst** (`events.breachDodge = true`).
     - Render glowing cyan-gold Breach Gate arc + outward chevron arrows in `combatRenderer.ts`!

---

## Commit 3: `feat(m12-ui): ceremonial chest modal, death recap & DPS bars, evo tabs & 1-screen mobile UX`

1. **Exquisite Chest Modal (`#chest-modal`) & Pause Border**:
   - Restyle `#chest-modal .modal-panel` as `.chest-modal-panel` (ornate gilded gold & jade shrine frame, radial pulsing golden aura behind `<canvas id="chest-hero-canvas" width="132" height="106">` rendering atlas `prop_chest` + animated sparkle particles!).
   - Dynamic Boss (`赤鬼神赐宝箱`) vs Elite (`百鬼精英秘匣`) title + subtitle.
   - Render 3–4 illustrated `.chest-loot-card` cards with real atlas icons (`pickup_stardust`, `pickup_heal_pill`, weapon projectile icon, and `★ 珍稀` `pickup_evolve_charm` card ONLY when `grantedCharm === true`).
   - Give `#pause-modal` its own `.pause-modal-panel` (cool indigo/cyan trim instead of crimson `.gameover-panel`).
2. **Evo Weapon Switcher & Hero-Synergy Previews**:
   - Render `#evo-weapon-tabs` at top of `#levelup-modal` when `evolvableWeapons.length >= 2`; clicking switches branches smoothly via `onSwitchEvoWeapon`.
   - Render `opt.lockoutHint` on evolution cards; add 2s animated previews in `cardPreview.ts` for `syn_miko_divine_seal`, `syn_ronin_iaido_recall`, `syn_kitsune_foxfire_detonate`.
3. **Death Recap, DPS Breakdown & Shrine Next Goal (`#gameover-modal`)**:
   - Show Fatal Source & 3s hit summary + tailored counter-play tip when defeated.
   - Show compact DPS share bars (`#gameover-dps-list`) for `w_talisman`, `w_blade`, `w_kitsune_ring`, `ultimate`, `synergy`.
   - Show **Next Shrine Offering Goal** (`距下次供奉「XXX」还差 Y 星尘` or `星尘已够供奉「XXX」！`) + `#btn-gameover-shop` jumping cleanly to Shrine Shop.
4. **Mobile `375×667` 1-Screen CharSelect & >=44px HUD Touch Targets**:
   - On mobile (`max-width: 820px`), render top **`.mobile-hero-tabs`** (3 compact portrait tabs side-by-side) + ONLY the active hero's compact detail card + a sticky compact bottom row (`出战` + `难度` + `返回`), fitting **completely within `375×667` (`y + height <= 667`, zero scrolling required to reach any action button!)**. Keep `#btn-select-hero-miko`, `#btn-select-hero-ronin`, `#btn-select-hero-kitsune` functional cleanly on both desktop and mobile!
   - Enlarge `#hud-mute-btn` and `#hud-pause-btn` to `min-width: 44px; min-height: 44px;`.
   - Show a one-time per-run hero-specific Ult Ready callout toast when `ultCharge >= 100` is first reached!
5. Wire lazy `ensureHeroAtlas` in `src/main.ts` (`onStartRun`, `onSelectHero`, `?hero=` boot) and `onSwitchEvoWeapon`, `onOpenShopFromGameOver`.

---

## Commit 4: `test(m12): unit tests, Playwright E2E, HD visual captures & bundle/perf verification`

1. Expand `tests/sim.test.ts` for M12:
   - Multi-weapon evolution tab switching + 3rd-card stability + `lockoutHint`.
   - Pre-rolled `pendingChestReward` match & `claimChestReward`.
   - `damageHero` `recentHits` / `deathRecap` + `damageBySource`.
   - `9:00 / 9:25 / 9:40` encirclement spawns & breach `+25` Ult reward.
   - All 3 hero-exclusive synergies (`syn_miko_divine_seal`, `syn_ronin_iaido_recall`, `syn_kitsune_foxfire_detonate`) isolation & mechanics.
2. Expand `tests/smoke.spec.ts` to test & capture ALL M12 screenshots to `artifacts/`:
   - `artifacts/m12-chest-modal-boss.png` & `artifacts/m12-chest-modal-elite.png`
   - `artifacts/m12-evo-switcher.png`
   - `artifacts/m12-gameover-recap.png`
   - `artifacts/m12-mobile-375x667-charselect.png` (assert all action buttons fit within `667px` height AND `#hud-pause-btn`/`#hud-mute-btn` `>= 44×44px`!)
   - `artifacts/m12-hd-combat-v2-enemies.png` (300px HD hero + Aoko foxfire + 4 new hand-drawn v2 enemies + foot locator)
   - `artifacts/m12-finale-encirclement.png` (9:00 encirclement ring + breach gate)
3. Inspect ALL generated images yourself with vision tools, verify `npx vitest run`, `npx tsc --noEmit`, `npm run build` (`dist <= 2.5 MB`), `npx playwright test` (0 errors, 500-enemy `< 8 ms`), confirm `artifacts/` is NOT staged/committed, and report exact git commits, sizes, test counts, and stress metrics.
