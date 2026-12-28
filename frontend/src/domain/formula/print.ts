/**
 * 구문 트리를 다시 글로 쓴다.
 * - printExplained: 괄호를 모두 친 형태. 편집기의 "해석"에 쓴다. 80%는 0.8로 풀어 쓴다.
 * - printPlain: 꼭 필요한 괄호만 친 형태. 산식 요약문에 쓴다. 80%는 그대로 둔다.
 * 변수와 함수는 한글 이름으로 통일해 보여준다.
 */
import type { CompOp, Node } from './ast'
import { D } from './decimal'
import { findFunction, findVariable } from './names'

const ARITH_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' } as const
const COMP_SYMBOL: Record<CompOp, string> = { '>=': '≥', '<=': '≤', '>': '>', '<': '<', '=': '=', '<>': '≠' }

function displayName(name: string): string {
  return findVariable(name)?.name ?? name
}

function displayFunction(name: string): string {
  return findFunction(name)?.info.name ?? name
}

function isCompound(node: Node): boolean {
  return node.kind === 'bin' || node.kind === 'cmp' || node.kind === 'neg'
}

export function printExplained(node: Node): string {
  const wrapped = (child: Node): string => {
    const text = printExplained(child)
    return isCompound(child) ? `(${text})` : text
  }
  switch (node.kind) {
    case 'num': {
      const value = new D(node.text)
      return (node.percent ? value.div(100) : value).toFixed()
    }
    case 'name':
      return displayName(node.name)
    case 'neg':
      return `-${wrapped(node.operand)}`
    case 'bin':
      return `${wrapped(node.left)} ${ARITH_SYMBOL[node.op]} ${wrapped(node.right)}`
    case 'cmp':
      return `${wrapped(node.left)} ${COMP_SYMBOL[node.op]} ${wrapped(node.right)}`
    case 'call':
      return `${displayFunction(node.name)}(${node.args.map(printExplained).join(', ')})`
  }
}

/** 묶는 힘. 클수록 먼저 계산한다. */
function precedence(node: Node): number {
  switch (node.kind) {
    case 'cmp':
      return 1
    case 'bin':
      return node.op === '+' || node.op === '-' ? 2 : 3
    case 'neg':
      return 4
    default:
      return 5
  }
}

export function printPlain(node: Node): string {
  switch (node.kind) {
    case 'num':
      return node.percent ? `${node.text}%` : node.text
    case 'name':
      return displayName(node.name)
    case 'neg': {
      const text = printPlain(node.operand)
      return precedence(node.operand) < 5 ? `-(${text})` : `-${text}`
    }
    case 'bin':
    case 'cmp': {
      const own = precedence(node)
      const leftText = printPlain(node.left)
      const rightText = printPlain(node.right)
      const left = precedence(node.left) < own ? `(${leftText})` : leftText
      // 같은 순위는 왼쪽부터 계산하므로, 오른쪽에 같은 순위가 있으면 원문에 괄호가 있었던 것이다.
      const right = precedence(node.right) <= own || node.right.kind === 'neg' ? `(${rightText})` : rightText
      const symbol = node.kind === 'bin' ? ARITH_SYMBOL[node.op] : COMP_SYMBOL[node.op]
      return `${left} ${symbol} ${right}`
    }
    case 'call':
      return `${displayFunction(node.name)}(${node.args.map(printPlain).join(', ')})`
  }
}
