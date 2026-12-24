import { reactive } from 'vue'

// 当前标签页内的地图绑卡工作进度：离开页面再回来（例如去看全屏 3D）不会丢，不写服务端、不碰地图本身。
export const mapBindingSession = reactive({ lineId: '', mapKey: 'current', byLine: {} })

export function getLineBindState(lineId) {
  if (!mapBindingSession.byLine[lineId]) {
    mapBindingSession.byLine[lineId] = reactive({
      startPoint: null,
      startDraft: { key: '', offset: '' },
      sourceType: 'manual',
      manualText: '',
      importedRows: [],
      importName: '',
      connectionId: '',
      first: 1,
      last: 0,
      overrides: {},
      activeStep: 0,
      checked: false
    })
  }
  return mapBindingSession.byLine[lineId]
}