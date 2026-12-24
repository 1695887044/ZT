import { createConnection } from 'node:net'

function modbusCrc16(bytes) {
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1
  }
  return crc & 0xffff
}

export function buildTestUpFrame(deviceId, sequence = 1) {
  const frame = Buffer.alloc(32)
  frame[0] = 0xc5
  frame[1] = 0x56
  frame.writeUInt16BE(26, 2)
  frame.writeUInt16BE(sequence & 0xffff, 4)
  frame.writeUInt16BE(deviceId, 6)
  frame.writeUInt32BE(0x1f000c0b, 8)
  frame.writeUInt32BE(0x1f000c0b, 12)
  frame[16] = 1
  frame.writeUInt16BE(6, 17)
  frame[19] = 1
  frame.writeUInt16BE(modbusCrc16(frame.subarray(0, -2)), frame.length - 2)
  return frame
}

export function buildTestDownFrame(deviceId) {
  const frame = Buffer.alloc(38)
  frame.set([0xd5, 0x56, 0, 32, 0, 1])
  frame.writeUInt16BE(deviceId, 6)
  frame.writeUInt32BE(0x12345678, 8)
  frame.writeUInt32BE(0x11111111, 12)
  frame.writeUInt32BE(32, 16)
  frame.writeUInt16BE(1, 20)
  frame.writeUInt16BE(2, 22)
  frame[25] = 1
  frame.writeUInt16BE(modbusCrc16(frame.subarray(0, -2)), frame.length - 2)
  return frame
}

export async function startTestDeviceFeeds(host, port, deviceIds = [1, 2, 3], intervalMs = 300) {
  const sockets = deviceIds.map(() => createConnection({ host, port }))
  try {
    await Promise.all(sockets.map(socket => new Promise((resolve, reject) => {
      const onConnect = () => { socket.off('error', onError); socket.on('error', () => {}); resolve() }
      const onError = error => { socket.off('connect', onConnect); reject(error) }
      socket.once('connect', onConnect)
      socket.once('error', onError)
    })))
  } catch (error) {
    sockets.forEach(socket => socket.destroy())
    throw error
  }
  let sequence = 1
  const send = () => sockets.forEach((socket, index) => {
    if (!socket.destroyed) socket.write(buildTestUpFrame(deviceIds[index], sequence++))
  })
  send()
  const timer = setInterval(send, intervalMs)
  return () => {
    clearInterval(timer)
    sockets.forEach(socket => socket.destroy())
  }
}
