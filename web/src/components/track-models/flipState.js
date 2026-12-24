/**
 * 单根固定工字轨翻转演示的纯前端运动状态机（无调度、无硬件接口）。
 *
 * 坐标：Y 向上，Z 沿工字轨长度方向；小车车头恒朝世界 +Z。
 * 工字轨与小车（含车货）同组绕工字轨纵向中心轴（Z 轴）同步做 180° 圆周翻转：
 * 从轨顶侧转到轨底侧倒挂；本部件库演示只保留原位翻转与逆序回转，不模拟送出/回座。
 * 默认只响应显式命令；这里的“夹持锁定”仅表示演示中的回转约束，不是对真实机构的描述。
 */
export const FLIP_DEFAULTS = Object.freeze({
  direction: 1, // +1 正向 Rz(+π)，车体原点在 90° 时经 +X 侧；-1 反向 Rz(-π)，经 −X 侧。两者是相反转向，均非镜射。
  loaded: true, // false 只表示不带货，真实车模仍随车绕工字轨翻转。
  flipDuration: 2.8,
  exitDuration: 1.6,
  exitDistance: 3.27, // 场景单位；默认约 588.6 mm，整车驶离翻转扫掠区后仍在同一根工字轨上。
  returnDuration: 2.8,
  flipOnly: false,
});

export const FLIP_ACTIONS = Object.freeze([
  'START_FLIP', 'RELEASE', 'DRIVE', 'RETURN', 'ATTACH', 'RETURN_FLIP', 'RESET',
]);

const INVERTED_STATES = Object.freeze([
  'invertedReady', 'invertedFree', 'undersideExiting', 'undersideOut', 'undersideReturning',
]);

export function createFlipState(options = {}) {
  const config = { ...FLIP_DEFAULTS, ...options };
  if (![1, -1].includes(config.direction)) throw new RangeError('direction must be +1 or -1');
  if (!(config.flipDuration > 0 && config.exitDuration > 0 && config.returnDuration > 0 && config.exitDistance > 0)) {
    throw new RangeError('durations and exitDistance must be positive');
  }
  let state, progress, vehicleZ, warning, commandCount, motionTime, clamped;
  const reset = () => {
    state = 'topReady';
    progress = 0;
    vehicleZ = 0;
    warning = null;
    commandCount = 0;
    motionTime = 0;
    clamped = true;
  };
  reset();

  const snapshot = () => {
    const smooth = progress * progress * (3 - 2 * progress);
    const angleDeg = INVERTED_STATES.includes(state)
      ? config.direction * 180
      : state === 'topReady'
        ? 0
        : config.direction * 180 * smooth;
    const phase = state === 'topReady'
      ? 'top'
      : state === 'flipping'
        ? 'flipping'
        : state === 'returning'
          ? 'returning'
          : 'underside';
    const atPort = vehicleZ === 0;
    return Object.freeze({
      state,
      phase,
      progress,
      angleDeg,
      targetAngleDeg: config.direction * 180,
      direction: config.direction,
      loaded: config.loaded,
      // 小车始终骑在同一根固定工字轨上；attached 只描述是否处于回转夹持约束。
      attached: clamped,
      onRail: true,
      railFixed: true,
      vehicleZ,
      cargoSecured: config.loaded,
      cargoWithVehicle: config.loaded,
      // 轨顶入口只在小车位于轨顶座口且未占用回转区时开放。
      topEntryEnabled: state === 'topReady' && atPort,
      // 轨底侧的送出与回座是同一根工字轨下方的一段路径，禁止与轨顶入料交叉通车。
      undersideExitEnabled: state === 'invertedFree' && atPort,
      undersideOccupied: ['invertedReady', 'invertedFree', 'undersideExiting', 'undersideOut', 'undersideReturning'].includes(state),
      undersideReturnPath: ['undersideExiting', 'undersideOut', 'undersideReturning'].includes(state),
      undersideExitDirection: Object.freeze([0, 0, -1]),
      undersideReturnDirection: Object.freeze([0, 0, 1]),
      warning,
      commandCount,
      motionTime,
      config: Object.freeze({ ...config }),
    });
  };

  const reject = (action) => {
    warning = `拒绝 ${action}：当前为 ${state}`;
    return snapshot();
  };

  const transition = (action) => {
    switch (action) {
      case 'START_FLIP':
        if (state !== 'topReady' || vehicleZ !== 0) return reject(action);
        state = 'flipping';
        progress = 0;
        clamped = true;
        break;
      case 'RELEASE':
        if (state !== 'invertedReady' || vehicleZ !== 0) return reject(action);
        state = 'invertedFree';
        clamped = false;
        break;
      case 'DRIVE':
        if (state !== 'invertedFree' || vehicleZ !== 0 || !atZero(vehicleZ)) return reject(action);
        state = 'undersideExiting';
        progress = 0;
        break;
      case 'RETURN':
        if (state !== 'undersideOut') return reject(action);
        state = 'undersideReturning';
        progress = 1;
        break;
      case 'ATTACH':
        if (state !== 'invertedFree' || vehicleZ !== 0) return reject(action);
        state = 'invertedReady';
        clamped = true;
        break;
      case 'RETURN_FLIP':
        // 只有仍被夹持在轨底座口的小车才能带车逆序回转；不存在空载回转分支。
        if (state !== 'invertedReady' || !clamped || vehicleZ !== 0) return reject(action);
        state = 'returning';
        progress = 1;
        break;
      case 'RESET':
        reset();
        return snapshot();
      default:
        return reject(action);
    }
    warning = null;
    commandCount += 1;
    return snapshot();
  };

  function atZero(value) { return Math.abs(value) < 1e-12; }

  const tick = (dt = 0) => {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError('dt must be finite and non-negative');
    if (dt > 0.25) throw new RangeError('dt must be <= 0.25 s');
    motionTime += dt;
    if (state === 'flipping') {
      progress = Math.min(1, progress + dt / config.flipDuration);
      if (progress >= 1 - 1e-9) {
        progress = 1;
        state = 'invertedReady';
        warning = null;
      }
      } else if (state === 'returning') {
      progress = Math.max(0, progress - dt / config.returnDuration);
      if (progress <= 1e-9) {
        progress = 0;
        state = 'topReady';
        warning = null;
      }
    } else if (state === 'undersideExiting') {
      progress = Math.min(1, progress + dt / config.exitDuration);
      vehicleZ = -config.exitDistance * progress;
      if (progress >= 1 - 1e-9) {
        progress = 1;
        vehicleZ = -config.exitDistance;
        state = 'undersideOut';
      }
    } else if (state === 'undersideReturning') {
      progress = Math.max(0, progress - dt / config.exitDuration);
      vehicleZ = -config.exitDistance * progress;
      if (progress <= 1e-9) {
        progress = 0;
        vehicleZ = 0;
        state = 'invertedFree';
      }
    }
    return snapshot();
  };

  return { get: snapshot, dispatch: transition, tick, reset: () => transition('RESET'), config };
}

/** 圆周运动的旋转轴：沿工字轨长度方向的纵向 Z 轴。 */
export const FLIP_ROLL_AXIS = Object.freeze([0, 0, 1]);

/**
 * 小车（含车货）的姿态：只绕纵向 Z 轴滚转，不产生偏航、调头或镜像。
 * 车体局部 +Z 在任意角度下都指向世界 +Z；90° 时位于纵向轴侧方，180° 时倒挂于轨底侧。
 */
export function flipRollQuaternion(angleDeg, THREE) {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angleDeg * Math.PI / 180);
}
