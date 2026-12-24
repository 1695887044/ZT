// 同一份定义用于运行时严格校验和离线 AI 交付，不启用类型转换或补默认值。
import { PROJECT_SPEC } from './catalog.mjs'
const draft = 'http://json-schema.org/draft-07/schema#'
const num = { type: 'number' }, bool = { type: 'boolean' }
const text = { type: 'string', pattern: '\\S' }
const id = { type: 'string', pattern: '^[^\\s:]+$', maxLength: 64 }
const obj = (properties, optional = []) => ({ type: 'object', additionalProperties: false,
  properties, required: Object.keys(properties).filter(key => !optional.includes(key)) })
const list = (items, minItems = 0) => ({ type: 'array', items, minItems })
const ref = name => ({ $ref: '#/definitions/' + name })
const uniqueIds = { ...list(id, 1), uniqueItems: true }
const words = (...values) => ({ enum: values })
const portKey = { type: 'string', pattern: '^[^\\s:]+:[^\\s:]+$' }
const evidence = obj({ sheet: id, location: text })
const projectHeader = { spec: { const: PROJECT_SPEC }, status: { const: 'ready' } }
const ready = obj({ ...projectHeader, project: id, revision: id, units: { const: 'mm' },
  drawings: list(obj({ id, title: text, project: id, revision: id }), 1), lines: list(ref('line'), 1) })
const review = obj({ spec: { const: PROJECT_SPEC }, status: { const: 'review' },
  issues: list(obj({ source: text, field: text, reason: text, question: text }), 1) })

export const projectSchema = {
  $schema: draft, title: 'RGV 工程识图结果 v1', oneOf: [ref('ready'), ref('review')],
  definitions: {
    ready, review, evidence,
    vehicle: obj({ id, partId: id, driveType: id }),
    line: { ...obj({ id, name: { ...text, maxLength: 64 }, plateId: id, evidence: ref('evidence'),
      vehicle: ref('vehicle'), vehicles: list(ref('vehicle'), 1),
      origin: obj({ x: num, y: num, z: num, yawDeg: num }),
      tracks: list(ref('track'), 1), links: list({ ...list(portKey, 2), maxItems: 2, uniqueItems: true }),
      openPorts: { ...list(portKey), uniqueItems: true } }, ['vehicle', 'vehicles']),
      oneOf: ['vehicle', 'vehicles'].map(key => ({ properties: { [key]: true }, required: [key] })) },
    track: obj({ id, partId: id, evidence: ref('evidence'), params: { type: 'object', additionalProperties: num },
      station: obj({ key: words('P', 'A', 'B'), offset: num, evidence: ref('evidence') }),
      attachments: list(ref('attachment')) }, ['station', 'attachments']),
    attachment: obj({ id: { ...id, maxLength: 80 }, partId: id, pathId: id, offset: { ...num, minimum: 0 },
      side: words('left', 'right'), evidence: ref('evidence') }, ['side'])
  }
}

const definitions = {
  parameter: obj({ type: { const: 'number' }, role: words('drawing', 'fixed', 'preview', 'instance'), label: text,
    unit: words('mm', '°', 'count', 'mm/s'), value: num, min: num, max: num, step: { ...num, exclusiveMinimum: 0 }, default: num, plateId: id },
  ['value', 'min', 'max', 'step', 'default', 'plateId']),
  port: obj({ id, label: text, x: num, y: num, z: num, dirX: num, dirY: num, dirZ: num, branch: bool }, ['branch']),
  rail: obj({ type: { const: 'rail' }, moduleId: id, entryPort: id, ports: list(ref('port'), 2),
    paths: list({ type: 'object', required: ['id', 'from', 'to'], properties: { id, from: id, to: id } }, 1),
    installationPaths: list(obj({ id, label: text, from: id, to: id, lengthMm: { ...num, exclusiveMinimum: 0 } }, ['from', 'to']), 1),
    actions: list({ type: 'object', required: ['id', 'control'], properties: { id, control: id } }),
    interlocks: list({ type: 'object', required: ['id', 'type', 'description'], properties: { id, type: id, description: text } }),
    minLengthMinusOpeningMm: num }, ['minLengthMinusOpeningMm']),
  vehiclePlate: obj({ id, label: text, widthMm: { ...num, exclusiveMinimum: 0 }, lengthMm: { ...num, exclusiveMinimum: 0 },
    faces: list(obj({ id, label: text, normal: words('+X','-X','+Y','-Y','+Z','-Z'), anchor: id,
      capacity: { const: 1 }, payloadIds: { ...list(id), uniqueItems: true } }), 1) }),
  mount: obj({ plateId: id, anchor: id, face: text, sided: bool, startMarginMm: num, endMarginMm: num,
    label: text, length: num, height: num, thickness: num, legacyAnchor: id }, ['label', 'length', 'height', 'thickness', 'legacyAnchor']),
  sign: obj({ mode: words('always', 'timed'), seconds: { type: 'integer', minimum: 1, maximum: 86400 },
    y: { type: 'integer', minimum: -1000, maximum: 1000 }, templateId: id })
}

export const partSchema = {
  $schema: draft, title: 'RGV 工程部件 v1', definitions,
  ...obj({ id, name: text, category: words('track', 'vehicle', 'payload', 'attachment'),
    capability: words('map', 'preview', 'plugin'), source: text,
    motion: list(obj({ key: id, label: text, driver: words('rfid','axis','flag','anchor','number','plugin'), unit: { type: 'string' } })),
    parameters: { type: 'object', minProperties: 1, additionalProperties: ref('parameter') },
    connections: { oneOf: [ref('rail'),
      obj({ type: { const: 'mount' }, kind: id, mounts: list(ref('mount'), 1) }),
      obj({ type: { const: 'standalone' }, actions: uniqueIds, rule: text }),
      obj({ type: { const: 'vehicle' }, anchor: id, forward: text, plates: list(ref('vehiclePlate'), 1) }, ['plates']),
      obj({ type: { const: 'plugin' }, apiVersion: { const: 1 }, anchor: words('payloadMount', 'side-mount'), readOnly: { const: true },
        fields: list(obj({ key: id, label: text, type: words('number', 'boolean', 'string'), unit: { type: 'string' }, optional: bool })) }),
      obj({ type: { const: 'payload' }, payloadId: id, anchor: id, actions: uniqueIds })] },
    compatibility: { oneOf: [obj({ plateIds: uniqueIds, excludedPlateIds: uniqueIds,
      driveType: { anyOf: [id, { type: 'null' }] } }, ['driveType', 'excludedPlateIds']),
      obj({ plateIds: { const: [] }, driveType: { const: null } }), obj({ hostIds: uniqueIds })] },
    display: obj({ previewId: id, badge: id, map2d: bool, map3d: bool,
      symbol: obj({ family: id, key: id, label: text }),
      color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, sign: { anyOf: [ref('sign'), { type: 'null' }] },
      boards: obj({ multiple:{const:true}, modes:uniqueIds, mechanisms:list(obj({id,name:text,field:id})) }),
      whenInvalid: { const: 'freeze' },
      bodyMarks: obj({ faces: uniqueIds, widthMm: { ...num, exclusiveMinimum: 0 }, heightMm: { ...num, exclusiveMinimum: 0 },
        origin: { const: 'top-left' }, orientation: { const: 'outside' }, independent: { const: true }, defaultBlank: { const: true } }),
      label: { anyOf: [obj({ field: id, fontPx: num, leader: bool }), { type: 'null' }] } }, ['color', 'label', 'whenInvalid', 'bodyMarks','boards','symbol']) }, ['motion'])
}
