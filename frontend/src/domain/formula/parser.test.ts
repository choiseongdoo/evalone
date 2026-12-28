import { describe, it, expect } from 'vitest'
import { FormulaError } from './ast'
import { tokenize } from './lexer'
import { MAX_EXPRESSION_LENGTH, MAX_PAREN_DEPTH, parseExpression } from './parser'
import { printExplained, printPlain } from './print'
import { suggestName } from './names'
import { josa } from './josa'

/** 괄호를 모두 친 형태. 파서가 어떻게 묶었는지 눈으로 확인하는 용도다. */
function explain(source: string): string {
  return printExplained(parseExpression(source))
}

/** 해석 오류를 잡아 돌려준다. 오류가 나지 않으면 테스트가 실패한다. */
function errorOf(source: string): FormulaError {
  try {
    parseExpression(source)
  } catch (error) {
    if (error instanceof FormulaError) return error
    throw error
  }
  throw new Error(`오류가 나야 하는데 해석되었습니다: ${source}`)
}

describe('파서: 우선순위와 결합 방향', () => {
  it('곱셈·나눗셈이 덧셈·뺄셈보다 먼저다', () => {
    expect(explain('1 + 2 * 3')).toBe('1 + (2 × 3)')
    expect(explain('2 * 3 + 4 * 5')).toBe('(2 × 3) + (4 × 5)')
    expect(explain('10 - 6 / 2')).toBe('10 − (6 ÷ 2)')
  })

  it('같은 순위는 왼쪽부터 묶는다', () => {
    expect(explain('10 - 4 - 3')).toBe('(10 − 4) − 3')
    expect(explain('24 / 4 / 2')).toBe('(24 ÷ 4) ÷ 2')
    expect(explain('2 * 6 / 3 * 4')).toBe('((2 × 6) ÷ 3) × 4')
  })

  it('괄호가 우선순위를 바꾼다', () => {
    expect(explain('(1 + 2) * 3')).toBe('(1 + 2) × 3')
    expect(explain('10 - (4 - 3)')).toBe('10 − (4 − 3)')
  })

  it('음수 부호는 곱셈보다 먼저 붙는다', () => {
    expect(explain('-2 * 3')).toBe('(-2) × 3')
    expect(explain('10 - -3')).toBe('10 − (-3)')
    expect(explain('2 * -3')).toBe('2 × (-3)')
    expect(explain('-(2 + 3) * 2')).toBe('(-(2 + 3)) × 2')
  })

  it('비교는 가장 나중에 묶는다', () => {
    expect(explain('1 + 2 > 2 * 1')).toBe('(1 + 2) > (2 × 1)')
    expect(explain('입찰가격 >= 추정가격 * 80%')).toBe('입찰가격 ≥ (추정가격 × 0.8)')
  })

  it('문서 5.5의 해석 예시와 같다', () => {
    expect(explain('배점 × 최저입찰가격 ÷ 추정가격 × 80%')).toBe('((배점 × 최저입찰가격) ÷ 추정가격) × 0.8')
  })

  it('퍼센트는 100으로 나눈 값이다', () => {
    expect(explain('80%')).toBe('0.8')
    expect(explain('12.5%')).toBe('0.125')
    expect(explain('100%')).toBe('1')
  })

  it('함수의 인자는 쉼표로 나눈다', () => {
    expect(explain('최대(1 + 2, 3 * 4)')).toBe('최대(1 + 2, 3 × 4)')
    expect(explain('만약(입찰가격 < 기준70, 배점 * 30%, 배점)')).toBe('만약(입찰가격 < 기준70, 배점 × 0.3, 배점)')
  })

  it('영문 별칭은 한글 이름으로 보여주고 대소문자를 가리지 않는다', () => {
    expect(explain('MAX_SCORE * MIN_BID_PRICE / BID_PRICE')).toBe('(배점 × 최저입찰가격) ÷ 입찰가격')
    expect(explain('max(max_score, 1)')).toBe('최대(배점, 1)')
  })

  it('요약문용 출력은 필요한 괄호만 남기고 퍼센트를 그대로 둔다', () => {
    const plain = (source: string): string => printPlain(parseExpression(source))
    expect(plain('배점 * 평가최저가 / 기준80 + 2 * (기준80 - 입찰가격) / (기준80 - 기준70)')).toBe(
      '배점 × 평가최저가 ÷ 기준80 + 2 × (기준80 − 입찰가격) ÷ (기준80 − 기준70)',
    )
    expect(plain('((배점)) * (80%)')).toBe('배점 × 80%')
    expect(plain('10 - (4 - 3)')).toBe('10 − (4 − 3)')
    expect(plain('(1 + 2) * 3')).toBe('(1 + 2) × 3')
  })
})

describe('파서: 붙여넣은 글자의 정규화', () => {
  it('× ÷ − 를 * / - 로 받는다', () => {
    expect(explain('6 × 2 ÷ 3 − 1')).toBe('((6 × 2) ÷ 3) − 1')
  })

  it('≥ ≤ ≠ 를 >= <= <> 로 받는다', () => {
    expect(explain('3 ≥ 2')).toBe(explain('3 >= 2'))
    expect(explain('3 ≤ 2')).toBe(explain('3 <= 2'))
    expect(explain('3 ≠ 2')).toBe(explain('3 <> 2'))
    expect(tokenize('3 ≠ 2')[1]).toMatchObject({ type: 'cmp', text: '<>', pos: 2 })
  })

  it('전각 숫자, 기호, 괄호, 공백을 반각으로 받는다', () => {
    expect(explain('（１＋２）＊３')).toBe('(1 + 2) × 3')
    expect(explain('１０　／　４')).toBe('10 ÷ 4')
    expect(explain('８０％')).toBe('0.8')
    expect(explain('최대（１，２）')).toBe('최대(1, 2)')
    expect(explain('ＭＡＸ_ＳＣＯＲＥ ＞＝ １')).toBe('배점 ≥ 1')
  })

  it('자모가 풀어진 한글(NFD)도 같은 이름으로 읽는다', () => {
    const decomposed = '배점'.normalize('NFD')
    expect(decomposed).not.toBe('배점')
    expect(explain(`${decomposed} * 2`)).toBe('배점 × 2')
  })
})

describe('파서: 오류', () => {
  it('빈 수식', () => {
    expect(errorOf('').message).toContain('비어 있습니다')
    expect(errorOf('   ').message).toContain('비어 있습니다')
  })

  it('기호로 끝난 수식', () => {
    const error = errorOf('1 +')
    expect(error.message).toContain("'+'에서 끝났습니다")
    expect(error.position).toBe(2)
  })

  it('괄호 짝', () => {
    expect(errorOf('(1 + 2').message).toContain('닫는 괄호가 하나 모자랍니다')
    expect(errorOf('((1 + 2').message).toContain('닫는 괄호가 2개 모자랍니다')
    const extra = errorOf('1 + 2)')
    expect(extra.message).toContain('닫는 괄호 )가 하나 많습니다')
    expect(extra.position).toBe(5)
    expect(errorOf('()').message).toContain('괄호 안이 비어 있습니다')
    expect(errorOf('최대()').message).toContain('안에 값이 없습니다')
  })

  it('숫자의 쉼표는 받지 않는다', () => {
    const error = errorOf('1,500')
    expect(error.message).toContain('숫자에 쉼표를 쓸 수 없습니다')
    expect(error.message).toContain('1,500 → 1500')
    expect(error.position).toBe(1)
    expect(errorOf('(입찰가격 * 1,500)').message).toContain('숫자에 쉼표를 쓸 수 없습니다')
    expect(errorOf('배점, 입찰가격').message).toContain('쉼표는 함수의 인자를 나눌 때만')
  })

  it('지수 표기, 단위, 잘못된 소수', () => {
    expect(errorOf('1e5').message).toContain('지수 표기')
    expect(errorOf('1500원').message).toContain('단위')
    expect(errorOf('1.').message).toContain('소수점 뒤에 숫자가 없습니다')
    expect(errorOf('.5').message).toContain('앞에 0을')
    expect(errorOf('1.2.3').message).toContain('소수점이 두 번')
  })

  it('퍼센트 기호는 숫자 바로 뒤에만 쓴다', () => {
    expect(errorOf('80 %').message).toContain('%는 숫자 바로 뒤에만')
    expect(errorOf('배점%').message).toContain('%는 숫자 바로 뒤에만')
  })

  it('쓸 수 없는 글자', () => {
    const error = errorOf('2 # 3')
    expect(error.message).toContain("쓸 수 없는 글자 '#'")
    expect(error.position).toBe(2)
    expect(errorOf('2 ^ 3').message).toContain('거듭제곱')
    expect(errorOf('"abc"').message).toContain('문자열은 쓸 수 없습니다')
    expect(errorOf('1 != 2').message).toContain('<>')
    expect(errorOf('[1]').message).toContain('( )만')
  })

  it('비교는 한 번만', () => {
    expect(errorOf('1 < 2 < 3').message).toContain('한 번만')
    expect(errorOf('1 => 2').message).toContain("비교 기호 '=>'")
    expect(errorOf('1 == 2').message).toContain("비교 기호 '=='")
  })

  it('기호가 겹치거나 값이 빠진 경우', () => {
    expect(errorOf('2 * * 3').message).toContain("'×' 앞에 값이 없습니다")
    expect(errorOf('--5').message).toContain('연달아')
    expect(errorOf('+5').message).toContain("'+' 앞에 값이 없습니다")
    expect(errorOf('1 2').message).toContain('기호 없이 이어져')
    expect(errorOf('배점 입찰가격').message).toContain('기호 없이 이어져')
    expect(errorOf('최대(1, )').message).toContain('닫는 괄호 ) 앞에 값이 없습니다')
    expect(errorOf('> 1').message).toContain("'>' 앞에 값이 없습니다")
  })

  it(`${MAX_EXPRESSION_LENGTH}자까지만 받는다`, () => {
    // '1' 한 글자 + '+1' 249번 = 499자. 공백 1개를 붙이면 500자, 2개를 붙이면 501자.
    const body = '1' + '+1'.repeat(249)
    expect(body.length).toBe(499)
    expect(() => parseExpression(body + ' ')).not.toThrow()
    const error = errorOf(body + '  ')
    expect(error.message).toContain('너무 깁니다(501자)')
  })

  it(`괄호는 ${MAX_PAREN_DEPTH}단계까지만 겹친다`, () => {
    const nested = (depth: number): string => '('.repeat(depth) + '1' + ')'.repeat(depth)
    expect(explain(nested(32))).toBe('1')
    expect(errorOf(nested(33)).message).toContain('32단계')
    // 함수 호출의 괄호도 센다: 최대( 가 1단계, 그 안의 괄호 32단계 = 33단계
    expect(errorOf(`최대(${nested(32)}, 1)`).message).toContain('32단계')
  })
})

describe('비슷한 이름 제안과 조사', () => {
  it('한 글자 빠진 이름을 찾아 준다', () => {
    expect(suggestName('최저입찰가', ['배점', '입찰가격', '최저입찰가격'])).toBe('최저입찰가격')
    expect(suggestName('MIN_BID', ['MAX_SCORE', 'MIN_BID_PRICE'])).toBe('MIN_BID_PRICE')
    expect(suggestName('입찰', ['배점', '입찰가격', '최저입찰가격'])).toBe('입찰가격')
  })

  it('동떨어진 이름에는 제안하지 않는다', () => {
    expect(suggestName('constructor', ['배점', '입찰가격', 'MAX_SCORE'])).toBeNull()
    expect(suggestName('가', ['배점', '입찰가격'])).toBeNull()
  })

  it('받침에 맞는 조사를 고른다', () => {
    expect(josa('입찰가격', '을를')).toBe('을')
    expect(josa('유효업체수', '을를')).toBe('를')
    expect(josa('기준80', '으로')).toBe('으로') // 영: ㅇ 받침
    expect(josa('기준70', '은는')).toBe('은')
    expect(josa('배점', '이가')).toBe('이')
    expect(josa('MAX', '은는')).toBe('은(는)')
  })
})
