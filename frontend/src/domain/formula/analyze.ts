/**
 * 구문 트리의 저장 전 검사(docs/05-price-formula.md 5.5).
 * 이름이 있는지, 인자 개수가 맞는지, 조건은 참·거짓이고 수식은 숫자인지, 0으로 직접 나누지 않는지 본다.
 */
import { CalcError } from './ast'
import type { Node } from './ast'
import { evaluate, isZero, roundingDigits } from './evaluate'
import {
  findFunction,
  findVariable,
  functionCandidates,
  nameKey,
  suggestName,
  variableCandidates,
} from './names'
import type { ValueType } from './names'
import { josa } from './josa'

export interface AnalyzeIssue {
  position: number | null
  message: string
}

/** 수식이 놓인 자리에서 쓸 수 있는 보조 값 */
export interface Scope {
  /** 이 수식보다 앞에서 정의된 보조 값. 열쇠(nameKey) → 화면에 보여줄 이름 */
  definitions: ReadonlyMap<string, string>
  /** 이 수식보다 뒤에서 정의되는 보조 값(참조하면 오류) */
  laterDefinitions: ReadonlyMap<string, string>
  /** 이 수식이 보조 값의 수식이면 그 보조 값의 열쇠 */
  selfKey: string | null
}

export const EMPTY_SCOPE: Scope = { definitions: new Map(), laterDefinitions: new Map(), selfKey: null }

/** 이름이 하나도 없어 값이 정해져 있는 수식인가 */
function isConstant(node: Node): boolean {
  switch (node.kind) {
    case 'num':
      return true
    case 'name':
      return false
    case 'neg':
      return isConstant(node.operand)
    case 'bin':
    case 'cmp':
      return isConstant(node.left) && isConstant(node.right)
    case 'call':
      return findFunction(node.name) !== undefined && node.args.every(isConstant)
  }
}

function endsWithNumber(node: Node): boolean {
  switch (node.kind) {
    case 'num':
      return !node.percent
    case 'neg':
      return endsWithNumber(node.operand)
    case 'bin':
    case 'cmp':
      return endsWithNumber(node.right)
    default:
      return false
  }
}

function startsWithThreeDigits(node: Node): boolean {
  switch (node.kind) {
    case 'num':
      return /^\d{3}(\.\d+)?$/.test(node.text)
    case 'bin':
    case 'cmp':
      return startsWithThreeDigits(node.left)
    default:
      return false
  }
}

/** 최대(입찰가격, 1,500)처럼 숫자에 쉼표를 넣어 인자가 늘어난 것으로 보이는가 */
function looksLikeThousandsComma(args: Node[]): boolean {
  for (let i = 0; i + 1 < args.length; i += 1) {
    if (endsWithNumber(args[i]) && startsWithThreeDigits(args[i + 1])) return true
  }
  return false
}

/**
 * 수식의 값 종류를 구하고 문제를 issues에 모은다.
 * 오류 때문에 값 종류를 알 수 없으면 null을 돌려준다(같은 원인의 오류를 거듭 내지 않기 위해서다).
 */
export function analyze(node: Node, scope: Scope, issues: AnalyzeIssue[]): ValueType | null {
  const expect = (child: Node, wanted: ValueType, context: string): void => {
    const actual = analyze(child, scope, issues)
    if (actual === null || actual === wanted) return
    const hint =
      wanted === 'number'
        ? '비교식은 조건 칸이나 만약(조건, 값, 값)의 첫 인자에만 쓸 수 있습니다.'
        : '입찰가격 < 추정가격 × 80%처럼 비교식을 쓰세요.'
    issues.push({
      position: child.pos,
      message:
        wanted === 'number'
          ? `${context}에는 숫자가 와야 하는데 비교식(참·거짓)이 왔습니다. ${hint}`
          : `${context}에는 조건(참·거짓)이 와야 하는데 숫자가 왔습니다. ${hint}`,
    })
  }

  switch (node.kind) {
    case 'num':
      return 'number'

    case 'name': {
      const key = nameKey(node.name)
      if (findVariable(node.name) !== undefined) return 'number'
      if (scope.definitions.has(key)) return 'number'
      if (scope.selfKey === key) {
        issues.push({
          position: node.pos,
          message: `보조 값 '${node.name}'의 수식 안에서 자기 자신을 쓸 수 없습니다. 다른 값으로 바꾸세요.`,
        })
        return null
      }
      if (scope.laterDefinitions.has(key)) {
        issues.push({
          position: node.pos,
          message: `보조 값 '${node.name}'${josa(node.name, '은는')} 이 수식보다 아래에서 정의됩니다. 보조 값은 위에서부터 계산하므로 '${node.name}'${josa(node.name, '을를')} 이 줄보다 위로 옮기세요.`,
        })
        return null
      }
      const spec = findFunction(node.name)
      if (spec !== undefined) {
        issues.push({
          position: node.pos,
          message: `'${node.name}'${josa(node.name, '은는')} 함수입니다. ${spec.info.signature}처럼 괄호와 인자를 붙여 쓰세요.`,
        })
        return null
      }
      const suggestion = suggestName(node.name, [...variableCandidates(), ...scope.definitions.values()])
      issues.push({
        position: node.pos,
        message:
          suggestion !== null
            ? `'${node.name}'${josa(node.name, '이라')}는 이름이 없습니다. ${node.name} → ${suggestion}${josa(suggestion, '으로')} 고치세요.`
            : `'${node.name}'${josa(node.name, '이라')}는 이름이 없습니다. [값 넣기]의 변수나 위에서 정의한 보조 값의 이름을 쓰세요.`,
      })
      return null
    }

    case 'neg':
      expect(node.operand, 'number', '- 부호 뒤')
      return 'number'

    case 'bin': {
      const label = node.op === '*' ? '×' : node.op === '/' ? '÷' : node.op
      expect(node.left, 'number', `${label}의 왼쪽`)
      expect(node.right, 'number', `${label}의 오른쪽`)
      if (node.op === '/' && isConstant(node.right)) {
        try {
          const divisor = evaluate(node.right, new Map())
          if (typeof divisor !== 'boolean' && isZero(divisor)) {
            issues.push({
              position: node.pos,
              message: '0으로 나누는 수식입니다. 나누는 값을 0이 아닌 값으로 고치세요.',
            })
          }
        } catch {
          // 나누는 값 안쪽의 문제는 그 자리에서 따로 알린다.
        }
      }
      return 'number'
    }

    case 'cmp':
      expect(node.left, 'number', `${node.op}의 왼쪽`)
      expect(node.right, 'number', `${node.op}의 오른쪽`)
      return 'boolean'

    case 'call': {
      const spec = findFunction(node.name)
      if (spec === undefined) {
        // 인자 안의 문제는 계속 찾는다.
        for (const arg of node.args) analyze(arg, scope, issues)
        const key = nameKey(node.name)
        if (findVariable(node.name) !== undefined || scope.definitions.has(key) || scope.laterDefinitions.has(key)) {
          issues.push({
            position: node.pos,
            message: `'${node.name}'${josa(node.name, '은는')} 함수가 아니라 값입니다. 뒤의 괄호를 지우거나, 곱하려는 것이면 사이에 ×를 넣으세요.`,
          })
        } else {
          const suggestion = suggestName(node.name, functionCandidates())
          issues.push({
            position: node.pos,
            message:
              suggestion !== null
                ? `'${node.name}'${josa(node.name, '이라')}는 함수가 없습니다. ${node.name} → ${suggestion}${josa(suggestion, '으로')} 고치세요.`
                : `'${node.name}'${josa(node.name, '이라')}는 함수가 없습니다. 쓸 수 있는 함수는 최대, 최소, 반올림, 버림, 올림, 절대값, 만약, 그리고, 또는, 아님입니다.`,
          })
        }
        return null
      }

      if (node.args.length !== spec.params.length) {
        for (const arg of node.args) analyze(arg, scope, issues)
        const commaHint =
          node.args.length > spec.params.length && looksLikeThousandsComma(node.args)
            ? ' 숫자에 쉼표를 넣었다면 빼세요(1,500 → 1500).'
            : ''
        issues.push({
          position: node.pos,
          message: `${spec.info.name}의 인자는 ${spec.params.length}개여야 하는데 ${node.args.length}개입니다. ${spec.info.signature}처럼 쓰세요.${commaHint}`,
        })
        return spec.returns
      }

      node.args.forEach((arg, i) => {
        expect(arg, spec.params[i], `${spec.info.name}의 ${i + 1}번째 인자`)
      })

      const name = spec.info.name
      if ((name === '반올림' || name === '버림' || name === '올림') && isConstant(node.args[1])) {
        try {
          const digits = evaluate(node.args[1], new Map())
          if (typeof digits !== 'boolean') roundingDigits(name, digits.value)
        } catch (error) {
          if (error instanceof CalcError && error.code === 'BAD_ARGUMENT') {
            issues.push({ position: node.args[1].pos, message: error.message })
          }
        }
      }
      return spec.returns
    }
  }
}

/** 트리의 모든 마디를 한 번씩 방문한다. */
export function walk(node: Node, visit: (node: Node) => void): void {
  visit(node)
  switch (node.kind) {
    case 'neg':
      walk(node.operand, visit)
      break
    case 'bin':
    case 'cmp':
      walk(node.left, visit)
      walk(node.right, visit)
      break
    case 'call':
      for (const arg of node.args) walk(arg, visit)
      break
    default:
      break
  }
}

/** 수식이 참조하는 이름(변수는 한글 이름, 그 밖에는 열쇠)을 모은다. */
export function collectReferences(node: Node): { variables: Set<string>; others: Set<string> } {
  const variables = new Set<string>()
  const others = new Set<string>()
  walk(node, (current) => {
    if (current.kind !== 'name') return
    const variable = findVariable(current.name)
    if (variable !== undefined) variables.add(variable.name)
    else others.add(nameKey(current.name))
  })
  return { variables, others }
}
