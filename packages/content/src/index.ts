import itemData from '../../../content/items.json' with { type: 'json' };
import machineData from '../../../content/machines.json' with { type: 'json' };
import recipeData from '../../../content/recipes.json' with { type: 'json' };

export interface Item { id: string; name: string; kind: string; stack: number; asset: string; description: string }
export interface Machine {
  id: string; name: string; size: number[]; powerKW: number; tier: number;
  ports: {kind: string; direction: string; x: number; y: number; side: string}[];
  recipes: string[];
}
export interface Recipe {
  id: string; machine: string; inputs: Record<string, number>;
  outputs: Record<string, number>; seconds: number; heatLevel: number;
}

export const items: ReadonlyMap<string, Item> = new Map(itemData.map(item => [item.id, item]));
export const machines: ReadonlyMap<string, Machine> = new Map(machineData.map(machine => [machine.id, machine]));
const readAmounts = (values: Record<string, number | undefined>): Record<string, number> =>
  Object.fromEntries(Object.entries(values).map(([id, amount]) => [id, amount ?? NaN]));
const recipeEntries: Recipe[] = recipeData.map(recipe => ({
  ...recipe,
  inputs: readAmounts(recipe.inputs),
  outputs: readAmounts(recipe.outputs),
}));
export const recipes: ReadonlyMap<string, Recipe> = new Map(recipeEntries.map(recipe => [recipe.id, recipe]));
const chineseNames: Readonly<Record<string, string>> = {
  wood:'木材', plank:'木板', charcoal:'木炭', iron_ore:'铁矿石', iron_ingot:'铁锭',
  copper_ore:'铜矿石', copper_ingot:'铜锭', coal:'煤炭', coke:'焦炭', steel:'钢材',
  limestone:'石灰石', pig_iron:'生铁', steel_plate:'钢板', copper_wire:'铜线', gear:'齿轮', motor:'电机',
  crude_oil:'原油', light_oil:'轻油', heavy_oil:'重油', gas:'气体', plastic:'塑料', silicon:'硅片',
  circuit:'电路板', wheat:'小麦', food:'食品', quartz:'石英', item_pipe:'物品管道', stone:'石头',
};
export const nameOf = (id: string) => (Object.hasOwn(chineseNames,id) ? chineseNames[id] : items.get(id)?.name) ?? id;

export function validateContent(): string[] {
  const errors: string[] = [];
  for (const entries of [itemData, machineData, recipeData]) {
    if (new Set(entries.map(item => item.id)).size !== entries.length) errors.push('Duplicate ID');
    for (const {id} of entries) if (!/^[a-z][a-z0-9_]*$/.test(id)) errors.push(id);
  }
  for (const item of items.values()) {
    if (!Number.isSafeInteger(item.stack) || item.stack < 1 || !['solid','liquid','gas'].includes(item.kind)) errors.push(item.id);
    if (typeof item.description!=='string'||!item.description.trim()) errors.push(`${item.id}: missing description`);
  }
  for (const machine of machines.values()) {
    if (!items.has(machine.id) || !Number.isFinite(machine.powerKW) || machine.powerKW < 0 ||
        machine.size.length !== 2 || machine.size.some(size=>!Number.isSafeInteger(size) || size < 1)) errors.push(machine.id);
    const [w,h] = machine.size;
    for (const port of machine.ports) {
      const {x,y,side} = port;
      const edges: Record<string, boolean> = {north:y===0,south:y===h-1,west:x===0,east:x===w-1};
      if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=w || y>=h || !edges[side]) {
        errors.push(`${machine.id}: port out of bounds`);
      }
    }
    for (const id of machine.recipes) if (recipes.get(id)?.machine !== machine.id) errors.push(`${machine.id}: ${id}`);
  }
  for (const recipe of recipes.values()) {
    if (!machines.get(recipe.machine)?.recipes.includes(recipe.id) || !Number.isFinite(recipe.seconds) || recipe.seconds <= 0) errors.push(recipe.id);
    for (const [id, quantity] of [...Object.entries(recipe.inputs), ...Object.entries(recipe.outputs)]) {
      if (!items.has(id) || !Number.isSafeInteger(quantity) || quantity <= 0) errors.push(`${recipe.id}: ${id}`);
    }
  }
  return errors;
}
