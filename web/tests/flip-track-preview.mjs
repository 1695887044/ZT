// 仅启动独立原型预览；不修改业务构建，也不监听其它任务遗留的 .build-tmp 临时目录。
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.FLIP_TRACK_PORT || 5187)
const server = await createServer({
  root: webRoot, appType: 'mpa', logLevel: 'info',
  server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/.build-tmp/**', '**/.build-tmp*/**', '**/node_modules/**'] } },
})
await server.listen()
console.log(`单轨翻转独立预览：http://127.0.0.1:${port}/flip-track.html （Ctrl+C 停止）`)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await server.close(); process.exit(0) })
