<template>
  <div
    class="factory"
    :class="{ expanded }"
    data-factory
    :data-time="clock.toFixed(2)"
    :data-count="vehicles.length"
    :data-paused="paused"
  >
    <div class="toolbar">
      <div class="tools">
        <button type="button" class="btn primary" data-tour @click="toggleTour">
          {{ touring ? '退出讲解' : '▶ 自动讲解' }}
        </button>
        <button type="button" class="btn ghost" data-pause @click="pause">
          {{ paused ? '继续' : '暂停' }}
        </button>
        <button type="button" class="btn ghost" data-reset @click="reset">复位</button>
        <select aria-label="仿真速度" v-model.number="rate">
          <option v-for="n of [0.5, 1, 2, 4]" :key="n" :value="n">{{ n }}×</option>
        </select>
      </div>
      <div class="tools">
        <select aria-label="跟随车辆" v-model="selected" @change="changeView('follow')">
          <option v-for="id in vehicles" :key="id">{{ id }}</option>
        </select>
        <button type="button" class="btn ghost" data-follow @click="changeView('follow')">跟车</button>
        <button type="button" class="btn ghost" :aria-pressed="labels" @click="labels = !labels">
          标牌{{ labels ? '开' : '关' }}
        </button>
        <button type="button" class="btn ghost" data-expand @click="expand">
          {{ expanded ? '退出大屏' : '大屏' }}
        </button>
      </div>
    </div>
    <div class="factory-body">
      <section class="stage" aria-label="物流工厂三维视图">
        <div class="viewport" ref="host"></div>
        <SceneSigns v-if="signDevices.length" ref="signLayer" scene-id="factory" :cars="markCars" @marks="setBodyMarks" scope="智能物流工厂" :active="props.active"
          :targets="signDevices" :resolve="resolveSign" :mm="0.001" auto-pick />
        <div v-if="error" class="fail" role="alert">{{ error }}</div>
        <div class="clock">
          <i :class="{ idle: paused }"></i>{{ paused ? '已暂停' : '本地仿真' }}　{{ time(clock) }}
        </div>
        <button
          type="button"
          class="plate"
          v-for="p of tags"
          :key="p.key"
          :style="{ left: p.x + 'px', top: p.y + 'px' }"
          @click="pick(p.key)"
        >
          {{ p.text }}
        </button>
        <div v-if="touring" :data-chapter="sceneIndex" class="script" aria-live="polite">
          <strong>{{ sceneIndex + 1 }} / {{ tour.length }}　{{ tour[sceneIndex][2] }}</strong
          ><span>{{ tour[sceneIndex][3] }}</span>
          <div :style="{ width: elapsed / 1.8 + '%' }"></div>
        </div>
        <div v-else-if="view === 'follow'" class="script">
          <strong>{{ selected }}　{{ info.state }}</strong
          ><span>{{ info.cargo }}　{{ info.speed }}</span>
        </div>
        <div class="views">
          <button
            v-for="(name, key) of angles"
            :key="key"
            type="button"
            :data-angle="key"
            :aria-pressed="view === key"
            @click="changeView(key)"
          >
            {{ name }}
          </button>
        </div>
      </section>
      <aside class="panel">
        <div class="stats">
          <div v-for="([k, v], i) of stats" :key="i">
            <span>{{ k }}</span
            ><b>{{ v }}</b>
          </div>
        </div>
        <section class="machines">
          <h3>设备动态</h3>
          <button v-for="row of rows" type="button" :key="row[0]" @click="changeView(row[0])">
            <span>{{ row[1] }}</span
            ><b :class="{ warn: row[3] }">{{ row[2] }}</b>
          </button>
        </section>
        <section>
          <h3>
            模拟事件<button type="button" class="restore" data-event="restore" @click="trigger('restore')">
              全部恢复
            </button>
          </h3>
          <div class="events">
            <button
              type="button"
              class="call"
              data-event="urgent"
              :disabled="urgent || flags.full"
              @click="trigger('urgent')"
            >
              {{ urgent ? 'A07 等待派车' : flags.full ? 'A07 满料，暂停叫料' : '＋ A07 紧急叫料' }}
            </button>
            <button
              type="button"
              v-for="(name, key) in scenarios"
              :key="key"
              :data-event="key"
              :aria-pressed="!!flags[key]"
              @click="trigger(key)"
            >
              {{ flags[key] ? '解除 · ' : '' }}{{ name }}
            </button>
          </div>
        </section>
        <section class="log">
          <h3>物流记录</h3>
          <div v-for="(l, i) in log" :key="i">
            <time>{{ time(l.time) }}</time
            ><span>{{ l.text }}</span>
          </div>
        </section>
      </aside>
    </div>
    <footer>
      5 条线路 · 20
      个工位　／　点击车辆跟随，拖动退出跟车，滚轮缩放。所有动作仅在浏览器仿真，不向真实设备发送指令。
    </footer>
  </div>
</template>
<script setup>
import { nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  createFactory,
  advance,
  event,
  flags as scenarios,
  inBuffer
} from '../components/factory/simulation.js'
import { makeStage, angles, tour, chapter } from '../components/factory/stage.js'
import SceneSigns from '../components/signs/SceneSigns.vue'
const props = defineProps({ active: { type: Boolean, default: true } })
const host = ref(null),
  error = ref(''),
  selected = ref('R01'),
  paused = ref(false),
  rate = ref(1),
  view = ref('global')
const touring = ref(false),
  elapsed = ref(0),
  sceneIndex = ref(0),
  labels = ref(true),
  expanded = ref(false),
  clock = ref(0)
const tags = shallowRef([]),
  stats = shallowRef([]),
  rows = shallowRef([]),
  log = shallowRef([]),
  flags = shallowRef({}),
  info = shallowRef({}),
  urgent = ref(false)
let sim = createFactory(),
  stage,
  raf = 0,
  last = 0,
  uiAt = 0,
  autoBlock = false
const all = () => [...sim.ring, ...sim.lines.flatMap((l) => l.cars), sim.rack, sim.hoist]
const signDevices=shallowRef([]), signLayer=ref(null)
const resolveSign=t=>stage?.resolveSign(t,sim)
const vehicles = all().map((c) => c.id)
const markCars = vehicles.map((id) => ({
  id,
  kind: id === sim.hoist.id ? 'hoist' : sim.ring.some((c) => c.id === id) ? 'dual' : 'gear'
}))
let bodyMarks
function setBodyMarks(next) {
  bodyMarks = next
  stage?.setBodyMarks(next)
}
const time = (t) => [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join(':')
function refresh() {
  const s = sim,
    b = inBuffer(s),
    f = s.flags
  clock.value = s.time
  log.value = s.log.slice(0, 3)
  flags.value = { ...f }
  urgent.value = s.urgent
  stats.value = [
    ['在线车辆', f.fault ? '31 / 32' : '32 / 32'],
    ['缓存占用', b + ' / 4'],
    ['成品入库', s.shipped],
    ['空箱回库', s.returned]
  ]
  rows.value = s.lines.map((l, i) => [
    l.name,
    l.name + (i ? ' 伸缩切轨' : ' 双轨切轨'),
    !i && f.lock && !l.owner ? '未到位' : l.phase,
    !i && f.lock
  ])
  rows.value.push(
    ['qc', '质检短驳', f.blocked ? '满位' : s.rack.state || '待命', f.blocked],
    ['sky', '倒吊天车', s.hoist.state || '待命']
  )
  const c = all().find((v) => v.id === selected.value)
  info.value = {
    state: c.state,
    cargo: c.box?.id || '空载',
    speed: c.speed != null ? Math.round(c.speed * 1000) + ' mm/s' : ''
  }
}
function trigger(k) {
  if (k === 'restore' || k === 'blocked') autoBlock = false
  event(sim, k)
  refresh()
}
function stopTour() {
  touring.value = false
  if (autoBlock) {
    event(sim, 'blocked')
    autoBlock = false
    refresh()
  }
}
function changeView(key) {
  stopTour()
  view.value = key
  stage?.focus(key, selected.value)
  refresh()
}
function pick(key) {
  if (vehicles.includes(key)) {
    selected.value = key
    changeView('follow')
  } else changeView(key)
}
function toggleTour() {
  if (touring.value) {
    changeView('global')
    return
  }
  touring.value = true
  elapsed.value = 0
  sceneIndex.value = 0
  paused.value = false
}
function reset() {
  stopTour()
  sim = createFactory()
  selected.value = 'R01'
  paused.value = false
  elapsed.value = 0
  rate.value = 1
  changeView('global')
}
function pause() {
  paused.value = !paused.value
  refresh()
}
function expand() {
  expanded.value = !expanded.value
  nextTick(() => stage?.resize())
}
function escape(e) {
  if (e.key === 'Escape' && expanded.value) expand()
}
function frame(now) {
  if (!props.active || !stage) return
  const wall = last ? Math.min(0.5, (now - last) * 0.001) : 0
  last = now
  const dt = paused.value ? 0 : wall * rate.value
  if (touring.value) {
    elapsed.value += dt
    sceneIndex.value = chapter(elapsed.value)
    view.value = tour[sceneIndex.value][1]
    if (elapsed.value >= 96 && elapsed.value - dt < 96 && !sim.flags.blocked) {
      autoBlock = true
      event(sim, 'blocked')
    }
    if (elapsed.value >= 119 && autoBlock) {
      autoBlock = false
      event(sim, 'blocked')
    }
    if (elapsed.value >= 180) changeView('global')
  }
  advance(sim, dt)
  tags.value = stage.draw(sim, dt, wall, touring.value ? elapsed.value : null, labels.value)
  signLayer.value?.update(stage.camera)
  if (now - uiAt > 135 || !uiAt) {
    uiAt = now
    refresh()
  }
  raf = requestAnimationFrame(frame)
}
function start() {
  cancelAnimationFrame(raf)
  last = 0
  stage?.resize()
  if (props.active && stage) raf = requestAnimationFrame(frame)
}
watch(
  () => props.active,
  (active) => {
    if (!active) expanded.value = false
    nextTick(start)
  }
)
onMounted(() => {
  refresh()
  try {
    stage = makeStage(host.value, pick, () => {
      stopTour()
      view.value = 'free'
    })
    signDevices.value=stage.signTargets
    stage.setBodyMarks(bodyMarks)
    start()
  } catch (e) {
    error.value = '无法加载三维场景，请检查 WebGL 或刷新页面。'
    console.error(e)
  }
  window.addEventListener('keydown', escape)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  window.removeEventListener('keydown', escape)
  stage?.dispose()
  stage = null
})
</script>
<style scoped>
.factory {
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface);
  overflow: hidden;
  min-width: 0;
  font-size: 13px;
}
.factory.expanded {
  position: fixed;
  inset: 0;
  z-index: 1000;
  overflow: auto;
  border-radius: 0;
}
.toolbar,
.tools,
.views {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.toolbar {
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
}
.tools .btn,
.tools select {
  font-size: 13px;
  height: 32px;
  padding: 0 11px;
}
.tools select {
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  color: var(--text-2);
  background: var(--surface);
}
.factory-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 274px;
  min-height: max(570px, calc(100dvh - 293px));
}
.expanded .factory-body {
  min-height: calc(100dvh - 90px);
}
.stage {
  position: relative;
  background: radial-gradient(ellipse at 48% 42%, #344e69, #17283c 74%, #111f31);
  isolation: isolate;
  overflow: hidden;
  min-height: 460px;
}
.viewport,
.fail {
  position: absolute;
  inset: 0;
}
.viewport :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
.fail {
  display: grid;
  place-items: center;
  color: white;
}
.clock,
.script,
.views,
.plate {
  position: absolute;
  z-index: 2;
  font-size: 12px;
  color: #e4f1fc;
  background: #112339ed;
  border: 1px solid #9bbde13b;
}
.clock {
  top: 13px;
  left: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.clock i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #49e4bc;
}
.clock i.idle {
  background: #ffbc44;
}
.plate {
  transform: translate(-50%, -50%);
  border-radius: 5px;
  white-space: nowrap;
  padding: 4px 8px;
  cursor: pointer;
  line-height: 16px;
  border-left: 3px solid #6ce0d9;
}
.plate:after {
  content: '';
  position: absolute;
  top: 100%;
  left: 50%;
  width: 1px;
  height: 11px;
  background: #bfe8fa;
}
.plate:hover {
  background: #166dbc;
}
.views {
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  flex-wrap: wrap;
  width: max-content;
  max-width: calc(100% - 20px);
  justify-content: center;
  gap: 2px;
  border-radius: 10px;
  padding: 4px;
}
.views button {
  border: none;
  border-radius: 6px;
  padding: 7px 10px;
  background: transparent;
  color: #dceaf7;
  cursor: pointer;
  font-size: 12px;
  line-height: 16px;
}
.views button:hover {
  background: #34546c;
}
.views button[aria-pressed='true'] {
  background: #2068d7;
  color: white;
}
.script {
  bottom: 64px;
  left: 50%;
  width: max-content;
  max-width: 90%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 14px;
  padding: 9px 14px;
  border-radius: 8px;
  overflow: hidden;
  pointer-events: none;
}
.script strong {
  color: #69e2cd;
}
.script div {
  position: absolute;
  left: 0;
  height: 2px;
  background: #69e2cd;
  bottom: 0;
}
.panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  background: var(--surface);
  min-width: 0;
}
.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 15px;
}
.stats span {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.stats b {
  font-size: 20px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.5px;
}
.panel section {
  border-top: 1px solid var(--line);
  padding-top: 12px;
  min-width: 0;
}
h3 {
  font-size: 13px;
  margin: 0 0 9px;
  line-height: 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text);
}
.panel button {
  cursor: pointer;
  font-size: 12px;
  color: var(--text-2);
  background: none;
  border: 0;
  padding: 0;
}
.panel button:hover {
  color: var(--accent);
}
.panel .restore {
  color: var(--accent-text);
  font-weight: 500;
}
.machines button {
  width: 100%;
  display: flex;
  justify-content: space-between;
  line-height: 25px;
}
.machines b {
  color: var(--ok-text);
  font-weight: 500;
}
.machines .warn {
  color: var(--err-text);
}
.events {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.events button {
  padding: 7px 2px;
  border-radius: 7px;
  min-height: 32px;
  border: 1px solid var(--line-strong);
}
.events .call {
  grid-column: span 2;
  color: var(--accent-text);
  background: var(--accent-soft);
  border-color: var(--accent-border);
}
.events button[aria-pressed='true'] {
  background: var(--warn-soft);
  color: var(--warn-text);
  border-color: var(--warn-border);
}
.events button:disabled {
  cursor: default;
  opacity: 0.72;
}
.log div {
  display: flex;
  gap: 8px;
  line-height: 21px;
  font-size: 12px;
  color: var(--text-2);
}
.log time {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.log span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
footer {
  color: var(--muted);
  font-size: 12px;
  border-top: 1px solid var(--line);
  padding: 9px 14px;
}
@media (max-width: 1200px) {
  .factory:not(.expanded) .factory-body {
    grid-template-columns: 1fr;
  }
  .factory:not(.expanded) .panel {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .factory:not(.expanded) .stage {
    min-height: 60dvh;
  }
}
@media (max-width: 780px) {
  .factory .factory-body {
    grid-template-columns: 1fr;
  }
  .factory .views button {
    padding: 5px 7px;
  }
  .factory .script {
    bottom: 85px;
  }
  .factory .tools {
    gap: 4px;
  }
  .factory .tools .btn,
  .factory .tools select {
    padding: 0 7px;
  }
  .stage {
    min-height: 460px;
  }
  .factory .plate {
    font-size: 11px;
  }
}
@media (max-width: 540px) {
  .factory:not(.expanded) .panel {
    display: flex;
  }
  .toolbar {
    padding: 8px;
  }
  .factory .tools .btn {
    font-size: 12px;
  }
}
</style>
