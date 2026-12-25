import { makeWebVisuZip } from './package.js'
import viewerRuntimeUrl from '../../.build-tmp/webvisu/ViewerRuntime.js?url'

export async function downloadWebVisu(model, plugins=[]) {
  const name=model.name
  const response = await fetch(viewerRuntimeUrl, { cache: 'no-store' })
  if (!response.ok) throw new Error('WebVisu 3D 运行时文件不可用，请先构建平台前端。')
  const bytes = makeWebVisuZip(model, await response.text(), plugins)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = (name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || 'RGV') + '_WebVisu.zip'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
