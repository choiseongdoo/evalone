/**
 * 표시용 형식 함수. 날짜와 시각은 항상 한국 시간(KST, UTC+9)으로 보여준다.
 * 사용 예: formatDateTime(project.evalAt), formatScore(79.4, 2), formatMoney(450000000), formatMoneyKorean(450000000)
 */
import Decimal from 'decimal.js'

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

interface KstParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  weekday: number
}

/** ISO 문자열(또는 Date)을 한국 시간의 연월일시분으로 푼다. 잘못된 값이면 null. */
function toKstParts(value: string | Date | null | undefined): KstParts | null {
  if (value === null || value === undefined || value === '') return null
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
  if (Number.isNaN(time)) return null
  // 한국은 일광절약시간이 없으므로 9시간을 더해 UTC 필드를 읽으면 된다.
  const shifted = new Date(time + KST_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 2027-03-15 */
export function formatDate(value: string | Date | null | undefined, fallback = '-'): string {
  const p = toKstParts(value)
  if (!p) return fallback
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
}

/** 2027-03-15 14:02 */
export function formatDateTime(value: string | Date | null | undefined, fallback = '-'): string {
  const p = toKstParts(value)
  if (!p) return fallback
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`
}

/** 14:02 */
export function formatTime(value: string | Date | null | undefined, fallback = '-'): string {
  const p = toKstParts(value)
  if (!p) return fallback
  return `${pad2(p.hour)}:${pad2(p.minute)}`
}

/** 2027년 3월 15일(월) 14:00 — 평가위원 화면처럼 풀어 쓰는 곳에 쓴다. */
export function formatDateTimeLong(value: string | Date | null | undefined, fallback = '-'): string {
  const p = toKstParts(value)
  if (!p) return fallback
  return `${p.year}년 ${p.month}월 ${p.day}일(${WEEKDAYS[p.weekday]}) ${pad2(p.hour)}:${pad2(p.minute)}`
}

/** ISO 문자열 → <input type="datetime-local"> 값(한국 시간). 예: 2027-03-15T14:00 */
export function isoToKstInput(value: string | null | undefined): string {
  const p = toKstParts(value)
  if (!p) return ''
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`
}

/** <input type="datetime-local"> 값(한국 시간으로 본다) → UTC ISO 문자열. 비었거나 잘못된 값이면 null. */
export function kstInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!m) return null
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
  const time = utc - KST_OFFSET_MS
  if (Number.isNaN(time)) return null
  return new Date(time).toISOString()
}

/** 정수 부분에 천 단위 쉼표를 넣는다. */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * 숫자를 천 단위 쉼표와 함께 보여준다. 소수는 maxFractionDigits 자리까지만 남기고 끝의 0은 뗀다.
 * 예: formatNumber(1234567.5) → "1,234,567.5"
 */
export function formatNumber(value: number | null | undefined, maxFractionDigits = 4, fallback = '-'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback
  const fixed = new Decimal(value).toDecimalPlaces(maxFractionDigits, Decimal.ROUND_HALF_UP).toFixed()
  const negative = fixed.startsWith('-')
  const [intPart, fracPart] = (negative ? fixed.slice(1) : fixed).split('.')
  return `${negative ? '-' : ''}${groupThousands(intPart)}${fracPart ? `.${fracPart}` : ''}`
}

/**
 * 점수를 정해진 소수 자릿수로 보여준다(사업의 decimalPlaces를 넘긴다). 예: formatScore(79.4, 2) → "79.40"
 * 값이 없으면 fallback. 계산용이 아니라 표시용이다. 반올림 규칙은 domain/scoring의 roundScore가 정한다.
 */
export function formatScore(value: number | null | undefined, decimalPlaces = 2, fallback = '-'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback
  return new Decimal(value).toFixed(Math.max(0, decimalPlaces), Decimal.ROUND_HALF_UP)
}

/** 금액. 예: formatMoney(450000000) → "450,000,000원" */
export function formatMoney(value: number | null | undefined, fallback = '-'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback
  const n = Math.trunc(value)
  return `${n < 0 ? '-' : ''}${groupThousands(String(Math.abs(n)))}원`
}

const KOREAN_UNITS = ['', '만', '억', '조', '경'] as const

/**
 * 금액 한글 읽기. 만 단위로 끊어 읽는다.
 * 예: 450000000 → "4억 5,000만 원", 100000000 → "1억 원", 1234567890 → "12억 3,456만 7,890원", 0 → "0원"
 */
export function formatMoneyKorean(value: number | null | undefined, fallback = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback
  const n = Math.trunc(value)
  if (n === 0) return '0원'
  let rest = Math.abs(n)
  const groups: string[] = []
  let endsWithUnit = false
  for (let i = 0; rest > 0 && i < KOREAN_UNITS.length; i += 1) {
    const chunk = rest % 10000
    rest = Math.floor(rest / 10000)
    if (chunk > 0) {
      groups.unshift(`${groupThousands(String(chunk))}${KOREAN_UNITS[i]}`)
      if (groups.length === 1) endsWithUnit = i > 0
    }
  }
  return `${n < 0 ? '-' : ''}${groups.join(' ')}${endsWithUnit ? ' 원' : '원'}`
}

/** 파일 크기. 예: 1536 → "1.5KB", 3145728 → "3MB" */
export function formatFileSize(bytes: number | null | undefined, fallback = '-'): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return fallback
  const units = ['B', 'KB', 'MB', 'GB'] as const
  let size = bytes
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  const text = unit === 0 ? String(Math.round(size)) : new Decimal(size).toDecimalPlaces(1).toFixed()
  return `${text}${units[unit]}`
}
