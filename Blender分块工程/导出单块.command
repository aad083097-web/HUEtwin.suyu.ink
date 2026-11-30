#!/bin/zsh
set -e
folder="${0:A:h}"
echo "校园数字孪生 · 单块导出"
echo "打开并保存相应 .blend 后，在这里输入板块编号 01—34。33 是全校道路。"
read 'id?板块编号：'
if [[ ! "$id" =~ '^[0-9]{1,2}$' ]]; then
  echo '请输入 01—34。'
  exit 1
fi
python3 "$folder/工具/export_one.py" "$id"
echo '本地网站已更新。'
