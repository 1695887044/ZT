import { createTranslationTrack, MIN_TRACK_LENGTH } from './translationTrack.js'

export const END_TRANSFER_DEFAULT_PITCH = 250
export const END_TRANSFER_DEFAULT_LENGTH = 470
export const END_TRANSFER_MIN_LENGTH = MIN_TRACK_LENGTH

/**
 * 端头单条切轨：一条可横向移动的短轨，在 1 号位与 2 号位之间横移。
 * 局部坐标：+Z 为轨长方向，+X 为横向；progress=0 在 lane1(-X)，progress=1 在 lane2(+X)。
 * 这是示意性演示机构，不声明真实驱动、锁止或安全认证能力。
 */
export function createEndTransferTrack(profile, {
  pitch = END_TRANSFER_DEFAULT_PITCH,
  length = END_TRANSFER_DEFAULT_LENGTH
} = {}) {
  // 单条端头与普通平移切轨共享承载工字轨和 progress 语义；通过 opening=length
  // 使固定短轨段长度为 0，仅保留活动轨与统一横移动作，尺寸仍由调用方参数决定。
  return createTranslationTrack(profile, { pitch, length, opening: length, name: 'end-transfer-track' })
}
