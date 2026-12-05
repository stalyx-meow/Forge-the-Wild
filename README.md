# Forge the Wild · 工业纪元

Forge the Wild 是一款俯视角的像素工业自动化游戏。从采集木材和矿石起步，造出第一座炉子，再把矿场、工厂、电网和铁路连成一片。

*A top-down pixel-art factory game. Start with hand tools and a charcoal kiln, then build an industrial network of powered machines, pipes, and freight rail.*

![Forge the Wild 的工区地图、管道铺设预览和设备端口](artifacts/screenshots/1920x1080-phase09-pipe-ports.png)

## 本地运行

需要 Node.js 24 和 pnpm 11.25.0。

```sh
git clone https://github.com/stalyx-meow/Forge-the-Wild.git
cd Forge-the-Wild
pnpm install --frozen-lockfile
pnpm dev
```

打开 [本地游戏](http://127.0.0.1:5173/)，点击「进入世界」。单机无需启动服务端。进度保存在当前浏览器的 IndexedDB，重新进入同一种子即可继续。

## 怎么玩

先采集木材和石头，在背包里制作石镐、炭化炉和简易熔炉。放置炭化炉后，指向它按 **F**，装入木材制成木炭。用木炭和矿石冶炼金属，再用管道、电缆和仓库搭建自动生产线。设备支持按数量装入或一键装满。

| 按键 | 操作 |
| --- | --- |
| `WASD` / `Shift` | 移动 / 疾跑 |
| 鼠标悬停或方向键 / `Home` | 选中地块 / 选中脚下 |
| `F` | 采集地块或打开设备 |
| `Tab` | 背包与手工制造 |
| `B` / `R` / `Enter` | 进入建造 / 转向 / 放置 |
| `R`（悬停或聚焦物品时） | 查看并追查手工和设备配方 |
| `Q` / `Shift+Q`（背包内） | 丢弃一件 / 丢弃整组 |
| `P` / `N` 或 `E` / `T` / `L` | 生产统计 / 物流与电力 / 铁路 / 蓝图 |
| `Esc` | 返回上一级配方或关闭窗口 |

采集和拆除产生的物资会落地，靠近即可拾取。机器没有耐久。围墙仍会受到攻击，也可以维修。

## 本机多人

在另一个终端启动本机 WebSocket 服务。为每位玩家配置独立的 `playerId` 和访问令牌。下面的示例会生成一个用于本地联调的随机令牌：

```sh
FTW_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
printf '本次本机联调令牌：%s\n' "$FTW_TOKEN"
IE_ACCOUNTS="[{\"playerId\":\"player1\",\"teamId\":\"works\",\"role\":\"owner\",\"token\":\"$FTW_TOKEN\"}]" pnpm dev:server
```

在游戏的世界设置中打开「多人连接」，填写 `ws://127.0.0.1:8080` 和生成的令牌。可为服务端配置 `IE_SAVE_FILE` 启用 SQLite 检查点，路径的父目录须已存在。多人配置与权限详见 [多人规格](docs/MULTIPLAYER.md)。

## 开发与测试

客户端使用 React、PixiJS 和 Vite。单机 Web Worker 与 Node.js 权威服务端共享 TypeScript 模拟核心。

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

已安装 Google Chrome 时，也可运行 `IE_BROWSER_CHANNEL=chrome pnpm test:e2e`。用 `pnpm storybook` 查看组件，`pnpm benchmark` 和 `pnpm benchmark:server` 运行性能基准。

当前处于 v0.6 品质打磨阶段。新档到自动钢材入库、跨区块铁路交付、市场结算和存档恢复已有本地回归覆盖。长局平衡、正式动画素材与生产环境仍待验收。

- [开发路线图](ROADMAP.md) · [任务列表](TASKS.md) · [验证记录](PROGRESS.md)
- [游戏设计](docs/GDD.md) · [工程架构](docs/ARCHITECTURE.md) · [生产图集](assets/production/README.md)
- [MIT 许可证](LICENSE) · [依赖许可证](docs/DEPENDENCY_LICENSES.txt)
