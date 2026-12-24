// 从空白地图逐件拼接的验收步骤；这里只给首件定位，其余位姿必须由端口吸附推导。
// 这不是预设地图快照，也不加载 createDefaultMap/createSingleModeLineMap。
export const SINGLE_LINE_RECONSTRUCTION = Object.freeze({
  name: '单模线',
  first: { id: 'm1', moduleId: 'straight', name: '上行长轨', params: { length: 7240 }, x: 4090, y: 0, z: 106, rot: Math.PI / 2, station: null },
  steps: [
    { id: 'm4', name: '右端单条切轨', moduleId: 'end-transfer', target: 'm1:out', entry: 'lane1', params: { pitch: 250, length: 470 } },
    { id: 'm2', name: '下行长轨', moduleId: 'straight', target: 'm4:lane2', entry: 'out', params: { length: 7240 } },
    { id: 'm3', name: '左端单条切轨', moduleId: 'end-transfer', target: 'm2:in', entry: 'lane1', params: { pitch: 250, length: 470 } }
  ]
})

export const DUAL_LOOP_RECONSTRUCTION = Object.freeze({
  name: '双车闭环',
  first: { id: 'm1', moduleId: 'straight', name: '北线西段', params: { length: 1196 }, x: -202, y: 0, z: 0, rot: Math.PI / 2, station: { key: 'P', offset: -348 } },
  steps: [
    { id: 'm17', name: 'R1 右手分岔', moduleId: 'rotation-right', target: 'm1:out', entry: 'common', params: {} },
    { id: 'm2', name: '北线中段', moduleId: 'straight', target: 'm17:a', entry: 'in', params: { length: 669 } },
    { id: 'm19', name: 'T1 载车平移', moduleId: 'translation', target: 'm2:out', entry: 'b-rear', params: { pitch: 972.2, length: 860, opening: 600 } },
    { id: 'm3', name: '北线东段', moduleId: 'straight', target: 'm19:b-front', entry: 'in', params: { length: 1550 }, station: { key: 'B', offset: -255 } },
    { id: 'm13', name: '东北角', moduleId: 'curve-right', target: 'm3:out', entry: 'entry', params: {} },
    { id: 'm8', name: '东边', moduleId: 'straight', target: 'm13:exit', entry: 'in', params: { length: 1660 } },
    { id: 'm14', name: '东南角', moduleId: 'curve-right', target: 'm8:out', entry: 'entry', params: {} },
    { id: 'm11', name: 'C1 支线镜像弯', moduleId: 'curve-left', target: 'm17:b', entry: 'entry', params: {} },
    { id: 'm4', name: '下位西段', moduleId: 'straight', target: 'm11:exit', entry: 'in', params: { length: 350 } },
    { id: 'm5', name: '下位东段', moduleId: 'straight', target: 'm19:a-front', entry: 'in', params: { length: 750 }, station: { key: 'A', offset: 145 } },
    { id: 'm12', name: 'C3 下位东转', moduleId: 'curve-right', target: 'm5:out', entry: 'entry', params: {} },
    { id: 'm10', name: '支线下行', moduleId: 'straight', target: 'm12:exit', entry: 'in', params: { length: 755.6 } },
    { id: 'm18', name: 'R2 反向合流', moduleId: 'rotation-left', target: 'm10:out', entry: 'b', params: {} },
    { id: 'm6', name: '回程西段', moduleId: 'straight', target: 'm18:common', entry: 'out', params: { length: 4196 } },
    { id: 'm15', name: '西南角', moduleId: 'curve-right', target: 'm6:in', entry: 'entry', params: {} },
    { id: 'm9', name: '西边', moduleId: 'straight', target: 'm15:exit', entry: 'out', params: { length: 1660 } },
    { id: 'm16', name: '西北角', moduleId: 'curve-right', target: 'm9:in', entry: 'entry', params: {} },
    // 79 mm 短补段不能通过普通 200 mm 下限创建，应从两个既有相向空闲端自动按缺口拟合。
    { id: 'm7', name: '回程东段', moduleId: 'straight', target: 'm18:a', entry: 'in', params: { length: 1200 }, fit: true }
  ]
})
