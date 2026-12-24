// 属性编辑和文件往返共用字段白名单，ID、版本和子对象由所属文档管理。
export class ProjectProperties {
  constructor({ name, code, customer, site, note } = {}) {
    Object.assign(this, { name, code, customer, site, note })
  }
}

export class LineProperties {
  static maxDelay = 60

  constructor({ name, plateId, liveDelay }) {
    this.name = name
    this.plateId = plateId
    // 缺省值与显式 0 要区分，旧方案可能还需要从运行配置迁移。
    if (liveDelay !== undefined) {
      if (!Number.isFinite(liveDelay) || liveDelay < 0 || liveDelay > LineProperties.maxDelay)
        throw Error(name + ' 的直播延时应为 0 至 ' + LineProperties.maxDelay + ' 秒')
      this.liveDelay = liveDelay
    }
  }
}
