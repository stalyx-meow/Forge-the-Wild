"""Build the original Forge the Wild pixel atlas using Pillow."""
import json
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
output = root / 'assets' / 'production'
items = json.loads((root / 'content/items.json').read_text())
machines = json.loads((root / 'content/machines.json').read_text())
size = 96
palettes = {
    'grassland': ('#899c66', '#a3b17e', '#758652'), 'forest': ('#758a57', '#92a76b', '#607549'),
    'desert': ('#bda77a', '#d1bd8e', '#a89267'), 'tundra': ('#b0bcb1', '#cbd4c5', '#899c93'),
    'marsh': ('#819472', '#a8aa80', '#697f6b'), 'hills': ('#9b9980', '#b8b298', '#767a66'),
    'river': ('#5b887e', '#79a091', '#4d746d'), 'lake': ('#5d8d84', '#7aa193', '#4d786f'),
}
atlas = Image.new('RGBA', (size * 12, size * math.ceil((64 + len(items) + len(machines)) / 12)))
frames = {}
def put(key, image):
    index = len(frames)
    x, y = index % 12 * size, index // 12 * size
    atlas.paste(image, (x, y))
    frames[key] = [x, y, image.width, image.height]

for terrain, (base, light, shadow) in palettes.items():
    for variation in range(8):
        image = Image.new('RGBA', (32, 32), base)
        d = ImageDraw.Draw(image)
        rng = random.Random(variation * 97)
        for i in range(20):
            x, y = rng.randrange(28), rng.randrange(31)
            w = rng.randrange(2, 5)
            d.rectangle((x, y, x + w, y + (0 if terrain in ('lake', 'river') else i % 2)), fill=light if i % 3 else shadow)
        put(f'terrain:{terrain}:{variation}', image)

ink, metal, shine, shaded = '#414940', '#808472', '#b5b297', '#626b5e'
def bolts(d, points):
    for x, y in points:
        d.rectangle((x, y, x+2, y+2), fill=ink)
        d.point((x,y), fill=shine)

def base(d, width, height, tone=metal):
    d.polygon([(6,height-25),(width-11,height-25),(width-5,height-11),(width-15,height-6),(6,height-6),(2,height-11)], fill='#42534170')
    d.polygon([(9,22),(width-11,22),(width-7,height-13),(width-14,height-8),(10,height-8),(5,height-16)], fill=ink)
    d.polygon([(12,18),(width-13,18),(width-8,height-22),(width-14,height-15),(10,height-15),(6,height-24)], fill=tone)
    d.line((12,18,width-13,18), fill=shine, width=3)
    bolts(d, [(12,23),(width-15,23),(13,height-20),(width-16,height-20)])

def chimney(d,x,y,height):
    d.rectangle((x+4,y+4,x+17,y+height), fill=ink)
    d.rectangle((x,y+2,x+12,y+height-1), fill=shaded)
    d.rectangle((x,y+1,x+12,y+5), fill=shine)
    d.rectangle((x+2,y,x+10,y+3), fill=ink)
    d.rectangle((x+1,y+8,x+3,y+height-3), fill=metal)

for machine in machines:
    kind = machine['id']
    index = len(frames)
    rng = random.Random(index)
    w,h = 96,96
    image=Image.new('RGBA',(w,h))
    d=ImageDraw.Draw(image)
    if kind=='wall':
        d.polygon([(7,40),(83,40),(91,55),(90,69),(9,69)], fill=ink)
        d.rectangle((8,38,81,53), fill='#a59a80')
        for x in range(9,77,15):
            d.line((x,38,x,68), fill='#6b6a5e', width=2)
        d.line((9,41,80,41), fill='#c5b69a', width=3)
    elif kind in ('wind_turbine','solar_panel'):
        base(d,w,h)
        if kind=='solar_panel':
            for y in (24,41,58):
                for x in (13,31,49,67):
                    d.polygon([(x+2,y),(x+15,y),(x+13,y+14),(x,y+14)], fill='#506967', outline='#a3b0a1')
        else:
            d.line((44,67,44,27), fill=shine,width=8)
            for pts in [[(44,26),(65,19),(85,17),(69,25)],[(45,27),(37,11),(33,5),(35,24)],[(45,29),(36,51),(31,64),(33,43)]]:
                d.polygon(pts, fill='#b9bc9d',outline=shaded)
            d.ellipse((39,23,49,32), fill=ink)
    elif kind in ('mine','oil_well','water_pump','forestry','harvester','seeder'):
        base(d,w,h,'#8b7554')
        for x in (16,69):
            d.polygon([(x,25),(x+8,25),(x+12,70),(x-4,70)], fill=ink)
            d.line((x+1,25,x-3,68), fill='#b99d69',width=4)
        d.rectangle((13,27,80,35), fill='#746750',outline=shine)
        for x in range(16,79,9): d.line((x,28,x+4,34), fill='#4d5449',width=2)
        d.rectangle((32,41,63,63), fill='#57665b',outline=ink)
        if kind in ('oil_well','water_pump'):
            d.line((44,42,44,23,62,13,73,17), fill='#bd865c',width=5)
        elif kind=='harvester':
            for x in range(22,74,7): d.line((x,64,x,74), fill=shine,width=3)
        else:
            d.rectangle((42,33,54,56), fill=shine)
            d.polygon([(39,51),(56,51),(47,66)], fill=ink)
    elif kind in ('warehouse','rail_station','workbench','robot_station','farm'):
        base(d,w,h,'#85816b')
        if kind=='farm':
            for x in range(14,85,8):
                d.line((x,27,x,69), fill='#74694d',width=4)
                for y in range(30,70,9): d.rectangle((x-2,y,x+1,y+3), fill='#9b9c58')
        else:
            roof='#996f4d' if kind=='workbench' else '#858b75'
            d.polygon([(11,36),(31,18),(72,18),(84,36),(84,66),(12,66)], fill=roof, outline=ink)
            d.polygon([(11,36),(31,18),(72,18),(84,36)], fill='#b0aa8e',outline=shine)
            for x in range(15,83,7): d.line((x,37,x,62), fill=shaded,width=2)
            d.rectangle((32,49,65,67),fill=ink)
            d.rectangle((35,52,61,64),fill='#675e4e')
            if kind=='rail_station': d.line((6,76,86,76),fill='#d4b078',width=5)
    elif kind=='turret':
        base(d,w,h,'#727d68')
        d.ellipse((26,30,69,69),fill=ink)
        d.ellipse((30,25,66,61),fill=metal,outline=shine,width=3)
        d.rectangle((45,18,54,42),fill=ink)
        d.rectangle((46,17,51,38),fill=shine)
        d.ellipse((36,42,45,49),fill='#9e764c')
    elif any(word in kind for word in ('kiln','furnace','oven','boiler','reactor','heat','refinery')):
        tone='#a18c70' if kind in ('kiln','furnace','coke_oven') else '#859080'
        base(d,w,h,tone)
        barrel_width=15 if kind=='kiln' else 24
        d.ellipse((18,24,18+barrel_width*2+15,69), fill=ink)
        d.ellipse((21,21,18+barrel_width*2+12,62), fill=tone,outline=shine,width=2)
        d.rectangle((30,48,60,65),fill='#4d493c',outline=ink)
        d.rectangle((35,52,55,61),fill='#aa724a')
        for x in (27,62) if kind in ('reactor','refinery','industrial_furnace') else (61,):
            chimney(d,x,11+rng.randrange(7),30+rng.randrange(9))
        d.line((20,54,13,54,13,37),fill='#c29261',width=4)
    else:
        base(d,w,h)
        d.polygon([(17,28),(57,23),(80,43),(78,67),(15,67)], fill='#657468',outline=ink)
        for x in (22,41,61):
            d.rectangle((x,34,x+10,62), fill='#46534c',outline=shine)
            d.rectangle((x+2,38,x+8,42), fill='#b4a17c')
        d.line((20,49,10,49,10,26), fill='#be8b62',width=4)
        if kind in ('battery','generator','turbine'): d.polygon([(42,27),(52,27),(46,40),(57,40),(40,55),(44,43),(35,43)],fill='#dcbb67')
    put('machine:'+kind,image)

for item in items:
    kind=item['id']
    image=Image.new('RGBA',(32,32))
    d=ImageDraw.Draw(image)
    rng=random.Random(sum(ord(ch)*(i+1) for i,ch in enumerate(kind)))
    if 'machine:'+kind in frames:
        x,y,w,h=frames['machine:'+kind]
        image=atlas.crop((x,y,x+w,y+h)).resize((32,32),Image.Resampling.NEAREST)
    else:
        hue='#b78c5c' if kind in ('wood','plank','stone_axe','stone_pickaxe') else '#ad8669' if 'copper' in kind else '#87958c'
        accent='#cbbd92' if item['kind']=='solid' else '#91aaa4'
        d.ellipse((5,23,27,28), fill='#49594c55')
        if 'ore' in kind or kind in ('stone','coal','charcoal','coke','sand','bauxite','quartz','limestone'):
            for x,y in ((4,15),(14,14),(9,8),(19,19)):
                d.polygon([(x,y+6),(x+2,y+2),(x+8,y),(x+10,y+4),(x+9,y+8),(x+2,y+8)], fill=hue,outline=ink)
                d.line((x+3,y+2,x+7,y+1), fill=accent,width=2)
        elif item['kind'] in ('liquid','gas'):
            d.rounded_rectangle((9,5,23,25), radius=3,fill=hue,outline=ink,width=2)
            d.rectangle((11,3,21,7),fill=ink)
            d.rectangle((11,13,21,20),fill=accent)
        elif kind in ('stone_pickaxe','stone_axe','rail_track','item_pipe','smart_pipe','power_line','liquid_pipe','gas_pipe','heat_pipe'):
            d.line((7,26,24,7),fill=hue,width=5)
            d.line((8,25,23,8),fill=accent,width=2)
            d.polygon([(19,6),(21,3),(28,7),(29,12),(24,10)],fill=metal,outline=ink)
        else:
            d.polygon([(6,14),(11,8),(24,8),(28,14),(25,23),(7,23)],fill=hue,outline=ink)
            d.polygon([(7,14),(12,9),(24,9),(27,14)],fill=accent)
            d.rectangle((10,17,23,20),fill=shaded)
            for x in range(10,24,3):
                if rng.random()>.35: d.point((x,17),fill=shine)
    put('item:'+kind,image)

atlas.save(output/'industrial-atlas.png', optimize=True)
(output/'industrial-atlas.json').write_text(json.dumps(frames, ensure_ascii=False, separators=(',', ':'))+'\n')
print(f'{len(frames)} frames at {atlas.width}×{atlas.height}')
