"""Survey the uncompressed, world-space summer GLB. Requires numpy, scipy and shapely>=2.1.
python3 tools/survey-campus-top.py source.glb upper.json
Pass the output via --surface=upper.json to pack-integrated-campus.mjs.
"""
import sys,struct,json,re
f=open(sys.argv[1],'rb');f.seek(12);n=struct.unpack('<I',f.read(4))[0];f.read(4);d=json.loads(f.read(n))
import numpy as np
f.read(8);buf=f.read()
def arr(i):
 a=d['accessors'][i];v=d['bufferViews'][a['bufferView']];return np.frombuffer(buf,{5126:'f',5123:'H',5125:'I',5121:'B'}[a['componentType']],count=a['count']*{'VEC3':3,'SCALAR':1}[a['type']],offset=v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(a['count'],-1)
def parts(i):
 x=d['nodes'][i]
 for p in d['meshes'][x['mesh']]['primitives']:
  yield d['materials'][p['material']]['name'],arr(p['attributes']['POSITION']),arr(p['indices']).reshape(-1,3)
import shapely as sh
from scipy.spatial import cKDTree
blocks=[];ground=[];water=[]
for i,x in enumerate(d['nodes']):
 if 'mesh' not in x or re.search('底板|补缺|连续底面|绿篱|树冠|树叶|地面标线',x.get('name','')):continue
 for m,v,t in parts(i):
  if re.search('标线|百叶|灯泡',m):continue
  p=v[t].astype(float)
  if 'matrix' in x:p=p@np.array(x['matrix']).reshape(4,4)[:3,:3]+x['matrix'][12:15]
  elif 'translation' in x:p=p+x['translation']
  a,b,c=p.transpose(1,0,2);u=b-a;w=c-a
  p=p[(abs(u[:,0]*w[:,2]-u[:,2]*w[:,0])>.00001)&(p[:,:,1].max(1)>-2.6)&(p[:,:,0].min(1)<829)&(p[:,:,0].max(1)>-815)&(p[:,:,2].min(1)<636)&(p[:,:,2].max(1)>-630)]
  if not len(p):continue
  if re.search('湖水|水面|景观池塘',m+x.get('name','')):water.extend(sh.polygons(p[:,:,[0,2]]));continue
  if re.search('grass|路面|步道|水泥|草坡|栈道|草地|地形|土坡|道路|铺装|场地|操场|球场|跑道|石砖|砖红铺砖|沥青',m):
   g=p.reshape(-1,3);ground.append(g[(g[:,1]>-.72)&(g[:,1]<1.25)])
  if len(p)>20000 and not re.search('步道|栈道|道路|草地|grass|石砖',m):continue
  blocks.extend(sh.polygons(p[:,:,[0,2]]))
print(len(blocks),flush=True)
# Subtract the projected, visible model from the survey boundary. The fallback
# terrain and the submerged base do not participate in the coverage test.
W=sh.union_all(water,grid_size=.001).buffer(.5)
G=np.vstack(ground);tree=cKDTree(G[:,[0,2]])
sh.prepare(W)
B=sh.STRtree(blocks)
pieces=[]
for x in range(-815,829,100):
 for z in range(-630,636,100):
  rect=sh.box(x,z,min(829,x+100),min(636,z+100))
  ids=B.query(rect)
  # union only areas potentially uncovered by the coarse shell
  sub=B.geometries[ids];big=sh.area(sub)>.35
  gaps=sh.difference(rect,sh.union_all(sub[big],grid_size=.002).buffer(0),grid_size=.002).buffer(0)
  if sh.intersects(W,gaps):gaps=sh.difference(gaps,W,grid_size=.002).buffer(0)
  if gaps.area<.01:continue
  sub=sub[~big];sh.prepare(gaps);sub=sub[sh.intersects(gaps,sub)]
  if len(sub):gaps=sh.difference(gaps,sh.union_all(sub,grid_size=.002).buffer(0),grid_size=.002).buffer(0)
  pieces.extend([p for p in sh.get_parts(gaps) if p.area>.004])
print(len(pieces),flush=True)
areas=[];tris=[]
for p in sh.get_parts(sh.union_all(pieces,grid_size=.002)):
 if p.area<.01 or p.buffer(-.008).is_empty:continue
 q=p.simplify(.003)
 if not q.is_valid:continue
 poly=sh.get_parts(sh.constrained_delaunay_triangles(q))
 if not len(poly):continue
 points=sh.get_coordinates(poly).reshape(-1,4,2)[:,:3,:].reshape(-1,2)
 dist,nn=tree.query(points,k=6)
 wt=1/(.02+dist)**2
 Y=np.sum(G[nn,1]*wt,axis=1)/wt.sum(axis=1)
 Y=np.clip(np.where(dist[:,0]>6,-.035,Y),-.105,.195)
 a=np.c_[points[:,0],Y,points[:,1]].reshape(-1,3,3)
 tris.extend(a);areas.append((float(p.area),p.bounds))
print('regions',len(areas),'area',sum(i[0] for i in areas),'triangles',len(tris),'largest',sorted(areas,reverse=True)[:8])
json.dump(np.round(tris,5).tolist(),open(sys.argv[2],'w'),separators=(',',':'))
