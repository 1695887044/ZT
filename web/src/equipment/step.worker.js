import createReader from 'occt-import-js'
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url'
import { fromStep } from './document.mjs'

self.onmessage = async ({ data }) => {
  try {
    const wasm = await fetch(wasmUrl)
    if (!wasm.ok) throw Error('未加载 STEP 解析器')
    const reader = await createReader({ wasmBinary: new Uint8Array(await wasm.arrayBuffer()) })
    const cad = reader.ReadStepFile(new Uint8Array(data), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: .002, angularDeflection: .45 })
    self.postMessage({ parts: fromStep(cad) })
  } catch (e) { self.postMessage({ error: e.message || 'STEP 文件解析失败' }) }
}
