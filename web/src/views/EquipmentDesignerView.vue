<template>
  <div class="equipment-workspace">
  <section class="studio" :class="{wide}">
    <DesignBar hide-speed :allow-web-visu="false" />
    <input ref="open" hidden type="file" accept=".json" @change="importFile($event,false)" />
    <input ref="step" hidden type="file" accept=".step,.stp" @change="importFile($event,true)" />
    <div v-if="message" class="message" :class="{warning}" role="status">
      <span>{{ message }}</span><button @click="message=''" aria-label="关闭提示"><Icon name="close" /></button>
    </div>
    <div class="desk">
      <EquipmentTree :items="data.items" :model="model" :index="index" :busy="busy" v-model:step-mode="stepMode"
        @choose="choose" @add="add" @append="append" @example="example" @open="open.click()" @export="saveItem" @step="step.click()" />
      <div class="center">
        <div class="toolbar" role="group" aria-label="三维编辑与视图">
          <div v-if="item" class="tool-group" role="group" aria-label="编辑">
            <button v-for="(name,key) in tools" :key="key" :aria-label="name" :title="name" :aria-pressed="tool===key && !pick && !viewAxis" @click="setTool(key)">
              <Icon :name="key" /><span>{{ name }}</span>
            </button>
          </div>
          <div v-if="item" class="tool-group pick-tools" role="group" aria-label="运动副拾取">
            <button :aria-pressed="pick?.kind==='slide'" @click="beginPick('slide')"><Icon name="plane" />拾取平面</button>
            <button :aria-pressed="pick?.kind==='rotate'" @click="beginPick('rotate')"><Icon name="axis" />拾取圆轴</button>
          </div>
          <div class="tool-group view-tools">
            <button aria-label="全景" title="全景" @click="stage.fit()"><Icon name="fit" /><span>全景</span></button>
            <button aria-label="聚焦" :disabled="!item" @click="stage.fit(true,index)" :title="part?'聚焦所选零件':'聚焦整台设备'"><Icon name="focus" /><span>聚焦</span></button>
            <button :title="wide?'还原布局':'展开画布'" :aria-label="wide?'还原布局':'展开画布'" :aria-pressed="wide" @click="wide=!wide"><Icon :name="wide?'restore':'expand'" /></button>
          </div>
        </div>
        <div v-if="assembling || lastDrag" class="row drag-bar">
          <label v-if="assembling" class="magnet"><input type="checkbox" v-model="snap" @change="stage.paint()" />吸附</label>
          <small v-if="assembling && snap">5 mm / 15°</small>
          <button v-if="lastDrag" class="link" @click="undoDrag">撤销拖动</button>
        </div>
        <div v-if="pick || viewAxis" class="row pick-bar">
          <template v-if="candidate">
            <div class="result"><b>{{ candidate.label }} · {{ model.parts[candidate.index].name }}</b>
              <small>轴向 {{ formatVector(candidate.axis) }} · 轴心 {{ formatVector(candidate.pivot) }} mm</small>
            </div>
            <button class="btn small primary" @click="applyPick">{{ pick.id?'更新运动副':pick.kind==='slide'?'创建移动副':'创建转动副' }}</button>
          </template>
          <span v-else-if="pick">{{ pick.id?'重选 '+model.joints.find(j=>j.id===pick.id)?.name:'新建'+(pick.kind==='slide'?'移动副':'转动副') }} · 请点击当前设备的{{ pick.kind==='slide'?'平面':'圆柱侧壁或圆形端面' }}</span>
          <span v-else>{{ viewAxis.name }} · 轴向 {{ formatVector(viewAxis.axis) }} · 轴心 {{ formatVector(viewAxis.pivot) }} mm</span>
          <button class="btn small" @click="setTool('select')">{{ pick?'取消拾取':'隐藏轴' }}</button>
        </div>
        <div class="scene" :class="{picking:pick}">
          <div ref="canvas" class="viewport"></div>
          <SignLayer v-if="data.signs" ref="signLayer" :doc="data.signs" :targets="signDevices" :resolve="resolveSign" :mm="1" auto-pick />
          <div v-if="demo" class="demo" data-sign-obstacle>
            <b>双台交接示例</b><button class="btn small" @click="commit(clone(data))">加入方案</button>
          </div>
          <div v-if="!item" class="empty">请添加设备或打开交接示例</div>
          <small class="caption" data-sign-obstacle v-if="assembling">{{ part?.name || model.name }} · {{ item.kind==='load' && !part ? '调整顶板上的背负机构' : '拖动彩色手柄' }} · Esc 取消</small>
          <small class="caption" data-sign-obstacle v-else-if="item">{{ demo ? '示例未加入方案 · 编辑示例会将其加入草稿' : '左键旋转 · 右键平移 · 滚轮缩放' }}</small>
        </div>
        <section class="run" aria-label="仿真预览">
          <div class="row run-tools">
            <button v-if="hasPreview" class="run-toggle" :aria-expanded="!folded" aria-controls="preview-options" @click="folded=!folded">
              <Icon name="down" />{{ flowOpen ? '流程预览' : '动作预览' }}
            </button>
            <b v-else>动作预览</b>
            <select aria-label="仿真模式" :value="data.mode" @change="mode($event.target.value)"><option value="rule">规则仿真</option><option value="physics">物理仿真</option></select>
            <button v-if="demo && !flowOpen" class="btn small primary" :disabled="!!poseIssues.size" @click="handoff">
              <Icon :name="running || flowState.status==='paused' ? 'stop' : 'play'" />{{ running || flowState.status==='paused' ? '停止交接' : '演示交接' }}
            </button>
            <template v-if="!flowOpen">
              <button class="btn small" :disabled="!axes.length || locked || !!poseIssues.size" :title="!axes.length?'添加运动副后可循环动作':''" @click="play=!play;paused=false;stage.invalidate()">{{ play?'结束循环':'循环动作' }}</button>
              <button class="btn small" :disabled="editing" @click="togglePause">{{ paused?'继续':'暂停' }}</button>
              <button class="btn small" @click="reset">仿真复位</button>
            </template>
            <template v-else-if="wide">
              <button v-if="running" class="btn small primary" @click="pauseFlow">暂停</button>
              <button v-else class="btn small primary" :disabled="!data.flow?.length" @click="runFlow()">{{ flowState.status==='paused'?'继续':'运行流程' }}</button>
              <button class="btn small" @click="reset">仿真复位</button>
            </template>
            <button v-if="editing || flowOpen" class="btn small" @click="openFlow(false)">手动预览</button>
          </div>
          <div v-if="wide && flowOpen && flowState.error" role="alert" class="flow-error">{{ flowState.error }}</div>
          <div id="preview-options" v-if="hasPreview" v-show="!folded">
            <div v-if="axes.length" class="axes">
              <div v-for="{r,j,issue,current} in axes" :key="r.model.id+j.id" class="axis">
                <label :title="r.model.name+' · '+j.name">{{ j.name }}</label>
                <input type="range" :disabled="locked" :aria-label="j.name" :min="j.lo" :max="j.hi" step="0.1" :value="current" @input="pose(r,j,$event.target.valueAsNumber)" />
                <input type="number" :disabled="locked" :aria-label="j.name+'数值'" :min="j.lo" :max="j.hi" step="any" :aria-invalid="!!issue" :value="issue?.attempt ?? current" @change="pose(r,j,$event.target.valueAsNumber)" />
                <small>{{ j.kind==='slide'?'mm':'°' }}</small>
                <div v-if="issue" class="axis-issue row" role="alert">
                  <span>{{ issue.message }}，仍在 {{ current }} {{ issue.unit }}。</span>
                  <button v-if="issue.boundary!=null" class="btn small" @click="pose(r,j,issue.boundary)">使用{{ issue.label }} {{ issue.boundary }} {{ issue.unit }}</button>
                  <button class="btn small ghost" @click="poseIssues.delete(j)">恢复原值</button>
                </div>
              </div>
            </div>
            <template v-if="materials.length">
              <div class="row material-tools">
                <div class="row">
                  <select v-model="material" aria-label="操作物料"><option v-for="m in materials" :key="m.id" :value="m.id">{{ m.name }}</option></select>
                  <select v-if="!flowOpen && loads.length" v-model="arm" aria-label="抓取机构"><option v-for="m in loads" :key="m.id" :value="m.id">{{ m.name }}</option></select>
                  <template v-if="!flowOpen">
                    <button class="btn small" :disabled="locked || !arm || !!poseIssues.size" @click="operate('pick')">抓取</button>
                    <button class="btn small" :disabled="locked || !arm || !!poseIssues.size" @click="operate('release')">松开</button>
                  </template>
                </div>
                <div v-if="!flowOpen && slots.some(s=>s.power)" class="row">
                  <select v-model="target" aria-label="输送目标"><option value="">选择目标料位</option><option v-for="s in slots.filter(s=>s.power)" :key="s.id" :value="s.id">{{ s.label }}</option></select>
                  <button class="btn small" :disabled="locked || !!poseIssues.size" @click="operate('convey')">输送</button>
                </div>
              </div>
              <output>{{ summary }}</output>
            </template>
            <small v-if="editing">装配和拾取使用零位，已暂停仿真。点「选择」或「手动预览」退出。</small>
            <small v-else-if="flowOpen">运行从装配零位开始。可暂停后单步检查抓取、交接和输送。</small>
            <small v-else-if="demo">先将左右伸缩调至 350 mm 抓取，再调至 −350 mm 松开。可向对接台 2 的料位 2 输送。</small>
            <small v-else>{{ materials.length ? (data.mode==='rule'?'松开时若无可用料位，物料保持原位。':'按料件包围盒与台体、地面求解碰撞。') : '' }}结构编辑会复位预览。</small>
          </div>
        </section>
      </div>
      <aside class="panel" aria-label="属性与动作流程">
        <div class="tabs">
          <button :aria-pressed="!flowOpen" @click="openFlow(false)">{{ part?'零件属性':'设备属性' }}</button>
          <button :aria-pressed="flowOpen" @click="openFlow(true)">动作流程{{ data.flow?.length?' · '+data.flow.length:'' }}</button>
        </div>
        <FlowEditor v-if="flowOpen" :items="data.items" :flow="data.flow || []" :state="flowState"
          @change="setFlow" @run="runFlow()" @pause="pauseFlow" @step="runFlow(true)" @reset="reset" />
        <div v-else-if="item" class="inspector" :key="active+'-'+index+'-'+revision">
          <template v-if="part">
            <div class="row part-parent">
              <button class="link" title="返回设备属性" @click="choose(active)"><Icon name="back" /><span>{{ model.name }}</span></button>
              <small>零件 {{ index+1 }} / {{ model.parts.length }}</small>
            </div>
            <div class="row"><input :value="part.name" aria-label="零件名称" @change="change(r=>r.model.parts[index].name=$event.target.value)" /><input type="color" aria-label="颜色" :value="dim.tint" @change="shape({tint:$event.target.value})" /></div>
            <Coordinates v-if="part.primitive" label="尺寸 XYZ · mm" :value="dim.size" @change="shape({size:$event})" />
            <Coordinates label="零件中心 XYZ · mm" :value="dim.center" @change="shape({center:$event})" />
            <Coordinates label="零件旋转 XYZ · °" :value="dim.rotation" @change="shape({rotation:$event})" />
            <label>刚体分组<select aria-label="刚体分组" :value="part.joint" @change="change(r=>r.model.parts[index].joint=$event.target.value)"><option v-for="j in groups" :key="j.id" :value="j.id">{{ j.name }}</option></select></label>
            <div class="row"><button class="btn small" @click="duplicate">复制零件</button><button class="link danger" @click="change(r=>r.model.parts.splice(index,1))">移除零件</button></div>
          </template>
          <template v-else>
            <div class="row identity">
              <Icon :name="item.kind" /><b>{{ kinds[item.kind] }}</b><small :title="model.id">{{ model.id.slice(-12) }}</small>
              <button class="link danger" @click="removeItem">移除</button>
            </div>
            <label>设备名称<input aria-label="设备名称" maxlength="70" :value="model.name" @change="change(r=>r.model.name=$event.target.value)" /></label>
            <div v-if="!demo" class="sign-row">
              <span>信息牌</span>
              <SignReference :target="{ key:'equipment:'+model.id, name:model.name }" :disabled="locked || busy" />
            </div>
            <template v-if="item.kind==='load'">
              <label>安装车型<select aria-label="安装车型" :value="model.host" @change="setHost($event.target.value)"><option v-for="(h,key) in hosts" :key="key" :value="key">{{ h.label }}</option></select></label>
              <small>顶板上表面 {{ model.installation.width }} × {{ model.installation.length }} mm · 需人工核对适配</small>
              <small>加入方案后，在 3D 演示的「负载插件」中选择该模型并绑定变量。</small>
              <button class="btn small" @click="liftExample">追加升降回转叉台示例</button>
            </template>
            <template v-if="item.kind==='dock'">
              <label>停车工位<input aria-label="停车工位" list="stations" :value="item.station" @change="change(r=>r.station=$event.target.value)" /></label>
              <datalist id="stations"><option v-for="s in stationNames" :key="s" :value="s" /></datalist>
              <label>台型<select aria-label="台型" :value="item.drive" @change="change(r=>r.drive=$event.target.value)"><option v-for="(v,k) in drives" :value="k" :key="k">{{ v }}</option></select></label>
              <label v-if="item.drive!=='fixed'">输送速度 · mm/s<input type="number" :value="item.speed" @change="change(r=>r.speed=$event.target.valueAsNumber)" /></label>
            </template>
            <template v-if="item.kind==='material'">
              <label>质量 · kg<input type="number" step="any" :value="item.mass" @change="change(r=>r.mass=$event.target.valueAsNumber)" /></label>
              <label>初始位置<select aria-label="初始位置" :value="item.slot" @change="change(r=>r.slot=$event.target.value)"><option value="">自由放置</option><option v-for="s in slots" :key="s.id" :value="s.id">{{ s.label }}</option></select></label>
            </template>
            <div class="pose" v-if="!item.slot">
              <Coordinates label="位置 XYZ · mm" :value="item.position" @change="change(r=>r.position=$event)" />
              <Coordinates label="姿态 XYZ · °" :value="item.rotation" @change="change(r=>r.rotation=$event)" />
            </div>
            <details>
              <summary>装配原点与朝向</summary>
              <Coordinates label="安装偏移 XYZ · mm" :value="model.installation.offset" @change="change(r=>r.model.installation.offset=$event)" />
              <label>原模型朝上方向<select :value="model.installation.up.join(',')" @change="setUp($event.target.value)"><option v-for="(axis,key) in up" :key="key" :value="axis.join(',')">{{ key }}</option></select></label>
              <label>水平旋转 °<input type="number" :value="model.installation.yaw" @change="change(r=>r.model.installation.yaw=$event.target.valueAsNumber)" /></label>
            </details>
            <details v-if="item.grip" open>
              <summary>抓取点</summary>
              <Coordinates label="物料底面中心 · mm" :value="item.grip.point" @change="change(r=>r.grip.point=$event)" />
              <label>随动组<select aria-label="抓取点随动组" :value="item.grip.joint" @change="change(r=>r.grip.joint=$event.target.value)"><option v-for="j in groups" :key="j.id" :value="j.id">{{ j.name }}</option></select></label>
            </details>
            <template v-if="item.slots">
              <details v-for="(s,i) in item.slots" :key="s.id">
                <summary>{{ s.name }} · {{ occupied[s.id] || '空闲' }}</summary>
                <label>料位名<input :value="s.name" aria-label="料位名" @change="change(r=>r.slots[i].name=$event.target.value)" /></label>
                <Coordinates label="承接点 XYZ · mm" :value="s.point" @change="change(r=>r.slots[i].point=$event)" />
                <Coordinates label="宽 / 高度容差 / 深 · mm" :axes="['宽','高度容差','深']" :value="s.size" @change="change(r=>r.slots[i].size=$event)" />
                <label>随动组<select aria-label="料位随动组" :value="s.joint" @change="change(r=>r.slots[i].joint=$event.target.value)"><option v-for="j in groups" :key="j.id" :value="j.id">{{ j.name }}</option></select></label>
                <button class="link danger" @click="change(r=>r.slots.splice(i,1))">移除料位</button>
              </details>
              <button class="btn small" @click="change(r=>r.slots.push(slot(r.slots.length+1)))">＋ 添加料位</button>
            </template>
          </template>
          <div class="row joint-title"><b>运动副</b><button class="btn small" @click="joint('slide')">＋ 移动副</button><button class="btn small" @click="joint('rotate')">＋ 转动副</button></div>
          <details v-for="(j,i) in model.joints" :key="j.id">
            <summary>{{ j.name }} · {{ j.lo }} ~ {{ j.hi }} {{ j.kind==='slide'?'mm':'°' }}</summary>
            <div class="row">
              <button class="btn small" @click="showAxis(j)">{{ viewAxis?.id===j.id?'隐藏轴':'显示轴' }}</button>
              <button class="btn small" @click="beginPick(j.kind,j.id)">重选轴</button>
              <button class="btn small" @click="axis(i,{axis:j.axis.map(n=>-n)})">反向</button>
            </div>
            <label>运动副名称<input aria-label="运动副名称" :value="j.name" @change="axis(i,{name:$event.target.value})" /></label>
            <label>父级<select :value="j.parent" @change="axis(i,{parent:$event.target.value})"><option v-for="g in groups.filter(g=>g.id!==j.id)" :key="g.id" :value="g.id">{{ g.name }}</option></select></label>
            <Coordinates label="轴向 XYZ" :value="j.axis" @change="axis(i,{axis:$event})" />
            <Coordinates v-if="j.kind==='rotate'" label="轴心 XYZ · mm" :value="j.pivot" @change="axis(i,{pivot:$event})" />
            <div class="row"><label v-for="k in ['lo','hi']" :key="k">{{ k==='lo'?'下限':'上限' }}<input type="number" :value="j[k]" @change="axis(i,{[k]:$event.target.valueAsNumber})" /></label></div>
            <button class="link danger" @click="removeAxis(j)">移除运动副</button>
          </details>
          <small>限位需包含零位。选中零件，再指定其刚体分组。</small>
        </div>
        <small v-else class="no-selection">添加设备后可在这里编辑属性。</small>
      </aside>
    </div>
  </section>
  </div>
</template>
<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowReactive, shallowRef, watch } from 'vue'
import SignLayer from '../components/signs/SignLayer.vue'
import SignReference from '../components/signs/SignReference.vue'
import { keepTargets } from '../components/signs/signModel.js'
import { equipmentTargets, itemSigns, importItemSigns } from '../equipment/signs.js'
import DesignBar from '../twin/DesignBar.vue'
import { equipment, motion } from '../twin/editorSession.js'
import { propertySigns, equipmentPropertyTargets, propertyDraft, propertyTemplate, applyTemplate, withPropertyDraft } from '../twin/propertyModels.js'
import { editMap } from '../components/map-editor/mapDocumentStore.js'
import { downloadText } from '../api.js'
import EquipmentTree from '../equipment/EquipmentTree.vue'
import Icon from '../equipment/DesignerIcon.vue'
import FlowEditor from '../equipment/FlowEditor.vue'
import { axisIssue, createRunner, validateFlow } from '../equipment/flow.js'
import { lockOrigin } from '../equipment/assembly.js'
import Coordinates from '../equipment/Coordinates.vue'
import { createStage } from '../equipment/stage.js'
import { hosts, blank, validate } from '../equipment/document.mjs'
import { clone, drives, empty, kinds, readEquipment, uid } from '../equipment/model.js'
import { dimensions, reshape } from '../equipment/parts.js'
import { newItem, primitive, sample, slot } from '../equipment/templates.js'
import lift from '../equipment/lift.json'

const up = { '+Y':[0,1,0], '+Z':[0,0,1], '+X':[1,0,0], '−Y':[0,-1,0], '−Z':[0,0,-1], '−X':[-1,0,0] }
const wide=ref(false), folded=ref(false)
const stepMode=ref('append'), flowOpen=ref(false)
const idle=()=>({status:'idle',index:0,elapsed:0,stepElapsed:0,error:''})
const flowState=shallowRef(idle()), running=computed(()=>flowState.value.status==='running')
const tools={select:'选择',translate:'移动',rotate:'旋转'}
const tool=ref('select'), snap=ref(true), pick=shallowRef(null), candidate=shallowRef(null), viewAxis=shallowRef(null)
const assembling=computed(()=>tool.value!=='select')
const editing=computed(()=>assembling.value || !!pick.value || !!viewAxis.value)
const locked=computed(()=>editing.value || flowOpen.value || running.value || flowState.value.status==='paused')
const lastDrag=shallowRef(null)
let runner
const canvas=ref(), open=ref(), step=ref(), message=ref(''), warning=ref(false), busy=ref(false)
const play=ref(false), paused=ref(false), poses=ref({}), active=ref(''), index=ref(-1), revision=ref(0)
const data=shallowRef(equipment.value || sample()), demo=computed(()=>!equipment.value)
const item=computed(()=>data.value.items.find(r=>r.model.id===active.value)), model=computed(()=>item.value?.model)
const part=computed(()=>model.value?.parts[index.value]), dim=computed(()=>part.value && dimensions(part.value))
const groups=computed(()=>[{id:'fixed',name:'固定组'},...model.value.joints])
const poseIssues=shallowReactive(new Map())
const axes=computed(()=>data.value.items.flatMap(r=>r.model.joints.map(j=>({r,j,
  issue:poseIssues.get(j),current:poses.value[r.model.id]?.[j.id] ?? 0
}))))
const stationNames=computed(()=>editMap.value.filter(m=>m.station).map(m=>m.lineId+'/'+m.station.key))
const materials=computed(()=>data.value.items.filter(r=>r.kind==='material').map(r=>r.model))
const hasPreview=computed(()=>axes.value.length || materials.value.length || editing.value || flowOpen.value)
const loads=computed(()=>data.value.items.filter(r=>r.kind==='load').map(r=>r.model))
const slots=computed(()=>data.value.items.flatMap(r=>r.slots?.map(s=>({ id:s.id,label:r.model.name+' / '+s.name,power:r.drive!=='fixed' })) || []))
const material=ref(''), arm=ref(''), target=ref(''), summary=ref(''), occupied=shallowRef({})
let stage, worker
const signLayer=ref()
const signDevices=computed(()=>propertySigns(equipmentTargets(data.value.items),demo.value ? null : motion.value))
const resolveSign=t=>{
  const resolved=stage?.resolveSign(t)
  if (resolved && !demo.value) resolved.values={...t.initial,...resolved.values}
  return resolved
}
function tell(text,err=false) { message.value=text; warning.value=err }
function clearPick() { pick.value=null; candidate.value=null; viewAxis.value=null }
function choose(id,i=-1) {
  clearPick()
  active.value=id; index.value=i
  if (!item.value || item.value.slot && i===-1) tool.value='select'
  stage?.paint()
}
function sync(sim) {
  const current={}
  for (const s of slots.value) {
    const b=sim.occupant(s.id)
    if (b) current[s.id]=(b.moving?'预留 · ':'')+materials.value.find(m=>m.id===b.id)?.name
  }
  occupied.value=current
  const b=sim.boxes.get(material.value)
  if (!b) { summary.value=''; return }
  const state=b.held?'已抓取':b.moving?'输送中':slots.value.find(s=>s.id===b.slot)?.label || '未占料位'
  summary.value=b.id.slice(-6)+' · '+state+' · XYZ '+sim.bottom(b).toArray().map(Math.round).join(' / ')+' mm'
}
function show(next, id=active.value, zoom=false, i=index.value) {
  stage.rebuild(next,zoom)
  runner=null; flowState.value=idle()
  tool.value='select'
  data.value=next
  poseIssues.clear()
  play.value=false; paused.value=false; poses.value={}
  const selected=next.items.find(r=>r.model.id===id) || next.items[0]
  choose(selected?.model.id || '',selected?.model.parts[i] ? i : -1)
  if (!materials.value.some(m=>m.id===material.value)) material.value=materials.value[0]?.id || ''
  if (!loads.value.some(m=>m.id===arm.value)) arm.value=loads.value[0]?.id || ''
  if (!slots.value.some(s=>s.id===target.value)) target.value=''
  sync(stage.sim)
}
function commit(next,id=active.value,zoom=false,i=index.value) {
  try {
    if (next.signs) next={...next,signs:keepTargets(next.signs,equipmentTargets(next.items))}
    const clean=readEquipment(next)
    show(clean,id,zoom,i)
    equipment.value=clean
    lastDrag.value=null
    tell('')
    return true
  } catch(e) { revision.value++; tell(e.message,true); return false }
}
function reset() {
  try { show(data.value); tell('') } catch(e) { tell(e.message,true) }
}
function change(fn,i=index.value,recenter=false) {
  const next=clone(data.value)
  try {
    const row=next.items.find(r=>r.model.id===active.value)
    fn(row)
    if (recenter) delete row.model.installation.origin
    else lockOrigin(item.value,row)
    return commit(next,active.value,false,i)
  }
  catch(e) { revision.value++; tell(e.message,true) }
}
function setUp(value) {
  change(r=>r.model.installation.up=value.split(',').map(Number),index.value,true)
}
function add(kind, override, imported) {
  flowOpen.value=false
  const next=demo.value ? empty() : clone(data.value)
  const row=override || newItem(kind,next.items.filter(r=>r.kind===kind).length+1)
  next.items.push(row)
  if (imported?.signs) importItemSigns(next,imported.item,row,imported.signs)
  let updated
  if (imported?.properties) {
    const [owner]=equipmentPropertyTargets(equipmentTargets([row]))
    const draft=applyTemplate(propertyDraft(motion.value,owner),owner,imported.properties)
    updated=withPropertyDraft(motion.value,owner,draft)
  }
  if (commit(next,row.model.id,true,-1) && updated) motion.value=updated
}
function liftExample() {
  const r=newItem('load',demo.value?1:loads.value.length+1)
  r.model={...clone(lift),id:r.model.id}
  r.grip={joint:'axis2',point:[0,158,0]}
  add('load',r)
}
function example() {
  if (!demo.value && data.value.items.length && !confirm('用交接示例替换当前草稿中的设备？已保存的版本会保留。')) return
  commit(sample(),'',true,-1)
}
function removeItem() {
  if (!confirm('从草稿移除「'+model.value.name+'」？')) return
  const next=clone(data.value)
  next.items=next.items.filter(r=>r.model.id!==active.value)
  commit(next,'',true,-1)
}
function setHost(key) {
  change(r=>{ r.model.host=key; const {width,length}=hosts[key]; Object.assign(r.model.installation,{width,length}) })
}
function append(type) {
  change(r=>r.model.parts.push(primitive(type==='box'?'方体':'圆柱',[60,35,60],[0,50,0],0x4983bc,'fixed',type)),model.value.parts.length)
}
function shape(opts) { change(r=>r.model.parts[index.value]=reshape(r.model.parts[index.value],opts)) }
function duplicate() {
  const pos=dim.value.center.slice()
  pos[0]+=dim.value.size[0]+10
  change(r=>{ const p=reshape(clone(part.value),{center:pos}); p.name+=' 副本'; r.model.parts.push(p) },model.value.parts.length)
}
function joint(kind,geometry={},partIndex=index.value) {
  return change(r=>{
    const id='axis'+(++r.model.serial)
    r.model.joints.push({id,name:(kind==='slide'?'移动副 ':'转动副 ')+r.model.serial,kind,parent:'fixed',axis:[0,1,0],pivot:[0,0,0],lo:0,hi:kind==='slide'?100:90,...geometry})
    if (r.model.parts[partIndex]) r.model.parts[partIndex].joint=id
  },partIndex)
}
function axis(i,patch) { return change(r=>Object.assign(r.model.joints[i],patch)) }
function removeAxis(j) {
  change(r=>{
    r.model.joints=r.model.joints.filter(a=>a.id!==j.id)
    for (const a of r.model.joints) if (a.parent===j.id) a.parent=j.parent
    for (const a of [...r.model.parts,...(r.slots||[]),r.grip]) if (a?.joint===j.id) a.joint=j.parent
  })
}
function mode(value) {
  const next={...data.value,mode:value}
  if (demo.value) { show(next); tell('') } else commit(next)
}
function setTool(value) {
  if (value!=='select' && !part.value && item.value?.slot) {
    tell('物料已绑定料位，请先改为自由放置或选择单个零件。',true)
    return
  }
  if (flowOpen.value || !editing.value && value!=='select') reset()
  flowOpen.value=false
  clearPick()
  tool.value=value
  tell('')
  stage.paint()
}
function dragItem(row) {
  const previous={data:data.value,demo:demo.value,id:active.value,index:index.value}
  const mode=tool.value
  const items=data.value.items.map(r=>r.model.id===row.model.id ? row : r)
  if (commit({...data.value,items})) {
    lastDrag.value=previous
    tool.value=mode
  }
  stage.paint()
}
function undoDrag() {
  const prev=lastDrag.value
  show(prev.data,prev.id,false,prev.index)
  equipment.value=prev.demo ? undefined : prev.data
  lastDrag.value=null
  tell('已撤销上一次拖动')
}
function beginPick(kind,id='') {
  flowOpen.value=false
  reset()
  pick.value={kind,id}
}
function showAxis(j) {
  const hide=viewAxis.value?.id===j.id
  reset()
  if (!hide) { viewAxis.value=j; stage.paint() }
}
const formatVector=v=>v.map(x=>Number(x.toFixed(3))).join(' / ')
function picked(value) { candidate.value=value; tell('') }
function applyPick() {
  const {id,kind}=pick.value, {axis:direction,pivot,index:i}=candidate.value
  const patch={axis:direction,pivot}
  const ok=id ? axis(model.value.joints.findIndex(j=>j.id===id),patch) : joint(kind,patch,i)
  if (ok) {
    viewAxis.value=id ? model.value.joints.find(j=>j.id===id) : model.value.joints.at(-1)
    stage.paint()
    tell(id?'已更新轴向和轴心，原刚体分组不变。':'已将拾取的零件加入新运动副，请核对父级和限位。')
  }
}
function openFlow(value) {
  if (value===flowOpen.value && !editing.value) return
  reset()
  flowOpen.value=value
}
function setFlow(flow) {
  try {
    const next={...data.value,flow:validateFlow(flow,data.value.items)}
    if (runner) show(next)
    else data.value=next
    equipment.value=next
    lastDrag.value=null
    tell('')
  } catch(e) { tell(e.message,true) }
}
function runFlow(single=false) {
  try {
    if (!runner || flowState.value.status!=='paused') {
      show(data.value)
      runner=createRunner(data.value.flow,data.value.items,{
        sim:stage.sim,
        pose(id,joint,value) { (poses.value[id] ||= {})[joint]=value }
      })
    }
    paused.value=false
    flowState.value=single ? runner.single() : runner.run()
    tell('')
  } catch(e) { tell(e.message,true) }
}
function advance(dt) {
  const state=runner.step(dt)
  flowState.value=state
  if (state.status==='running') return
  paused.value=state.status!=='done' || flowOpen.value
  if (state.error && !flowOpen.value) tell(state.error,true)
  else if (state.status==='done' && !flowOpen.value) tell('已将同一件物料从右台移到左台，并送至第二个料位。')
  return state.status
}
function pauseFlow() {
  flowState.value=runner.pause()
  paused.value=true
}
function togglePause() {
  if (running.value) pauseFlow()
  else if (flowState.value.status==='paused') runFlow()
  else { paused.value=!paused.value; stage.invalidate() }
}
function handoff() {
  if (running.value || flowState.value.status==='paused') reset()
  else runFlow()
}
function pose(r,j,val) {
  if (locked.value) return
  play.value=false
  const issue=axisIssue(j,val)
  if (issue) {
    poseIssues.set(j,{...issue,attempt:Number.isFinite(val)?val:''})
    return
  }
  poseIssues.delete(j)
  const values=poses.value[r.model.id] ||= {}
  values[j.id]=val
  stage.invalidate()
}
function operate(action) {
  try {
    if (poseIssues.size) throw Error('请先更正运动副的目标值')
    if (play.value || paused.value || locked.value) throw Error('请先结束循环或继续预览')
    const result=stage.sim[action](material.value,action==='pick'?arm.value:action==='convey'?target.value:'')
    tell(result || (action==='pick'?'已抓取，可调节运动副移送物料':'正在输送'))
  } catch(e) { tell(e.message,true) }
  stage.invalidate(); sync(stage.sim)
}
function saveItem() {
  const copy=clone(item.value)
  if (copy.kind==='material') copy.slot=''
  const [owner]=equipmentPropertyTargets(equipmentTargets([copy]))
  const draft=propertyDraft(demo.value ? null : motion.value,owner)
  const properties=draft.model.length || draft.instance.length || draft.name
    ? propertyTemplate(draft,owner,draft.name || copy.model.name.slice(0,60)) : undefined
  downloadText(copy.model.name+'.equipment.json',JSON.stringify({format:'rgv-equipment/1',item:copy,properties,signs:itemSigns(copy,data.value.signs)}))
}
async function importFile(event,isStep) {
  const file=event.target.files[0]
  event.target.value=''
  if (!file || busy.value) return
  const start=data.value, selected=active.value
  busy.value=true
  try {
    if (isStep) {
      const append=stepMode.value==='append'
      if (!append && !confirm('替换当前设备的零件并清空原运动副？')) return
      const buffer=await file.arrayBuffer()
      const parts=await new Promise((resolve,reject)=>{
        worker=new Worker(new URL('../equipment/step.worker.js',import.meta.url),{type:'module'})
        worker.onmessage=({data})=>data.error ? reject(Error(data.error)) : resolve(data.parts)
        worker.onerror=()=>reject(Error('无法解析 STEP 文件，请检查模型和浏览器。'))
        worker.postMessage(buffer,[buffer])
      })
      if (start!==data.value || selected!==active.value) throw Error('当前设备已切换，请重新导入')
      change(r=>{
        if (append) r.model.parts.push(...parts)
        else {
          r.model.parts=parts; r.model.joints=[]
          if (r.grip) r.grip.joint='fixed'
          for (const s of r.slots || []) s.joint='fixed'
        }
      },append?model.value.parts.length:0,!append)
      if (!warning.value) { stage.fit(true); tell('已导入 '+parts.length+' 件，单位为 mm。请核对坐标和刚体分组。') }
    } else {
      const fileData=JSON.parse(await file.text())
      if (data.value!==start) throw Error('草稿已切换，请重新打开')
      const r=fileData.format==='rgv-equipment/1'?fileData.item:{...newItem('load'),model:validate(fileData),grip:{point:[0,0,0],joint:'fixed'}}
      const clean=readEquipment({...empty(),items:[r]}).items[0]
      if (!demo.value && data.value.items.some(x=>x.model.id===clean.model.id)) {
        clean.model.id=blank('副本').id
        clean.model.name=clean.model.name.slice(0,66)+' 副本'
      }
      for (const s of clean.slots||[]) s.id=uid()
      add(clean.kind,clean,fileData.format==='rgv-equipment/1'?fileData:null)
    }
  } catch(e) { tell('导入失败，已保留原设计。'+e.message,true) }
  finally { busy.value=false; worker?.terminate(); worker=null }
}
watch(equipment,next=>{
  if (next!==data.value && stage) {
    // 引用信息牌只变更显示数据，保持当前选择、视角和仿真姿态。
    if (next?.items === data.value.items) {
      data.value=next
      lastDrag.value=null
      stage.invalidate()
      return
    }
    flowOpen.value=false
    lastDrag.value=null
    show(next || sample(),'',true,-1)
    tell('')
  }
})
onMounted(()=>{
  try {
    stage=createStage(canvas.value,()=>({
      active:active.value,index:index.value,poses:poses.value,play:play.value,mode:data.value.mode,
      paused:paused.value || editing.value || flowOpen.value && !running.value,
      tool:tool.value,snap:snap.value,pick:pick.value,viewAxis:viewAxis.value,
      running:running.value
    }),{updateSigns:c=>signLayer.value?.update(c),status:sync,select:choose,commit:dragItem,picked,report:text=>tell(text,true),advance})
    show(data.value,'',true,-1)
  } catch(e) { tell('三维预览初始化失败。'+e.message,true) }
})
onBeforeUnmount(()=>{ runner=null; worker?.terminate(); stage?.dispose() })
</script>
<style scoped>
/* 与地图共用紧凑页头和外边距，内部列宽取决于导航栏之外的实际空间。 */
.equipment-workspace { container:studio / inline-size }
.studio {
  display:flex; flex-direction:column; min-width:0;
  height:calc(100dvh - 68px); min-height:520px; font-size:13px; color:var(--text-2);
  border:1px solid var(--line); border-radius:10px; background:var(--surface); overflow:hidden;
}
.studio :deep(.design-bar) { flex:none; padding:9px 14px; gap:8px 16px }
.studio :deep(.design-bar .path) { flex:1 1 190px; flex-wrap:nowrap }
.studio :deep(.design-bar .path :is(a,strong)) { text-overflow:ellipsis; white-space:nowrap; overflow:hidden }
.studio :deep(.design-bar .path span) { white-space:nowrap }
.desk {
  display:grid; flex:1; min-height:0; grid-template-rows:minmax(0,1fr);
  grid-template-columns:clamp(214px,15cqi,264px) minmax(0,1fr) clamp(282px,23cqi,350px);
}
.row,.message,.toolbar,.tool-group,.toolbar button,.run-toggle,.link,.magnet,.demo {
  display:flex; align-items:center; min-width:0; gap:7px;
}
.row { flex-wrap:wrap }
.message { justify-content:space-between; padding:6px 12px; background:var(--ok-soft); color:var(--ok-text); overflow-wrap:anywhere; border-bottom:1px solid var(--line); max-height:16dvh; overflow:auto }
.warning { background:var(--warn-soft); color:var(--warn-text) }
.message button,.toolbar button,.tabs button,.run-toggle,.link {
  color:inherit; background:transparent; border:0; padding:0; font:inherit; white-space:nowrap;
}
.message button { display:grid; place-items:center; padding:4px }
button:focus-visible,summary:focus-visible { outline:2px solid var(--accent); outline-offset:-2px }
b { font-weight:600; color:var(--text) }
small { display:block; color:var(--muted); font-size:12px; line-height:1.55; overflow-wrap:anywhere }
input:not([hidden]),select { min-width:0; max-width:100%; height:31px; font-size:12.5px; padding:4px 8px; border-radius:6px; font-variant-numeric:tabular-nums }
select { padding-right:24px; text-overflow:ellipsis }
.link { font-size:12px; color:var(--accent-text); padding-block:4px }
.link:hover { text-decoration:underline }
.danger { color:var(--err-text); margin-left:auto }

/* 工具栏和仿真栏均在画布之外，拾取时不覆盖模型。 */
.center { container:stage / inline-size; display:flex; flex-direction:column; min-height:0; min-width:0; overflow:auto; scrollbar-width:thin }
.toolbar,.tabs { min-height:46px; flex:none; border-bottom:1px solid var(--line) }
.toolbar { padding:7px 12px; gap:8px; flex-wrap:wrap }
.tool-group { gap:2px }
.pick-tools { border-left:1px solid var(--line); padding-left:8px }
.view-tools { margin-left:auto }
.toolbar button { padding:0 8px; height:31px; gap:5px; justify-content:center; border-radius:6px; font-size:12.5px }
.toolbar button:hover,.tabs button:hover,.run-toggle:hover { background:var(--bg-hover) }
.toolbar button[aria-pressed=true] { background:var(--accent-soft); color:var(--accent-text); font-weight:600 }
.toolbar button:disabled { opacity:.5; cursor:default }
.toolbar svg { flex:none; width:16px; height:16px }
.pick-bar,.drag-bar { padding:6px 12px; border-bottom:1px solid var(--line); font-size:12px; background:var(--accent-soft); overflow-wrap:anywhere }
.pick-bar > :first-child { flex:1; min-width:120px }
.drag-bar .link { margin-left:auto }
.magnet input[type=checkbox] { height:15px; width:15px; margin:0; accent-color:var(--accent) }
.scene { flex:1 1 auto; position:relative; isolation:isolate; min-height:225px; background:radial-gradient(ellipse at 50% 30%,var(--surface),var(--bg)) }
.picking .viewport { cursor:crosshair }
.viewport { position:absolute; inset:0 }
.viewport :deep(canvas) { display:block }
.demo,.caption { position:absolute; left:12px; max-width:calc(100% - 24px); border-radius:6px; background:var(--overlay-bg) }
.demo { top:12px; gap:12px; padding:4px 4px 4px 10px; font-size:12px; box-shadow:var(--shadow-sm); z-index:4 }
.demo .btn { color:var(--accent-text); border-color:var(--accent-border) }
.caption { bottom:8px; padding:3px 6px; pointer-events:none; font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.empty { position:absolute; inset:45% 10px auto; text-align:center; color:var(--muted); pointer-events:none }
.run { flex:none; min-width:0; border-top:1px solid var(--line) }
.run-tools { padding:9px 14px; gap:6px }
.run-tools > :first-child { margin-right:6px }
.run-tools select { margin-right:auto }
.run-toggle { height:28px; font-weight:600; color:var(--text); border-radius:5px; gap:5px }
.run-toggle[aria-expanded=false] svg { transform:rotate(-90deg) }
#preview-options { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; padding:0 14px 10px; overflow:auto; scrollbar-width:thin; max-height:clamp(118px,23dvh,290px) }
.axes { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr)); gap:5px 24px }
.axis { display:grid; grid-template-columns:minmax(55px,85px) minmax(0,1fr) 68px 22px; align-items:center; gap:6px; font-size:12px }
.axis-issue,.flow-error { grid-column:1/-1; color:var(--err-text); overflow-wrap:anywhere }
.flow-error { padding:0 14px 8px }
.axis input[aria-invalid=true] { border-color:var(--err-text) }
.axis label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.axis input { width:100%; height:28px; padding-inline:5px }
.axis input[type=range] { margin:0; padding:0; accent-color:var(--accent) }
.material-tools { gap:6px 18px }
.material-tools select { max-width:min(100%,220px) }
output { color:var(--accent-text); font-variant-numeric:tabular-nums; font-size:12px; overflow-wrap:anywhere }

/* 切换属性和流程时，面板始终保留同一行页签。 */
.panel { display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid var(--line); background:var(--surface); overflow:auto; scrollbar-width:thin }
.tabs { display:flex; gap:12px; padding-inline:14px }
.tabs button { flex:1; border-bottom:2px solid transparent; margin-bottom:-1px; color:var(--muted); font-weight:550 }
.tabs button[aria-pressed=true] { color:var(--accent-text); border-color:var(--accent) }
.inspector,.panel .flow-editor,.no-selection { min-height:0; min-width:0; padding:14px }
.panel .flow-editor { flex:1; display:flex; flex-direction:column }
.panel :deep(.flow-editor ol) { display:block; overflow:auto; scrollbar-width:thin; overscroll-behavior:contain }
.panel :deep(.flow-editor li+li) { margin-top:5px }
.inspector { overflow:auto; scrollbar-width:thin; font-size:12.5px; overflow-wrap:anywhere }
.inspector>:not(details),details>:not(summary) { margin-bottom:12px }
.inspector .identity,.part-parent { margin-bottom:10px }
.identity b { font-size:14px }
.identity small { font-variant-numeric:tabular-nums }
.part-parent .link { flex:1; justify-content:flex-start; font-size:13px }
.part-parent .link svg { flex:none }
.part-parent .link span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.inspector label,.sign-row { display:grid; grid-template-columns:92px minmax(0,1fr); align-items:center; gap:6px }
.sign-row:has(.sign-ref:empty) { display:none }
.sign-row :deep(select) {
  width:100%; padding-right:24px; background-color:var(--input-bg);
  background-image:linear-gradient(45deg, transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);
  background-position:calc(100% - 13px) 14px,calc(100% - 8px) 14px; background-size:5px 5px; background-repeat:no-repeat;
}
.inspector input,.inspector select { width:100% }
.inspector .row>input,.inspector .row>label { flex:1; min-width:0 }
.inspector .row>label { grid-template-columns:minmax(0,1fr) }
.inspector .row>input[type=color] { flex:0 0 42px; padding:3px }
.pose { display:grid; gap:10px; padding-top:13px; border-top:1px solid var(--line) }
details { border-top:1px solid var(--line); margin-bottom:0 }
summary { cursor:pointer; padding:11px 0; font-weight:600; color:var(--text); margin:0 }
summary::marker { color:var(--muted); font-size:10px }
summary:hover { color:var(--accent-text) }
details+.btn { margin-top:4px }
.inspector .joint-title { padding-top:12px; border-top:1px solid var(--line); margin-top:10px }
.joint-title b { margin-right:auto; font-size:13px }
.inspector>small:last-child { margin:6px 0 }
.wide .desk { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr) }
.wide .tree,.wide .panel { display:none }

@container stage (max-width:600px) {
  .toolbar { padding-inline:8px; gap:5px }
  .toolbar button { padding:0 6px }
  .view-tools span { display:none }
  .run-tools { padding:7px 10px; gap:5px }
  .run-tools .btn { padding-inline:7px }
  .run-tools > :first-child { margin-right:0 }
  #preview-options { padding-inline:10px }
}
@container stage (max-width:475px) {
  .tool-group:first-child span,.pick-tools svg { display:none }
  .pick-tools { padding-left:4px }
  .tool-group { gap:0 }
  .toolbar button { padding-inline:5px; font-size:12px }
  .axis { grid-template-columns:62px minmax(0,1fr) 64px 20px; gap:4px }
  .material-tools .row { gap:5px }
  .run-tools select { margin-right:0 }
}
@container stage (max-width:310px) {
  .toolbar { gap:2px; padding-inline:3px }
  .toolbar button { padding-inline:4px }
  .pick-tools { padding-left:2px }
}
@media (max-width:860px) { .studio { height:calc(100dvh - 80px) } }
@container studio (max-width:922px) {
  .desk { grid-template-columns:minmax(0,1fr) 270px; grid-template-rows:auto minmax(0,1fr) }
  .studio :deep(.design-bar) { padding:7px 10px; gap:6px 12px }
  .studio :deep(.design-bar .btn-row) { gap:5px }
  .inspector,.panel .flow-editor { padding:12px }
}
@container studio (max-width:680px) {
  .studio { height:auto }
  .desk { display:block }
  .panel { border-top:1px solid var(--line); border-left:0 }
  .panel :deep(.flow-editor ol) { max-height:60dvh }
  .scene { min-height:clamp(265px,43dvh,460px) }
  .wide .scene { min-height:58dvh }
  #preview-options { max-height:none }
  .studio :deep(.design-bar .path) { flex:1 1 115px }
  .studio :deep(.design-bar .btn-row) { margin-left:auto }
  .studio :deep(.design-bar .btn-row button) { padding:0 7px }
  .studio :deep(.design-bar > label) { gap:4px }
  .studio :deep(.design-bar > label input) { width:65px }
}
@container studio (max-width:460px) {
  /* 顶栏已有项目选择，优先给方案名称、版本与保存状态留空间。 */
  .studio :deep(.design-bar .path a),.studio :deep(.design-bar .path a+span) { display:none }
  .studio :deep(.design-bar .path) { gap:5px; flex-basis:112px }
  .studio :deep(.design-bar) { padding:7px; column-gap:6px }
  .studio :deep(.design-bar .btn-row) { gap:4px }
  .studio :deep(.design-bar .btn-row button) { padding:0 6px }
}
</style>
