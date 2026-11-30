"""Export only one Blender block. The active manifest stays readable during replacement."""
import argparse, hashlib, json, os, shutil, struct, subprocess, tempfile
from pathlib import Path

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description='导出一个校园板块')
parser.add_argument('id',type=int)
parser.add_argument('--models',type=Path,default=root.parent/'models/campus-blocks')
args=parser.parse_args()
if not 1 <= args.id <= 34:
    parser.error('请输入 01–34 的板块编号')
manifest_path=args.models/'manifest.json'
manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
block=next(b for b in manifest['blocks'] if b['id']==args.id)
source=root/f"{args.id:02d}_{block['name']}.blend"
if not source.is_file():
    parser.error(f'找不到板块工程 {source.name}')
blender=shutil.which('blender') or '/Applications/Blender.app/Contents/MacOS/Blender'
with tempfile.TemporaryDirectory(dir=args.models) as temp:
    tmp=Path(temp)/block['file']
    subprocess.run([blender,'--background',str(source),'-t','4','--python-exit-code','1',
                    '--python',str(Path(__file__).with_name('blender_export_block.py')),'--',str(tmp)],check=True)
    with tmp.open('rb') as f:
        signature,version,_=struct.unpack('<4sII',f.read(12))
        count,chunk=struct.unpack('<I4s',f.read(8))
        if signature!=b'glTF' or version!=2 or chunk!=b'JSON':
            raise ValueError('导出文件格式不正确')
        model=json.loads(f.read(count))
    block['bytes']=tmp.stat().st_size
    block['revision']=hashlib.sha256(tmp.read_bytes()).hexdigest()[:16]
    block['primitives']=sum(len(mesh['primitives']) for mesh in model['meshes'])
    new_manifest=Path(temp)/manifest_path.name
    new_manifest.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    os.replace(tmp,args.models/block['file'])
    os.replace(new_manifest,manifest_path)
    print(f"已替换 {block['file']}，其他 GLB 内容不变。")
