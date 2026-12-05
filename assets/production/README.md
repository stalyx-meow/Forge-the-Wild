# Forge the Wild像素图集

本图集由项目自有脚本绘制。没有第三方贴图输入。原图为透明 PNG，游戏使用 nearest 采样。帧包含 8 类地形各 8 个变体、注册设备和注册物品。其中地形和物品 32×32，设施用 96×96 样图映射到注册占地，锚点按格子对齐。建筑运行显色由渲染器叠加，角色行走由 32×48 程序像素帧绘制。

在仓库根目录用具备 Pillow 的 Python 运行 `python3 scripts/build_pixel_atlas.py` 可重建。图集 JSON 记录每帧的坐标及尺寸。环境、机械、铁路、报警和操作反馈音效由 Web Audio 生成，声音源见 `apps/client/src/workshop-audio.ts`。
