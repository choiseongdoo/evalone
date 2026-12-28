/**
 * 해시와 난수. SHA-256은 WebCrypto(crypto.subtle)로 계산한다.
 * crypto.subtle은 HTTPS나 localhost에서만 열리므로, 사내망 주소(http://192.168...)로 시연할 때를 위해
 * 같은 값을 내는 자바스크립트 구현을 대신 쓴다.
 */

function fractionBits(value: number): number {
  return Math.floor((value - Math.floor(value)) * 0x100000000) >>> 0
}

function firstPrimes(count: number): number[] {
  const primes: number[] = []
  for (let candidate = 2; primes.length < count; candidate += 1) {
    if (primes.every((prime) => candidate % prime !== 0)) primes.push(candidate)
  }
  return primes
}

// SHA-256의 상수: 처음 64개 소수의 세제곱근, 처음 8개 소수의 제곱근의 소수부 32비트
const PRIMES = firstPrimes(64)
const K = new Uint32Array(PRIMES.map((prime) => fractionBits(Math.cbrt(prime))))
const H0 = new Uint32Array(PRIMES.slice(0, 8).map((prime) => fractionBits(Math.sqrt(prime))))

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

function toHex(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += byte.toString(16).padStart(2, '0')
  return text
}

/** WebCrypto를 쓸 수 없을 때의 SHA-256 */
export function sha256HexJs(bytes: Uint8Array): string {
  const h = new Uint32Array(H0)
  const length = bytes.length
  const padded = new Uint8Array((((length + 8) >> 6) + 1) << 6)
  padded.set(bytes)
  padded[length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(length / 0x20000000))
  view.setUint32(padded.length - 4, (length << 3) >>> 0)

  const w = new Uint32Array(64)
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = h[0]
    let b = h[1]
    let c = h[2]
    let d = h[3]
    let e = h[4]
    let f = h[5]
    let g = h[6]
    let hh = h[7]
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + s1 + ch + K[i] + w[i]) >>> 0
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (s0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }

  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, h[i])
  return toHex(out)
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** SHA-256 해시(16진 문자열) */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? utf8Bytes(data) : data
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (subtle !== undefined && typeof subtle.digest === 'function') {
    try {
      // 사본을 넘긴다(공유 버퍼나 다른 영역의 배열이어도 되게).
      const copy = new Uint8Array(bytes.length)
      copy.set(bytes)
      return toHex(new Uint8Array(await subtle.digest('SHA-256', copy.buffer)))
    } catch {
      // 아래의 자바스크립트 구현으로 넘어간다.
    }
  }
  return sha256HexJs(bytes)
}

/**
 * 비밀번호 해시. 솔트를 넣은 SHA-256이며 프로토타입 한정이다.
 * 브라우저 안의 자료는 누구나 볼 수 있으므로 보안 수단이 아니다. 실제 시스템은 서버에서 argon2id를 쓴다.
 */
export function hashPassword(password: string, salt: string): Promise<string> {
  return sha256Hex(`${salt}:${password}`)
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  return bytes
}

/** 저장 파일 이름, 솔트에 쓰는 임의 문자열 */
export function randomToken(byteLength = 16): string {
  return toHex(randomBytes(byteLength))
}

// 헷갈리는 글자(0, O, 1, l, I)를 뺀 글자들
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ'
const DIGITS = '23456789'

/** 임시 비밀번호(10자, 영문자와 숫자를 반드시 포함) */
export function generateTempPassword(): string {
  const bytes = randomBytes(10)
  const all = LETTERS + DIGITS
  let text = ''
  for (let i = 0; i < bytes.length; i += 1) {
    const pool = i === 0 ? LETTERS : i === 1 ? DIGITS : all
    text += pool[bytes[i] % pool.length]
  }
  return text
}

/** Blob의 내용을 바이트로 읽는다. */
export async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('파일을 읽을 수 없습니다.'))
    reader.readAsArrayBuffer(blob)
  })
}

/** Blob을 data: 주소로 바꾼다. URL.createObjectURL이 없는 환경에서만 쓴다. */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = await readBlobBytes(blob)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}
