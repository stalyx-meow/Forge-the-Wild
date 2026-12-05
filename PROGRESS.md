# 开发进度

## 2026-12-05 · Phase 00（IE-00-01 至 IE-00-09）

已实现并运行 Phase 00 工程与视觉原型。构建、截图和用户视觉验收均通过。

- 工程采用 pnpm workspace、严格 TS、Vite、PixiJS v8、React 和 Storybook。阶段规范和原始种子注册表位于仓库根目录。三个启动包 Skills 保存在 `docs/project-skills/`，当前工作区限制直接写入 `.agents/`。
- 单人 Worker 与 Node WebSocket 服务端共享命令校验和 20 Hz 模拟。背包变更、制造排队及生产统计由手工制造事件驱动。Node 本地预览接受访客连接、发布快照并拒绝写操作。
- 工区包含小地图、10 格快捷栏、机器检查器、库存制造、生产统计、电网及六层透视。窗口支持拖动、缩放、吸附、折叠及布局记忆。界面缩放范围 75%–200%。
- 保留启动包中的玩法与阶段顺序。工区地形、设备像素图、物品缩略图和设备、波次及电网演示读数用于本阶段。物品显示名采用中文，种子数据和 ID 保留原样。依赖版本见锁文件，许可证元数据见 [DEPENDENCY_LICENSES.txt](docs/DEPENDENCY_LICENSES.txt)。

### 运行

- `pnpm install --frozen-lockfile` 安装依赖。需要 Node.js 24 和 pnpm 11.25.0。
- `pnpm dev` 打开 `http://127.0.0.1:5173`。点击设备检查，`Tab` 打开背包，`P` 查看统计，`E` 查看能源，`N` 打开透视。
- `pnpm storybook` 启动组件预览。 `pnpm dev:server` 启动本地只读访客 WebSocket 骨架。

### 验证

| 命令 | 实际结果 |
|---|---|
| `pnpm lint` | 通过 |
| `pnpm typecheck` | 通过 |
| `pnpm test` | 5 项通过，覆盖种子引用、端口、命令解析、重复请求、资源扣减和竞争转移 |
| `pnpm build` | 客户端、Node 服务端和 Storybook 均构建成功。Storybook 有全局设置目录写入和预览包体积提示 |
| `IE_BROWSER_CHANNEL=chrome pnpm test:e2e` | 8 项通过，包含 WebSocket 访客权限、制造与统计、模拟断网恢复、库存拆分、窗口布局记忆、界面缩放和四种分辨率 |

本机 macOS arm64、Node.js 24.23.0 的轻量基线运行 12,000 个 Phase 00 tick，每两 tick 读一次快照。总耗时 46.66 ms，单次采样 p95 约 0.008 ms。此基线覆盖一个手工批次和空闲 tick。大规模机器、多人和带宽基准安排在对应系统具备后。

### 截图

| 分辨率 | 工区与 HUD | 其他界面 |
|---|---|---|
| 1280×720 | [HUD](artifacts/screenshots/1280x720-hud.png) | [背包](artifacts/screenshots/1280x720-inventory.png) · [统计](artifacts/screenshots/1280x720-statistics.png) · [能源](artifacts/screenshots/1280x720-energy.png) · [透视](artifacts/screenshots/1280x720-networks.png) |
| 1920×1080 | [HUD](artifacts/screenshots/1920x1080-hud.png) | [背包](artifacts/screenshots/1920x1080-inventory.png) · [统计](artifacts/screenshots/1920x1080-statistics.png) · [能源](artifacts/screenshots/1920x1080-energy.png) · [透视](artifacts/screenshots/1920x1080-networks.png) |
| 2560×1440 | [HUD](artifacts/screenshots/2560x1440-hud.png) | [背包](artifacts/screenshots/2560x1440-inventory.png) · [统计](artifacts/screenshots/2560x1440-statistics.png) · [能源](artifacts/screenshots/2560x1440-energy.png) · [透视](artifacts/screenshots/2560x1440-networks.png) |
| 3440×1440 | [HUD](artifacts/screenshots/3440x1440-hud.png) | [背包](artifacts/screenshots/3440x1440-inventory.png) · [统计](artifacts/screenshots/3440x1440-statistics.png) · [能源](artifacts/screenshots/3440x1440-energy.png) · [透视](artifacts/screenshots/3440x1440-networks.png) |

### 遗留与下一步

- 临时美术仍需替换为正式图集。当前使用系统字体回退，设备运行帧、修理交互和实际网络吞吐仍需随正式世界和设备系统接入。
- 当前场景固定。地图生成、角色移动与采集、存档、工业物流、多人账号和重连按路线图逐阶段实现。网络协议目前使用 JSON，服务端对访客开放只读快照。
- 用户于 2026-12-05 明确通过 Phase 00 视觉验收，项目进入 Phase 01。

## 2026-12-05 · Phase 01（IE-01-01）

- `packages/world` 实现第一版 32×32 区块生成器。按种子、生成器版本和全局坐标采样地形、水系和矿脉。资源带有限整数储量，固定出生区域保证木材、石头、铁矿、煤、铜矿与岸边可达。
- 种子采用无符号 32 位整数，地图坐标采用有符号 32 位整数。两项范围由运行时校验。生成器可从同一坐标得到同一地块。当前版本不支持读取其他生成器版本。
- 客户端新增 PixiJS「世界勘测」入口。可以检查种子、切换区块、查看边界及地块资源。从河谷试验场的品牌菜单在新标签页打开，保留当前库存和制造队列。也可直接访问 `/?world=285`。地形和矿物按现有浅色工业 HUD 配色临时绘制。原试验场继续提供 Phase 00 功能。
- `pnpm lint`、`pnpm typecheck`、`pnpm test`（19 项，包括新增世界测试 14 项）、`pnpm build` 和 `IE_BROWSER_CHANNEL=chrome pnpm test:e2e`（13 项）均通过。Storybook 仍有全局设置目录写入及包体积提示。
- macOS arm64、Node.js 24.23.0 单进程基线，种子 285 连续生成 512 个区块，约 2.14 秒，单区块 p95 约 4.64 ms。此项仅测生成，后续世界加载和大型模拟须各自压测。
- 四种尺寸已截图检查。[1280×720](artifacts/screenshots/1280x720-world-survey.png) · [1920×1080](artifacts/screenshots/1920x1080-world-survey.png) · [2560×1440](artifacts/screenshots/2560x1440-world-survey.png) · [3440×1440](artifacts/screenshots/3440x1440-world-survey.png)。
- 下一项为 IE-01-02 移动碰撞。角色移动、采集、树木再生和可变地块持久化仍待接入。Phase 01 的跨区块和存档重载门禁待本阶段其余任务完成后验证。

## 2026-12-05 · Phase 01（IE-01-02）

- 世界勘测新增「开始步行」。WASD 八向移动，Shift 疾跑。使用临时 32×48 像素角色，PixiJS 相机跟随，移动到新区块时替换可见地图。离开步行后回到勘测视图，再次开始从出生点出发。
- 共享模拟以 20 Hz 更新位置，将角色体积与河湖、树木、世界边界及已占用建筑格做碰撞检测。沿岸可滑行，矿脉地块可通行。单人勘测 Worker 接收方向输入，失焦和编辑种子会释放按键。访客移动指令由 WebSocket 服务端拒绝。
- `pnpm lint`、`pnpm typecheck`、`pnpm test`（24 项）、`pnpm build`、`IE_BROWSER_CHANNEL=chrome pnpm test:e2e`（18 项）通过。浏览器回归覆盖西行跨区块及相机更新、失焦停止、东行到湖边受阻。Storybook 仍有全局设置目录写入和包体积提示。
- 本机 macOS arm64、Node.js 24.23.0 单角色、种子 285 连续模拟 12,000 tick，耗时约 259 ms，单 tick p95 约 0.068 ms。测量包括地形碰撞采样，浏览器绘制和网络另行测量。
- 已复查四种尺寸。[1280×720](artifacts/screenshots/1280x720-expedition.png) · [1920×1080](artifacts/screenshots/1920x1080-expedition.png) · [2560×1440](artifacts/screenshots/2560x1440-expedition.png) · [3440×1440](artifacts/screenshots/3440x1440-expedition.png)。
- 下一项为 IE-01-03 采集。当前步行状态仅保存在本地会话，存档重载一致性将在 IE-01-04 验证。

## 2026-12-05 · Phase 01（IE-01-03、IE-01-04）

- 步行模式可选择地块并采集。共享模拟校验权限、距离与背包空间，单次最多采 4 单位，库存与地块余量同批提交。矿脉耗尽后保留记录。树木按模拟时间再生，地块受占时的延期待写入同一存档。
- 单人 Worker 按种子在 IndexedDB 中保存角色、背包、制造队列、事件与稀疏地块修改。采集后自动保存，移动中周期保存，支持手动保存和结束步行时保存。刷新后用同一种子开始步行恢复。版本冲突会提示重新载入，旧标签页的写入被拒绝。
- 阶段验收用例在负坐标区块采集，刷新后核对位置 `(-7, 3)`、石头库存 `36` 与剩余矿量，再验证不同种子的存档隔离。另验证跨标签页版本保护、延后再生恢复、损坏存档拒绝和队列只完成一次。
- `pnpm lint`、`pnpm typecheck`、`pnpm test`（30 项）、`pnpm build`、`IE_BROWSER_CHANNEL=chrome pnpm test:e2e`（20 项）通过。Storybook 仍有全局设置目录写入和包体积提示。
- macOS arm64、Node.js 24.23.0 上对种子 285 执行 300 次单角色采集、JSON 保存和共享核心恢复，单次 p95 约 0.093 ms。测试没有计入浏览器磁盘事务或渲染。
- 复查了 1280×720、1920×1080、2560×1440、3440×1440 的步行与存档界面。[采集保存截图](artifacts/screenshots/1920x1080-collection-save.png)。
- Phase 01 四项完成，跨区块与刷新重载门禁通过，停在本阶段验收节点。Phase 02 原始工业尚待开始，工具采集门槛与木炭、熔炉、生存闭环随该阶段实现。当前存档保存在本机浏览器，联网的服务器存档与同步随多人系统推进。

## 2026-12-05 · Phase 02–09

按 Phase 02–09 连续开发。可从世界勘测进入单人游戏或连接本机权威服务端。工区地图、生产、物流、铁路和交易使用同一套共享模拟。

| 阶段 | 交付和门禁证据 |
|---|---|
| 02 原始工业 | 开局采集、石器、背包制造、地块建造、炭化炉、冶炼及饥饿、进食、死亡掉落和拾取。Chrome 实跑木料入炉、木炭取回库存。 |
| 03 工业自动化 | 矿场、林场、仓库、焦炉、高炉和定向管道。自动钢材用例核对焦炭、矿石消耗和仓库到货，堵塞测试核对管道余量。 |
| 04 完整网络 | 智能物流、按需求比例供电、电池、液体、气体和三级热网。测试覆盖切断电网、储能接续和耗尽、缓冲及介质隔离。 |
| 05 多人基础 | 令牌认证、内容哈希、命令去重、队伍邀请、领地权限、隐私快照、队伍内死亡掉落找回与重连。在同一房间测试库存隔离、跨队伍管线隔离、队伍加入和服务端重启。 |
| 06 农业防御 | 机械播种、灌溉、自动收获及粮食加工，另有敌人波次、炮塔、伤害、维修和建筑状态。测试验证种子和水约束、食物产出、波次和受损后维修。 |
| 07 现代工业 | 矿物精炼、规模冶金、化工与电子、风电与光伏、实体轨道、信号、货站和列车。测试覆盖跨区块运货、阻塞和预留。 |
| 08 高级经济 | 蓝图导入导出、机器人从队伍仓库取料建造、拆除及维修，验证整块占地权限。核能通过高温热、锅炉、蒸汽和汽轮机发电。买卖单托管在实际到站后结算，覆盖部分交付、宣战准备和离线保护。 |
| 09 品质打磨 | 自有 209 帧像素图集、环境与操作音效、地图裁剪和静态缓存、负载测试，注册表驱动的工业百科，以及 IndexedDB 旧档升级备份和 SQLite 恢复。 |

### 运行与截图

运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。打开 `http://127.0.0.1:5173/?world=285`，点击「开始步行」。WASD 移动，F 采集，P 查看产耗，「工区管理」切换铁路、物流、机器人、农业防御及贸易界面。联网按 [README.md](README.md) 配置账号令牌和 SQLite 路径。

- [自动钢材产线与工业统计](artifacts/screenshots/1920x1080-industrial-steel.png) · [工业百科的油井配方](artifacts/screenshots/1920x1080-industrial-reference.png)
- [炭化炉与背包取货](artifacts/screenshots/1920x1080-primitive-kiln.png)
- [工区管理](artifacts/screenshots/1920x1080-integrated-management.png)
- [1280×720 步行](artifacts/screenshots/1280x720-expedition.png) · [2560×1440 勘测](artifacts/screenshots/2560x1440-world-survey.png) · [3440×1440 步行](artifacts/screenshots/3440x1440-expedition.png)

### 工程验证

`pnpm lint`、`pnpm typecheck`、`pnpm test`（73 项）和 `pnpm build` 通过。构建包含客户端、服务端和 Storybook。Vite 报告了较大的客户端包，Storybook 报告全局设置目录写入限制和预览包体积。

`IE_BROWSER_CHANNEL=chrome pnpm test:e2e` 最终通过 27 项。浏览器实跑自动钢材统计、仓库取货、车站到站库存读取及工业百科查询。多人回归覆盖登录、队伍邀请、领地权限、断线续接和 SQLite 重启。四种分辨率的截图已复查。

### 性能

| 场景 | 本机测量 |
|---|---|
| 1,000／10,000 个连线设施 | 模拟每 tick P95 约 0.34／1.45 ms |
| 1／8／32 个回环 WebSocket 客户端 | 快照间隔 P95 约 106／105／106 ms，服务端 RSS 约 103／108／111 MiB |
| 同组回环带宽 | 所有客户端接收合计约 14／163／1,378 KiB/s |
| Chrome 1920×1080 起始工区 | 60 个帧间隔样本，P95 约 16.8 ms |

设施压测使用程序化连线负载。网络测试使用本机回环和 JSON 全量快照。上述浏览器样本来自起始工区。

### 发布验收待办

- 完成长局生产、战斗与交易经济的平衡验证。配方可达性测试已覆盖全部注册配方产物。首台油井用 2 个齿轮替换 1 块电路板，消除了开采原油之前就需要原油制品的循环。
- 完成角色、敌人和设备动作的正式美术终审。目前已有地形、设备和物品图集，部分动态帧使用程序像素绘制。
- 按架构目标完成空间增量同步、独立区块文件和生产部署验证。当前可使用本机全量 JSON 快照与 SQLite 世界检查点。
- 补齐正式交互规格中的键位重绑、连续铺设、危险区氧气玩法与多人队伍基地重生。当前支持安全出生点和地表生存。

## 2026-12-05 · 工区界面反馈

- 地图铺满桌面游戏区域。右侧面板由顶栏的世界、角色、地块和建造切换，再点当前分类收起。窄屏把分类按钮换行，面板排在地图下方。
- 鼠标点击和方向键共用金色地块选中框。Home 选中角色脚下，F 采集，B 打开建造。地图缩放和点击共用相机坐标，保留跨区块定位。
- 首页直接打开正式世界勘测。「进入世界」和「返回勘测」取代原步行模式文案。河谷试验场入口及专用客户端演示代码移除，保留阶段验收截图。本地存档继续按原种子读取。
- lint、类型检查、构建、73 项单元与集成测试及 23 项 Chrome 端到端测试通过。[宽幅地图与选中框](artifacts/screenshots/1920x1080-map-selection.png) · [窄屏顶栏](artifacts/screenshots/390x844-expedition-toolbar.png)。

### 悬浮选格与设备检查

- 鼠标进入或移过地块时更新选中框。触屏轻点和方向键继续可用，悬浮时保留手动打开的顶栏分类。
- 默认的地块面板随悬浮显示坐标、地形、资源及管线。覆盖设备时补充名称、状态和库存。打开建造时锁定操作坐标，避免移向操作按钮的过程中改动目标。
- Chrome 已核对无需点击即可选到仓库，并显示实际库存中的 4 件钢材。[设备悬浮截图](artifacts/screenshots/1920x1080-machine-hover.png)。

### 手工工作台与物品悬浮信息

- 手工配方改为网格，默认展示注册表中的全部 54 项。按当前批量计算可制造状态，缺料配方置灰，详情显示差额。保留收藏、搜索、拆分、拖拽及制造队列。
- 背包、配方、原料、产物和队列的物品共用悬浮提示。R 查看悬浮或聚焦物品的制作配方，未登记制作配方的原料可查看用途。工作台标注 Tab、R、/、Enter 和 Esc。
- [工作台与物品提示](artifacts/screenshots/1920x1080-workbench-tooltip.png) · [配方查阅](artifacts/screenshots/1920x1080-workbench-recipe.png)。
- lint、类型检查、构建、73 项单元与集成测试和 24 项 Chrome 端到端测试通过。[窄屏工作台截图](artifacts/screenshots/390x844-workbench.png)。

### 配方链追查

- 工作台查阅和工业百科复用同一配方窗口。点击原料、其他产物或生产设备，或在配方项上悬浮按 R，可以继续查阅。路径按钮、「上一步」和 Esc 支持返回。
- 已实测从矿场追到铁锭与木炭，分别显示简易熔炉与炭化炉。从同一矿场配方追到齿轮时，同时显示工作台和装配机两条生产路径。[多级配方截图](artifacts/screenshots/1920x1080-workbench-recipe.png)。
- lint、类型检查、构建、73 项单元与集成测试和 24 项 Chrome 端到端测试通过。

### 地面掉落与工区快捷键

- 手动采集、拆除设备、管线和轨道的所得在对应地块掉落。背包可主动丢弃一件或整组，物品落在玩家脚下。靠近地面物资后可主动拾取，背包容量不足时保留余量。
- 地图画出物资，右侧显示数量。采集 F、拾取 G、丢弃 Q、整组丢弃 Shift+Q，以及建造、归位、统计、铁路、蓝图、电力和关闭窗口均已在相应按钮标注。
- lint、类型检查、构建、74 项单元与集成测试和 25 项 Chrome 端到端测试通过。浏览器验证采集后背包数不变，掉落重载后可拾取，以及逐件和整组丢弃。[地面掉落截图](artifacts/screenshots/1920x1080-ground-drop.png) · [资源采集截图](artifacts/screenshots/1920x1080-collection-save.png)。

### 自动拾取

- 单机与多人共用的模拟在角色靠近地面物资时自动拾取，超出背包容量的部分留在原地。主动丢弃设两秒拾取延迟，并随存档保存。
- 已通过 lint、类型检查、构建、74 项单元与集成测试及 25 项 Chrome 端到端测试。浏览器验证了走远时物资保留，走回时自动进入背包。[地面物资截图](artifacts/screenshots/1920x1080-ground-drop.png)。

### 放置的工作台

- 靠近已启用的工作台，指向它按 F 或点击「使用工作台」，即可打开背包与制造。Chrome 已验证制作、放置和交互流程，以及普通地块的 F 采集。[工作台交互截图](artifacts/screenshots/1920x1080-placed-workbench.png)。

### 背包建造与设备操作（2026-12-06）

- B 建造列表只显示当前背包里可放置的设备、管线和轨道及其数量。也可点选背包物品后点击「用于建造」。在地图点击或用方向键调整建造坐标。[建造截图](artifacts/screenshots/1920x1080-backpack-build.png)。
- 指向设备按 F 或点击地块面板的打开按钮即可进入设备窗口。工作台的 F 打开手工配方，「配置工作台物流」可操作管网配方。设备窗口显示配方、原料和产物缓存、背包库存、进度及旋转后的端口方向。
- 启用设备后，手动装入和管道送达的原料使用同一输入缓存，原料及能源齐备即开始生产。停用时可手动备料，启动后继续处理。实测炭化炉停机装料再启动产出木炭，简易熔炉从管道接收两份铁矿石并用背包装入的木炭产出一份铁锭。还验证了仓库和铁路站的取货操作。
- 设备窗口截图已检查 [1920×1080](artifacts/screenshots/1920x1080-machine-console.png)、[1440×900](artifacts/screenshots/1440x900-machine-console.png)、[1280×720](artifacts/screenshots/1280x720-machine-console.png)、[390×844](artifacts/screenshots/390x844-machine-console.png)。
- lint、类型检查和构建通过。75 项单元与集成测试及 27 项串行 Chrome 端到端测试通过。已确认本地 5173 端口可访问新版设备窗口。Phase 09 仍待长局平衡、素材终审和生产环境验收。

### Esc 关闭与物品简介（2026-12-06）

- Chrome 已复现焦点落回页面时 Esc 无法关闭窗口。现在工区会处理窗口未接收的 Esc，并在关闭后将焦点还给地图。聚焦配方详情时仍可逐级返回。
- 注册表 106 件物品均有简短中文简介。背包悬浮、键盘聚焦物品和 R 配方详情均可查看。已检查 [1280×720](artifacts/screenshots/1280x720-item-description.png)、[1920×1080](artifacts/screenshots/1920x1080-item-description.png)、[2560×1440](artifacts/screenshots/2560x1440-item-description.png)、[390×844](artifacts/screenshots/390x844-item-description.png)。
- lint、类型检查、构建、75 项单元与集成测试及 28 项串行 Chrome 端到端测试通过。

### 设备批量装料与熔炉配方

- 设备原料行可填写整数数量后一次装入，也可按「装满」填至缓存或背包上限。Chrome 验证了暂停的简易熔炉一次装入 12 块铁矿石，再从 12 补到 64，余下 6 块留在背包。
- 设备配方改为显示产物和单批用料的按钮网格，配方多时可搜索产物。运行中保留当前配方并提示切换时机。已检查 [1920×1080](artifacts/screenshots/1920x1080-machine-console.png)、[1440×900](artifacts/screenshots/1440x900-machine-console.png)、[1280×720](artifacts/screenshots/1280x720-machine-console.png)、[390×844](artifacts/screenshots/390x844-machine-console.png)。
- 放置设备时显示占地尺寸。共享模拟分别反馈角色或地形阻挡、占地被占用、生产中、输入缓存已满、背包空间不足以及已接轨的车站无法拆除。
- lint、类型检查、构建、76 项单元与集成测试及 29 项 Chrome 端到端测试通过。追加的聚焦测试也验证了角色挡住放置时的提示和熔炉实际切换配方。[批量装料截图](artifacts/screenshots/1920x1080-furnace-batch-loading.png)

### Phase 09 新档与长局本地验收

- 种子 285 从默认新档经移动、采集、拾取、手工制造、炭化与冶炼，实际建成矿场、焦炉、高炉、直燃机和仓库。矿场的矿石和焦炉的焦炭经管道自动入炉，仓库收到两件钢材。过程使用共享模拟命令加速演练，约 19 分钟游戏时间。另在浏览器验证了关键制造、铺管和收货操作。回归见 `tests/startup.test.ts`。
- 建造时可看到旋转后的整块占地、管道朝向及附近同类端口，R 转向，Enter 铺设或放置。浏览器从管道预览格按键铺设后，熔炉实际收到铁矿。查看管线地块可看到朝向和缓存，设备窗口显示端口坐标与连接状态，以及缺料清单、未接电缆或输出缓存已满的处理提示。[接线截图](artifacts/screenshots/1920x1080-phase09-pipe-ports.png)
- 长局测试在准备好的工业工区加速运行约 80 分钟游戏时间。跨区块铁路分批运送 32 件铁锭，采购实际支付 384，运输中重载后最终存档一致；同局验证四次波次及弹药消耗。真人生产节奏、市场价格和战斗强度仍待试玩。回归见 `tests/phase09-long.test.ts`。
- 侦察兽重绘了分节背甲、节肢、前螯和眼部对比，在实际工区画面确认可辨。保留单帧程序素材状态，正式角色、敌人图集和设备运行帧仍待验收。[侦察兽截图](artifacts/screenshots/1920x1080-phase09-defense-scout.png)
- `pnpm benchmark` 的 1,000／10,000 连线设施模拟 P95 为 0.379／1.623 ms；`pnpm benchmark:server` 的 1／8／32 本机回环连接快照间隔 P95 为 103／104／103 ms，总接收量为 14／163／1,379 KiB/s。生产目标、TLS 及真实网络下的带宽和长时间并发仍待验收。
- 生产构建的首页、JS、CSS 在本机返回 HTTP 200，编译后的 WebSocket 服务可发出欢迎消息和快照。生产环境的空间订阅增量、独立区块持久化和部署验收仍需继续。
- lint、类型检查、构建、78 项单元与集成测试及 30 项 Chrome 端到端测试通过。

### 炭化炉启动诊断

- 以批次处理中、木材缓存 64 且耐久归零的炭化炉复现了原先的通用冲突提示。新版显示「已损毁」与耐久、拆除回收提示，暂停的完好设备则显示「继续生产」。拆除以及同址放置新设备会清除旧耐久记录。[损毁状态截图](artifacts/screenshots/1920x1080-destroyed-kiln.png)

### 移除机器耐久

- 按用户确认，耐久、受损与维修仅适用于围墙。敌人仍会生成、接近工区并与炮塔交战；机器不计入伤害和维修流程。
- 读取旧存档时清除机器的耐久记录。耐久归零停机的机器会从保存的批次进度恢复，缓存保留；主动暂停且未损毁的机器保持暂停。
- 构建、80 项单元与集成测试、5 项 Chrome 工业流程回归通过。[旧档炭化炉恢复生产](artifacts/screenshots/1920x1080-kiln-no-durability.png)

### Forge the Wild 仓库首页

- README 增加项目介绍、游戏截图、本地单人和多人运行、操作键位及测试命令。保留目标仓库的 MIT 许可证。启动包压缩档、本地依赖、环境配置和构建产物通过忽略规则留在本地。
- 推送准备中已运行 lint、类型检查、构建和 80 项单元与集成测试，并检查 README 相对链接和待提交文件。
- 项目对外统一名为 Forge the Wild，游戏窗口、页面标题和 Storybook 同步更新。浏览器存档键继续使用兼容的旧标识。
