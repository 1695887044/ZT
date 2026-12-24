<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { drawingProject } from '../../../twin/designDocument.js'
import { getModule, parseMap, worldPaths } from '../../track-models/trackRegistry.js'
import { compileDxf } from './compile.js'
import { vehicleIds } from '../../track-models/lineConfig.js'
import { MAX_DXF_BYTES } from './dxf.js'
import basic from '../../../../../docs/examples/rgv-cad-v1/DEMO-01_R01.dxf?raw'
import mixed from '../../../../../docs/examples/rgv-cad-v1/DEMO-02_R01.dxf?raw'
import curved from '../../../../../docs/examples/rgv-cad-v2/DEMO-03_R01.dxf?raw'

const props = defineProps({ standalone: Boolean, currentCount: Number, dirty:Boolean, createProject:Function })
const emit = defineEmits(['apply','close'])
const panel = ref(), picker = ref(), message = ref(''), name = ref(''), busy = ref(false)
const result = shallowRef(null)
const config = computed(() => result.value?.config)
const created = ref(false), saving = ref(false), saveError = ref('')
const v2 = computed(() => config.value?.spec === 'RGV-CAD-2')
const labels = {station:'工位',rfid:'RFID',qrcode:'二维码',mark:'Mark',photoelectric:'传感器'}
let active = true
onBeforeUnmount(() => { active = false })
async function create() {
  if (saving.value || created.value || !result.value) return
  saving.value = true
  saveError.value = ''
  try {
    await props.createProject(result.value.project, () => active)
    created.value = true
  } catch (err) { saveError.value = err.message }
  finally { saving.value = false }
}
const overview = computed(() => {
  if (!result.value) return null
  const {instances} = parseMap(result.value.map)
  const paths = instances.flatMap(m => worldPaths(m,{physical:true}).map(p=>({
    label:m.id+' · '+m.name, points:p.points, color:getModule(m.moduleId,m.plateId).actions.length ? '#df8826' : m.plateId==='friction' ? '#3271cf' : '#8261c5'
  })))
  const all=paths.flatMap(p=>p.points)
  const xs=all.map(p=>p.x), zs=all.map(p=>p.z)
  const x=Math.min(...xs), z=Math.min(...zs), w=Math.max(...xs)-x, h=Math.max(...zs)-z
  const scale=Math.min(620/Math.max(w,1),180/Math.max(h,1))
  const pos=p=>[340+(p.x-x-w/2)*scale,110+(p.z-z-h/2)*scale]
  return {paths:paths.map(p=>({...p,coords:p.points.map(pos).join(' ')})),
    points:config.value.lines.flatMap(l=>l.points.map(p=>({...p,xy:pos(p)})))}
})
const examples = [
  { title:'单线样图', file:'DEMO-01_R01.dxf', data:basic },
  { title:'双线样图', file:'DEMO-02_R01.dxf', data:mixed },
  { title:'弯轨与坡轨', file:'DEMO-03_R01.dxf', data:curved }
]
onMounted(() => { if (!props.standalone) panel.value.showModal() })
async function load(file) {
  if (!file || busy.value || saving.value) return
  created.value = false
  saveError.value = ''
  result.value = null
  busy.value = true
  name.value = file.name
  message.value = ''
  try {
    if (file.size > MAX_DXF_BYTES) throw new Error('文件超过 8 MB，请单独导出轨道模型空间。')
    if (!/\.dxf$/i.test(file.name)) throw new Error('请在 CAD 中另存为文本 DXF。此处无法直接读取 DWG、图片或 PDF。')
    const data = compileDxf(await file.text())
    result.value = {...data,project:drawingProject(data.config,data.map)}
  } catch (err) {
    message.value = err.message
  } finally {
    busy.value = false
    if (picker.value) picker.value.value = ''
  }
}
function sample(example) { load(new File([example.data], example.file)) }
function download(file, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], {type:'application/octet-stream'}))
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href),1500)
}
function save(key) {
  download(config.value.project + '_' + config.value.revision + '.' + key + '.json',JSON.stringify(result.value[key],null,2))
}
function pos(line,x) { return 32 + (x-line.x) * 616/line.width }
function row(line,z) { return line.pitch ? (z === line.z ? 34 : 92) : 44 }
</script>

<template>
  <component :is="standalone ? 'main' : 'dialog'" ref="panel" class="cad" aria-labelledby="cad-title" @cancel.prevent="!saving && emit('close')">
    <header>
      <div><strong>{{ config?.spec || 'RGV-CAD-1 / 2' }}　·　DXF</strong><h2 id="cad-title">{{ standalone ? 'CAD 轨道建图工具' : '导入 CAD 轨道图' }}</h2></div>
      <button v-if="!standalone" class="link" type="button" data-cad-close :disabled="saving" @click="emit('close')">关闭</button>
    </header>
    <div class="body">
      <input hidden type="file" ref="picker" accept=".dxf" aria-label="轨道 DXF" @change="load($event.target.files[0])" />
      <div class="pick" @dragover.prevent @drop.prevent="load($event.dataTransfer.files[0])">
        <div><b>{{ busy ? '正在校验图纸…' : name || '将一张 DXF 拖放到这里' }}</b><p>模型空间 1:1 · 毫米 · 文本 DXF ≤ 8 MB · 仅在本机解析</p></div>
        <button class="primary" type="button" :disabled="busy" @click="picker.click()">{{ name ? '重新选择' : '选择 DXF' }}</button>
      </div>
      <div class="examples"><span>下载可编辑样图</span>
        <button v-for="e in examples" :key="e.file" type="button" class="link" @click="download(e.file,e.data)">{{ e.title }} ↓</button>
        <button type="button" class="link try" data-cad-demo @click="sample(examples[1])">试读双线样图</button>
        <button type="button" class="link" data-cad-blocks @click="sample(examples[2])">试读图块样图</button>
      </div>
      <p v-if="message" class="error" role="alert">待复核 · {{ message }}</p>
      <div v-if="config" data-cad-result>
        <div class="summary"><b>{{ config.project }}　{{ config.revision }}</b><span>{{ config.lines.length }} 条线路 · {{ vehicleIds(config.lines).length }} 辆车 · {{ result.map.modules.length }} 件轨道 · {{ result.map.signs.boards.length }} 块信息牌</span></div>
        <svg v-if="overview" class="overview" viewBox="0 0 680 220" role="img" aria-label="整图平面布置">
          <polyline v-for="(p,i) in overview.paths" :key="i" :points="p.coords" :stroke="p.color" fill="none" stroke-width="5" stroke-linejoin="round"><title>{{ p.label }}</title></polyline>
          <g v-for="(p,i) in overview.points" :key="'p'+i" :transform="'translate('+p.xy.join(' ')+')'">
            <circle r="5" fill="#008977" stroke="white"/><title>{{ labels[p.kind] }} {{ p.id }}</title>
            <text v-if="p.kind==='station'" y="-9" text-anchor="middle" fill="currentColor">{{p.id}}</text>
          </g>
        </svg>
        <p>全图俯视 · 蓝色为摩擦轨，紫色为齿轮轨，橙色为活动机构。点位按图定位，现场净空和联锁需另行核验。</p>
        <section v-for="l in config.lines" :key="l.id" class="line">
          <div class="summary"><b>{{ l.id }}　{{ l.plateId==='friction' ? '摩擦板 · 摩擦驱动' : '齿轮齿条板 · 齿轮齿条驱动' }}　{{ vehicleIds([l]).join('、') }}</b><strong>{{ l.route.state }} · {{ l.segments.length }} 件</strong></div>
          <template v-if="v2">
            <p>路线 {{ l.route.length }} mm　对接 {{ l.route.connections }} 处</p>
            <details><summary>核对轨段、标高和开放端口</summary>
              <p v-for="s in l.segments" :key="s.module">{{s.module}} · {{getModule(s.type,l.plateId).name}} · 标高 {{ Number(s.y.toFixed(3)) }} mm · 朝向 {{s.yawDeg}}° · 开放 {{s.open.join('、') || '无'}}</p>
            </details>
          </template>
          <template v-else>
          <p v-if="l.pitch">全长 {{ l.width }} mm　中心距 {{ l.pitch }} mm　上右下左　闭环走行 {{ l.route.length }} mm</p>
          <p v-else>轨长 {{ l.route.length }} mm　分段 {{ l.segments.map(s => s.length).join(' + ') }} mm</p>
          <svg :viewBox="'0 0 680 '+(l.pitch ? 126 : 80)" role="img" :aria-label="l.id+' 分段示意图'">
            <g v-for="s in l.segments" :key="s.module">
              <title>{{ s.module }} · {{ s.length }} mm</title>
              <line v-if="s.type==='end-transfer'" :x1="pos(l,s.x)" :x2="pos(l,s.x+s.length)" :y1="s.z===l.z?92:34" :y2="s.z===l.z?92:34" stroke="#de8b28" stroke-width="2" stroke-dasharray="5 3" />
              <line v-if="s.type==='end-transfer'" :x1="pos(l,s.x+s.length/2)" y1="34" :x2="pos(l,s.x+s.length/2)" y2="92" stroke="#de8b28" stroke-width="2" stroke-dasharray="4 4" />
              <line :x1="pos(l,s.x)" :x2="pos(l,s.x+s.length)" :y1="row(l,s.z)" :y2="row(l,s.z)" :stroke="s.type==='end-transfer' ? '#de8b28' : l.pitch ? '#367edc' : '#9163cc'" stroke-width="6" />
              <path :transform="'translate('+pos(l,s.x)+' '+row(l,s.z)+')'" d="M0 -5V5" stroke="currentColor" />
            </g>
            <g v-for="p in l.points" :key="p.kind+p.id" :transform="'translate('+pos(l,p.x)+' '+row(l,p.z)+')'">
              <title>{{ p.id }} · {{ p.module }} +{{ p.offset }} mm</title>
              <template v-if="p.kind==='station'"><circle r="7" fill="#149979"/><text text-anchor="middle" :y="p.id==='P' ? -15 : 25" fill="currentColor">{{ p.id }} {{ p.id==='P'?'取货':'卸货' }}</text></template>
              <path v-else d="M0 -7L7 0 0 7 -7 0Z" fill="#16ac9b" stroke="currentColor" />
            </g>
          </svg>
          </template>
          <details v-if="l.points.length"><summary>查看工位和附件（{{ l.points.length }}）</summary>
            <p v-for="p in l.points" :key="p.kind+p.id">{{ labels[p.kind] }} {{ p.id }}　{{ p.module }} {{ v2 ? (p.kind==='station'?'轨心偏移':p.pathId+' 起点') : '左端起' }} {{ p.offset }} mm {{ p.side==='left'?'左侧':p.side==='right'?'右侧':'' }}</p>
          </details>
        </section>
      </div>
      <ol v-else>
        <li>双击样图的项目块与线路块，修改项目、版次、线号和车号。同线多车在 CAR 里用英文逗号分隔，例 RGV-01,RGV-03。车号全图唯一，RFID 在本线唯一。</li>
        <li>RGV-CAD-1 适用于水平端头横移闭环及销齿直轨往返。按实际尺寸修改 LINE 端点。</li>
        <li>RGV-CAD-2 用图块表示弯轨、坡轨和切轨。填写型号、标高、参数及开放端口，附件指定宿主与里程。</li>
      </ol>
    </div>
    <footer v-if="config">
      <p v-if="standalone">项目文件可在「项目管理 → 导入项目」中打开。配置清单供设计核对。</p>
      <template v-else>
        <p v-if="currentCount || dirty">替换会重建地图和信息牌，清空原负载与运行绑定，可撤销。新建项目会单独保存{{dirty?'，保留当前未保存的编辑':'并打开 3D'}}。</p>
        <p v-else>生成地图只在当前方案中预览。新建项目会在项目库单独保存 {{config.project}} / {{config.revision}}，不切换采集。</p>
        <p v-if="created" role="status">已新建 {{config.project}}，可在项目管理中打开。当前编辑已保留。</p>
        <p v-if="saveError" class="error" role="alert">{{saveError}}</p>
      </template>
      <div class="actions">
        <button type="button" data-cad-config @click="save('config')">下载配置清单</button>
        <button type="button" data-cad-map :class="{ primary:standalone }" @click="save('map')">下载地图 JSON</button>
        <button type="button" data-cad-project :class="{primary:standalone}" @click="save('project')">下载项目</button>
        <template v-if="!standalone">
          <button type="button" data-cad-create :disabled="saving||created" @click="create">{{saving?'保存中…':created?'已新建':'新建项目'}}</button>
          <button type="button" data-cad-apply :disabled="saving" @click="emit('apply',result.map)">{{ currentCount ? '替换当前地图' : '生成地图' }}</button>
          <button type="button" data-cad-preview :disabled="saving" class="primary" @click="emit('apply',result.map,true)">{{currentCount?'替换并预览 3D':'生成并预览 3D'}}</button>
        </template>
      </div>
    </footer>
  </component>
</template>

<style scoped>
.cad { box-sizing:border-box; width:min(760px,95vw); max-height:92dvh; color:var(--text,#182b45); background:var(--bg-elev,#fff); border:1px solid var(--line,#dbe4ee); padding:0; border-radius:16px; margin:auto; font:14px/1.6 'Microsoft YaHei',sans-serif; box-shadow:0 14px 50px #1025421c; }
.cad[open],main.cad { display:flex; flex-direction:column }
main.cad { margin:4vh auto }
.cad::backdrop { background:#14233877 }
header,footer { flex:none; padding:16px 24px }
header,.summary,.pick,.examples,.actions { display:flex; align-items:center; gap:8px 14px; flex-wrap:wrap; justify-content:space-between }
.body { min-height:0; overflow:auto; padding:2px 24px 18px }
h2 { font-size:22px; margin:0; font-weight:650 }
strong { color:var(--accent,#2162bd); font-size:13px }
p,ol,.examples,.summary span { font-size:13px; color:var(--text-2,#49627c); margin:4px 0 }
ol { line-height:2; padding-left:18px }
.pick { padding:17px; border:1px dashed var(--accent,#3672cc); border-radius:10px; background:var(--accent-soft,#eff6ff); overflow-wrap:anywhere }
.pick div { min-width:0; flex:1 }
button { padding:7px 13px; border:1px solid var(--line,#c9d6e4); border-radius:7px; cursor:pointer; font:inherit; font-size:13px; background:transparent; color:inherit }
button:hover { border-color:var(--accent,#2468ca) }
.primary { color:white; border-color:#215bc3; background:#215bc3 }
.primary:hover { background:#174cae }
.link { color:var(--accent,#245cbb); border:none; padding:4px 0 }
.link:hover { text-decoration:underline }
.try { margin-left:auto }
.examples { justify-content:flex-start; margin:10px 0 18px }
.error { padding:10px; background:#e8615816; color:var(--danger,#c2332b); overflow-wrap:anywhere }
.line { border:1px solid var(--line,#dbe4ee); background:var(--bg-subtle,#f7f9fc); margin:8px 0; padding:12px 16px; border-radius:10px }
svg { display:block; width:100%; font:14px sans-serif }
details { font-size:13px; overflow-wrap:anywhere }
summary { cursor:pointer; color:var(--accent,#215bc3) }
footer { border-top:1px solid var(--line,#dbe4ee) }
footer p { margin:0 0 8px }
.actions { justify-content:flex-end; gap:6px }
.overview { background:var(--bg-subtle,#f6f9fc); border-radius:10px; margin:8px 0 4px; max-height:194px }
.summary { overflow-wrap:anywhere }
.actions button { padding:7px 10px }
button:disabled { cursor:default; opacity:.6 }
@media(max-height:590px) { .cad[open],main.cad { overflow:auto } .body { flex:none; overflow:visible } }
@media(max-width:580px) { header,footer,.body { padding-left:12px; padding-right:12px } button { padding:6px 8px } .try { margin:0 } .line { padding:8px } }
</style>
