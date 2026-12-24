// 用项目已有的 Three.js 和模型工厂构建可从 file:// 打开的离线单页。
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const base = fileURLToPath(new URL('.', import.meta.url))
const read = path => readFile(resolve(base, path), 'utf8')
const out = resolve(base, '../../../output/读写卡方案')
const { outputFiles } = await build({
  absWorkingDir: base, entryPoints: ['app.mjs'], bundle: true, format: 'iife',
  platform: 'browser', target: ['edge110'], minify: true, charset: 'utf8',
  legalComments: 'inline', write: false
})
const notice = (await read('../../node_modules/three/LICENSE')).replace('three.js authors',
  'three.js authors\nQR Code Generator for JavaScript, Copyright (c) 2009 Kazuhiko Arase')
const readStyles = await read('../../src/survey/style.css')
const template = await read('../../src/survey/template.html')
const html = (await read('index.html'))
  .replace('<!-- survey -->', () => template)
  .replace('/* styles */', () => readStyles)
  .replace('/* app */', () => ('/*\n' + notice + '\n*/\n' + outputFiles[0].text).replace(/<\/script/gi, '<\\/script'))
await mkdir(out, { recursive: true })
const file = resolve(out, 'RFID巡线建图3D仿真.html')
await writeFile(file, html, 'utf8')
console.log(file, Math.round(Buffer.byteLength(html) / 1024) + ' KiB')
