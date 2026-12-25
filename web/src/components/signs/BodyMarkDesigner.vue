<template>
  <Teleport to="body">
    <dialog ref="dialog" class="marks" aria-label="车身标识设计" @cancel.prevent="requestClose" @keydown.stop="keyDown">
      <header class="row"><strong>{{ templateMode ? '编辑标识模板' : '车身标识设计' }}</strong><span>{{ scope }}</span>
        <div class="row push"><button class="btn ghost" @click="requestClose" :disabled="busy">取消</button><button class="btn primary" :disabled="busy" data-mark-apply @click="apply">应用配置</button></div>
      </header>
      <div v-if="error || saveError || message" :role="error || saveError ? 'alert' : 'status'" class="message" :class="{error:error || saveError}">{{ error || saveError || message }}</div>
      <div class="workspace">
        <aside v-if="templateMode" class="targets">
          <label>模板名称<input v-model="name" aria-label="车身标识模板名称" maxlength="48" data-mark-template-name /></label>
          <p>{{ uses ? '此模板已关联 ' + uses + ' 个面，修改后将同步更新。' : '保存后请到小车管理的设备显示中选择安装面引用。' }}</p>
          <h3>版面预览</h3>
          <MarkGraphic v-if="items.length" :items="items" :images="draft.images" />
          <p>按车外视角设计。可用于不同车型的主头和副头。</p>
        </aside>
        <aside v-else class="targets">
          <label>目标车辆<select v-model="vehicle" aria-label="标识车辆" :disabled="busy" @change="choose('mainFront')">
            <option v-for="v of cars" :key="v.id" :value="v.id">{{ v.name || v.id }} · {{ kinds[v.kind] }}</option>
          </select></label>
          <h3>车头与朝向</h3>
          <div class="faces">
            <button v-for="key of faces" :key="key" :data-mark-face="key" :disabled="busy" :aria-pressed="key === face" @click="choose(key)">
              <span>{{ faceName(key) }}</span>
              <MarkGraphic v-if="itemsAt(key).length" :items="itemsAt(key)" :images="draft.images" />
              <small v-else>空白</small>
            </button>
          </div>
          <p v-if="linked">该面引用了「{{ linked.name }}」。单独修改会解除此面引用。要同步更新，请编辑共享模板。</p>
          <div v-if="!preview" class="copy-options">
            <h3>复制当前面</h3>
            <select v-model="destination" aria-label="复制范围">
              <option value="opposite">同一车头的另一面</option>
              <option v-for="key in faces.filter(k => k !== face && k !== opposite)" :key="key" :value="key">{{ faceName(key) }}</option>
              <option v-if="faces.length > 2" value="car">本车其余各面</option>
              <option v-if="cars.length > 1" value="same">其他车辆的相同面</option>
              <option v-if="cars.length > 1" value="fleet">全部车辆的所有面</option>
            </select>
            <button class="btn ghost" :disabled="!items.length || busy" data-mark-copy @click="duplicate">复制设计</button>
            <p>复制后，各面可独立修改。</p>
            <div class="row" v-if="undo"><button class="link" @click="restore">撤销上次复制或导入</button></div>
          </div>
        </aside>
        <section class="workbench" :class="{wide:preview}">
          <div class="row toolbar">
            <template v-if="!preview">
              <button class="btn small ghost" data-mark-logo :disabled="busy" @click="upload(false)">＋ Logo</button>
              <button class="btn small ghost" data-mark-text @click="add('text')">＋ 文字</button>
              <button class="btn small ghost" data-mark-line @click="add('line')">＋ 色块</button>
            </template>
            <strong v-else>{{ car.name || vehicle }} · {{ faceName(face) }}</strong>
            <button class="btn small ghost push" data-mark-preview :disabled="busy" @click="preview=!preview">{{ preview ? '返回编辑' : '3D 预览' }}</button>
          </div>
          <div class="stage">
            <VehicleMarkPreview v-if="preview" :car="car" :face="face" :doc="draft" />
            <MarkEditor v-else :kind="car.kind" :face="face" :items="items" :images="draft.images" :selected="selected" @select="selected = $event" @move="move" @error="error = $event" />
          </div>
          <div class="row meta"><b>{{ templateMode ? '通用版面' : faceName(face) }}</b><span>132 × 44 mm</span><span class="push">{{ preview ? '拖动旋转，滚轮缩放' : '拖动定位，拉右下角缩放' }}</span></div>
          <p>{{ mapMode ? '标识随地图存档。应用后请保存方案、保存地图或导出 JSON。' : '应用后保存在当前浏览器，仅用于此场景。' }}</p>
        </section>
        <aside v-if="!preview" class="properties">
          <h3>图层属性</h3>
          <select v-model="selected" aria-label="标识图层">
            <option value="">选择图层 · {{ items.length }}</option>
            <option v-for="(i,n) in items" :value="i.id" :key="i.id">{{ n+1 }} · {{ i.type === 'logo' ? 'Logo' : i.type === 'line' ? '色块' : i.text || '文字' }}</option>
          </select>
          <template v-if="item">
            <template v-if="item.type === 'text'">
              <label>显示文字<input ref="textInput" data-mark-name maxlength="100" v-model="item.text" placeholder="公司名称或车号"></label>
              <div class="row"><label>字号上限<input type="number" min="8" max="160" :value="item.font" @change="number('font',$event)"></label>
                <label>对齐<select v-model="item.align"><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>
              </div>
            </template>
            <div v-if="item.type !== 'logo'" class="row"><label>颜色<input type="color" v-model="item.color"></label>
              <label v-if="item.type === 'text'" class="row bold"><input type="checkbox" v-model="item.bold">加粗</label></div>
            <button v-else class="btn small ghost" :disabled="busy" @click="upload(true)">替换 Logo</button>
            <div class="values"><label v-for="(name,k) of coords" :key="k">{{ name }} mm<input type="number" step="0.25" min="0" :data-mark-value="k" :value="item[k]/4" @change="number(k,$event)"></label></div>
            <div class="row"><button class="btn small ghost" @click="reorder(true)">置顶</button><button class="btn small ghost" @click="reorder(false)">置底</button><button class="link push" @click="remove">删除</button></div>
            <p>左上角为原点。{{ item.type === 'logo' ? 'Logo 等比放入选区。' : item.type === 'text' ? '长文字自动缩小以适应选区。' : '' }}方向键微调。</p>
          </template>
          <p v-else>添加 Logo、公司名称或车号。可用色块绘制底色和分隔线。支持 PNG、JPG、WebP，单张不超过 5 MB。</p>
          <h3>跨项目复用</h3>
          <div class="row"><button class="btn small ghost" data-mark-import :disabled="busy" @click="templateFile.click()">导入模板</button><button class="btn small ghost" data-mark-export :disabled="busy || !items.length" @click="download">{{ templateMode ? '导出模板' : '导出本面' }}</button></div>
          <p>模板包含当前面的图片和文字，导入后可继续编辑。</p>
        </aside>
      </div>
      <input ref="file" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="onLogo">
      <input ref="templateFile" type="file" hidden accept=".json" @change="onImport">
    </dialog>
  </Teleport>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { clamp, copy, fitItem, nextId } from './signModel.js'
import { FACES, MARK_AREA, addImage, emptyMarks, exportMark, faceKeys, importMark, markItems, pruneMarks, putMark, validateMarks } from './bodyMarks.js'
import { loadLogo, readLogo } from './markCanvas.js'
import MarkEditor from './MarkEditor.vue'
import MarkGraphic from './MarkGraphic.vue'
import VehicleMarkPreview from './VehicleMarkPreview.vue'
const props = defineProps({ cars: Array, scope: String, initial: String, initialFace: String, doc: Object, mapMode: Boolean,
  templateMode: Boolean, templateName: String, uses: Number, otherNames: Array, saveError: String })
const emit = defineEmits(['close','apply'])
const kinds = { dual: '双头', single: '单头', gear: '齿轮单头', hoist: '倒吊', side: '侧挂式' }
const coords = { x: 'X', y: 'Y', w: '宽', h: '高' }
const dialog = ref(), file = ref(), templateFile = ref(), textInput = ref()
const preview = ref(false), busy = ref(false), error = ref(''), message = ref('')
const draft = ref(copy(props.doc || emptyMarks())), vehicle = ref(props.initial || props.cars[0].id)
const name = ref(props.templateName || '')
const original = JSON.stringify(draft.value)
function requestClose() {
  if (busy.value) return
  if ((name.value !== (props.templateName || '') || JSON.stringify(draft.value) !== original) && !window.confirm('放弃尚未应用的标识修改吗？')) return
  emit('close')
}
const car = computed(() => props.cars.find(c => c.id === vehicle.value) || props.cars[0])
const faces = computed(() => faceKeys(car.value.kind)), face = ref(faces.value.includes(props.initialFace) ? props.initialFace : 'mainFront')
const faceName = key => faces.value.length === 2 ? FACES[key].slice(2) : FACES[key]
const itemsAt = key => markItems(draft.value, vehicle.value, key)
const items = computed(() => itemsAt(face.value))
const linked = computed(() => {
  const row = draft.value.faces.find(f => f.vehicle === vehicle.value && f.face === face.value)
  return draft.value.templates?.find(t => t.id === row?.templateId)
})
const selected = ref(''), item = computed(() => items.value.find(i => i.id === selected.value))
const destination = ref('opposite'), opposite = computed(() => face.value.endsWith('Front')
  ? face.value.replace('Front','Back') : face.value.replace('Back','Front'))
const undo = shallowRef()
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
function notify(text = '') { error.value = ''; message.value = text }
function choose(key) {
  face.value = key
  selected.value = ''
  destination.value = 'opposite'
  notify()
}
function move(patch) {
  if (!item.value) return
  Object.assign(item.value, patch)
  fitItem(item.value, MARK_AREA)
}
function number(key, e) {
  const n = e.target.valueAsNumber
  if (Number.isFinite(n)) {
    if (key === 'font') item.value.font = clamp(Math.round(n),8,160)
    else move({ [key]: n*4 })
  }
  e.target.value = item.value[key] / (key === 'font' ? 1 : 4)
}
function add(type, image) {
  notify()
  if (items.value.length >= 24) { error.value = '每面最多 24 个图层。'; return }
  const id = nextId(items.value,'i')
  const hasLogo = items.value.some(i => i.type === 'logo'), hasText = items.value.some(i => i.type === 'text')
  const style = type === 'logo' ? { image, x: 12, y: 28, w: 120, h: 120 }
    : type === 'line' ? { x: 24, y: 139, w: 480, h: 6, color: '#1285ad' }
    : { x: hasLogo ? 148 : 16, y: hasText ? 118 : 46, w: hasLogo ? 368 : 496, h: hasText ? 44 : 84,
        text: hasText ? vehicle.value : '公司名称', font: hasText ? 32 : 58, color: '#153d69', align: 'center', bold: true }
  if (type === 'logo' && !hasLogo) {
    for (const i of items.value) if (i.type === 'text' && i.x === 16 && i.w === 496) Object.assign(i, { x: 148, w: 368 })
  }
  putMark(draft.value, vehicle.value, face.value, [...items.value, { id, type, ...style }])
  selected.value = id
  if (type === 'text') nextTick(() => { textInput.value?.focus(); textInput.value?.select() })
}
function remove() {
  if (!item.value) return
  items.value.splice(items.value.indexOf(item.value),1)
  selected.value = ''
  notify()
}
function reorder(top) {
  const list = items.value, i = item.value
  list.splice(list.indexOf(i),1)
  if (top) list.push(i)
  else list.unshift(i)
}
function keyDown(e) {
  if (!item.value || preview.value || e.target.closest('input,select,textarea')) return
  if (e.key === 'Delete') return remove()
  const delta = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] }[e.key]
  if (delta) { e.preventDefault(); move({ x: item.value.x + delta[0], y: item.value.y + delta[1] }) }
}
let replacement
function upload(replace) {
  replacement = replace ? item.value : null
  file.value.click()
}
async function readFile(e, consume) {
  const data = e.target.files[0]
  if (!data) return
  e.target.value = ''
  busy.value = true
  notify()
  try { await consume(data) }
  catch (err) { error.value = err.name === 'Error' ? err.message : '文件无法读取，请检查格式和内容。' }
  finally { busy.value = false }
}
function onLogo(e) {
  readFile(e, async data => {
    const src = await readLogo(data)
    const id = addImage(draft.value, src)
    if (replacement) replacement.image = id
    else add('logo', id)
  })
}
function saveUndo(targets) {
  undo.value = targets.map(([id, key]) => [id, key, copy(markItems(draft.value, id, key))])
}
function restore() {
  for (const entry of undo.value) putMark(draft.value, ...entry)
  selected.value = ''
  undo.value = null
  notify('已恢复原设计。')
}
function duplicate() {
  const mode = destination.value
  const targets = []
  for (const v of props.cars) {
    const same = v.id === vehicle.value
    for (const key of faceKeys(v.kind)) {
      if (same && key === face.value) continue
      if (mode === 'fleet' || (mode === 'same' && key === face.value) ||
          (same && (mode === 'car' || key === (mode === 'opposite' ? opposite.value : mode)))) targets.push([v.id,key])
    }
  }
  if (!targets.length) return notify('其他车辆没有这个车头。')
  saveUndo(targets)
  for (const [id,key] of targets) putMark(draft.value,id,key,items.value)
  notify('已复制到 ' + targets.length + ' 个面。应用配置后生效。')
}
function download() {
  const data = exportMark(draft.value,vehicle.value,face.value)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], { type:'application/json' }))
  a.download = '车身标识-' + (props.templateMode ? name.value.trim() || '模板' : vehicle.value + '-' + faceName(face.value)) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href),1000)
}
function onImport(e) {
  readFile(e,async data => {
    if (data.size > 2500000) throw new Error('标识模板过大，请检查文件。')
    const doc = importMark(JSON.parse(await data.text()))
    await Promise.all(doc.images.map(loadLogo))
    const ids = new Map(doc.images.map(row => [row.id,addImage(draft.value,row.src)]))
    const imported = doc.faces[0].items
    for (const i of imported) if (i.type === 'logo') i.image = ids.get(i.image)
    saveUndo([[vehicle.value,face.value]])
    putMark(draft.value,vehicle.value,face.value,imported)
    selected.value = ''
    notify('已导入当前面，其他面保持原样。')
  })
}
async function apply() {
  busy.value = true
  try {
    if (props.templateMode) {
      if (!name.value.trim()) throw Error('请填写模板名称。')
      if (props.otherNames?.includes(name.value.trim())) throw Error('已经有同名模板，请使用其他名称。')
      if (!items.value.length) throw Error('请添加文字、Logo 或色块。')
    }
    const data = copy(draft.value)
    const changed = data.faces.filter(f => f.templateId && JSON.stringify(f.items) !== JSON.stringify(markItems(props.doc, f.vehicle, f.face)))
    if (changed.length && !window.confirm('本次修改将解除 ' + changed.length + ' 个面的模板引用，改用单独设计。其他引用保持不变。继续吗？')) return
    for (const row of changed) delete row.templateId
    const next = validateMarks(pruneMarks(data),props.cars)
    await Promise.all(next.images.map(loadLogo))
    emit('apply',next,name.value.trim())
  } catch (err) { error.value = err.name === 'Error' ? err.message : '请检查 Logo 图片。' }
  finally { busy.value = false }
}
</script>
<style scoped>
.marks{width:min(1160px,96vw);height:min(740px,94dvh);max-height:none;max-width:none;padding:0;border:1px solid var(--line);border-radius:16px;color:var(--text);background:var(--surface);box-shadow:0 20px 70px #06152f44;overflow:hidden;font-size:13px}
.marks[open]{display:flex;flex-direction:column}.marks::backdrop{background:#08152b8a}
.row{display:flex;align-items:center;gap:8px}.push{margin-left:auto}.marks header{gap:14px;padding:14px 18px;border-bottom:1px solid var(--line);color:var(--muted)}header strong{font-size:17px;color:var(--text)}
.workspace{display:grid;grid-template-columns:226px minmax(0,1fr) 246px;flex:1;min-height:0}
.marks aside,.workbench{display:flex;flex-direction:column;gap:12px;padding:16px;overflow:auto;min-width:0}
.marks aside>*{flex-shrink:0}.workbench{background:var(--bg-subtle);border-inline:1px solid var(--line)}.wide{grid-column:2/-1}
.marks h3{margin:0;font-size:14px}.marks h3:not(:first-child){border-top:1px solid var(--line);margin-top:4px;padding-top:14px}
.marks p,.marks label,.meta,header span{line-height:1.55;font-size:12px;margin:0;color:var(--muted)}.meta b{color:var(--text)}
.marks label:not(.row){display:grid;gap:5px;min-width:0;grid-template-columns:minmax(0,1fr)}.row label{flex:1}.bold{padding-top:20px}.marks .btn{white-space:nowrap}
.marks select,.marks input:not([type=checkbox],[hidden]){display:block;width:100%;min-width:0;min-height:34px;border:1px solid var(--line-strong);background:var(--surface);color:var(--text);font:inherit;font-size:13px;padding:6px 8px;border-radius:7px;box-sizing:border-box}
.marks select{appearance:auto}.marks input[type=color]{padding:3px;cursor:pointer}.marks input[type=checkbox]{accent-color:var(--accent)}.values{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.faces{display:grid;gap:8px}.faces button{display:grid;grid-template-columns:minmax(62px,auto) 1fr;align-items:center;gap:8px;height:56px;border:1px solid var(--line);border-radius:9px;background:var(--surface);padding:8px 10px;color:var(--text);font-size:13px;cursor:pointer}
.faces button[aria-pressed=true],.faces button:hover{background:var(--accent-soft);color:var(--accent-text);border-color:var(--accent);font-weight:600}
.faces small,.faces canvas{background:#eef2f6;border-radius:4px}.faces small{font-weight:400;line-height:30px;color:#657386}.toolbar,.meta{flex-wrap:wrap}
.stage{position:relative;flex:1;min-height:240px;display:grid;place-items:center;border:1px solid var(--line);border-radius:12px;background-color:var(--bg);background-image:radial-gradient(var(--line-strong) 1px,transparent 1px);background-size:16px 16px;overflow:hidden}
.link{background:none;color:var(--accent-text);border:none;font-size:12px;cursor:pointer;padding:3px}.message{padding:7px 16px;color:var(--accent-text);background:var(--accent-soft)}.message.error{color:var(--danger-text,#c33636)}
.copy-options{display:grid;gap:10px;padding-top:14px;border-top:1px solid var(--line)}
.copy-options select{min-width:0}.toolbar .btn,.copy-options .btn,.properties .btn{border:1px solid var(--line-strong);background:var(--surface);color:var(--text-2)}
.toolbar .btn:hover,.copy-options .btn:hover,.properties .btn:hover{color:var(--accent-text);border-color:var(--accent)}
.toolbar [data-mark-preview]{color:var(--accent-text);border-color:var(--accent-border);background:var(--accent-soft)}
.stage{container-type:size}.stage :deep(.sheet){width:min(91%,121cqh,590px)}
@media(max-width:950px){
  .workspace{grid-template-columns:repeat(2,minmax(0,1fr));overflow:auto}.marks aside{overflow:visible}.workbench{grid-column:1/-1;grid-row:1;min-height:460px}
  .faces{grid-template-columns:1fr 1fr}.faces button{display:flex;flex-direction:column;justify-content:center;height:auto}.faces canvas,.faces small{width:min(92px,100%)}.targets:only-of-type{grid-column:1/-1}
}
@media(max-width:570px){
  .marks header{padding:10px;gap:4px}header span{display:none}.marks .btn{font-size:12px;padding:6px 9px}.workbench,.marks aside{padding:12px}.row{gap:5px}.toolbar .btn{padding:5px 6px}.meta .push{margin-left:0}
  .workspace{display:flex;flex-direction:column}.workspace>*{flex-shrink:0}
  .marks aside.targets{display:contents}.targets h3{display:none}.marks .targets>label:not(.row){margin:10px 12px 0;grid-template-columns:auto 1fr;align-items:center;gap:10px}
  .targets .faces{margin:10px 12px 0;grid-template-columns:repeat(4,1fr);gap:4px}.faces button{padding:5px 2px;gap:3px;font-size:12px}.faces small,.faces canvas{height:22px;line-height:22px;max-width:66px}
  .copy-options{order:3;margin:0 12px 12px}.copy-options h3{display:block}.workbench{margin-top:10px;min-height:360px}.marks .wide{min-height:400px}.stage{min-height:62vw}
}
</style>
