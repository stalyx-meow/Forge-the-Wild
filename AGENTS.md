# Forge the Wild开发约束
- 先读 README、GDD、DECISIONS、ROADMAP、TASKS、PROGRESS，再按任务读专项规格。用户明确决策优先于默认值；发现冲突记录并询问，不擅改玩法。
- TypeScript strict、pnpm workspace、PixiJS v8、React、Node.js、Vite；模拟核心不得依赖 DOM、React、Pixi 或网络。单机 Worker 与服务器共享核心。
- 服务器权威命令；禁止信任客户端库存、位置、伤害、权限。整数资源守恒，固定 tick，种子随机，稳定遍历。
- 浅色现代工业 UI，直角、米白、石墨、工业橙；精细像素世界。禁止 SaaS 卡片、渐变、emoji、最终几何占位。复用 ui-kit。
- 每个任务先检查现有代码，明确验收，实施、测试、实际运行；UI 必须截图检查。不得伪造通过结果；记录未完成和占位素材。
- 每次更新 TASKS 与 PROGRESS；阶段门禁必须通过才推进。Phase 0 后等待用户视觉验收。普通实现细节自主决定，重大玩法、架构、范围变更先问。
- 不擅自 push、部署、删除用户文件或安装不可信工具。依赖锁定，记录许可证。禁止引入污染、航天、传统科技树。
- 项目 Skills 位于 docs/project-skills；若客户端未自动识别，直接读取对应 SKILL.md。
