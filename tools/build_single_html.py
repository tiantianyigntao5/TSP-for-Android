#!/usr/bin/env python3
# 生成完全自包含的《列车贪吃派对》单文件网页版。
# - 所有图片、音乐、脚本、样式都内嵌在一个 HTML 中
# - 回放录像帧仍然只保存相对资源路径，避免回放库被 base64 图片撑大
import base64
import json
import re
import mimetypes
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '列车贪吃派对-本地网页版.html'
MIME = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg'}

def read(name):
    return (ROOT / name).read_text(encoding='utf-8')

def escape_script(text):
    # 内联到 <script> 中时，源码若出现 </script> 会截断脚本。
    return re.sub(r'</script', lambda m: '<\\/script', text, flags=re.I)

# 1) 资源表：所有图片与音频只存一份
asset_map = {}
for p in sorted((ROOT / 'assets').rglob('*')):
    if not p.is_file():
        continue
    rel = p.relative_to(ROOT).as_posix()
    mime = MIME.get(p.suffix.lower()) or mimetypes.guess_type(str(p))[0] or 'application/octet-stream'
    asset_map[rel] = 'data:' + mime + ';base64,' + base64.b64encode(p.read_bytes()).decode('ascii')

img_map = {k: v for k, v in asset_map.items() if k.startswith('assets/img/')}
img_re = re.compile('|'.join(re.escape(k) for k in sorted(img_map, key=len, reverse=True)))

def replace_images(text):
    # 只替换完整的静态图片路径；动态拼接的 assets/img/portrait_ 等由 JS 运行时解析。
    return img_re.sub(lambda m: img_map[m.group(0)], text)

index = replace_images(read('index.html'))
style = replace_images(read('style.css'))
data_js = replace_images(read('data.js'))
engine_js = replace_images(read('engine.js'))
app_js = replace_images(read('app.js'))

# 2) 资源解析脚本（必须在 data.js/engine.js/app.js 之前）
map_json = json.dumps(asset_map, ensure_ascii=False, separators=(',', ':'))
asset_script = (
    '(function(){var map=' + map_json + ';'
    'var reverse={};for(var k in map){reverse[map[k]]=k;}'
    'window.TP_ASSET_MAP=map;window.TP_ASSET_REVERSE=reverse;'
    'window.TP_ASSET_URL=function(path){return Object.prototype.hasOwnProperty.call(map,path)?map[path]:path;};'
    '})();'
)

# 3) 替换外链样式和脚本
blank_link = '  <link rel="stylesheet" href="style.css">\n'
assert blank_link in index
index = index.replace(blank_link, '  <style>\n' + style + '\n  </style>\n', 1)
for src in ['data.js', 'engine.js', 'app.js']:
    tag = '<script src="' + src + '"></script>\n'
    assert tag in index, src
    index = index.replace(tag, '', 1)

script_blocks = []
for label, content in [
    ('asset-map', asset_script),
    ('data.js', data_js),
    ('engine.js', engine_js),
    ('app.js', app_js),
]:
    script_blocks.append('<script data-source="' + label + '">\n' + escape_script(content) + '\n</script>')
scripts = '\n'.join(script_blocks) + '\n'
assert '</body>' in index
index = index.replace('</body>', scripts + '</body>', 1)

# 4) 在文件头部注明单文件属性与第三方许可
notice = (ROOT / 'THIRD_PARTY_NOTICES.txt').read_text(encoding='utf-8')
index = index.replace('<!doctype html>', '<!doctype html>\n<!-- 列车贪吃派对 · 本地网页版单文件 HTML：图片、音乐、脚本、样式均已内嵌。\n' + notice + '\n-->', 1)

OUT.write_text(index, encoding='utf-8')
print('wrote', OUT, 'bytes', OUT.stat().st_size, 'assets', len(asset_map), 'images', len(img_map))
