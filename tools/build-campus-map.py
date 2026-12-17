# /// script
# dependencies = ["shapely>=2.1", "numpy"]
# ///
"""Run uv run tools/build-campus-map.py to rebuild the shared map and routing grid."""
import base64
import json
from collections import defaultdict
from pathlib import Path
import subprocess
import numpy as np
import shapely as geo

root = Path(__file__).resolve().parents[1]
assets = root / 'assets'
layers = defaultdict(list)
with subprocess.Popen(['node', root / 'tools/project-campus-map.mjs'], stdout=subprocess.PIPE) as proc:
    for line in proc.stdout:
        name, coords = json.loads(line)
        tris = geo.polygons(np.asarray(coords))
        faces = tris[geo.area(tris) > .0001]
        if len(faces):
            layers[name].append(geo.union_all(faces, grid_size=.01))
    if proc.wait():
        raise RuntimeError('Model projection failed')

def parts(shape, area=1):
    return [p for p in geo.get_parts(shape) if p.area >= area]

def merge(items):
    # Seal hairline cracks from Draco quantization before simplifying contours.
    shape = geo.union_all(items).buffer(.07, join_style='mitre').buffer(-.07, join_style='mitre')
    return geo.union_all(parts(shape)).simplify(.14)

shapes = {name: merge(items) for name, items in layers.items()}
for name, shape in shapes.items():
    print(name, round(shape.area), len(parts(shape)), tuple(round(x,1) for x in shape.bounds))

svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="-900 -700 1800 1400" width="1800" height="1400" role="img" aria-label="河北工程大学校园地图">',
       '<rect x="-900" y="-700" width="1800" height="1400" fill="#e6eddd"/>',
       '<path class="grounds" fill="#dbeac9" d="M-867 -653H856V657H-867Z"/>']

def draw(name, fill, stroke='none', width=0):
    paths = []
    for poly in parts(shapes[name]):
        for ring in [poly.exterior, *poly.interiors]:
            if geo.Polygon(ring).area > .8:
                paths.append('M'+' '.join(f'{x:.2f},{z:.2f}' for x,z in list(ring.coords)[:-1])+'Z')
    assert paths, name
    svg.append(f'<path class="{name}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" stroke-linejoin="round" fill-rule="evenodd" d="{"".join(paths)}"/>')

draw('water','#9ed5ea','#609fba',1.6)
draw('island','#dbeac9')
draw('footpaths','#f3dfbc')
draw('trail','#e6c598')
draw('roads','#fffbf1','#b7bba9',1)
draw('blue','#6e9fc7')
draw('red','#c48778')
draw('infield','#afd398')
draw('buildings','#e6aaa2','#a8656e',1.8)
draw('pavilion','#a66963','#934e49',1.2)
svg.append('</svg>')
(assets / 'echo-campus-vector.svg').write_text('\n'.join(svg)+'\n')

# Keep the gameplay grid used to seed shared bike IDs independent of map revisions.
grid = dict(bounds=[-900,-700,1800,1400], x=-868, z=-656, step=4, width=434, height=329)
x,z = np.meshgrid(grid['x'] + np.arange(grid['width'])*4, grid['z'] + np.arange(grid['height'])*4)
cells = np.where((x>=-867)&(x<=856)&(z>=-653)&(z<=657),3,0).astype('uint8')
for key, pad, value in [('water',.35,0),('footpaths',.4,2),('trail',1.25,2),('roads',.15,1),('buildings',.6,0)]:
    cells[geo.intersects_xy(shapes[key].buffer(pad),x,z)] = value
grid['grid'] = base64.b64encode(cells.tobytes()).decode()
(assets / 'echo-map-grid.json').write_text(json.dumps(grid,separators=(',',':'))+'\n')
