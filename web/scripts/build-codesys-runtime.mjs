import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, rm, writeFile } from 'node:fs/promises'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 由主构建的 ?url 引用生成带内容哈希的文件，热更新时保留旧页面使用的资源。
const output = path.join(root, '.build-tmp', 'webvisu')
await build({
  root,
  configFile: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), 'process.env': '{}' },
  publicDir: false,
  plugins: [vue()],
  build: {
    target: 'es2018',
    outDir: output,
    emptyOutDir: false,
    minify: 'esbuild',
    sourcemap: false,
    lib: {
      entry: path.join(root, 'src', 'codesys', 'runtimeEntry.js'),
      name: 'RgvWebVisuRuntime',
      formats: ['iife'],
      fileName: () => 'ViewerRuntime.js',
      cssFileName: 'ViewerRuntime'
    },
    rollupOptions: { output: { inlineDynamicImports: true } }
  }
})
const jsPath = path.join(output, 'ViewerRuntime.js')
const cssPath = path.join(output, 'ViewerRuntime.css')
const [runtime, css] = await Promise.all([readFile(jsPath, 'utf8'), readFile(cssPath, 'utf8')])
await writeFile(jsPath, 'window.process = window.process || { env: {} };' + runtime + '\nwindow.RgvWebVisuRuntime.installStyles(' + JSON.stringify(css) + ');\n', 'utf8')
await rm(cssPath)
// 清理旧版脚本生成的固定名称副本，避免 Vite 再把它复制进网页包。
await rm(path.join(root, 'public', 'assets', 'ViewerRuntime.js'), { force: true })
process.stdout.write('Built .build-tmp/webvisu/ViewerRuntime.js\n')
