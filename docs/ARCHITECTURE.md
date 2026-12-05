# 技术架构
pnpm monorepo：apps/client (Vite/PixiJS/React)、apps/server (Node.js/ws)、apps/storybook；packages/simulation, world, logistics, energy, railway, agriculture, combat, economy, protocol, content, persistence, ui-kit, shared。依赖方向：shared→无依赖；领域模块依赖 shared/content；simulation 编排领域；client/server 依赖协议和核心；ui-kit 不依赖模拟。使用 strict TS、ESM、锁文件。
客户端：PixiJS 负责世界、相机、图层、动画；React 负责 HUD/窗口；Zustand 仅保存 UI 和订阅快照。单人 Worker 通过与 WebSocket 相同命令接口运行权威核心。输入预测只用于角色表现，服务器纠正；机器与库存不做权威预测。
服务器：固定 tick，命令队列、权限验证、兴趣区域增量同步、统计采样。SQLite 保存账号/队伍/订单/事务索引，区块二进制保存世界。快照使用临时文件+原子替换，manifest 记录一致版本，日志重放，迁移前备份。浏览器 IndexedDB 单机存档。协议 MessagePack，开发可用 JSON 调试。网络版本和内容哈希握手。
性能：纹理图集、区块裁剪、对象池、静态缓存、拓扑增量重建、UI 虚拟列表；默认 60FPS 目标而非保证。基准 1k/10k 机器、1/8/32 客户端，记录 tick p95、内存、带宽、FPS。桌面封装 Electron/Tauri 延后决定，先浏览器。
工具：Vitest、Playwright、Storybook、ESLint、格式化、配方校验、素材校验、平衡模拟器。CI 执行 lint/typecheck/test/build/e2e。

## Phase 02–09 本机集成

浏览器工区有本地 Worker 与认证 WebSocket 两种运行方式。共享模拟管理角色、工业设施、资源变化、物流、电网、铁路、防御、机器人和贸易。浏览器按种子使用 IndexedDB 保存，格式 1 升级到格式 2 时在同一事务中保留旧档。旧档依然使用它记录的地形生成器版本。服务端可用 SQLite 原子检查点保存玩家、共享稀疏世界、队伍领地与命令收据。

本机 WebSocket 使用 JSON 有序快照。队伍内的设施缓存由权限过滤，断线以后服务器保留会话并重新发送快照。正式运营时的 TLS 部署、空间订阅增量和分离区块文件仍依照原架构目标。
