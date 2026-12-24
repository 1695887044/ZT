const COMPANY = 'RgvPlatform'
const CONTROL = 'RGVScene'
const DEFAULT_VERSION = '1.0.0.0'
export const CONTROL_TYPE_NAME = `${CONTROL}_${COMPANY}`
const enc = new TextEncoder()

const xmlEscape = value => String(value).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch])
const csvCell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"'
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

export function controlXml(model, version = model.controlVersion || DEFAULT_VERSION) {
  // NodeId 1..5 are reserved by CODESYS. Custom properties use 0 and 6..N+5.
  const ordered = [...model.variables]
  if (ordered.length) ordered.unshift(ordered.shift()) // first custom node keeps ID 0, rest start at 6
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
		<Name>${CONTROL}</Name>
		<Company>${COMPANY}</Company>
		<Description>RGV platform exported 3D digital twin scene</Description>
		<Version>${version}</Version>
		<Category>RGV</Category>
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
  const slots = model.variables.map(v => `  RGVSceneElementWrapper.prototype[${JSON.stringify(v.callback)}] = function(value) {
    this.values[${JSON.stringify(v.id)}] = value;
    if (this.runtime) this.runtime.setValue(${JSON.stringify(v.id)}, value);
  };`).join('\n')
  return `/* Generated WebVisu wrapper. All properties are PLC -> WebVisu read-only inputs. */
var RGVSceneElementWrapper;
(function(global) {
  var sceneData = ${safeJson(model)};
  RGVSceneElementWrapper = function(width, height) {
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
  RGVSceneElementWrapper.prototype.update = function(dt) {
    if (this.runtime) this.runtime.update(dt || 0);
  };
  RGVSceneElementWrapper.prototype.dispose = function() {
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.runtime) this.runtime.dispose();
    this.runtime = null;
    if (this.domNode && this.domNode.parentNode) this.domNode.parentNode.removeChild(this.domNode);
  };
})(window);
`
}

export function variableCsv(model) {
  const headings = ['变量名', '语义标识', '显示名称', 'IEC 类型', '单位', '方向', '必需', '用途/绑定位置', '说明']
  const rows = model.variables.map(row => [row.variableName, row.id, row.label, row.iecType, row.unit,
    row.direction, row.required ? '是' : '否', row.usedBy, row.description])
  return '\uFEFF' + [headings, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function stDeclarations(model, { globalScope = true } = {}) {
  const declarations = model.variables.map(row => {
    const type = row.iecType === 'STRING' ? 'STRING(80)' : row.iecType
    const label = String(row.label + (row.unit ? ` (${row.unit})` : '')).replace(/[\r\n*]/g, ' ')
    return `    ${row.variableName.padEnd(42)} : ${type}; // ${label}`
  })
  if (globalScope) {
    return `(* Generated from the RGV WebVisu semantic variable table. Map PLC logic to these inputs. *)
VAR_GLOBAL
${declarations.join('\n')}
END_VAR
`
  }
  return `VAR
${declarations.join('\n')}
END_VAR`
}

export function installScript(version = DEFAULT_VERSION) {
  return `#target file: install_webvisu_control.py
# -*- coding: utf-8 -*-
# Run inside CODESYS: Tools -> Scripting -> Execute Script File
import os
import scriptengine as se

HERE = os.path.dirname(os.path.abspath(__file__))
XML = os.path.join(HERE, 'CODESYS', '${COMPANY}', '${CONTROL}', '${version}', 'ElementDescription.html5control.xml')
print('Installing HTML5 control from: ' + XML)
se.visuelemrepository.InstallHtml5Control('System', XML)
installed = se.visuelemrepository.GetHtml5Control('${COMPANY}', '${CONTROL}', '${version}')
print('Installed OK: %s' % (installed is not None))
`
}

export function installReadme(model) {
  const VERSION = model.controlVersion || DEFAULT_VERSION
  const carLines = model.scene.vehicles.map(car => `- ${car.id} / ${car.lineName}: ${car.routeLengthMm == null ? '路线未闭合，位置变量只作预留' : `路线长 ${car.routeLengthMm} mm`}`).join('\n')
  const propLines = model.variables.map(v => `| ${v.variableName} | ${v.iecType} | \`${v.callback}\` | ${v.id} | ${v.unit || '-'} |`).join('\n')
  return `# RGV WebVisu 3D 前端导出包

方案：${model.name}

此包把当前地图、车模、负载、工位与信息板离线导出为可直接安装到 CODESYS SP22 的 WebVisu HTML5 控件。控件是纯显示前端：不连接 PLC、不配置协议、不下发运动指令。PLC 项目方在自己的工程中声明变量并把变量绑定到控件属性。

## 一、控件安装

1. 解压本包。
2. 在 CODESYS 中执行脚本安装：
   - 打开「工具 → 脚本 → 执行脚本文件…」，选择 \`安装控件.py\`；或
   - 打开「工具 → 可视化元素库」，在 HTML5 Controls 中导入 \`CODESYS/${COMPANY}/${CONTROL}/${VERSION}/ElementDescription.html5control.xml\`。
   - 也可以用 MCP 执行脚本里的 \`scriptengine.visuelemrepository.InstallHtml5Control("System", xmlPath)\`。
3. 安装完成后控件显示在可视化工具箱的 **RGV** 分类，类型名为 \`${CONTROL_TYPE_NAME}\`（变量表与绑定列也以这个控件名为准）。

## 二、放到 WebVisu 页面并绑定

1. 在设备的 Visualization Manager 中确认已启用客户端动画 / 原生元素叠加（Support client animations and overlay of native elements）。
2. 新建或打开用于 WebVisu 的可视化页面，从工具箱拖入 \`${CONTROL_TYPE_NAME}\`，调整尺寸（例如 1440×860）。
3. 每个自定义属性对应一个中性语义变量：
   - 在属性面板「属性」页找到同名属性；
   - 将「变量」绑定到 PLC 工程里的变量；
   - 「Call method」列保持包内默认值（\`set_...\`），必须与属性一一对应，不要改成同一个方法名。
4. 用 \`PLC变量声明.st\` 或 \`变量表.csv\` 在 PLC 中声明变量。绑定顺序由你自己的 PLC 变量映射决定，控件本身不关心 PLC 地址与通讯协议。

## 三、变量表与 3D 画面的对应关系

- **车辆位置（核心）**：\`vehicle:<车号>/routePositionMm\`（LREAL，单位 mm）驱动小车沿导出线路运动并自动转向。闭环越过末端后循环；齿条往返线限制在行程范围内。变量值设为 \`NaN\` 或无效值时车辆隐藏。
- **当前 RFID（App ID）**：\`vehicle:<车号>/currentRfid\`（STRING）映射到语义字段 \`tag\`，用于小车信息板显示当前读到的 RFID 卡号。若某辆车没有给 \`routePositionMm\` 传有效值，控件会尝试用 \`currentRfid\` 匹配线路上的 RFID 点来放置车辆。
- **信息板动态字段**：信息板模板里所有绑定了变量的字段（包括自定义变量槽位、现场变量绑定和动态 source 字段）都会出现在变量表里，语义标识为 \`对象key/字段名\`。多个牌面引用同一语义字段时共用一行变量。
- **运动机构与负载**：机构位置/行程变量驱动轨道横移、旋转、提升等机构动作；负载的 \`lift\`（单位 mm）、\`belt\`、\`x/y/z\`（单位 mm）和 \`cargo\` 直接驱动已安装的负载模型。

## 四、自定义属性与 Call method 对照表

| 控件属性 | IEC 类型 | Call method（JS 回调） | 语义标识 | 单位 |
|---|---|---|---|---|
${propLines}

## 五、车辆路线

${carLines || '- 当前方案没有车辆。'}

路线零点、切线方向与工位里程映射保存在 \`场景快照.json\` 中。所有坐标单位为 mm，角度为绕 +Y 轴弧度。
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

export function packageEntries(model, viewerRuntime) {
  if (typeof viewerRuntime !== 'string' || !viewerRuntime.includes('RgvWebVisuRuntime')) {
    throw new Error('缺少自包含的 WebVisu 3D 运行时，无法生成前端工程。')
  }
  const root = 'RGV_WebVisu/'
  const controlRoot = `${root}CODESYS/${COMPANY}/${CONTROL}/${model.controlVersion || DEFAULT_VERSION}/`
  const sceneJson = JSON.stringify(model, null, 2) + '\n'
  return [
    { name: `${controlRoot}ElementDescription.html5control.xml`, data: controlXml(model, model.controlVersion || DEFAULT_VERSION) },
    { name: `${controlRoot}ElementWrapper.js`, data: elementWrapper(model) },
    { name: `${controlRoot}ViewerRuntime.js`, data: viewerRuntime },
    { name: `${root}变量表.csv`, data: variableCsv(model) },
    { name: `${root}PLC变量声明.st`, data: stDeclarations(model) },
    { name: `${root}场景快照.json`, data: sceneJson },
    { name: `${root}安装控件.py`, data: installScript(model.controlVersion || DEFAULT_VERSION) },
    { name: `${root}安装说明.md`, data: installReadme(model) }
  ]
}

export function makeWebVisuZip(model, viewerRuntime) {
  return zipEntries(packageEntries(model, viewerRuntime))
}
