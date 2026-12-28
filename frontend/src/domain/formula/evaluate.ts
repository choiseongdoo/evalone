/**
 * 구문 트리를 따라가며 계산한다. 숫자는 문자열에서 바로 십진수로 만들고,
 * 중간 계산은 유효 자릿수 40자리로 하며 자릿수를 맞추지 않는다.
 * eval이나 Function 생성자를 쓰지 않는다.
 */
import Decimal from 'decimal.js'
import { CalcError } from './ast'
import type { Node } from './ast'
import { D } from './decimal'
import type { Dec } from './decimal'
import { findFunction, findVariable, nameKey } from './names'

export type Value = Dec | boolean

/** 변수와 보조 값의 값. 열쇠는 variableKey / nameKey로 만든다. */
export type Env = ReadonlyMap<string, Dec>

/** 변수는 한글 이름의 열쇠로, 보조 값은 자기 이름의 열쇠로 찾는다. */
export function envKey(name: string): string {
  const variable = findVariable(name)
  return variable ? nameKey(variable.name) : nameKey(name)
}

function asNumber(value: Value): Dec {
  if (typeof value === 'boolean') {
    throw new CalcError('INTERNAL', '숫자가 와야 할 자리에 참·거짓 값이 왔습니다.')
  }
  return value
}

function asBoolean(value: Value): boolean {
  if (typeof value !== 'boolean') {
    throw new CalcError('INTERNAL', '조건이 와야 할 자리에 숫자가 왔습니다.')
  }
  return value
}

/** 반올림·버림·올림의 자릿수 인자를 검사해 정수로 돌려준다. */
export function roundingDigits(functionName: string, digits: Dec): number {
  if (!digits.isInteger() || digits.lt(0) || digits.gt(10)) {
    throw new CalcError(
      'BAD_ARGUMENT',
      `${functionName}의 소수 자릿수가 ${digits.toFixed()}입니다. 자릿수는 0~10의 정수여야 합니다.`,
    )
  }
  return digits.toNumber()
}

export function evaluate(node: Node, env: Env): Value {
  switch (node.kind) {
    case 'num': {
      const value = new D(node.text)
      return node.percent ? value.div(100) : value
    }
    case 'name': {
      const value = env.get(envKey(node.name))
      if (value === undefined) {
        throw new CalcError('INTERNAL', `'${node.name}'의 값을 찾을 수 없습니다.`)
      }
      return value
    }
    case 'neg':
      return asNumber(evaluate(node.operand, env)).neg()
    case 'bin': {
      const left = asNumber(evaluate(node.left, env))
      const right = asNumber(evaluate(node.right, env))
      switch (node.op) {
        case '+':
          return left.plus(right)
        case '-':
          return left.minus(right)
        case '*':
          return left.times(right)
        default:
          if (right.isZero()) throw new CalcError('DIV_ZERO', '0으로 나누었습니다.')
          return left.div(right)
      }
    }
    case 'cmp': {
      const order = asNumber(evaluate(node.left, env)).cmp(asNumber(evaluate(node.right, env)))
      switch (node.op) {
        case '>=':
          return order >= 0
        case '<=':
          return order <= 0
        case '>':
          return order > 0
        case '<':
          return order < 0
        case '=':
          return order === 0
        default:
          return order !== 0
      }
    }
    case 'call': {
      const spec = findFunction(node.name)
      if (spec === undefined || spec.params.length !== node.args.length) {
        throw new CalcError('INTERNAL', `'${node.name}' 함수를 계산할 수 없습니다.`)
      }
      const name = spec.info.name
      const arg = (i: number): Value => evaluate(node.args[i], env)
      switch (name) {
        case '최대':
          return D.max(asNumber(arg(0)), asNumber(arg(1)))
        case '최소':
          return D.min(asNumber(arg(0)), asNumber(arg(1)))
        case '반올림': {
          const value = asNumber(arg(0))
          return value.toDecimalPlaces(roundingDigits(name, asNumber(arg(1))), Decimal.ROUND_HALF_UP)
        }
        case '버림': {
          const value = asNumber(arg(0))
          return value.toDecimalPlaces(roundingDigits(name, asNumber(arg(1))), Decimal.ROUND_DOWN)
        }
        case '올림': {
          const value = asNumber(arg(0))
          return value.toDecimalPlaces(roundingDigits(name, asNumber(arg(1))), Decimal.ROUND_UP)
        }
        case '절대값':
          return asNumber(arg(0)).abs()
        case '만약':
          // 고른 쪽만 계산한다.
          return asBoolean(arg(0)) ? asNumber(arg(1)) : asNumber(arg(2))
        case '그리고': {
          const left = asBoolean(arg(0))
          const right = asBoolean(arg(1))
          return left && right
        }
        case '또는': {
          const left = asBoolean(arg(0))
          const right = asBoolean(arg(1))
          return left || right
        }
        case '아님':
          return !asBoolean(arg(0))
        default:
          throw new CalcError('INTERNAL', `'${node.name}' 함수를 계산할 수 없습니다.`)
      }
    }
  }
}
