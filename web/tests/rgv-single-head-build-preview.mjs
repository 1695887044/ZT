import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const entry = join(here, 'rgv-single-head-preview.mjs')
const templatePath = join(here, 'rgv-single-head-preview.template.html')
const outputPath = join(here, 'rgv-single-head-preview.html')
const placeholder = '/*__PREVIEW_BUNDLE__*/'

const template = await readFile(templatePath, 'utf8')
if (!template.includes(placeholder)) {
  throw new Error(`模板缺少内联脚本占位符：${placeholder}`)
}

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  write: false,
  charset: 'utf8'
})

const bundle = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const html = template.replace(placeholder, () => bundle)
await writeFile(outputPath, html, 'utf8')

console.log(JSON.stringify({
  output: outputPath,
  templateBytes: Buffer.byteLength(template),
  bundleBytes: Buffer.byteLength(bundle),
  htmlBytes: Buffer.byteLength(html),
  externalScriptSrc: /<script[^>]+\bsrc\s*=/i.test(html),
  externalStylesheet: /<link[^>]+\brel\s*=\s*["']stylesheet["']/i.test(html)
}, null, 2))
