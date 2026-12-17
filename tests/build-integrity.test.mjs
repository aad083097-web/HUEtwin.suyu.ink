// 自测系统 ③：上线前的「接线」检查。
//
// 三件事，全是真踩过的：
//   1. 缓存版本号漏改 → 线上还是旧 main.js，本地怎么改都没反应（版本号要三处同步）
//   2. import 指向已删除/改名的模块 → 浏览器 404，整页白屏
//   3. 模块被删了但入口还在引用 → 同上，而且构建期完全不报错（浏览器才 404）
// 这三类都不需要跑浏览器，静态扫一遍就能挡住。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(ROOT, path), 'utf8');
const ENTRY_TAG = /^2026\d{4}-[a-z0-9][a-z0-9-]*$/;

// import './x.js?v=tag' / import(x) / export ... from
const SPECIFIER = /(?:\bfrom\s*|import\s*\(\s*|^\s*import\s*)['"]([^'"]+)['"]/gm;

function localImports(source) {
  const list = [];
  for (const match of source.matchAll(SPECIFIER)) {
    const specifier = match[1];
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue;
    list.push(specifier);
  }
  return list;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.') || name.startsWith('_')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(?:js|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test('两个入口加载的是同一个 main.js 版本', () => {
  const tags = new Map();
  for (const file of ['index.html', 'index-game.html']) {
    const match = read(file).match(/import\(\s*'\.\/js\/main\.js\?v=([^']+)'\s*\)/);
    assert.ok(match, `${file} 里找不到 import('./js/main.js?v=…')`);
    assert.match(match[1], ENTRY_TAG, `${file} 的版本号格式不对：${match[1]}`);
    tags.set(file, match[1]);
  }
  const [a, b] = [...tags];
  assert.equal(a[1], b[1], `${a[0]} 是 ${a[1]}，${b[0]} 是 ${b[1]} —— 三处版本号必须同步`);
});

test('main.js 引用的子模块都存在，且版本号格式统一', () => {
  const source = read('js/main.js');
  const missing = [], badTag = [];
  for (const specifier of localImports(source)) {
    const [file, query] = specifier.split('?');
    if (!existsSync(resolve(ROOT, 'js', file))) missing.push(specifier);
    const tag = new URLSearchParams(query || '').get('v');
    if (tag && !ENTRY_TAG.test(tag)) badTag.push(specifier);
  }
  assert.deepEqual(missing, [], `这些模块不存在（浏览器会 404）：${missing.join(' / ')}`);
  assert.deepEqual(badTag, [], `版本号格式不对：${badTag.join(' / ')}`);
});

test('整个 js/ 目录没有指向不存在文件的 import', () => {
  const broken = [];
  for (const path of walk(join(ROOT, 'js'))) {
    const source = readFileSync(path, 'utf8');
    for (const specifier of localImports(source)) {
      const file = specifier.split('?')[0];
      const target = resolve(dirname(path), file);
      // 目录导入、带变量拼的路径交给运行时，这里只管字面量
      if (!existsSync(target)) broken.push(`${path.slice(ROOT.length)} → ${specifier}`);
    }
  }
  assert.deepEqual(broken, [], `这些 import 指向不存在的文件：\n${broken.join('\n')}`);
});

test('HTML 里引用的脚本与样式都存在', () => {
  const broken = [];
  for (const file of ['index.html', 'index-game.html', 'landscape.html']) {
    if (!existsSync(join(ROOT, file))) continue;
    const source = read(file);
    for (const match of source.matchAll(/(?:src|href)\s*=\s*["']((?!https?:|\/\/|data:|#)[^"'?]+)(?:\?[^"']*)?["']/g)) {
      const target = match[1];
      if (!/\.(?:js|mjs|css|json)$/.test(target)) continue;
      if (!existsSync(resolve(ROOT, target.replace(/^\.?\//, '')))) broken.push(`${file} → ${target}`);
    }
  }
  assert.deepEqual(broken, [], `这些资源不存在：${broken.join(' / ')}`);
});
