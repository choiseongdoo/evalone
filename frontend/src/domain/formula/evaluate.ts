/**
 * 구문 트리를 따라가며 계산한다. 숫자는 문자열에서 바로 십진수로 만들고,
 * 중간 계산은 유효 자릿수 40자리로 하며 자릿수를 맞추지 않는다. 비교와 반올림·버림·올림은
 * 40자리에서 끊겨 생긴 끝자리 오차를 정리한 값으로 한다.
 * 나누는 값이 0인지는 거기까지 쌓인 오차의 한도와 견준다. 1 − 1/3 − 1/3 − 1/3이 0이 아니라 1e-40으로 나오기 때문이다.
 * eval이나 Function 생성자를 쓰지 않는다.
 */
import Decimal from 'decimal.js'
import { CalcError } from './ast'
import type { Node } from './ast'
import { D, ZERO, settle } from './decimal'
import type { Dec } from './decimal'
import { findFunction, findVariable, nameKey } from './names'

/** 계산한 값과, 유효 자릿수에서 끊긴 자리가 쌓여 생겼을 수 있는 오차의 한도 */
export interface Num {
  value: Dec
  slip: Dec
}

export type Value = Num | boolean

/** 변수와 보조 값의 값. 열쇠는 variableKey / nameKey로 만든다. */
export type Env = ReadonlyMap<string, Num>

/** 변수는 한글 이름의 열쇠로, 보조 값은 자기 이름의 열쇠로 찾는다. */
export function envKey(name: string): string {
  const variable = findVariable(name)
  return variable ? nameKey(variable.name) : nameKey(name)
}

/** 연산 하나에서 끊긴 만큼을 재는 데만 쓰는, 자릿수가 넉넉한 계산기. 40자리 두 수의 곱을 모두 담는다. */
const WIDE = Decimal.clone({ precision: 100, rounding: Decimal.ROUND_HALF_UP })

export function exact(value: Dec): Num {
  return { value, slip: ZERO }
}

/** 이 연산에서 끊긴 만큼에, 피연산자에서 넘어온 오차를 더한다. */
function withSlip(value: Dec, precise: Dec, carried: Dec): Num {
  return { value, slip: carried.plus(precise.minus(value).abs()) }
}

function negate(a: Num): Num {
  return { value: a.value.neg(), slip: a.slip }
}

function add(a: Num, b: Num): Num {
  return withSlip(a.value.plus(b.value), WIDE.add(a.value, b.value), a.slip.plus(b.slip))
}

function multiply(a: Num, b: Num): Num {
  const carried = a.value.abs().times(b.slip).plus(b.value.abs().times(a.slip)).plus(a.slip.times(b.slip))
  return withSlip(a.value.times(b.value), WIDE.mul(a.value, b.value), carried)
}

/**
 * 오차의 한도 안에 있어 0과 구별할 수 없는 값인지.
 * 크기만 보고 판단하지 않으므로 1 ÷ 금액²처럼 정상으로 아주 작은 값은 0이 아니다.
 */
export function isZero(a: Num): boolean {
  return a.value.isZero() || a.value.abs().lte(a.slip.times(2))
}

export function divide(a: Num, b: Num): Num {
  if (isZero(b)) throw new CalcError('DIV_ZERO', '0으로 나누었습니다.')
  const value = a.value.div(b.value)
  const carried = a.slip.plus(value.abs().times(b.slip)).div(b.value.abs().minus(b.slip))
  return withSlip(value, WIDE.div(a.value, b.value), carried)
}

/** 계산 과정에 적을 값. 끝자리 오차를 정리하되, 정상으로 아주 작은 값을 0으로 적지 않는다. */
export function displayValue(a: Num): Dec {
  const settled = settle(a.value)
  return settled.isZero() && !isZero(a) ? a.value.toSignificantDigits(30) : settled
}

function asNumber(value: Value): Num {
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
      const value = exact(new D(node.text))
      return node.percent ? divide(value, exact(new D(100))) : value
    }
    case 'name': {
      const value = env.get(envKey(node.name))
      if (value === undefined) {
        throw new CalcError('INTERNAL', `'${node.name}'의 값을 찾을 수 없습니다.`)
      }
      return value
    }
    case 'neg':
      return negate(asNumber(evaluate(node.operand, env)))
    case 'bin': {
      const left = asNumber(evaluate(node.left, env))
      const right = asNumber(evaluate(node.right, env))
      switch (node.op) {
        case '+':
          return add(left, right)
        case '-':
          return add(left, negate(right))
        case '*':
          return multiply(left, right)
        default:
          return divide(left, right)
      }
    }
    case 'cmp': {
      const order = settle(asNumber(evaluate(node.left, env)).value).cmp(settle(asNumber(evaluate(node.right, env)).value))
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
      const pick = (sign: 1 | -1): Num => {
        const a = asNumber(arg(0))
        const b = asNumber(arg(1))
        return { value: a.value.cmp(b.value) * sign >= 0 ? a.value : b.value, slip: D.max(a.slip, b.slip) }
      }
      const round = (rounding: Decimal.Rounding): Num => {
        const value = settle(asNumber(arg(0)).value)
        return exact(value.toDecimalPlaces(roundingDigits(name, asNumber(arg(1)).value), rounding))
      }
      switch (name) {
        case '최대':
          return pick(1)
        case '최소':
          return pick(-1)
        case '반올림':
          return round(Decimal.ROUND_HALF_UP)
        case '버림':
          return round(Decimal.ROUND_DOWN)
        case '올림':
          return round(Decimal.ROUND_UP)
        case '절대값': {
          const a = asNumber(arg(0))
          return { value: a.value.abs(), slip: a.slip }
        }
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
