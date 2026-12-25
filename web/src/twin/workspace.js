const planPage = (key, label, icon) => ({ key, label, icon, plan: true, load: () => import('../views/MapEditorView.vue') })

export const twin = {
  id: 'twin',
  label: '工程区',
  defaultPage: 'demo',
  icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9',
  groups: [
    {
      id: 'twin-design',
      label: '工程设计',
      pages: [
        { key: 'projects', label: '项目与方案', icon: 'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18', load: () => import('../views/ProjectsView.vue') },
        planPage('mapeditor', '地图编辑', 'M4 20l4-1 11-11-3-3L5 16z M13 6l3 3 M4 20l1-4'),
        planPage('survey', '巡线建图', 'M6 6h10a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h10M6 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4M16 17l3 3-3 3'),
        planPage('mapbind', '地图绑卡', 'M4 6h16M4 12h10M4 18h16M17 9l3 3-3 3')
      ]
    },
    {
      id: 'twin-config', label: '方案配置',
      pages: [
        planPage('vehicles', '小车管理', 'M3 6h12v11H3z M15 10h4l2 3v4h-6 M6 17a2 2 0 1 0 4 0 M16 17a2 2 0 1 0 4 0'),
        planPage('signs', '信息牌模板', 'M3 4h18v13H3z M12 17v4 M8 21h8 M7 8h10 M7 12h6'),
        planPage('marks', '车身标识模板', 'M3 5h18v14H3z M6 15l4-5 4 5 2-2 2 2 M16 9h1')
      ]
    },
    {
      id: 'twin-parts', label: '设备与部件',
      pages: [
        { key: 'equipment', label: '通用设备设计器', icon: 'M3 20h18 M5 20V5h14v5 M3 5h18 M14 10h7v4h-7z M15 14v3l2 1 M20 14v3l-2 1', load: () => import('../views/EquipmentDesignerView.vue') },
        { key: 'parts', label: '部件库', icon: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z', load: () => import('../views/PartsLibraryView.vue') }
      ]
    },
    {
      id: 'twin-simulation',
      label: '仿真演示',
      pages: [
        planPage('simulation', '方案仿真', 'M3 4h18v14H3z M10 8l5 3-5 3z M12 18v3 M8 21h8'),
        { key: 'demo', label: '3D 演示', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 3l8 4.5-8 4.5-8-4.5 M12 12v9', load: () => import('../views/DemoHubView.vue') }
      ]
    }
  ]
}
