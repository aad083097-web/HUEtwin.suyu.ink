import bpy, re, sys
from pathlib import Path

target=Path(sys.argv[sys.argv.index('--')+1])
scene=bpy.context.scene
source=[obj for obj in scene.objects if obj.type=='MESH' and not obj.hide_render and len(obj.data.polygons)]
remove = re.compile(r'仅渲染用地面|树冠|树干|行道树|落叶')
# These meshes remain editable in Blender. The web planting layer supplies the seasonal models.
web_plant_material = re.compile(r'^J01景观 · (?:树皮|阔叶|针叶|柱状树|幼树|垂枝|灌木)(?: · |$)')
meshes = [
    obj for obj in source
    if not remove.search(obj.name) and
    not any(material and web_plant_material.match(material.name) for material in obj.data.materials)
]
if not meshes:
    raise RuntimeError('该板块没有可发布的网格')
visible=set(meshes)
for obj in meshes:
    parent=obj.parent
    while parent:
        visible.add(parent)
        parent=parent.parent
for obj in scene.objects:
    obj.select_set(obj in visible)
    if obj in visible and obj.type=='EMPTY':
        obj['campusAssemblyName']=obj.name
options=dict(filepath=str(target),export_format='GLB',use_selection=True,export_extras=True,export_yup=True,export_animations=False)
supported=bpy.ops.export_scene.gltf.get_rna_type().properties
if 'export_draco_mesh_compression_enable' in supported:
    options.update(export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6,
                   export_draco_position_quantization=16,export_draco_texcoord_quantization=14)
result=bpy.ops.export_scene.gltf(**options)
if result!={'FINISHED'} or not target.is_file():
    raise RuntimeError('导出失败')
print(f'导出网格 {len(meshes)} 个，保留校园坐标')
