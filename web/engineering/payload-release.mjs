// 仅在开发电脑使用。读部件声明并检查 JS 语法，不在签发进程内执行送审代码。
import { constants, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { checkExternalPayload } from './validate.mjs'
import { payloadPolicy } from './payload-policy.mjs'

const pubFile = fileURLToPath(new URL('../../deploy/payload-signer.pub', import.meta.url))
const vault = join(process.env.LOCALAPPDATA || '', 'RgvCollector', 'Signing')
const fingerprint = pub => createHash('sha256').update(pub.export({ format: 'der', type: 'spki' })).digest('hex')
const keyFile = pub => join(vault, fingerprint(pub) + '.dpapi')
function protect(bytes, mode) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) throw Error('需要 Windows 开发账户的 DPAPI')
  const script = [
    "$ErrorActionPreference = 'Stop'", 'Add-Type -AssemblyName System.Security',
    '$data = [Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$out = [Security.Cryptography.ProtectedData]::' + mode + '($data,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($out))'
  ].join('\n')
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command', script], { input: bytes.toString('base64'), windowsHide: true })
  if (result.status !== 0 || !result.stdout.length) throw Error('无法使用当前 Windows 用户保护或读取签发密钥')
  return Buffer.from(result.stdout.toString(), 'base64')
}
function init() {
  if (existsSync(pubFile)) throw Error('已有签发公钥，拒绝覆盖。请在原签发账户下使用。')
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
  const sealed = protect(privateKey.export({ format:'der', type:'pkcs8' }), 'Protect')
  mkdirSync(vault, { recursive: true })
  writeFileSync(keyFile(publicKey), sealed, { flag:'wx' })
  writeFileSync(pubFile, publicKey.export({ format:'pem', type:'spki' }), { flag:'wx' })
  console.log('签发公钥已生成，请重新构建平台。公钥指纹', fingerprint(publicKey))
}
function issue(declaration, modulePath, version, target, notes = '') {
  const part = JSON.parse(readFileSync(declaration, 'utf8').replace(/^\uFEFF/, ''))
  checkExternalPayload(part)
  if (!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version) || notes.length > 500) throw Error('请使用三段数字版本和 500 字以内的说明')
  if (!target.endsWith('.rgvplugin')) throw Error('输出文件须以 .rgvplugin 结尾')
  const module = readFileSync(modulePath)
  if (!module.length || module.length > 1024 * 1024) throw Error('脚本须在 1 B 到 1 MiB 之间')
  const check = spawnSync(process.execPath, ['--input-type=module','--check'], { input:module, windowsHide:true })
  if (check.status !== 0) throw Error('模块语法检查未通过')
  const pub = createPublicKey(readFileSync(pubFile))
  const key = createPrivateKey({ key:protect(readFileSync(keyFile(pub)), 'Unprotect'), type:'pkcs8', format:'der' })
  if (!createPublicKey(key).equals(pub)) throw Error('签发账户与平台公钥不匹配')
  const { format, platformMajor } = payloadPolicy
  const payload = Buffer.from(JSON.stringify({ format, platformMajor, version, notes, part, module:module.toString('base64') }))
  const signature = sign('sha256',payload,{ key, padding:constants.RSA_PKCS1_PSS_PADDING, saltLength:32 })
  const data = JSON.stringify({ content:payload.toString('base64'), signature:signature.toString('base64') })
  if (Buffer.byteLength(data) > 2 * 1024 * 1024) throw Error('签名包超过 2 MiB')
  writeFileSync(target,data,{ flag:'wx' })
  console.log('已签发',part.id,version,target,'公钥指纹',fingerprint(pub))
}
try {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === 'init' && !args.length) init()
  else if (cmd === 'sign-reviewed' && [4,5].includes(args.length)) issue(...args)
  else throw Error('用法 node web/engineering/payload-release.mjs init 或 sign-reviewed <声明.json> <模块.payload.js> <版本> <输出.rgvplugin> [说明]')
} catch (e) { console.error(e.message); process.exitCode = 1 }
