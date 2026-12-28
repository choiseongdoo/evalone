/**
 * 가격 산식 수식의 구문 트리. 문법은 docs/05-price-formula.md 5.3.
 * 구문 트리는 저장하지 않는다. 원문을 읽을 때마다 다시 해석한다.
 */

export type ArithOp = '+' | '-' | '*' | '/'
export type CompOp = '>=' | '<=' | '>' | '<' | '=' | '<>'

/** pos는 원문에서의 글자 위치(0부터)다. */
export type Node =
  /** 숫자. percent가 true면 80%처럼 쓴 것이고 값은 text ÷ 100이다. */
  | { kind: 'num'; text: string; percent: boolean; pos: number }
  /** 변수 또는 보조 값의 이름. 사용자가 쓴 그대로(전각 문자만 반각으로) 담는다. */
  | { kind: 'name'; name: string; pos: number }
  | { kind: 'neg'; operand: Node; pos: number }
  | { kind: 'bin'; op: ArithOp; left: Node; right: Node; pos: number }
  | { kind: 'cmp'; op: CompOp; left: Node; right: Node; pos: number }
  | { kind: 'call'; name: string; args: Node[]; pos: number }

/** 수식을 해석하지 못했을 때. message는 사용자에게 그대로 보여주는 한국어 문장이다. */
export class FormulaError extends Error {
  position: number | null

  constructor(message: string, position: number | null) {
    super(message)
    this.name = 'FormulaError'
    this.position = position
  }
}

/** 계산 중에 값을 만들 수 없게 된 경우(0으로 나누기 등) */
export class CalcError extends Error {
  code: 'DIV_ZERO' | 'BAD_ARGUMENT' | 'INTERNAL'

  constructor(code: 'DIV_ZERO' | 'BAD_ARGUMENT' | 'INTERNAL', message: string) {
    super(message)
    this.name = 'CalcError'
    this.code = code
  }
}
