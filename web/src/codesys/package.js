import { nativeImport, nativeNames } from './nativeImport.js'

const COMPANY = 'RgvPlatform'
const CONTROL = 'RGVScene'
const DEFAULT_VERSION = '1.0.0.0'
export function controlName(model) {
  const version=model.controlVersion || DEFAULT_VERSION
  if (!/^\d{1,5}(?:\.\d{1,5}){3}$/.test(version) || version.split('.').some(v=>Number(v)>65535))
    throw Error('控件版本必须是四段有效数字')
  return CONTROL+version.split('.').map(n=>Number(n).toString(16).toUpperCase()).join('V')
}
const enc = new TextEncoder()

// SP22 安装时从 XML 同目录读取工具箱图标和 UTF-16LE 制表符文本表。
const previewPng = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAB8UlEQVR42u1bvU7DMBC2T32A8AZsqFtmBsSAxMbWvS+AKsSIxFCJESHEC2TvxobEUHVgzoa68QbkDWAqCiZxzukZ2+e7qT9RvrvP3/kubk8rhBVHp18qQWu2az10jeYYuAsRmnPgGCIgl+D7YoNcgu+LEXIKvitWUJkb5Lb6pgqyV4DOcfWtZTA3m1Dd6PNljrruffVo/X46W6Duc3BexaMAbPCURoUJKQZPiS19gBAgBAgB0geEsHa9H+oN2CnAbHamswW6AUqeAFugIUiQTVAIEAKEACFACNjDqA4mQmFDLI6EwnQ6FC2qpbosD6OW9FP9oZr5Le2zQFEtk8rrnb8YIuR3gaEUSG31TRtSgZRBORCJSI4h0g5iC9712qAKeC6P/3x2Ub/1riqFAlwwvVaBLkcoHHIlfAjTSxWwOYL5PiZMVCvcVoEJdFKe/bze1K9elDAW03sn2Hak670Po8acuOzKqXSF5A9Dv25sSO5fyplHzL1SwMy/jYOjsWCO+pMUBpR6P/CFCRQbke/gfWICtUM+K4EPzN4UuHu4Z/XUd3N1jVcAt+BtMcmBiItcOKaAUxlsy8hGUuzXSQq0CcCMlnG1ZrvWOteBiR0BgB0w5DpCJ3uAy5gpxwFKcJ215TY9CmMGjjmNzsrwtMp8fP4bSxDaNlCtdfwAAAAASUVORK5CYII='

function controlTexts(variables) {
  const rows = variables.length ? variables : [{ variableName: 'unused' }]
  const text = '\uFEFFTextList\tId\tDefault\ten\r\n' +
    rows.map(({ variableName }) => `ControlTexts\t${variableName}\t${variableName}\t\r\n`).join('')
  const bytes = new Uint8Array(text.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true)
  return bytes
}

const xmlEscape = value => String(value).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch])
const csvCell = value => {
  const text=String(value ?? '')
  const prefix=typeof value==='string' && /^\s*[=+@-]/.test(text) ? "'" : ''
  return '"' + prefix + text.replace(/"/g,'""') + '"'
}
const safeJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

function propertyNode(variable, index) {
  const defaultValue = variable.iecType === 'BOOL' ? 'FALSE' : variable.iecType === 'STRING' ? '' : '0'
  return `<Single Type="{1626d958-cc88-4833-ad94-2fe3d1ca1a4a}" Method="IArchivable">
      <Single Name="HierarchicalPropertiesNodeBaseNodeId" Type="long">${index === 0 ? 0 : index + 5}</Single>
      <Single Name="HierarchicalPropertiesNodeBaseParent" Type="long">-1</Single>
      <Single Name="HierarchicalPropertiesNodeBaseNodeName" Type="string">Property</Single>
      <Single Name="HierarchicalPropertiesNodeBaseDataEntry" Type="{36c29c7f-f2b6-44b2-b62f-0a5c394cfbfe}" Method="IArchivable">
        <Single Name="HierarchicalPropertiesDataEntryName" Type="string">${xmlEscape(variable.variableName)}</Single>
        <Single Name="HierarchicalPropertiesDataEntryTextId" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryVariable" Type="string">${xmlEscape(variable.callback)}</Single>
        <Single Name="HierarchicalPropertiesDataEntryDescriptionId" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryPropertyType" Type="int">1</Single>
        <Single Name="HierarchicalPropertiesDataEntryVariableType" Type="string">${xmlEscape(variable.iecType)}</Single>
        <Single Name="HierarchicalPropertiesDataEntryMappingType" Type="int">0</Single>
        <Single Name="HierarchicalGenericValue" Type="{d0c829a1-7995-459f-862b-f92b21ac994f}" Method="IArchivable">
          <Single Name="HierarchicalGenericValue_Value" Type="string">${xmlEscape(defaultValue)}</Single>
          <Single Name="HierarchicalGenericValue_EditorType" Type="int">1</Single>
        </Single>
      </Single>
    </Single>`
}

function standardNode(id, nodeName, entryName, propertyType) {
  return `<Single Type="{b53945e6-babc-4750-9a2d-8bb79e826e05}" Method="IArchivable">
      <Single Name="HierarchicalPropertiesNodeBaseNodeId" Type="long">${id}</Single>
      <Single Name="HierarchicalPropertiesNodeBaseParent" Type="long">-1</Single>
      <Single Name="HierarchicalPropertiesNodeBaseNodeName" Type="string">${nodeName}</Single>
      <Single Name="HierarchicalPropertiesNodeBaseDataEntry" Type="{36c29c7f-f2b6-44b2-b62f-0a5c394cfbfe}" Method="IArchivable">
        <Single Name="HierarchicalPropertiesDataEntryName" Type="string">${entryName}</Single>
        <Single Name="HierarchicalPropertiesDataEntryTextId" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryVariable" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryDescriptionId" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryPropertyType" Type="int">${propertyType}</Single>
        <Single Name="HierarchicalPropertiesDataEntryVariableType" Type="string"></Single>
        <Single Name="HierarchicalPropertiesDataEntryMappingType" Type="int">0</Single>
        <Single Name="HierarchicalGenericValue" Type="{d0c829a1-7995-459f-862b-f92b21ac994f}" Method="IArchivable">
          <Single Name="HierarchicalGenericValue_Value" Type="string"></Single>
          <Single Name="HierarchicalGenericValue_EditorType" Type="int">1</Single>
        </Single>
      </Single>
    </Single>`
}

export function controlXml(model) {
  const version = model.controlVersion || DEFAULT_VERSION
  // NodeId 1..5 are reserved by CODESYS. Custom properties use 0 and 6..N+5.
  const ordered = model.variables
  const nodes = []
  nodes.push(propertyNode(ordered[0] || { variableName: 'unused', callback: 'set_unused', iecType: 'LREAL' }, 0))
  nodes.push(standardNode(1, 'm_StaticPosition', 'm_StaticPosition', 1))
  nodes.push(standardNode(2, 'm_StaticCenter', 'm_StaticCenter', 1))
  nodes.push(standardNode(3, 'm_pAbsoluteAnimation', 'm_pAbsoluteAnimation', 1))
  nodes.push(standardNode(4, 'm_pStateVariables', 'm_pStateVariables', 1))
  nodes.push(standardNode(5, 'InputConfiguration', 'm_pInputHandler', 0))
  for (let i = 1; i < ordered.length; i++) nodes.push(propertyNode(ordered[i], i))
  return `<?xml version="1.0" encoding="utf-8"?>
<Html5Control>
	<General>
		<Name>${controlName(model)}</Name>
		<Company>${COMPANY}</Company>
		<Description>RGV platform exported 3D digital twin scene</Description>
		<Version>${version}</Version>
		<Image>preview.png</Image>
		<Category>RGV</Category>
		<ControlText>ControlTexts</ControlText>
		<Files>
			<File>ViewerRuntime.js</File>
			<File>ElementWrapper.js</File>
		</Files>
	</General>
	<ControlProperties>
		<Single xml:space="preserve" Type="{af53e824-e51f-4be1-b210-d001ef8efbd1}" Method="IArchivable">
			<List2 Name="HierarchicalProperties">
${nodes.join('\n')}
			</List2>
		</Single>
	</ControlProperties>
</Html5Control>
`
}

export function elementWrapper(model) {
  const wrapper = controlName(model)+'ElementWrapper'
  const slots = model.variables.map(v => `  ${wrapper}.prototype[${safeJson(v.callback)}] = function(value) {
    this.values[${safeJson(v.id)}] = value;
    if (this.runtime) this.runtime.setValue(${safeJson(v.id)}, value);
  };`).join('\n')
  return `/* Generated WebVisu wrapper. All properties are PLC -> WebVisu read-only inputs. */
var ${wrapper};
(function(global) {
  var sceneData = ${safeJson(model)};
  ${wrapper} = function(width, height) {
    this.width = width || 1280;
    this.height = height || 800;
    this.values = Object.create(null);
    var self = this;
    this.domNode = document.createElement('div');
    this.domNode.style.cssText = 'position:relative;width:' + this.width + 'px;height:' + this.height + 'px;overflow:hidden;background:#0b1220;box-sizing:border-box;';
    document.body.style.cssText = 'margin:0;padding:0;overflow:hidden;background:#0b1220;';
    document.body.appendChild(this.domNode);
    try {
      this.runtime = global.RgvWebVisuRuntime.mount(this.domNode, sceneData);
      Object.keys(this.values).forEach(function(key) { self.runtime.setValue(key, self.values[key]); });
    } catch (err) {
      this.domNode.textContent = 'RGV 3D 初始化失败: ' + (err && err.message ? err.message : String(err));
      throw err;
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(function() {
        if (self.runtime) self.runtime.resize(self.domNode.clientWidth, self.domNode.clientHeight);
      });
      this.resizeObserver.observe(this.domNode);
    }
  };
${slots}
  ${wrapper}.prototype.update = function(dt) {
    if (this.runtime) this.runtime.update(dt || 0);
  };
  ${wrapper}.prototype.dispose = function() {
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.runtime) this.runtime.dispose();
    this.runtime = null;
    if (this.domNode && this.domNode.parentNode) this.domNode.parentNode.removeChild(this.domNode);
  };
})(window);
`
}

export function variableCsv(model) {
  const { gvl } = nativeNames(controlName(model))
  const headings = ['变量名', '语义标识', '显示名称', 'IEC 类型', '单位', '方向', '必需', '用途/绑定位置', '说明', '属性类别', '所属型号', '字段标识', '分组', '仿真初始值', '下限', '上限', 'Call method', '原生导入变量路径']
  const rows = model.variables.map(row => [row.variableName, row.id, row.label, row.iecType, row.unit,
    row.direction, row.required ? '是' : '否', row.usedBy, row.description,
    row.scope || '画面变量', row.modelName, row.fieldKey || row.id.split('/').at(-1), row.group, row.initial, row.min, row.max, row.callback, gvl + '.' + row.variableName])
  return '\uFEFF' + [headings, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function stDeclarations(model, { globalScope = true, qualified = false } = {}) {
  const declarations = model.variables.map(row => {
    if (!['BOOL', 'INT', 'DINT', 'UDINT', 'REAL', 'LREAL', 'STRING'].includes(row.iecType))
      throw Error('无法声明 WebVisu 变量类型 ' + row.iecType)
    const type = row.iecType === 'STRING' ? 'STRING(255)' : row.iecType
    const label = String(row.label + (row.unit ? ` (${row.unit})` : '')).replace(/[\x00-\x1f*\u0085\u2028\u2029\ufffe\uffff]/g, ' ')
    return `    ${row.variableName.padEnd(42)} : ${type}; // ${label}`
  })
  if (globalScope) {
    return `(* Generated from the RGV WebVisu semantic variable table. Map PLC logic to these inputs. *)
${qualified ? "{attribute 'qualified_only'}\n" : ''}VAR_GLOBAL
${declarations.join('\n')}
END_VAR
`
  }
  return `VAR
${declarations.join('\n')}
END_VAR`
}

export function installScript(version = DEFAULT_VERSION) {
  const control = controlName({controlVersion:version})
  return `#target file: install_webvisu_control.py
# -*- coding: utf-8 -*-
# Run inside CODESYS: Tools -> Scripting -> Execute Script File
import os
import scriptengine as se

HERE = os.path.dirname(os.path.abspath(__file__))
XML = os.path.join(HERE, 'CODESYS', '${COMPANY}', '${control}', '${version}', 'ElementDescription.html5control.xml')
print('Installing HTML5 control from: ' + XML)
se.visuelemrepository.InstallHtml5Control('System', XML)
installed = se.visuelemrepository.GetHtml5Control('${COMPANY}', '${control}', '${version}')
if installed is None:
    raise Exception('Control was not installed. Check the repository and installation messages.')
print('Installed: ${control} ${version}')
`
}

export function installReadme(model) {
  const VERSION = model.controlVersion || DEFAULT_VERSION
  const { gvl, page } = nativeNames(controlName(model))
  const warnings = (model.warnings || []).map(note=>'- '+note).join('\n')
  const mappings = (model.scene.routes || []).flatMap(route => [
    ...route.transfers.map(t => {
      const input = model.variables.find(v => v.id === 'module:'+t.id+'/animationProgress')
      return '- '+route.lineId+' 切轨 '+t.id+' 载车横移时，保持车位 '+t.routePositionMm+' mm，将 `'+
        input.variableName+'` 从 '+t.fromProgress+' 变到 '+t.toProgress+'。到位后车辆继续前行，整车离开后空轨复位。'
    }),
    ...route.stations.map(s => '- '+route.lineId+' 工位 '+s.id+' 的路线里程为 '+s.routePositionMm+' mm。')
  ]).join('\n')
  const carLines = model.scene.vehicles.map(car => `- ${car.id} / ${car.lineName}: ${car.routeLengthMm == null ? '路线未闭合，位置变量只作预留' : `路线长 ${car.routeLengthMm} mm`}`).join('\n')
  const propLines = model.variables.map(v => `| ${v.variableName} | ${v.iecType} | \`${v.callback}\` | ${v.id} | ${v.unit || '-'} |`).join('\n')
  return `# RGV WebVisu 3D 前端导出包

方案：${model.name}

本包包含当前地图、车模、负载、工位与信息板。SP22 原生导入文件已将 ${model.variables.length} 项只读输入与 3D 页面绑定。PLC 工程方按变量表提供数据，浏览器负责渲染，运行时无需连接数字孪生平台。
${warnings ? '\n请先核对以下导出提示。\n\n'+warnings+'\n' : ''}

## 一、控件安装

1. 解压本包，关闭当前打开的工程。每次重新导出使用独立的控件名称，旧工程可继续使用原控件。
2. 在 CODESYS 中执行脚本安装：
   - 打开「工具 → 脚本 → 执行脚本文件…」，选择 \`安装控件.py\`；或
   - 打开「工具 → 可视化元素库」，在 HTML5 Controls 中导入 \`CODESYS/${COMPANY}/${controlName(model)}/${VERSION}/ElementDescription.html5control.xml\`。
   - 也可以用 MCP 执行脚本里的 \`scriptengine.visuelemrepository.InstallHtml5Control("System", xmlPath)\`。
3. 安装完成后打开工程，控件位于可视化工具箱的 **RGV** 分类。类型名为 \`${controlName(model)}_${COMPANY}\`。

## 二、一次导入页面和变量表（CODESYS SP22 Patch 6）

1. 打开工程副本，确认已配置 WebVisu，在 Visualization Manager 开启客户端动画和原生元素叠加。控件只适用于 WebVisu。若工程要求签名，请按现场要求签署控件。
2. 在设备树选中目标 Application，使用「项目 → 导入」打开 \`RGV_WebVisu.export\`，同时选中全局变量表 \`${gvl}\` 和页面 \`${page}\`。如果已有同名对象，请取消并检查是否已导入该包。单独重命名其中一项会影响绑定。
3. 将 \`${page}\` 设为 WebVisu 起始页面，或从原画面导航到它。按 \`变量表.csv\` 的「原生导入变量路径」列，在自己的程序里给全局变量赋值。页面绑定已经完成，无需重复粘贴 ST 或逐项设置属性。
4. 在本机仿真工程中编译、启动应用，用支持 WebGL 的浏览器打开 WebVisu。只导入声明时数值保持初值，车辆需要连续更新位置才会移动。重新导出的包使用新的对象名，请按新表核对数据来源和页面入口。

若需要嵌入已有页面，可跳过原生导入，从工具箱拖入 \`${controlName(model)}_${COMPANY}\`，按 \`PLC变量声明.st\` 自行声明变量并手动绑定，保留各属性的 Call method。

### 浏览器视角与性能

- 从左上角选择车辆跟随，或选择工位放大观察。也可以双击车体、工位圆环或标签。单击仍按原配置显示信息牌。拖动旋转，滚轮或双指缩放，点「全景」退出。尚无有效车位时相机等待。
- 「自动细节」在拉远后简化内置单头车、双头车和销排，靠近后恢复。「省电」把画布宽高调到 75%，绘制上限为 30 FPS。「精细」始终显示原模型。其余模式上限为 60 FPS。帧率指本地绘制，静止时按需刷新，持续动画负载除外。
- 默认「平滑」在已收到的相邻位置和切轨进度间补帧，单段最多 250 毫秒。反馈停止后停在最后的值，跳变和跨交接点直接对齐。点击切到「原值」可逐次核对反馈。信息牌使用收到的变量值，可能略早于动画。所有视角和画质操作只在浏览器生效。
- 先确认目标固件支持 WebVisu、自定义 HTML5 控件和签名策略，终端浏览器支持 WebGL 2。核对 Web 文件可用空间、应用内存及控制任务周期余量。画面仅作观察，不能用于控制或安全判断。

## 三、变量表与 3D 画面的对应关系

- **车辆位置（核心）**：\`vehicle:<车号>/routePositionMm\`（LREAL，单位 mm）驱动小车沿导出线路运动并自动转向。闭环越过末端后循环；齿条往返线限制在行程范围内。变量值设为 \`NaN\` 或无效值时车辆隐藏。
- **当前 RFID** 用 \`vehicle:<车号>/currentRfid\`（UDINT）映射 32 位卡号，牌面显示八位大写十六进制。位置为 0 也是有效里程，只有未提供有效位置时才尝试匹配地图卡号。
- **通用属性、型号属性和非标定制属性** 见变量表。字段标识保留作者命名，每个实例单独映射，多个信息牌引用同一属性时共用一个变量。仿真初始值只供参考。模型运动副按作者定义的毫米或角度输入，超过行程时模型停在边界。
- **信息板动态字段**：信息板模板里所有绑定了变量的字段（包括自定义变量槽位、现场变量绑定和动态 source 字段）都会出现在变量表里，语义标识为 \`对象key/字段名\`。多个牌面引用同一语义字段时共用一行变量。
- **运动机构与负载**：机构位置/行程变量驱动轨道横移、旋转、提升等机构动作；负载的 \`lift\`（单位 mm）、\`belt\`、\`x/y/z\`（单位 mm）和 \`cargo\` 直接驱动已安装的负载模型。

## 四、自定义属性与 Call method 对照表

| 控件属性 | IEC 类型 | Call method（JS 回调） | 语义标识 | 单位 |
|---|---|---|---|---|
${propLines}

## 五、车辆路线

${carLines || '- 当前方案没有车辆。'}
${mappings}

路线零点和切线方向见 \`场景快照.json\` 的 \`scene.vehicles\`。各线路的工位里程、切轨停车点和进出方向见 \`scene.routes\`。所有坐标单位为 mm，角度为绕 +Y 轴弧度。
`
}

function crcTable() {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
}
const CRC_TABLE = crcTable()
function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
const u16 = n => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b }
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b }
const join = chunks => {
  const size = chunks.reduce((n, part) => n + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of chunks) { out.set(part, offset); offset += part.length }
  return out
}

// Store-only ZIP writer: no third-party code, no external process, UTF-8 paths.
export function zipEntries(entries) {
  const local = [], central = []
  let offset = 0
  const now = new Date(), time = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2))
  const date = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate())
  const names = new Set()
  for (const entry of entries) {
    const name = String(entry.name).replace(/\\/g, '/')
    if (!name || name.startsWith('/') || name.split('/').includes('..') || names.has(name)) throw new Error(`ZIP 路径无效或重复：${name}`)
    names.add(name)
    const filename = enc.encode(name), data = entry.data instanceof Uint8Array ? entry.data : enc.encode(String(entry.data))
    const checksum = crc32(data)
    const header = join([u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(checksum), u32(data.length), u32(data.length), u16(filename.length), u16(0), filename])
    local.push(header, data)
    central.push(join([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(checksum), u32(data.length), u32(data.length), u16(filename.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), filename]))
    offset += header.length + data.length
  }
  const centralData = join(central)
  return join([...local, centralData, u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(centralData.length), u32(offset), u16(0)])
}

export function packageEntries(model, viewerRuntime, plugins = []) {
  const declared = model.scene.payloads?.plugins || []
  if (declared.length) {
    const scripts = declared.map(def=>{
      const plugin = plugins.find(p=>p.id===def.id)
      if (!plugin?.script || JSON.stringify(plugin.fields)!==JSON.stringify(def.fields) || plugin.anchor!==def.anchor)
        throw Error('缺少匹配的离线负载插件 '+def.id)
      return plugin.script
    })
    viewerRuntime = scripts.join('\n;\n')+'\n;\n'+viewerRuntime
  }
  if (typeof viewerRuntime !== 'string' || !viewerRuntime.includes('RgvWebVisuRuntime')) {
    throw new Error('缺少自包含的 WebVisu 3D 运行时，无法生成前端工程。')
  }
  const root = 'RGV_WebVisu/'
  const controlRoot = `${root}CODESYS/${COMPANY}/${controlName(model)}/${model.controlVersion || DEFAULT_VERSION}/`
  const sceneJson = JSON.stringify(model, null, 2) + '\n'
  return [
    { name: `${controlRoot}ElementDescription.html5control.xml`, data: controlXml(model) },
    { name: `${controlRoot}ElementWrapper.js`, data: elementWrapper(model) },
    { name: `${controlRoot}ViewerRuntime.js`, data: viewerRuntime },
    { name: `${controlRoot}ControlTexts.csv`, data: controlTexts(model.variables) },
    { name: `${controlRoot}preview.png`, data: Uint8Array.from(atob(previewPng), c => c.charCodeAt(0)) },
    { name: `${root}变量表.csv`, data: variableCsv(model) },
    { name: `${root}PLC变量声明.st`, data: stDeclarations(model) },
    { name: `${root}RGV_WebVisu.export`, data: nativeImport({
      control: controlName(model), company: COMPANY, variables: model.variables,
      declaration: xmlEscape(stDeclarations(model, { qualified: true })), crc32
    }) },
    { name: `${root}场景快照.json`, data: sceneJson },
    { name: `${root}安装控件.py`, data: installScript(model.controlVersion || DEFAULT_VERSION) },
    { name: `${root}安装说明.md`, data: installReadme(model) }
  ]
}

export function makeWebVisuZip(model, viewerRuntime, plugins = []) {
  return zipEntries(packageEntries(model, viewerRuntime, plugins))
}
