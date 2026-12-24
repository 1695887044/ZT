// 轨道板决定附件装在哪个面、里程如何取界。轨道模块只提供实体中心线和运动机构。
export const MARK_PLATE_MM = Object.freeze({ stepLength: 30, gap: 1, height: 12, thickness: 1, insertion: 3 })

function plate(id, name, mounts, limits) {
  for (const mount of Object.values(mounts)) Object.freeze(mount)
  const range = (lengthMm, kind) => limits(lengthMm, mounts[kind])
  return Object.freeze({ id, name, mounts: Object.freeze(mounts), range })
}

// 与工字直轨一致，里程指安装基准点，从实体轨起点到终点，不扣除附件自身长度。
export const FRICTION_PLATE = plate('friction', '摩擦轨道板', {
  rfid: { anchor: 'rail-web', face: '中间腹板', sided: true },
  qrcode: { anchor: 'rail-web', face: '中间腹板', sided: true },
  mark: { anchor: 'rail-top', face: '上翼缘', sided: false },
  photoelectric: { anchor: 'rail-side', face: '侧面支架', sided: true, legacyAnchor: 'rail-underside' }
}, (lengthMm) => ({ min: 0, max: lengthMm }))

// 销齿轨按附件中心量里程，保留两端各半个附件长度的边距。
export const PIN_RACK_PLATE = plate('pin-rack', '齿轮齿条板', {
  // 二维码按侧面凹槽高度示意，与 RFID 共用同一安装面。
  qrcode: { anchor: 'rack-tag', label: '二维码', face: '侧面定位贴', sided: true, length: 30, height: 14 },
  rfid: { anchor: 'rack-tag', label: 'RFID', face: '侧面白色贴片', sided: true, length: 68, height: 14 },
  mark: { anchor: 'rack-slot', label: 'Mark 片', face: 'RFID 下方侧槽', sided: true, length: MARK_PLATE_MM.stepLength * 2 + MARK_PLATE_MM.gap },
  photoelectric: { anchor: 'rack-support', label: '传感器', face: '下方横梁 · 轨外侧支撑', sided: true, length: 40, thickness: 1 }
}, (lengthMm, mount) => {
  const half = (mount?.length || 0) / 2
  return { min: half, max: lengthMm - half }
})

// 保留已有工字轨附件工厂和地图字段的导出接口。
export const ATTACHMENT_ANCHORS = Object.freeze(Object.fromEntries(
  Object.entries(FRICTION_PLATE.mounts).map(([kind, mount]) => [kind, mount.anchor])
))
