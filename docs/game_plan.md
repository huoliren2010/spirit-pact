# 新游戏立项方案：《灵契·百鬼夜行》(Spirit Pact: Night Parade)

> 参考对象：《星渊幸存者》(ZYA204/astral-abyss) 的玩法类型（幸存者类 / Bullet Heaven）。只借鉴玩法类型，不复用对方的美术、代码和数值。
> 开工时间：2026-12-16 10:00，执行环境：`intel-mac` 上的 `game-developer` Hermes Agent（必要时让 `sculta-modeler` 协助）。

## 1. 定位与差异化

| 项 | 内容 |
|---|---|
| 题材 | 东方志怪 × 霓虹夜市：阴阳师少女在百鬼夜行的夜市街巷里求生 |
| 类型 | 俯视角 2D 幸存者 Roguelite，单局 10 分钟，3 个 Boss 阶段，之后进入无尽模式 |
| 差异化 1 | **冲刺弹反**：冲刺带 0.25s 无敌帧，在敌弹贴身瞬间冲刺触发「完美闪避」，全屏子弹时间 0.6s，并充能大招 |
| 差异化 2 | **符咒共鸣**：武器带属性（火 / 雷 / 水 / 风），两件同属性满级后合成进化，异属性相邻会产生共鸣联动效果 |
| 差异化 3 | **式神同伴**：局内可召唤 1 只式神，它会跟随玩家并有独立的 AI 行为 |
| 局外 | 「神社供奉」永久强化 + 解锁 3 名角色 |

## 2. 技术架构（一套代码，网页和手机都能玩）

```mermaid
flowchart LR
  A["TypeScript 游戏核心<br/>sim 纯逻辑"] --> B["渲染层<br/>Canvas2D / PixiJS 8"]
  A --> C["DOM HUD + i18n"]
  B --> D["Vite 静态构建 dist/"]
  C --> D
  D --> E["GitHub Pages 网页版"]
  D --> F["Capacitor 7<br/>Android APK / iOS"]
```

| 层 | 选型 | 理由 |
|---|---|---|
| 语言 / 构建 | **TypeScript + Vite** | 用 ES Modules 拆分模块，tree-shaking 后包体很小 |
| 逻辑 | `sim/` 纯逻辑：固定步长 60Hz，种子随机数，ECS-lite 结构化数组 + 对象池 + 空间哈希 | 可以用 Vitest 无头测试；1000 个敌人也不会卡 |
| 渲染 | **PixiJS 8**（WebGL2，按需 import 约 250KB gz）；所有精灵打进 1 张 Atlas 批量合批 | 同屏 1000+ 实体保持 60FPS，加 Bloom 的成本也低 |
| UI | DOM/CSS 叠加层（选人、升级三选一、结算、商店） | 开发快，也方便适配刘海屏 safe-area |
| 音频 | Web Audio 程序化音效 + 1 首 OGG/AAC 循环 BGM（≤600KB） | 音频文件接近零 |
| 存档 | localStorage（网页）/ Capacitor Preferences（手机） | |
| 手机端 | **Capacitor 7** 封装 Android/iOS 原生壳：屏幕常亮、横屏锁定、震动反馈 | 和网页 100% 同一套代码，APK 约 8MB |

> 关于 Flutter：Flutter + Flame 需要把整个游戏重写一遍，最小 APK 约 15MB；如果用 Flutter WebView 套网页，性能又不如 Capacitor。所以**推荐 Capacitor**。如果之后一定要接入已有的 Flutter 主包，可以把 `dist/` 作为 `webview_flutter` 的本地资源嵌进去。

**包体预算**：网页首屏 ≤ 2.5MB（JS ≤ 400KB gz，Atlas ≤ 1.2MB WebP，BGM ≤ 600KB）；Android APK ≤ 12MB。

## 3. 让人物动作流畅自然

不画逐帧动画，改用**分件纸偶骨骼 + 程序化动画**，素材量小、动作顺：

1. 每个角色拆成 8–10 个部件（头、刘海、躯干、左右臂、左右腿、衣摆、武器），切图放进 Atlas。
2. 运行时驱动：
   - **走跑循环**：腿用相位正弦摆动 + 2 骨骼 IK 让脚贴地；按速度在 idle/walk/run 之间平滑混合。
   - **次级运动**：头发、衣摆、发带用弹簧（Verlet）跟随，转身和急停时自然甩动。
   - **挤压拉伸**：起步、落地、受击时躯干做 squash & stretch；面向切换用 0.08s 的 scaleX 翻转插值，不会生硬跳变。
   - **攻击预备 → 命中定帧 → 回收**（和 pixelfx 一样的节奏）：命中时 hit-stop 40–60ms，同时轻微震屏、闪白。
3. 渲染层做 60Hz 逻辑 + 插值渲染，120Hz 手机上同样顺滑。
4. 敌人大多用 2–4 帧的简单循环 + 程序化弹跳，只有 Boss 用骨骼。

## 4. 资源设计清单

### 4.1 角色（分件纸偶）
| ID | 名字 | 定位 | 主武器 | 主色 |
|---|---|---|---|---|
| `hero_miko` | 绯音 | 均衡 | 追踪符咒（火） | 绯红 + 白 |
| `hero_ronin` | 夜刃 | 近战 | 回旋刀光（风） | 墨蓝 + 银 |
| `hero_kitsune` | 青狐 | 法术 | 狐火环（雷） | 青紫 + 金 |

每个角色需要：立绘 1 张（选人界面，WebP ≤120KB）+ 分件精灵（96px 网格）+ 头像。

### 4.2 敌人（8 种普通敌人 + 3 个 Boss）
| ID | 名字 | 行为 |
|---|---|---|
| `e_lantern` | 提灯小鬼 | 直线追踪 |
| `e_umbrella` | 唐伞妖 | 弹跳突进 |
| `e_kappa` | 河童 | 吐水弹 |
| `e_skull` | 骷髅武士 | 慢速高血 |
| `e_wisp` | 鬼火 | 成群环绕 |
| `e_mask` | 能面 | 隐身闪现 |
| `e_crow` | 天狗鸦 | 俯冲 |
| `e_noppera` | 无脸女 | 死亡后分裂 |
| `b_oni` | 赤鬼（5:00） | 砸地冲击波 + 召唤 |
| `b_jorogumo` | 络新妇（8:00） | 蛛网弹幕 + 定身 |
| `b_gashadokuro` | 饿者髑髅（10:00） | 全屏抓击 + 弹幕阶段 |

### 4.3 武器 / 被动（各 8 种，共 4 条进化）
武器：追踪符咒、回旋刀光、狐火环、雷樱落雷、水镜屏障、风镰龙卷、式神纸鹤、破魔箭。
被动：灵力（伤害）、迅足（移速）、御守（护甲）、勾玉（拾取范围）、铃（冷却）、酒葫芦（回血）、扇（弹体数）、镜（暴击）。

### 4.4 特效（全部来自 pixelfx，统一换成「夜市霓虹」调色板）
`fire/*` → 符咒爆燃；`electric/*` → 落雷；`ice/frost-nova` 换水色调色板 → 水镜；`impacts/*` → 受击；`pickups/*` → 经验魂珠；`spawn-death/*` → 敌人出现与消散；`transitions/*` → 升级、Boss 登场。
用 `node tools/render.mjs --opts` 批量导出 Sprite Sheet，最后合进总 Atlas。

### 4.5 场景
4 张 256px 无缝夜市石板地砖（程序化烘焙）+ 装饰件（灯笼、鸟居、摊位、樱树）随机散布 + 环境暗角，再加一层灯笼的加色光照（light buffer）。

### 4.6 UI（用 `game-ui-workflow` 生成视觉契约）
主色 `#0B0F1F` 夜蓝、`#FF3D6E` 绯红、`#3DF5FF` 霓青、`#FFD36B` 金；字体用系统字体 + 1 套像素数字字体（≤30KB 子集）。
需要的界面：语言/标题、选人、供奉商店、HUD（血条、经验条、计时、击杀、武器栏、Boss 血条）、升级三选一卡片、宝箱、暂停、结算。

### 4.7 音频
程序化音效：射击、命中、拾取（五声音阶连击）、冲刺、完美闪避、升级、Boss 警报。BGM：1 首和风 synthwave 循环，Boss 阶段只叠加鼓组层。

## 5. 目录结构
```
spirit-pact/
  src/sim/      (实体、空间哈希、战斗、波次、数值)
  src/render/   (pixi、纸偶骨骼、特效、相机)
  src/ui/       (dom hud、菜单、i18n)
  src/audio/
  src/data/     (weapons.ts enemies.ts waves.ts heroes.ts)
  assets/src/   (原始素材)  assets/atlas/ (构建产物)
  tools/        (pixelfx 导出与 Atlas 打包脚本)
  android/ ios/ (Capacitor)
  tests/        (vitest 逻辑测试 + playwright 冒烟试玩)
```

## 6. 执行计划（压缩版，10:00 开始，目标约 3.5 小时出可玩网页版）
| 时段 | 里程碑 | 验收 |
|---|---|---|
| 10:00–10:20 | 搭工程（Vite+TS+Pixi）、固定步长循环、键盘 + 浮动摇杆 | 无头浏览器截图里方块能移动 |
| 10:20–11:10 | 纸偶骨骼程序化动画（走跑、冲刺、弹簧次级运动） + 敌人波次、空间哈希、3 把武器、升级三选一 | Playwright 自动试玩：打怪 → 升级 → 死亡/重开 |
| 11:10–11:50 | pixelfx 特效导出 + Atlas、程序化音效、HUD、对象池 | 同屏 500 敌人性能采样 |
| 11:50–12:30 | Boss 1、完美闪避、存档与局外商店、i18n | 自动试玩跑满 5 分钟到 Boss |
| 12:30–13:30 | 拉回本地 Mac 构建、测量包体、录屏看动作，修问题后部署 Pages | 交付网址 + 包体数据 + 截图/录屏 |
| 之后 | 补齐剩余武器、敌人、Boss、角色，调平衡（可并行开子 Agent） | |

> 时间主要花在跑命令、截图看效果、修 bug 这几轮反复上，写代码本身用不了多久；如果中途动作效果或性能不达标，会多来回几轮。

## 7. 已确认（2026-12-16 00:58）
1. 题材：东方志怪 × 霓虹夜市（默认）。
2. 手机端：Capacitor（默认）。
3. **开发**在 `intel-mac` 的 `game-developer` 中进行（工程目录 `~/workspace/spirit-pact`）；**打包**时把工程同步回本地 Mac（`rsync`，排除 `node_modules`），在本地执行 `npm ci && npm run build`。
4. **（01:03 更新）优先网页版，暂不做手机端打包**：先不引入 Capacitor，也不建 `android/`、`ios/` 目录；但要保证手机浏览器上的触屏摇杆、横竖屏和 safe-area 都能玩，代码保持能后续接入 Capacitor 的结构。
