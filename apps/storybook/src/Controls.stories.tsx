import { Button, GameWindow, ItemSlot, Meter } from '@ie/ui-kit';
import '@ie/ui-kit/style.css';

export default { title: 'Forge the Wild/界面组件' };

export const Controls = {
  render: () => <div style={{display:'grid',gap:12,maxWidth:260,padding:16,background:'var(--panel)'}}>
    <Button className="primary">开始制造</Button><Button disabled>材料不足</Button>
    <Button aria-pressed>显示电力图层</Button><ItemSlot label="库存 48" count={48}>木</ItemSlot>
    <Meter label="满足率" value={76} tone="orange"/>
  </div>,
};

export const Window = {
  render: () => <GameWindow title="工区设备" icon={null} close={() => undefined} windowKey="storybook">
    <p style={{padding:16}}>双击设备可查看端口和缓存。使用标题栏移动窗口。</p>
  </GameWindow>,
};
