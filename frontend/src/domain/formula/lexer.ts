/**
 * 수식을 토큰으로 나눈다. 규정 문서에서 복사해 붙인 글자(× ÷ − ≥ ≤ ≠, 전각 문자)를
 * 여기서 표준 기호로 바꾼다. 위치(pos)는 원문 기준이다.
 */
import { FormulaError } from './ast'

export type TokenType = 'num' | 'pct' | 'name' | 'op' | 'cmp' | 'lparen' | 'rparen' | 'comma' | 'end'

export interface Token {
  type: TokenType
  /** 표준 기호로 바꾼 글자. num과 pct는 숫자 부분만(80%면 "80") */
  text: string
  pos: number
  end: number
}

/** 전각 문자(！～)와 곱셈·나눗셈·뺄셈 기호를 반각 표준 기호로 바꾼다. 한 글자는 한 글자로만 바뀐다. */
export function normalizeChar(ch: string): string {
  const code = ch.charCodeAt(0)
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0)
  if (ch === '\u00d7') return '*' // ×
  if (ch === '\u00f7') return '/' // ÷
  if (ch === '\u2212') return '-' // −
  return ch
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0' || ch === '\u3000'
}

function isDigit(ch: string): boolean {
  return ch.length === 1 && ch >= '0' && ch <= '9'
}

export function isNameStart(ch: string): boolean {
  if (ch.length !== 1) return false
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || (ch >= '\uac00' && ch <= '\ud7a3')
}

function isNamePart(ch: string): boolean {
  return isNameStart(ch) || isDigit(ch)
}

function illegalCharMessage(ch: string): string {
  const base = `수식에 쓸 수 없는 글자 '${ch}'가 있습니다.`
  if (ch === '^') return `${base} 거듭제곱은 지원하지 않습니다. 같은 값을 ×로 곱하세요.`
  if (ch === '"' || ch === "'" || ch === '\u201c' || ch === '\u201d' || ch === '\u2018' || ch === '\u2019')
    return `${base} 문자열은 쓸 수 없습니다. 따옴표를 지우세요.`
  if (ch === '[' || ch === ']' || ch === '{' || ch === '}') return `${base} 괄호는 ( )만 쓸 수 있습니다.`
  if (ch === '&' || ch === '|') return `${base} 조건을 묶을 때는 그리고(조건, 조건), 또는(조건, 조건)을 쓰세요.`
  if (ch === '!') return `${base} '같지 않다'는 <> 로, '아니다'는 아님(조건)으로 쓰세요.`
  if (ch === ';' || ch === ':') return `${base} 함수의 인자는 쉼표(,)로 나눕니다.`
  if (ch === '$') return `${base} 금액 기호와 단위는 적지 않습니다.`
  return `${base} 숫자, 이름(한글·영문), + - × ÷ ( ) , % 와 비교 기호만 쓸 수 있습니다.`
}

/** 수식 전체를 토큰으로 나눈다. 마지막에 end 토큰이 붙는다. 쓸 수 없는 글자가 있으면 FormulaError. */
export function tokenize(source: string): Token[] {
  // 자모가 풀어진 한글(NFD)이 붙여넣어져도 같은 이름으로 읽는다. 보통의 입력은 그대로다.
  const src = source.normalize('NFC')
  const tokens: Token[] = []
  const n = src.length
  const at = (k: number): string => (k < n ? normalizeChar(src[k]) : '')
  let i = 0

  while (i < n) {
    const c = at(i)
    if (isSpace(c)) {
      i += 1
      continue
    }

    if (isDigit(c)) {
      const start = i
      let text = ''
      while (isDigit(at(i))) {
        text += at(i)
        i += 1
      }
      if (at(i) === '.') {
        if (!isDigit(at(i + 1))) {
          throw new FormulaError(`소수점 뒤에 숫자가 없습니다. ${text}.5처럼 숫자를 이어 쓰거나 점을 지우세요.`, i)
        }
        text += '.'
        i += 1
        while (isDigit(at(i))) {
          text += at(i)
          i += 1
        }
        if (at(i) === '.') {
          throw new FormulaError('숫자에 소수점이 두 번 있습니다. 소수점은 한 번만 쓰세요.', i)
        }
      }
      if (isNameStart(at(i))) {
        throw new FormulaError(
          `숫자 ${text} 바로 뒤에 글자가 올 수 없습니다. 곱하려면 사이에 ×를 넣으세요. 단위(원, 점)와 지수 표기(1e5)는 쓰지 않습니다.`,
          i,
        )
      }
      if (at(i) === '%') {
        i += 1
        tokens.push({ type: 'pct', text, pos: start, end: i })
      } else {
        tokens.push({ type: 'num', text, pos: start, end: i })
      }
      continue
    }

    if (isNameStart(c)) {
      const start = i
      let text = ''
      while (isNamePart(at(i))) {
        text += at(i)
        i += 1
      }
      tokens.push({ type: 'name', text, pos: start, end: i })
      continue
    }

    const start = i
    switch (c) {
      case '+':
      case '-':
      case '*':
      case '/':
        i += 1
        tokens.push({ type: 'op', text: c, pos: start, end: i })
        continue
      case '(':
        i += 1
        tokens.push({ type: 'lparen', text: c, pos: start, end: i })
        continue
      case ')':
        i += 1
        tokens.push({ type: 'rparen', text: c, pos: start, end: i })
        continue
      case ',':
        i += 1
        tokens.push({ type: 'comma', text: c, pos: start, end: i })
        continue
      case '>':
        if (at(i + 1) === '=') {
          i += 2
          tokens.push({ type: 'cmp', text: '>=', pos: start, end: i })
        } else {
          i += 1
          tokens.push({ type: 'cmp', text: '>', pos: start, end: i })
        }
        continue
      case '<':
        if (at(i + 1) === '=') {
          i += 2
          tokens.push({ type: 'cmp', text: '<=', pos: start, end: i })
        } else if (at(i + 1) === '>') {
          i += 2
          tokens.push({ type: 'cmp', text: '<>', pos: start, end: i })
        } else {
          i += 1
          tokens.push({ type: 'cmp', text: '<', pos: start, end: i })
        }
        continue
      case '=':
        i += 1
        tokens.push({ type: 'cmp', text: '=', pos: start, end: i })
        continue
      case '\u2265': // ≥
        i += 1
        tokens.push({ type: 'cmp', text: '>=', pos: start, end: i })
        continue
      case '\u2264': // ≤
        i += 1
        tokens.push({ type: 'cmp', text: '<=', pos: start, end: i })
        continue
      case '\u2260': // ≠
        i += 1
        tokens.push({ type: 'cmp', text: '<>', pos: start, end: i })
        continue
      case '%':
        throw new FormulaError('%는 숫자 바로 뒤에만 쓸 수 있습니다. 예: 80%', i)
      case '.':
        throw new FormulaError('소수는 0.5처럼 앞에 0을 적으세요.', i)
      default:
        // 이모지처럼 두 단위로 된 글자도 한 글자로 보여준다.
        throw new FormulaError(illegalCharMessage(String.fromCodePoint(src.codePointAt(i) ?? 0)), i)
    }
  }

  tokens.push({ type: 'end', text: '', pos: n, end: n })
  return tokens
}
