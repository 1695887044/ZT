// 直轨中段 T 形接驳支线 —— 兼容薄封装（t5 起正式实现唯一存放在 trackRegistry.js）。
//
// t4 原型曾独立实现几何/候选/规划/配对/路线/序列化；正式接入后已全部迁入 trackRegistry.js，
// 本文件只 re-export 正式函数与旧导出名，避免两份实现漂移。新代码请直接从 trackRegistry.js 导入。

export {
  TAP_EDGE_CLEARANCE_MM,
  TAP_STATION_CLEARANCE_MM,
  TAP_MIN_SPACING_MM,
  TAP_FOREIGN_PORT_CLEARANCE_MM,
  TAP_BRANCH_MIN_LENGTH_MM,
  TAP_BRANCH_MAX_LENGTH_MM,
  TAP_MAX_SKEW_DEG,
  TAP_JOIN_TOLERANCE_MM,
  TAP_DIR_TOLERANCE,
  TAP_ROUTE_MAX_STATES,
  worldToLocalPoint,
  normalizeTaps,
  tapCandidateRanges,
  tapSlotCheck,
  previewTapBranch,
  planTapBranch,
  tapTransitionsFrom,
  worldPorts as tapWorldPorts,
  buildPortIndex as buildTapPortIndex,
  buildRouteFromMap as buildTapRoute,
  serializeMap as serializeTapMap,
  parseMap as parseTapMap
} from './trackRegistry.js'
