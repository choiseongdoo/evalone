/**
 * 재귀 하강 파서. 문법은 docs/05-price-formula.md 5.3.
 *
 *   expr     = additive [ compOp additive ]
 *   additive = term { ("+" | "-") term }
 *   term     = unary { ("*" | "/") unary }
 *   unary    = [ "-" ] primary
 *   primary  = NUMBER | PERCENT | NAME | NAME "(" expr { "," expr } ")" | "(" expr ")"
 *
 * 이름이 실제로 있는 변수·함수인지, 인자 개수가 맞는지는 여기서 보지 않는다(analyze.ts).
 */
import { FormulaError } from './ast'
import type { ArithOp, CompOp, Node } from './ast'
import { tokenize } from './lexer'
import type { Token } from './lexer'

/** 수식 하나의 최대 글자 수 */
export const MAX_EXPRESSION_LENGTH = 500
/** 괄호를 겹칠 수 있는 최대 깊이 */
export const MAX_PAREN_DEPTH = 32

/** 오류 문장에 보여줄 기호. 곱셈과 나눗셈은 화면의 버튼과 같은 글자로 보여준다. */
function symbolOf(token: Token): string {
  if (token.text === '*') return '×'
  if (token.text === '/') return '÷'
  return token.text
}

/** 수식 원문을 구문 트리로 바꾼다. 해석할 수 없으면 FormulaError를 던진다. */
export function parseExpression(source: string): Node {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    throw new FormulaError(
      `수식이 너무 깁니다(${source.length}자). 수식 하나는 ${MAX_EXPRESSION_LENGTH}자까지 쓸 수 있습니다. 여러 번 쓰는 부분을 보조 값으로 빼세요.`,
      MAX_EXPRESSION_LENGTH,
    )
  }

  const tokens = tokenize(source)
  if (tokens.length === 1) {
    throw new FormulaError('수식이 비어 있습니다. 수식을 적으세요.', 0)
  }

  let index = 0
  let depth = 0
  const peek = (): Token => tokens[index]
  const take = (): Token => {
    const token = tokens[index]
    index += 1
    return token
  }
  const previous = (): Token | null => (index > 0 ? tokens[index - 1] : null)

  /** 값이 끝난 자리에 올 수 없는 토큰이 왔을 때의 오류 */
  function trailingError(token: Token): FormulaError {
    switch (token.type) {
      case 'rparen':
        return new FormulaError('닫는 괄호 )가 하나 많습니다. 여는 괄호와 짝이 맞는지 확인하세요.', token.pos)
      case 'comma': {
        const before = previous()
        const after = tokens[index + 1]
        if (before !== null && before.type === 'num' && after !== undefined && after.type === 'num') {
          return new FormulaError(
            `숫자에 쉼표를 쓸 수 없습니다. ${before.text},${after.text} → ${before.text}${after.text}처럼 쉼표를 빼고 적으세요.`,
            token.pos,
          )
        }
        return new FormulaError(
          '쉼표는 함수의 인자를 나눌 때만 씁니다. 숫자의 자릿수 쉼표라면 지우세요.',
          token.pos,
        )
      }
      case 'cmp':
        return new FormulaError(
          '비교는 한 수식에 한 번만 쓸 수 있습니다. 조건이 여러 개면 그리고(조건, 조건)이나 또는(조건, 조건)으로 묶으세요.',
          token.pos,
        )
      case 'end':
        return new FormulaError('수식이 중간에 끝났습니다.', token.pos)
      default:
        return new FormulaError(
          '값 두 개가 기호 없이 이어져 있습니다. 사이에 +, -, ×, ÷ 가운데 하나를 넣으세요.',
          token.pos,
        )
    }
  }

  /** 값이 와야 할 자리에 다른 것이 왔을 때의 오류 */
  function missingValueError(token: Token): FormulaError {
    const before = previous()
    switch (token.type) {
      case 'end':
        if (before !== null && (before.type === 'op' || before.type === 'cmp')) {
          return new FormulaError(
            `수식이 기호 '${symbolOf(before)}'에서 끝났습니다. 기호 뒤에 값을 적거나 기호를 지우세요.`,
            before.pos,
          )
        }
        return new FormulaError('수식이 중간에 끝났습니다. 빠진 값을 적으세요.', token.pos)
      case 'rparen':
        if (before !== null && before.type === 'lparen') {
          return new FormulaError('괄호 안이 비어 있습니다. 괄호 안에 값을 적거나 괄호를 지우세요.', before.pos)
        }
        return new FormulaError('닫는 괄호 ) 앞에 값이 없습니다. 값을 적거나 앞의 기호를 지우세요.', token.pos)
      case 'comma':
        return new FormulaError('쉼표 앞에 값이 없습니다. 값을 적거나 쉼표를 지우세요.', token.pos)
      case 'cmp':
        if (before !== null && before.type === 'cmp') {
          return new FormulaError(
            `비교 기호 '${before.text}${token.text}'는 쓸 수 없습니다. 비교 기호는 >=, <=, >, <, =, <> 가운데 하나를 쓰세요.`,
            before.pos,
          )
        }
        return new FormulaError(`'${token.text}' 앞에 값이 없습니다. 비교할 값을 앞에 적으세요.`, token.pos)
      case 'op':
        if (token.text === '-' && before !== null && before.type === 'op' && before.text === '-') {
          return new FormulaError('- 기호가 연달아 있습니다. 하나를 지우거나 괄호로 묶으세요. 예: 5 - (-3)', token.pos)
        }
        return new FormulaError(
          `'${symbolOf(token)}' 앞에 값이 없습니다. 기호 앞뒤에 값을 적으세요.`,
          token.pos,
        )
      default:
        return new FormulaError('여기에 값이 와야 합니다.', token.pos)
    }
  }

  function open(token: Token): void {
    depth += 1
    if (depth > MAX_PAREN_DEPTH) {
      throw new FormulaError(
        `괄호를 ${MAX_PAREN_DEPTH}단계보다 깊게 겹칠 수 없습니다. 안쪽 계산을 보조 값으로 빼세요.`,
        token.pos,
      )
    }
  }

  function close(): void {
    const token = peek()
    if (token.type === 'rparen') {
      take()
      depth -= 1
      return
    }
    if (token.type === 'end') {
      const count = depth === 1 ? '하나' : `${depth}개`
      throw new FormulaError(`닫는 괄호가 ${count} 모자랍니다. 수식 끝이나 알맞은 자리에 )를 넣으세요.`, token.pos)
    }
    throw trailingError(token)
  }

  function parseExpr(): Node {
    const left = parseAdditive()
    const operator = peek()
    if (operator.type !== 'cmp') return left
    take()
    const right = parseAdditive()
    if (peek().type === 'cmp') throw trailingError(peek())
    return { kind: 'cmp', op: operator.text as CompOp, left, right, pos: operator.pos }
  }

  function parseAdditive(): Node {
    let left = parseTerm()
    for (;;) {
      const operator = peek()
      if (operator.type !== 'op' || (operator.text !== '+' && operator.text !== '-')) return left
      take()
      const right = parseTerm()
      left = { kind: 'bin', op: operator.text as ArithOp, left, right, pos: operator.pos }
    }
  }

  function parseTerm(): Node {
    let left = parseUnary()
    for (;;) {
      const operator = peek()
      if (operator.type !== 'op' || (operator.text !== '*' && operator.text !== '/')) return left
      take()
      const right = parseUnary()
      left = { kind: 'bin', op: operator.text as ArithOp, left, right, pos: operator.pos }
    }
  }

  function parseUnary(): Node {
    const token = peek()
    if (token.type === 'op' && token.text === '-') {
      take()
      const operand = parsePrimary()
      return { kind: 'neg', operand, pos: token.pos }
    }
    return parsePrimary()
  }

  function parsePrimary(): Node {
    const token = peek()
    if (token.type === 'num' || token.type === 'pct') {
      take()
      return { kind: 'num', text: token.text, percent: token.type === 'pct', pos: token.pos }
    }
    if (token.type === 'name') {
      take()
      const paren = peek()
      if (paren.type !== 'lparen') return { kind: 'name', name: token.text, pos: token.pos }
      take()
      open(paren)
      if (peek().type === 'rparen') {
        throw new FormulaError(`${token.text}( ) 안에 값이 없습니다. 괄호 안에 인자를 적으세요.`, paren.pos)
      }
      const args: Node[] = [parseExpr()]
      while (peek().type === 'comma') {
        take()
        args.push(parseExpr())
      }
      close()
      return { kind: 'call', name: token.text, args, pos: token.pos }
    }
    if (token.type === 'lparen') {
      take()
      open(token)
      const inner = parseExpr()
      close()
      return inner
    }
    throw missingValueError(token)
  }

  const tree = parseExpr()
  if (peek().type !== 'end') throw trailingError(peek())
  return tree
}
