import net from 'node:net'
import assert from 'node:assert/strict'
import { once } from 'node:events'

// 回环设备只接受握手和读请求。按报文切包，断开后允许采集器重连。
export async function simulator(protocol, respond) {
  const sockets = new Set()
  const errors = []
  const server = net.createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    let input = Buffer.alloc(0)
    socket.on('data', part => {
      input = Buffer.concat([input, part])
      while (input.length >= 6) {
        const size = protocol === 's7' ? input.readUInt16BE(2) : 6 + input.readUInt16BE(4)
        if (input.length < size) return
        try {
          assert.ok(size >= 6)
          const response = respond(input.subarray(0, size))
          if (response) socket.write(response)
        } catch (error) {
          errors.push(error)
          socket.destroy()
          return
        }
        input = input.subarray(size)
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { port: server.address().port, errors, close() {
    server.close()
    for (const socket of sockets) socket.destroy()
  } }
}

export function s7Reply(request, db, memory) {
  if (request[5] === 0xe0) {
    const reply = Buffer.from(request)
    reply[5] = 0xd0
    reply.writeUInt16BE(request.readUInt16BE(8), 6)
    reply.writeUInt16BE(12, 8)
    return reply
  }
  if (request[17] === 0xf0) return Buffer.from('0300001b02f080320300000000000800000000f0010001000101e0', 'hex')
  assert.equal(request[17], 4, 'S7 只允许读')
  assert.equal(request[18], 1)
  const isM = request[27] === 0x83 && memory
  assert.equal(request[27], isM ? 0x83 : 0x84)
  assert.equal(request.readUInt16BE(25), isM ? 0 : 1)
  const start = request.readUIntBE(28, 3) / 8
  const length = request.readUInt16BE(23)
  const reply = Buffer.alloc(25 + length)
  Buffer.from('0300000002f0803203000000000002000000000401ff04', 'hex').copy(reply)
  reply.writeUInt16BE(reply.length, 2)
  reply.writeUInt16BE(request.readUInt16BE(11), 11)
  reply.writeUInt16BE(length + 4, 15)
  reply.writeUInt16BE(length * 8, 23)
  const bytes = isM ? memory : db
  bytes.copy(reply, 25, start, start + length)
  return reply
}

export function modbusReply(request, words, station, badInput = false) {
  assert.equal(request[6], station)
  const fc = request[7]
  assert.ok([1, 2, 3, 4].includes(fc), 'Modbus 只允许读')
  const start = request.readUInt16BE(8)
  const count = request.readUInt16BE(10)
  const data = fc < 3 ? Buffer.alloc(Math.ceil(count / 8)) : words.subarray(start * 2, (start + count) * 2)
  if (fc === 1) data[0] = 1
  const pdu = badInput && fc === 2 ? Buffer.from([0x82, 2]) : Buffer.concat([Buffer.from([fc, data.length]), data])
  const reply = Buffer.concat([request.subarray(0, 7), pdu])
  reply.writeUInt16BE(pdu.length + 1, 4)
  return reply
}
