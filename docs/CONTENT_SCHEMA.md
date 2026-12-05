# 内容注册规范
content/items.json、machines.json、recipes.json 是种子数据。ID 为稳定 snake_case，不复用删除 ID；本地化名称与素材路径分离。Item: id,name,kind,stack,asset,description；Machine: id,name,size:[w,h],powerKW,ports,recipes,tier；Port: kind,direction,x,y,side；Recipe: id,machine,inputs,outputs,seconds,heatLevel。inputs/outputs 为 {itemId:quantity}，流体单位 L，气体采用抽象 L。所有数量正整数，时间正数，功率非负。机器可拥有多配方；配方必须引用有效机器与物品；端口在占地边缘，方向旋转一致。机器物品 ID 与 machine ID 相同。发电、农业、采矿、仓储等非配方行为由明确 system handler 实现，不伪造普通配方。新增内容必须校验引用、可达性、能量/物料守恒、素材状态；配方种子不等于完整游戏内容。

物品的 `description` 必须填写一句简短中文，说明其来源、用途或功能。背包悬浮提示和配方详情共用该简介。
