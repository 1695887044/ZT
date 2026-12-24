import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileCad } from './cad.mjs'
import { compileProject, reviewIssue } from './project.mjs'
import { partSchema, projectSchema } from './schemas.mjs'
import { checkCatalog } from './validate.mjs'

const docs = fileURLToPath(new URL('../../docs/ai-engineering/', import.meta.url))
const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
const json = value => JSON.stringify(value, null, 2) + '\n'
const files = ({ doc, project, map, report }) => ({ 'input.json': doc, 'project.json': project, 'map.json': map, 'report.json': report })

function snapshots(write) {
  const catalog = checkCatalog()
  const example = compileCad(read(join(docs, '../examples/rgv-cad-v1/DEMO-02_R01.dxf')))
  const targets = { 'parts.json': catalog, 'part.schema.json': partSchema, 'project.schema.json': projectSchema }
  for (const [file, value] of Object.entries(files(example))) targets['examples/two-lines.' + file] = value
  for (const [name, value] of Object.entries(targets)) {
    const path = join(docs, name)
    if (write) writeFileSync(path, json(value))
    else if (!existsSync(path) || read(path).replaceAll('\r\n', '\n') !== json(value)) {
      throw Error(name + ' 未与源码同步。请核对变更后运行 npm run engineering:export')
    }
  }
  const count = cap => catalog.parts.filter(p => p.capability === cap).length
  console.log('AI 工程规范' + (write ? '已导出' : '校验通过') + '，可建图 ' + count('map') + '，仅预览 ' + count('preview') + '，插件 ' + count('plugin'))
}

function generate(input, output) {
  const text = read(input)
  let result
  try {
    if (extname(input).toLowerCase() === '.dxf') result = compileCad(text)
    else {
      const doc = JSON.parse(text)
      result = { doc, ...compileProject(doc) }
    }
  } catch (error) {
    result = reviewIssue(error)
  }
  if (result.status === 'review') {
    process.stdout.write(json(result.doc ?? result))
    process.exitCode = 2
    return
  }
  const targets = files(result)
  for (const name of Object.keys(targets)) {
    if (existsSync(join(output, name))) throw Error('目标文件已存在，请使用新目录 ' + join(output, name))
  }
  mkdirSync(output, { recursive: true })
  for (const [name, value] of Object.entries(targets)) writeFileSync(join(output, name), json(value), { flag: 'wx' })
  process.stdout.write(json({ status: result.status, directory: resolve(output), routes: result.report.routes }))
}

const [command, input, output] = process.argv.slice(2)
try {
  if (command === 'check' || command === 'export') snapshots(command === 'export')
  else if (command === 'generate' && input && output) generate(input, output)
  else throw Error('用法 node engineering/cli.mjs check | export | generate <图纸.dxf 或 识图结果.json> <输出目录>')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
