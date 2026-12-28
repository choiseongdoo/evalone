import { describe, expect, it } from 'vitest'
import {
  formatDate,
  formatDateTime,
  formatDateTimeLong,
  formatFileSize,
  formatMoney,
  formatMoneyKorean,
  formatNumber,
  formatScore,
  formatTime,
  isoToKstInput,
  kstInputToIso,
} from './format'

describe('날짜와 시각(한국 시간)', () => {
  it('UTC 문자열을 한국 시간으로 보여준다', () => {
    expect(formatDate('2027-03-15T05:02:00.000Z')).toBe('2027-03-15')
    expect(formatDateTime('2027-03-15T05:02:00.000Z')).toBe('2027-03-15 14:02')
    expect(formatTime('2027-03-15T05:02:00.000Z')).toBe('14:02')
    expect(formatDateTimeLong('2027-03-15T05:00:00.000Z')).toBe('2027년 3월 15일(월) 14:00')
  })

  it('UTC로는 전날이어도 한국 날짜로 넘어간다', () => {
    expect(formatDate('2027-03-14T15:00:00.000Z')).toBe('2027-03-15')
    expect(formatDateTime('2026-12-31T15:30:00.000Z')).toBe('2027-01-01 00:30')
  })

  it('값이 없거나 잘못되면 대체 문구를 쓴다', () => {
    expect(formatDate(null)).toBe('-')
    expect(formatDateTime(undefined, '미정')).toBe('미정')
    expect(formatTime('날짜 아님')).toBe('-')
  })

  it('datetime-local 입력값과 서로 바꾼다', () => {
    expect(isoToKstInput('2027-03-15T05:00:00.000Z')).toBe('2027-03-15T14:00')
    expect(kstInputToIso('2027-03-15T14:00')).toBe('2027-03-15T05:00:00.000Z')
    expect(isoToKstInput(null)).toBe('')
    expect(kstInputToIso('')).toBeNull()
  })
})

describe('숫자와 점수', () => {
  it('천 단위 쉼표를 넣고 끝의 0은 뗀다', () => {
    expect(formatNumber(1234567.5)).toBe('1,234,567.5')
    expect(formatNumber(1000)).toBe('1,000')
    expect(formatNumber(-1234.5678, 2)).toBe('-1,234.57')
    expect(formatNumber(null)).toBe('-')
  })

  it('점수는 자릿수를 채워 보여준다', () => {
    expect(formatScore(79.4, 2)).toBe('79.40')
    expect(formatScore(15.7895, 4)).toBe('15.7895')
    expect(formatScore(62, 1)).toBe('62.0')
    expect(formatScore(9, 0)).toBe('9')
    expect(formatScore(null, 2)).toBe('-')
    expect(formatScore(undefined, 2, '(미입력)')).toBe('(미입력)')
  })
})

describe('금액', () => {
  it('쉼표와 "원"을 붙인다', () => {
    expect(formatMoney(450000000)).toBe('450,000,000원')
    expect(formatMoney(0)).toBe('0원')
    expect(formatMoney(null)).toBe('-')
  })

  it('한글로 읽는다', () => {
    expect(formatMoneyKorean(450000000)).toBe('4억 5,000만 원')
    expect(formatMoneyKorean(100000000)).toBe('1억 원')
    expect(formatMoneyKorean(95000000)).toBe('9,500만 원')
    expect(formatMoneyKorean(1234567890)).toBe('12억 3,456만 7,890원')
    expect(formatMoneyKorean(100000005)).toBe('1억 5원')
    expect(formatMoneyKorean(5000)).toBe('5,000원')
    expect(formatMoneyKorean(1500000000000)).toBe('1조 5,000억 원')
    expect(formatMoneyKorean(0)).toBe('0원')
    expect(formatMoneyKorean(null)).toBe('')
  })
})

describe('파일 크기', () => {
  it('단위를 붙인다', () => {
    expect(formatFileSize(512)).toBe('512B')
    expect(formatFileSize(1536)).toBe('1.5KB')
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3MB')
    expect(formatFileSize(null)).toBe('-')
  })
})
