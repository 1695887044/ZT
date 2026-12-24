export const settings = {
  id: 'settings',
  label: '公共设置',
  icon: 'M3 6h7m4 0h7M3 12h2m4 0h12M3 18h10m4 0h4M10 4h4v4h-4zM5 10h4v4H5zM13 16h4v4h-4z',
  groups: [
    {
      id: 'settings-project',
      label: '项目设置',
      pages: [
        { key: 'projects', label: '项目管理', icon: 'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z M3 10h18', load: () => import('../views/ProjectsView.vue') },
        { key: 'protocol', label: '协议配置', icon: 'M7 3h7l4 4v14H7z M11 12l-2 2 2 2 M15 12l2 2-2 2', load: () => import('../views/ProtocolView.vue') },
        { key: 'plc', label: '通讯配置', icon: 'M8 3h8v6H8z M12 9v4 M5 17v-4h14v4 M2 17h6v4H2z M16 17h6v4h-6z', load: () => import('../views/PlcView.vue') },
      ]
    },
    {
      id: 'settings-platform',
      label: '平台设置',
      pages: [
        { key: 'xpico', label: '模块配置', icon: 'M4 7h16v10H4z M8 12h8 M12 9.5v5', load: () => import('../views/XpicoView.vue') },
        { key: 'service', label: '服务配置', icon: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4v6 M9 14v6', load: () => import('../views/ServiceView.vue') },
        { key: 'plugins', label: '插件管理', icon: 'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v3', load: () => import('../views/PluginManagementView.vue') },
        { key: 'upgrade', label: '系统升级', icon: 'M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4', load: () => import('../views/UpgradeView.vue') }
      ]
    }
  ]
}
