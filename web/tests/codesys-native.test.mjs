import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { createWebVisuExport, createGearLineExport } from '../src/codesys/exportModel.js'
import { controlName, packageEntries } from '../src/codesys/package.js'
import { nativeImport } from '../src/codesys/nativeImport.js'
import { customDesign } from './custom-webvisu-fixture.mjs'

function files(model) {
  return new Map(packageEntries(model, '/* RgvWebVisuRuntime */').map(e => [e.name.split('/').at(-1), e.data]))
}

function verifyBindings(model) {
  const pack = files(model)
  const native = pack.get('RGV_WebVisu.export')
  const control = controlName(model)
  const names = [...native.matchAll(/Name="Name" Type="string">([^<]+)</g)].map(m => m[1])
  assert.equal(names.length, 2)
  const [gvl, page] = names
  assert.match(gvl, /^GVL_Rgv\w+$/)
  assert.match(page, /^Visu_Rgv\w+$/)
  assert.ok(native.includes('>' + control + '_RgvPlatform</Single>'))
  assert.ok(native.includes('{attribute &apos;qualified_only&apos;}'))
  assert.doesNotMatch(native, /PLCWinNT|GVL_Twin|PLC_PRG|Visu_Gear3D|\.project|<Device>/)
  const guids = [...native.matchAll(/Name="(Guid|VisualElementIdentification)" Type="System.Guid">([^<]+)</g)].map(m => m[2])
  assert.equal(new Set(guids).size, 3)
  assert.ok(native.includes('Name="VisualElementOwningObjectGuid" Type="System.Guid">' + guids[1] + '<'))
  for (const name of [gvl, page, 'RGV_WebVisu.export']) assert.ok(pack.get('安装说明.md').includes(name))

  const values = [...native.matchAll(/Name="Id" Type="long">(\d+)<\/Single>\s*<Single Name="Value" Type="\w+">([^<]*)</g)]
  assert.equal(new Set(values.map(m => m[1])).size, values.length)
  const bindings = new Map(values.filter(m => m[2].startsWith(gvl + '.')).map(m => [m[2], Number(m[1])]))
  assert.equal(bindings.size, model.variables.length)
  const csv = pack.get('变量表.csv')
  const texts = new TextDecoder('utf-16le').decode(pack.get('ControlTexts.csv')).split('\r\n')
  assert.equal(texts[0], 'TextList\tId\tDefault\ten')
  for (const [i, row] of model.variables.entries()) {
    const path = gvl + '.' + row.variableName
    assert.equal(bindings.get(path), crc32(row.variableName), row.id)
    assert.ok(csv.includes('"' + path + '"'), row.id)
    assert.equal(texts[i + 1], 'ControlTexts\t' + row.variableName + '\t' + row.variableName + '\t')
    const type = row.iecType === 'STRING' ? 'STRING(255)' : row.iecType
    assert.ok(native.includes(row.variableName.padEnd(42) + ' : ' + type + ';'), row.id)
  }
  assert.match(pack.get('ElementDescription.html5control.xml'), /<Image>preview.png<\/Image>[\s\S]+<ControlText>ControlTexts<\/ControlText>/)
  assert.deepEqual([...pack.get('preview.png').slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  return { names, guids }
}

test('SP22 原生导入把自定义设备和齿轮线分别绑定到独立的 GVL，控件名称和变量表一致', () => {
  const { document } = customDesign()
  const first = verifyBindings(createWebVisuExport({ document }))
  const second = verifyBindings(createGearLineExport())
  assert.equal(new Set([...first.names, ...second.names]).size, 4)
  assert.equal(new Set([...first.guids, ...second.guids]).size, 6)
})

test('SP22 按属性名标识变量，重排后绑定不变，标签特殊字符不破坏声明和 XML', () => {
  const model = createGearLineExport()
  model.variables.reverse()
  model.variables[0].label = 'A & B <升降> "测量"\nEND_VAR\u0000(*'
  verifyBindings(model)
  const xml = files(model).get('RGV_WebVisu.export')
  assert.match(xml, /A &amp; B &lt;升降&gt; &quot;测量&quot; END_VAR/)
  assert.equal(xml.includes('\u0000'), false)
})

test('拒绝同名、大小写冲突、保留成员冲突和非法类型，不能产生错误绑定', () => {
  const model = createGearLineExport()
  const first = model.variables[0]
  for (const variableName of [first.variableName, first.variableName.toUpperCase(), '1 x', 'a;b', 'a'.repeat(61)]) {
    model.variables[1].variableName = variableName
    assert.throws(() => files(model), /属性名称/)
  }
  model.variables[1].variableName = 'test_input'
  // 模拟属性 ID 与控件静态位置 X 冲突。生成器应在压缩前阻止串值。
  assert.throws(() => nativeImport({
    control: controlName(model), company: 'RgvPlatform', variables: [first], declaration: '', crc32: () => 1649127785
  }), /属性名称/)
  model.variables[1].iecType = 'BOOL; END_VAR'
  assert.throws(() => files(model), /无法声明/)
})
