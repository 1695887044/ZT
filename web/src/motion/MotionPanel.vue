<script setup>
import { computed, ref } from 'vue'
import { editingName } from '../platform/projects.js'
import { maxDelay } from './registry.js'
import { groupMotionTargets } from './groups.js'
import { casePeriod } from './caseReplay.js'
const props=defineProps({engine:Object,source:String,delay:Number,line:Object})
const {targets,indexes,status,report,bound,manual,manualSelection,setDelay,casePaused,caseTime,receivedTag,seekCase}=props.engine
const delayError=ref('')
function changeDelay(input) {
  delayError.value=''
  if (!input.value || !input.validity.valid) {
    delayError.value='请输入 0 至 '+maxDelay+' 秒，保留一位小数。'
    input.value=props.delay
    return
  }
  setDelay(input.valueAsNumber)
}
const choices=computed(()=>{
  const rows=groupMotionTargets(targets.value)
  const vehicles=rows.filter(t=>t.vehicle).map(t=>{
    const index=indexes.value.get(t.vehicle)
    const cards=index?.sorted.filter(tag=>index.tags.get(tag.id)) ?? []
    return {...t,cards,label:t.label+' · '+(t.issue ? '暂不运行' : cards.length+' 张卡')}
  })
  return [...vehicles,...rows.filter(t=>!t.vehicle)]
})
const target=computed(()=>choices.value.find(t=>t.id===manualSelection.value) ?? choices.value[0])
const suggestion=computed(()=>choices.value.find(t=>t.cards?.length))
const index=computed(()=>indexes.value.get(target.value?.vehicle))
const values=ref({})
function input(owner,f,v){ values.value[f.id]=v;manual(owner,f,v) }
</script>
<template>
  <aside class="feedback" data-motion-panel>
    <div class="heading"><strong>{{source==='case'?'双线案例':source==='manual'?'手动调试':'现场直播'}}</strong><span>{{source==='case'?'本地模拟':source==='live'?'只读 · '+editingName+' 现场反馈':'本机手动值 · 仅仿真'}}</span></div>
    <template v-if="source==='case'">
      <div class="heading"><span>画面进度</span><b data-case-time>{{caseTime.toFixed(1)}} / {{casePeriod/1000}} 秒</b></div>
      <input type="range" aria-label="回放进度" data-case-seek min="0" :max="casePeriod/1000-0.1" step="0.1" :value="caseTime" @input="seekCase($event.target.valueAsNumber)">
      <div class="tags"><button class="btn small" data-case-pause @click="casePaused=!casePaused">{{casePaused?'继续':'暂停'}}</button><button class="btn small" data-case-restart @click="seekCase(0,false)">从头播放</button></div>
      <div class="heading" v-if="receivedTag"><span>最新模拟读卡 · 主线</span><b data-case-tag>{{receivedTag}}</b></div>
    </template>
    <label v-if="source==='case'" class="time">案例延时（秒）<input aria-label="案例延时（左侧面板）" :value="delay" data-play-delay type="number" min="0" :max="maxDelay" step="0.1" @change="changeDelay($event.target)"></label>
    <p v-if="delayError" role="alert" class="warn">{{delayError}}</p>
    <p v-if="source==='case'">{{delay?'对比最新卡号与下方画面读数。卡间位置由先后两次读卡估算。':'当前显示最新读卡位置。改为 3 秒可观察卡间插值。'}}</p>
    <p v-else-if="line">实时报警不延时。请在「地图编辑 → 当前线路 → 设置」调整直播延时。</p>
    <p v-if="status" role="status" class="warn">{{ status }}</p>
    <template v-if="source==='manual'">
      <label>调试部件<select :value="target?.id" :class="{ mismatch: target?.issue }" @change="manualSelection=$event.target.value" data-test-target><option v-for="t in choices" :key="t.id" :value="t.id" :class="{ mismatch: t.issue }">{{ t.label }}</option></select></label>
      <p v-if="target?.issue" role="alert" class="mismatch" data-manual-issue>{{ target.issue }}，本车暂不参与调试。</p>
      <section v-for="group in target?.issue ? [] : target?.groups" :key="group.title" class="manual-group" :aria-label="group.title || undefined">
        <b v-if="group.title">{{ group.title }} <span>{{ group.target?.payloadName }}</span></b>
        <p v-if="!group.target">{{ target.payloadHint || '未安装负载' }}</p>
        <div v-for="f in group.fields" :key="f.id" :data-manual="f.key">
          <template v-if="f.driver==='rfid'">
            <template v-if="!target.cards?.length">
              <p>{{target.ready?'本线暂无可用 RFID 卡，请检查卡片安装。':'本线未形成可运行路线。'}}</p>
              <button v-if="suggestion" class="btn small ghost suggest" data-suggest-car @click="manualSelection=suggestion.id">试试 {{ suggestion.vehicle }} 的 {{ suggestion.cards[0].id }} →</button>
            </template>
            <template v-else><p>模拟读卡 · 按轨道里程排列</p>
              <div class="tags"><button v-for="tag in index.sorted" class="btn small" :class="values[f.id]===tag.id?'primary':'ghost'" :disabled="!index.tags.get(tag.id)" :key="tag.key" @click="input(group.target,f,tag.id)">{{ tag.id }}</button></div>
            </template>
          </template>
          <label v-else-if="f.driver==='axis'">{{f.label}} · {{Math.round((values[f.id]??0)*100)}}%<input type="range" min="0" max="100" :value="(values[f.id]??0)*100" @input="input(group.target,f,$event.target.valueAsNumber/100)"></label>
          <label v-else-if="f.iecType && f.driver!=='flag'">{{f.label}} {{f.unit}}
            <input :type="f.driver==='text'?'text':'number'" :step="['INT','DINT'].includes(f.type)?1:'any'" :min="f.min" :max="f.max" maxlength="255"
              :value="values[f.id] ?? (f.custom ? f.initial : '')" @change="input(group.target,f,f.driver==='text'?$event.target.value:$event.target.valueAsNumber)">
          </label>
          <label v-else-if="f.driver==='number'">{{f.label}}<select :value="values[f.id]??0" @change="input(group.target,f,+$event.target.value)"><option value="-1">反转</option><option value="0">停止</option><option value="1">正转</option></select></label>
          <label v-else class="check"><input type="checkbox" :checked="(values[f.id] ?? f.initial)===true" @change="input(group.target,f,$event.target.checked)"> {{ f.label }}</label>
        </div>
      </section>
    </template>
    <p v-else-if="!bound.length">在「运行属性」中选择设备和点位后再打开直播。</p>
    <p v-if="source!=='case'">未定位的小车隐藏。无有效读数的机构保留示意姿态或最后位置。</p>
    <div v-for="r of report" :key="r.id" class="reading" :data-feedback="r.id" :data-value="r.value">
      <span>{{ r.label }}</span><b :class="{warn:!r.valid}">{{r.status}}</b>
      <span v-if="r.position" data-card-position>{{ r.position }}</span>
    </div>
  </aside>
</template>
<style scoped>
.feedback .mismatch { color:var(--err-text); border-color:var(--err-border) }
.feedback option:not(.mismatch) { color:var(--text) }
.suggest { max-width:100%; margin-top:6px; white-space:normal; overflow-wrap:anywhere }
.manual-group{display:grid;gap:10px;min-width:0}.manual-group + .manual-group{border-top:1px solid var(--line);padding-top:12px}
.feedback [data-case-seek]{height:14px;margin:0;cursor:pointer}
.feedback{background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:10px;display:flex;flex-direction:column;gap:12px;flex:0 0 268px;min-width:0;overflow:auto;padding:14px;font-size:13px;overflow-wrap:anywhere;box-sizing:border-box}.feedback>*{flex-shrink:0}.heading,.time,.check,.tags{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.heading,.time{justify-content:space-between}strong{font-size:15px}span,p{color:var(--muted);font-size:12px;line-height:1.6;margin:0}label,.reading{display:grid;gap:6px}.reading{border-top:1px solid var(--line);padding-top:9px;gap:3px;font-variant-numeric:tabular-nums}.reading b{color:var(--ok-text)}.feedback .warn{color:var(--warn-text)}.time input{width:82px}.tags{margin-top:6px}select,input[type=range]{width:100%;min-width:0}select{height:34px}input[type=range]{padding:0;accent-color:var(--accent)}
@media(max-width:1100px){.feedback{flex:auto;max-height:330px}}
</style>
