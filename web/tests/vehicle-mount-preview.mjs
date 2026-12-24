import { build } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
// 在 web 下构建部件库单文件预览，直接使用与正式页面相同的 Vue 入口。
const out = '../docs/code-changes/assets/2026-12-23-unified-mounts'
await mkdir(out, { recursive: true })
const result = await build({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: { write:false, minify:'esbuild', rollupOptions:{output:{inlineDynamicImports:true}},
    lib:{entry:'tests/vehicle-mount-entry.js',name:'Vehicles',formats:['iife']} }
})
const output = [result].flat()[0].output
const css = output.find(item => item.fileName.endsWith('.css')).source
const js = output.find(item => item.type === 'chunk').code.replaceAll('</script', '<' + String.fromCharCode(92) + '/script')
const html = [
 '<!doctype html><html lang="zh-CN" data-theme="light"><head><meta charset="utf-8">',
 '<meta name="viewport" content="width=device-width,initial-scale=1">',
 '<title>五款小车 · 安装板与负载</title><style>',css,
 'body {padding:clamp(10px,2vw,24px);background:#f5f7fb} #app{height:auto} #app .parts-page{max-width:1580px;margin:0 auto}',
 '#app .parts-stage{height:clamp(360px,calc(100dvh - 408px),980px)}',
 '@media(max-width:630px){#app .parts-stage{height:44dvh;min-height:300px}}',
 '</style></head><body><main id="app"></main><script>',js,'</script></body></html>'
].join(String.fromCharCode(10))
await writeFile(out + '/五款小车安装板与负载.html',html)
console.log(Buffer.byteLength(html))
