import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const web = path.resolve(here, '..')
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8')

test('工程区项目与方案合并，兼容旧场景与书签', async () => {
  const { pages, resolveRoute, initialDestinations } = await import('../src/platform/navigation.js')
  assert.deepEqual(pages.filter(p => p.workspace.id === 'twin').map(p => p.label), ['项目与方案', '地图编辑', '巡线建图', '地图绑卡', '小车管理', '信息牌模板', '车身标识模板', '通用设备设计器', '部件库', '方案仿真', '3D 演示'])
  assert.deepEqual(pages.filter(p => p.plan).map(p => p.key), ['mapeditor', 'survey', 'mapbind', 'vehicles', 'signs', 'marks', 'simulation'])
  assert.deepEqual(pages.filter(p => p.group.label === '方案配置').map(p => p.key), ['vehicles', 'signs', 'marks'])
  assert.equal(resolveRoute('#/simulation').page.group.label, '仿真演示')
  assert.deepEqual(initialDestinations(), { collector: '#/monitor', twin: '#/demo', settings: '#/protocol' })
  for (const [input, expected] of [
    ['', '#/monitor'], ['#/unknown', '#/monitor'], ['#/flip', '#/monitor'], ['#demo', '#/demo'],
    ['#/singleline', '#/demo?scene=single'], ['#/demo?scene=single', '#/demo?scene=single'],
    ['#/demo?scene=other', '#/demo'], ['#/projects', '#/projects'], ['#/mapeditor', '#/mapeditor'], ['#/equipment', '#/equipment'], ['#/parts', '#/parts']
  ]) {
    const { page, hash } = resolveRoute(input)
    assert.equal(hash, expected)
    assert.equal(page.workspace.id, expected === '#/monitor' ? 'collector' : 'twin')
  }
})

test('3D 演示页：摩擦线 / 齿轮线顶部切换，保留实例并暂停隐藏场景', () => {
  const hub = read('src/views/DemoHubView.vue')
  assert.match(hub, />摩擦线<\/button>/)
  assert.match(hub, />齿轮线<\/button>/)
  assert.match(hub, /role="tablist"/)
  assert.match(hub, /page="demo"/)
  assert.match(hub, /:active="scene === 'builtin'"/)
  assert.match(hub, /:active="scene === 'single'"/)
  assert.match(hub, /v-show="scene === 'builtin'"/)
  assert.match(hub, /v-show="scene === 'single'"/)
  assert.match(hub, /key === 'singleline'/)
  assert.match(hub, /#\/demo\?scene=single/)
  assert.equal(hub.includes("scene === 'builtin' ? 'builtin' : 'builtin'"), false)
})

test('地图编辑页：承载编辑 / 静态预览 / 当前拼装试运行，地图文档跨页共享', () => {
  const editor = read('src/views/MapEditorView.vue')
  assert.match(editor, /<DemoView page="editor" :section="section"/)
  assert.match(editor, /section: \{ type: String, default: 'mapeditor' \}/)
  assert.match(read('src/App.vue'), /currentMeta\.plan" :is="views\.get\('mapeditor'\)" :key="'plan:' \+ editingId"\s+:section="active"/)
  const demo = read('src/views/DemoView.vue')
  assert.match(demo, /import \{[^}]*\beditMap\b[^}]*\} from '\.\.\/components\/map-editor\/mapDocumentStore\.js'/)
  assert.equal(demo.includes('const editMap = ref(createDefaultMap())'), false)
  assert.match(demo, /const props = defineProps\(\{[\s\S]*?page: \{ type: String, default: 'editor' \}[\s\S]*?active: \{ type: Boolean, default: true \}/)
  assert.match(demo, /const isDemoSurface = computed\(\(\) => props\.page === 'demo'\)/)
  assert.match(demo, /v-if="!isDemoSurface" class="demo-mode"/)
  assert.match(demo, /试运行当前拼装/)
  assert.match(demo, /runSource\.value = 'custom'/)
  assert.match(demo, /if \(!assembled\.value\) \{[\s\S]*?无法试运行当前拼装路线/)
  assert.match(demo, /mode\.value = isDemoSurface\.value \? 'run' : 'edit'/)
  assert.match(demo, /runSource\.value = isDemoSurface\.value \? 'builtin' : 'custom'/)
  assert.match(demo, /if \(!props\.active\) return/)
  assert.match(demo, /watch\(\(\) => props\.active/)
  const store = read('src/components/map-editor/mapDocumentStore.js')
  assert.match(store, /export const editMap = ref\(\[\]\)/)
  assert.match(store, /export function resetEditMap\(\)/)
  assert.equal(store.includes('createDefaultMap'), false, '当前编辑文档不会自动注入示例地图')
  assert.match(demo, /const builtinMap = createDefaultMap\(\)/, '双车演示仍使用自己的内置示例')
  assert.match(demo, /if \(runSource\.value === 'builtin'\) \{\s*buildSceneMap\(builtinMap\)/)
  assert.match(read('src/components/map-editor/MapEditor2D.vue'), /data-new-blank-map @click="createBlankMap"/)
})

test('单模线视图支持 active 暂停：隐藏时保留状态且不推进仿真/绘制', () => {
  const view = read('src/views/SingleModeLineView.vue')
  assert.match(view, /const props = defineProps\(\{\s*active: \{ type: Boolean, default: true \}\s*\}\)/)
  assert.match(view, /if \(!props\.active\) return/)
  assert.match(view, /watch\(\(\) => props\.active/)
})

test('地图编辑只提供提升轨拼装与属性；升降动作保留在部件库', () => {
  const demo = read('src/views/DemoView.vue')
  const editor = read('src/components/map-editor/MapEditor2D.vue')
  for (const source of [demo, editor]) {
    assert.doesNotMatch(source, /data-open-lift-demo|open-lift-demo|openLiftDemo|liftDemoOpen/)
  }
  assert.doesNotMatch(demo, /提升切轨演示|<LiftTrackDemo/)
  assert.match(editor, /提升轨拼装/)
  assert.match(editor, /升降动作可到「部件库」查看/)
  const catalog = read('src/parts-library/catalog.js')
  const models = read('src/parts-library/partModels.js')
  assert.match(catalog, /id: 'track-lift'/)
  assert.match(models, /createLiftTrack\(RAIL_PROFILE/)
  assert.ok(fs.existsSync(path.join(web, 'src/components/map-editor/LiftTrackDemo.vue')))
})

test('双车与单模线 3D 视图启用鼠标锚点缩放并保留距离边界及适配入口', () => {
  const demo = read('src/views/DemoView.vue')
  const single = read('src/views/SingleModeLineView.vue')
  const visuals = read('src/components/track-models/sceneVisuals.js')
  assert.match(demo, /import \{[^}]*\bcreateSceneVisuals\b[^}]*\} from ['"]\.\.\/components\/track-models\/sceneVisuals\.js['"]/)
  assert.match(demo, /\{[^{}]*\bcontrols\b[^{}]*\}\s*=\s*createSceneVisuals\(el\)/)
  for (const [name, source] of [['双车闭环', visuals], ['单模线', single]]) {
    assert.match(source, /controls\.zoomToCursor\s*=\s*true/, `${name} 以鼠标位置锚定滚轮缩放`)
    assert.match(source, /controls\.minDistance\s*=\s*6/, `${name} 保留最近缩放边界`)
    assert.match(source, /controls\.maxDistance\s*=\s*(?:90|180)/, `${name} 保留最远缩放边界`)
  }
  assert.match(demo, /function fitView\(\)/)
  assert.match(single, /function fitView\(view\)/)
  assert.match(single, /controls\.enableDamping\s*=\s*true/)
})
