import { readFileSync } from 'node:fs';
import { expect,test } from 'vitest';
import { items,machines } from '../packages/content/src/index.js';
import frames from '../assets/production/industrial-atlas.json' with {type:'json'};

test('the production atlas references every registered item and machine and all frame extents fit',()=>{
  const bytes=readFileSync(new URL('../assets/production/industrial-atlas.png',import.meta.url));
  expect(bytes.subarray(1,4).toString()).toBe('PNG');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  const lookup:Record<string,number[]>=frames;
  for(const item of items.keys()) expect(lookup['item:'+item]).toHaveLength(4);
  for(const machine of machines.keys()) expect(lookup['machine:'+machine]).toHaveLength(4);
  expect(Object.keys(lookup).filter(key=>key.startsWith('terrain:'))).toHaveLength(64);
  for(const [x,y,w,h] of Object.values(lookup)) {
    expect(x+w).toBeLessThanOrEqual(width);
    expect(y+h).toBeLessThanOrEqual(height);
  }
});
