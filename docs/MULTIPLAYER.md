# 多人、协议与经济
默认目标 8–32 人（待压测）。服务器权威，玩家账号与会话 token，生产环境 TLS；限速、消息大小限制、权限检查、重连恢复。队伍角色 owner/admin/builder/member/visitor；建造、拆除、库存、财务、外交分别授权。领地设施默认覆盖半径16格，禁止重叠他队领地；领地外建筑仍有归属。权限按实体及领地检查。
外交状态 neutral/allied/preparing/war/truce；单方面宣战，默认准备30分钟，双方收到通知；生效后允许 PvP，停战双方同意。队伍全员离线立即禁止敌对玩家伤害其成员资产，在线状态由服务器判定；原生敌人不受此保护。禁止借爆炸、机器人、物流或拆除绕过权限。离线保护可能被滥用，后续测试调整。服务器无人在线默认暂停，管理员可选继续。
波次默认每20分钟，按队伍基地与发展规模生成，安全出生区豁免；配置难度、间隔、是否启用。死亡默认掉背包，管理员可改 keepInventory。
经济：公共订单由服务器创建，交付后铸币；玩家交易使用托管账户，挂单冻结货款/货物，匹配后建立运输任务，站点或授权物流实际交付才结算。部分交付按数量结算，超时退回未结算托管，已运输货物保留归属。唯一 shipmentId 和事务幂等键防重复结算。价格整数最小货币单位，不允许负余额。
## 协议 v1
消息 envelope {v,type,seq,requestId,payload}；服务端附 tick。C→S: hello(token,contentHash), input(move,aim), command(action,entityId,args), subscribe(chunks), resync(lastTick), ping。S→C: welcome(playerId,tick,config), snapshot(tick,entities,chunks), delta(baseTick,tick,upserts,removes), ack(requestId,result), reject(requestId,code), event(kind,data), pong。命令类型 place/remove/rotate/craft/transfer/setRecipe/setEnabled/setRoute/teamInvite/claim/declareWar/orderCreate/orderCancel/blueprintPlace；服务器验证 schema、距离、归属、资源、版本、速率，requestId 去重。错误码 INVALID/NO_PERMISSION/OUT_OF_RANGE/INSUFFICIENT/CONFLICT/STALE/RATE_LIMIT。delta 缺基线请求全量；重连不重复执行已确认命令。默认快照10Hz、输入20Hz，按性能调整。
