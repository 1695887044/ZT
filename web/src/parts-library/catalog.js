/**
 * 部件库目录。小车管理与工程导出共用车型、驱动和板型声明，不参与设备通信。
 *
 * 每个条目只描述"展示什么"，具体模型一律由 partModels.js 复用既有工厂创建：
 * 轨道由共享注册表或独立的部件演示工厂创建。
 */

import { FRICTION_PLATE, PIN_RACK_PLATE } from '../components/track-models/railPlates.js'

export const PART_CATEGORIES = Object.freeze([
  { id: 'all', label: '全部' },
  { id: 'vehicle', label: '小车' },
  { id: 'payload', label: '载荷' },
  { id: 'track', label: '轨道' },
  { id: 'attachment', label: '安装附件' }
])

export const VEHICLE_MARK_KINDS = Object.freeze({
  'rgv-dual': 'dual', 'rgv-single-head': 'single', 'rgv-pin-rack': 'gear',
  'rgv-suspended': 'hoist', 'rgv-side-mounted': 'side'
})

// map 是已有图纸协议中每种驱动的默认车，manual 只允许手动选定后仿真。
// 单件有示意轨道不等于驱动已确认。review 也能保存选型，但不参与线路运行。
function vehicle(driveType, plateIds, lineMode) {
  return Object.freeze({ driveType, plateIds: Object.freeze(plateIds), lineMode })
}

export const PART_BADGES = Object.freeze({
  static: '静态',
  action: '可动作',
  flip: '单轨翻转'
})

export const PARTS_CATALOG = Object.freeze([
  // ---------------- 小车 ----------------
  {
    id: 'rgv-dual',
    vehicle: vehicle('friction', ['friction'], 'map'),
    category: 'vehicle',
    badge: 'static',
    name: '双头 RGV',
    tagline: '两端车头 · 四轮骑轨',
    description:
      '双头 RGV 主车体，+Z 端主车头带按键与读数屏，−Z 端副车头无按键。车体原点与既有比例保持工厂默认，下方垫一段 1720 mm 工字直轨便于观看。',
    specs: ['顶板 216 × 460.8 mm', '+Z 为主车头方向', '演示直轨 1720 mm']
  },
  {
    id: 'rgv-single-head',
    vehicle: vehicle('friction', ['friction'], 'manual'),
    category: 'vehicle',
    badge: 'static',
    name: '窄型单车头 RGV',
    tagline: '窄车身 · 单主车头',
    description:
      '窄型单车头车体，沿用统一轮轨截面与背板挂载高度（0.795），顶板更窄更短；朝向与双头车一致，+Z 为主车头。同样垫一段 1720 mm 工字直轨展示。',
    specs: ['顶板 180 × 230.4 mm', '背板挂点 0.795（与双头车同高）', '演示直轨 1720 mm']
  },

  {
    id: 'rgv-pin-rack',
    vehicle: vehicle('pin-rack', ['pin-rack'], 'map'),
    category: 'vehicle',
    badge: 'action',
    name: '窄型单车头 RGV · 齿轮版',
    tagline: '水平驱动齿轮 · 侧面啮合圆销',
    description: '齿轮线专用车，沿用窄型单车头的车身与载荷挂点。点「啮合近景」移开车壳与上盖，再点「往复演示」慢速观察齿轮进出销隙。',
    specs: ['顶板 180 × 230.4 mm', '上排侧啮合', '齿形及安装尺寸为示意值']
  },
  {
    id: 'rgv-suspended',
    vehicle: vehicle(null, ['friction'], 'review'),
    category: 'vehicle',
    badge: 'action',
    name: '倒吊式升降天车',
    tagline: '双头倒挂 · 皮带升降 · 负载安装板',
    description: '天车倒挂在工字轨上。机罩内的电机同步收放白色皮带，带动黑色安装板水平升降。板底预留箱体安装位置。',
    specs: ['安装板示意尺寸 450 × 228 × 22 mm', '收起为 0 mm · 向下为正', '四点悬吊 · 未装箱体']
  },

  {
    id: 'rgv-side-mounted',
    vehicle: vehicle(null, [], 'review'),
    category: 'vehicle',
    badge: 'action',
    name: '侧挂式 RGV',
    tagline: '双侧安装板 · 两套独立升降',
    description: '选择 A 或 B 侧板，分别装卸升降机构、绑定变量或演示动作。面对各自工作面，两组夹爪可分别外伸，同步开合。末端近景跟随所选侧。',
    specs: ['每面限装一套', '各侧行程 1000 mm', '每组外伸 120 mm（示意）']
  },

  // ---------------- 载荷（挂到双头车上展示） ----------------
  {
    id: 'payload-pallet',
    category: 'payload',
    badge: 'static',
    name: '标准托盘',
    tagline: '木托盘 + 料箱 · 背板挂载',
    description:
      '标准托盘载荷：木托盘、料箱与打包带，通过 createPayload 挂到双头 RGV 的背板挂点上，内置货箱同时隐藏，只展示托盘载荷本身。',
    specs: ['料箱/托盘一体载荷', '挂载：双头 RGV 背板', '静态展示']
  },
  {
    id: 'payload-three-axis',
    category: 'payload',
    badge: 'action',
    name: '三轴设备',
    tagline: 'X/Y/Z 正交模组 · 往复演示',
    description:
      'X、Y、Z 三个正交线性模组组成的机载设备。点击"三轴动作"后，横梁、横向滑块与垂直模组各自往复运动并旋转主轴；再次点击停止，保持当前姿态。',
    specs: ['X / Y / Z 三轴联动', '挂载：双头 RGV 背板', '仅前端动作演示，不写调度']
  },
  {
    id: 'payload-lift-dual-belt',
    category: 'payload',
    badge: 'action',
    name: '顶升+双皮带线',
    tagline: '剪叉顶升 · 前后双皮带',
    description:
      '剪叉顶升机构上布置两组沿 Z 向的皮带线。可切换顶升/下降，并让皮带正转、反转或停止；顶升高度与皮带由时间步进平滑驱动。',
    specs: ['剪叉顶升 · 两组皮带线', '皮带：正转 / 反转 / 停止', '挂载：双头 RGV 背板']
  },

  // ---------------- 轨道 ----------------
  {
    id: 'track-straight',
    moduleId: 'straight',
    category: 'track',
    badge: 'static',
    name: '直轨',
    tagline: '工字型材 · 轨长和坡度可调',
    description:
      '轨长沿轨道量取。从入口到出口，正角度上坡，负角度下坡。下一段轨道从接入端的高度继续延伸。',
    specs: ['默认轨长 1200 mm', '默认坡度 0°', '静态展示']
  },
  {
    id: 'track-pin-rack',
    railPlate: PIN_RACK_PLATE,
    category: 'track',
    badge: 'static',
    name: '齿轮齿条直轨',
    tagline: '上下双排销齿 · 两面均可行车',
    description: '同一根轨道的上方和下方各有一排竖直圆销。小车的水平驱动齿轮从侧面伸入夹板之间，可沿任一排销齿行驶。',
    specs: ['上下同侧开口', '侧贴 RFID · 侧槽 Mark 片', '传感器固定在轨外，横梁默认隐藏', '尺寸与车辆净空待实测']
  },
  {
    id: 'track-curve-left',
    moduleId: 'curve-left',
    category: 'track',
    badge: 'static',
    name: '固定弯轨 A（左弯）',
    tagline: 'R300 · 90° 左转',
    description:
      '从入口看向出口，轨道向左转 90°，圆弧半径 R300，两端各留一段直轨。',
    specs: ['模块 curve-left', '圆弧半径 R300 · 90°', '静态展示']
  },
  {
    id: 'track-curve-right',
    moduleId: 'curve-right',
    category: 'track',
    badge: 'static',
    name: '固定弯轨 B（右弯）',
    tagline: 'R300 · 90° 右转',
    description:
      '从入口看向出口，轨道向右转 90°，圆弧半径 R300，两端各留一段直轨。',
    specs: ['模块 curve-right', '圆弧半径 R300 · 90°', '静态展示']
  },
  {
    id: 'track-rotation-left',
    moduleId: 'rotation-left',
    category: 'track',
    badge: 'action',
    name: '旋转切轨 A（左转分岔）',
    tagline: '直行 A 口 ↔ 左转分支 B 口',
    description:
      '共享注册表 rotation-left 模块：公共口接入，在直行 A 口与向左分支 B 口之间切换导向板；切换时两块导向板一升一降，平滑到位。',
    specs: ['模块 rotation-left', '公共口 → 直行 A / 分支 B', '切换过程平滑互锁']
  },
  {
    id: 'track-rotation-right',
    moduleId: 'rotation-right',
    category: 'track',
    badge: 'action',
    name: '旋转切轨 B（右转分岔）',
    tagline: '直行 A 口 ↔ 右转分支 B 口',
    description:
      '共享注册表 rotation-right 模块：公共口接入，在直行 A 口与向右分支 B 口之间切换导向板；切换时两块导向板一升一降，平滑到位。',
    specs: ['模块 rotation-right', '公共口 → 直行 A / 分支 B', '切换过程平滑互锁']
  },
  {
    id: 'track-servo-three-way',
    category: 'track',
    badge: 'action',
    name: '伺服三向切轨',
    tagline: '左弧轨 · 中间直轨 · 右弧轨',
    description: '三根工字轨一起绕直轨中点旋转。左右切换时先回到直行位。点击「演示一轮」可依次查看左转、回中、右转和回中。',
    specs: ['橙色左弧轨 −90°', '青色直轨 0°', '蓝色右弧轨 +90°']
  },
  {
    id: 'track-translation',
    moduleId: 'translation',
    category: 'track',
    badge: 'action',
    name: '平移切轨',
    tagline: '活动桥 A 车位 ↔ B 车位 · 默认总长 860 mm',
    description:
      '共享注册表 translation 模块：活动轨桥在两条平行线之间横向平移，两端各有直通轨，活动桥可从 A 线横移到 B 线。',
    specs: ['模块 translation', '中心距 972.2 mm · 默认总长 860 mm', '活动桥开口默认 600 mm']
  },
  {
    id: 'track-dual-transfer',
    moduleId: 'dual-transfer',
    category: 'track',
    badge: 'action',
    name: '双轨平移切轨',
    tagline: '主副轨同步横移 · 2 号位可接支轨',
    description: '1 号位由蓝色主轨接通主干道。切到 2 号位时，主轨带着 Mark 对接支轨，橙色副轨接通主干道。地图编辑时可从 2 号位主轨的任一端接入直轨。',
    specs: ['两根工字直轨', '默认轨长 600 mm', '默认中心距 400 mm']
  },
  {
    id: 'track-telescopic-transfer',
    category: 'track',
    badge: 'action',
    name: '两段伸缩式双轨切轨',
    tagline: '伺服横移 · 气缸扩距 · 三种回程',
    description: '收回时两轨靠拢，蓝色主轨接通主干道。伺服带两轨一起横移，橙色副轨对准主干道后停住，气缸再将主轨推到机台。可分步观察，也可选择回程方式后演示一轮。',
    specs: ['示意轨长 600 mm', '示意中心距 200 → 400 mm', '停车 Mark 随主轨移动']
  },
  {
    id: 'track-rot90',
    moduleId: 'rot90_single',
    category: 'track',
    badge: 'action',
    name: '单轨 90° 旋转',
    tagline: '0°（X 向）↔ 90°（Z 向）· 默认轨长 1100 mm',
    description:
      '共享注册表 rot90_single 模块：一根中心旋转轨绕竖轴在 0° 与 90° 两个车位之间转动，分别对接 X 向与 Z 向端口。',
    specs: ['模块 rot90_single', '默认旋转轨长 1100 mm', '转角 0° ↔ 90°']
  },
  {
    id: 'track-lift',
    moduleId: 'lift',
    category: 'track',
    badge: 'action',
    name: '提升切轨',
    tagline: '上/下位平滑升降 · 带模拟车 · 默认轨长 1200 mm',
    description:
      '共享注册表 lift 模块：一根固定工字轨携带一辆模拟 RGV，在上位与下位之间平滑升降；空轨与载车状态都可以直接升降。',
    specs: ['模块 lift', '默认轨长 1200 mm · 行程 700 mm', '单程 2.8 s（演示时长）']
  },
  {
    id: 'track-end-transfer',
    moduleId: 'end-transfer',
    category: 'track',
    badge: 'action',
    name: '端头单条切轨',
    tagline: '1 号位 ↔ 2 号位 · 默认活动轨长 470 mm',
    description:
      '共享注册表 end-transfer 模块：复用 translation 的活动工字轨与 progress 横移动作，仅采用端头单轨参数；固定外框只作定位示意。',
    specs: ['模块 end-transfer · 共用 translation 工厂', '轨距 250 mm · 默认活动轨长 470 mm', '1 号位 ↔ 2 号位']
  },
  {
    id: 'track-flip',
    category: 'track',
    badge: 'flip',
    name: '翻转轨（轨车同组）',
    tagline: '绕轨纵向轴原位翻转 · 轨车同组',
    description:
      '单根可调长度工字轨与小车、载荷同组，绕纵向 Z 轴同步作 ±180° 原位翻转：从轨顶侧转到轨底侧，再逆序回转复位。',
    specs: ['默认工字轨 520.8 mm（车身前后各超出 30 mm）', '绕纵向 Z 轴 ±180° 同步翻转', '仅演示翻转动作 · 2.8 s']
  },

  // ---------------- 安装附件 ----------------
  {
    id: 'attachment-rfid',
    attachmentKind: 'rfid',
    category: 'attachment',
    badge: 'static',
    name: 'RFID 卡片',
    tagline: '薄卡贴片 · 贴合腹板侧面',
    description: '30 × 20 mm RFID 薄卡竖直贴在工字轨中间腹板的侧面，带胶层、圆角和标签纹理，辅助小车定位。点击「查看安装位置」可确认贴合位置；厚度与胶层仍为示意。',
    specs: ['30 × 20 mm · 卡厚暂定 0.8 mm', '竖直贴在腹板侧面，辅助小车定位', '可切换单件 / 轨道安装示意']
  },
  {
    id: 'attachment-qrcode',
    attachmentKind: 'qrcode',
    category: 'attachment',
    badge: 'static',
    name: '二维码定位贴',
    tagline: '腹板贴装 · 与 RFID 共用安装区域',
    description: '黑白二维码定位贴与 RFID 安装在相同的工字轨腹板区域，沿轨吸附、左右侧选择及里程配置规则相同，供使用不同识别方式的小车辅助定位。码面根据附件编号生成；当前贴片外形沿用 30 × 20 mm。',
    specs: ['外形暂按 30 × 20 mm', '腹板贴装 · 编号对应码面', '可切换单件 / 轨道安装示意']
  },
  {
    id: 'attachment-mark',
    attachmentKind: 'mark',
    category: 'attachment',
    badge: 'static',
    name: 'Mark 片',
    tagline: '顶槽插装 · 30 / 1 / 30 mm 双台阶',
    description: '金属 Mark 码片沿轨方向依次为 30 mm 台阶、1 mm 缝隙、30 mm 台阶，总长 61 mm；下方共用底座插在轨道顶部纵槽内。可切换查看安装位置。',
    specs: ['沿轨长度 30 + 1 + 30 = 61 mm', '暂定板厚 1 mm · 外露高 12 mm · 插入 3 mm', '插入轨道顶部槽缝']
  },
  {
    id: 'attachment-sensor',
    attachmentKind: 'photoelectric',
    category: 'attachment',
    badge: 'static',
    name: '传感器（含支架）',
    tagline: '轨道侧边锁装 · 光学窗口朝上',
    description: '参考用户提供的蓝壳漫反射光电图片，展示红色双光学窗口、安装孔、调节件、指示灯与金属螺纹接头。支架锁在轨道侧边，从下方承托传感器，发射与接收窗口朝上，对准经过的小车车头和车板；具体型号与安装尺寸待确认。',
    specs: ['窄型蓝壳 · 壳体暂按 12 × 28.5 × 9 mm', '支架在下方，向上光路避开翼缘', '可切换单件 / 轨道安装示意']
  }
].map(part => part.category === 'track' ? { railPlate: FRICTION_PLATE, ...part } : part))

export function getPart(id) {
  return PARTS_CATALOG.find((part) => part.id === id) || null
}

export function listParts(category = 'all') {
  return category === 'all' ? [...PARTS_CATALOG] : PARTS_CATALOG.filter((part) => part.category === category)
}

export function categoryLabel(categoryId) {
  return PART_CATEGORIES.find((item) => item.id === categoryId)?.label || ''
}

export function countParts(category = 'all') {
  return category === 'all' ? PARTS_CATALOG.length : PARTS_CATALOG.filter((part) => part.category === category).length
}
