export const collector = {
  id: 'collector',
  label: '采集区',
  icon: 'M3 12h4l3-8 4 16 3-8h4',
  groups: [
    {
      id: 'collector-monitoring',
      label: '运行监控',
      pages: [
        { key: 'monitor', label: '设备监控', icon: 'M4 5h16v11H4z M8 20h8 M12 16v4', load: () => import('../views/MonitorView.vue') },
        { key: 'history', label: '报文历史', icon: 'M4 6h16v13H4z M8 3v4 M16 3v4 M8 12h8 M8 16h5', load: () => import('../views/HistoryView.vue') },
        { key: 'files', label: '报文文件', icon: 'M3 6h6l2 2h10v11H3z', load: () => import('../views/FilesView.vue') }
      ]
    },
    {
      id: 'collector-field',
      label: '现场操作',
      pages: [
        { key: 'rfid', label: '读写卡', icon: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M6 10h3v4H6z M13 10q2 2 0 4 M16 8q4 4 0 8', load: () => import('../views/RfidPage.vue') }
      ]
    },
    {
      id: 'collector-tools',
      label: '调试工具',
      pages: [
        { key: 'debug', label: '解析调试', icon: 'M4 5h16v14H4z M7 9l3 3-3 3 M13 15h4', load: () => import('../views/DebugView.vue') },
        { key: 'assistant', label: '网络助手', icon: 'M21 3L10 14 M21 3l-7 18-4-7-7-4z', load: () => import('../views/AssistantView.vue') }
      ]
    }
  ]
}

