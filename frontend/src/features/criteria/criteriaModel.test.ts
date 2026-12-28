import { describe, expect, it } from 'vitest'
import type { Criterion } from '../../domain/types'
import {
  clearedGradeScoreNames,
  draftTotals,
  exampleGrades,
  gradeItemsChanged,
  gradeTableItems,
  groupScore,
  methodCounts,
  moveItem,
  priceLeafCount,
  pruneScoreEdits,
  scoreCellKey,
  scoreCellValue,
  scoreTableDirty,
  setAllMethods,
  toCriterionInputs,
  toDraftGrades,
  toDraftGroups,
  toGradeSettingsInput,
  validateCriteria,
  validateGrades,
  validateScoreTable,
  validateSettings,
} from './criteriaModel'
import type { DraftChild, DraftGroup } from './criteriaModel'

function criterion(partial: Partial<Criterion> & Pick<Criterion, 'id' | 'name'>): Criterion {
  return {
    projectId: 1,
    parentId: null,
    evalType: 'QUAL',
    description: null,
    maxScore: null,
    sortOrder: 0,
    scoringMethod: null,
    gradeScores: null,
    ...partial,
  }
}

function child(partial: Partial<DraftChild> & Pick<DraftChild, 'key'>): DraftChild {
  return { name: 'x', description: '', maxScore: null, scoringMethod: 'GRADE', ...partial }
}
function group(partial: Partial<DraftGroup> & Pick<DraftGroup, 'key'>): DraftGroup {
  return { evalType: 'QUAL', name: 'a', description: '', maxScore: null, scoringMethod: 'GRADE', children: [], ...partial }
}

const SAVED: Criterion[] = [
  criterion({ id: 3, name: '가격', evalType: 'PRICE', maxScore: 20, sortOrder: 5 }),
  criterion({ id: 1, name: '1. 사업 이해', sortOrder: 1 }),
  criterion({ id: 12, name: '추진 전략', parentId: 1, maxScore: 10, sortOrder: 3, description: '전략이 구체적인가', scoringMethod: 'DIRECT' }),
  criterion({ id: 11, name: '사업 이해도', parentId: 1, maxScore: 10.5, sortOrder: 2, scoringMethod: 'GRADE' }),
  criterion({ id: 2, name: '정량', evalType: 'QUANT', sortOrder: 4 }),
  criterion({ id: 21, name: '경영 상태', evalType: 'QUANT', parentId: 2, maxScore: 5, sortOrder: 4 }),
]

describe('평가항목 편집 모델', () => {
  it('저장된 항목을 sortOrder 순의 2단 트리로 바꾼다', () => {
    const groups = toDraftGroups(SAVED)
    expect(groups.map((group) => group.name)).toEqual(['1. 사업 이해', '정량', '가격'])
    expect(groups[0].children.map((child) => child.name)).toEqual(['사업 이해도', '추진 전략'])
    expect(groups[0].children[1].description).toBe('전략이 구체적인가')
    expect(groups[2].children).toEqual([])
    expect(groups[2].maxScore).toBe(20)
  })

  it('트리를 API 입력으로 바꾼다: 세부항목이 있으면 부문 배점은 null, 세부항목 유형은 부문을 따른다', () => {
    const inputs = toCriterionInputs(toDraftGroups(SAVED))
    expect(inputs[0]).toEqual({
      id: 1,
      evalType: 'QUAL',
      name: '1. 사업 이해',
      description: null,
      maxScore: null,
      scoringMethod: null,
      children: [
        { id: 11, evalType: 'QUAL', name: '사업 이해도', description: null, maxScore: 10.5, scoringMethod: 'GRADE' },
        { id: 12, evalType: 'QUAL', name: '추진 전략', description: '전략이 구체적인가', maxScore: 10, scoringMethod: 'DIRECT' },
      ],
    })
    expect(inputs[2]).toEqual({ id: 3, evalType: 'PRICE', name: '가격', description: null, maxScore: 20, scoringMethod: null })
  })

  it('새 항목은 id 없이, 이름의 앞뒤 공백을 떼어 보낸다', () => {
    const groups: DraftGroup[] = [
      group({ key: 'new-a', evalType: 'QUANT', name: '  실적 ', description: '  ', maxScore: 5 }),
    ]
    expect(toCriterionInputs(groups)).toEqual([
      { evalType: 'QUANT', name: '실적', description: null, maxScore: 5, scoringMethod: null },
    ])
  })

  it('유형별 소계와 합계를 부동소수 오차 없이 낸다', () => {
    const groups = toDraftGroups(SAVED)
    expect(groupScore(groups[0])).toBe(20.5)
    expect(draftTotals(groups)).toEqual({ qual: 20.5, quant: 5, price: 20, all: 45.5 })

    const tricky: DraftGroup[] = [
      group({ key: 'a', children: [0.1, 0.2, 0.7].map((maxScore, i) => child({ key: `a${i}`, maxScore })) }),
    ]
    expect(draftTotals(tricky).all).toBe(1)
  })

  it('세부항목이 있는 부문에 남아 있는 배점은 합계에 넣지 않는다', () => {
    const groups: DraftGroup[] = [
      group({ key: 'a', maxScore: 99, children: [child({ key: 'a1', maxScore: 10 })] }),
    ]
    expect(draftTotals(groups).all).toBe(10)
    expect(toCriterionInputs(groups)[0].maxScore).toBeNull()
  })

  it('이름과 배점을 검사한다', () => {
    const groups: DraftGroup[] = [
      group({
        key: 'g1',
        name: ' ',
        children: [
          child({ key: 'c1', name: '' }),
          child({ key: 'c2', name: '정상', maxScore: 0 }),
          child({ key: 'c3', name: '정상', maxScore: 1.234 }),
          child({ key: 'c4', name: '정상', maxScore: 7.25 }),
        ],
      }),
      group({ key: 'g2', evalType: 'PRICE', name: '가격' }),
    ]
    const result = validateCriteria(groups)
    expect(result.ok).toBe(false)
    expect(result.rows.get('g1')).toEqual({ name: '평가부문 이름을 입력하세요.' })
    expect(result.rows.get('c1')?.name).toBeDefined()
    expect(result.rows.get('c1')?.maxScore).toBeDefined()
    expect(result.rows.get('c2')?.maxScore).toContain('0보다 큰')
    expect(result.rows.get('c3')?.maxScore).toContain('둘째 자리')
    expect(result.rows.has('c4')).toBe(false)
    expect(result.rows.get('g2')?.maxScore).toBeDefined()
  })

  it('가격 항목이 둘 이상이면 저장할 수 없다', () => {
    const one = group({ key: 'p1', evalType: 'PRICE', name: '가격', maxScore: 20 })
    expect(validateCriteria([one]).ok).toBe(true)
    expect(priceLeafCount([one])).toBe(1)

    const withChildren = group({
      key: 'p2',
      evalType: 'PRICE',
      name: '가격',
      children: [child({ key: 'p2a', name: '가', maxScore: 10 }), child({ key: 'p2b', name: '나', maxScore: 10 })],
    })
    expect(priceLeafCount([withChildren])).toBe(2)
    const result = validateCriteria([withChildren])
    expect(result.ok).toBe(false)
    expect(result.general[0]).toContain('1개만')
  })

  it('목록의 순서를 한 칸 옮긴다', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    const list = ['a', 'b']
    expect(moveItem(list, 0, -1)).toBe(list)
    expect(moveItem(list, 1, 1)).toBe(list)
  })
})

describe('문항별 입력 방식', () => {
  it('정성 최하위 문항에만 입력 방식을 보낸다', () => {
    const inputs = toCriterionInputs([
      group({ key: 'a', name: '발표', maxScore: 5, scoringMethod: 'DIRECT' }),
      group({ key: 'b', scoringMethod: 'DIRECT', children: [child({ key: 'b1', maxScore: 1 })] }),
      group({ key: 'c', evalType: 'QUANT', children: [child({ key: 'c1', maxScore: 1, scoringMethod: 'DIRECT' })] }),
    ])
    expect(inputs.map((row) => row.scoringMethod)).toEqual(['DIRECT', null, null])
    expect(inputs[1].children?.[0].scoringMethod).toBe('GRADE')
    expect(inputs[2].children?.[0].scoringMethod).toBeNull()
  })

  it('한 번에 바꾸기는 정성 문항만 바꾼다', () => {
    const groups = toDraftGroups(SAVED)
    expect(methodCounts(groups)).toEqual({ all: 2, grade: 1, direct: 1 })
    const direct = setAllMethods(groups, 'DIRECT')
    expect(methodCounts(direct)).toEqual({ all: 2, grade: 0, direct: 2 })
    expect(direct.slice(1)).toEqual(groups.slice(1))
    expect(methodCounts(setAllMethods([group({ key: 'a', maxScore: 5 })], 'DIRECT')).direct).toBe(1)
  })

  it('저장된 정성 문항에 입력 방식이 없으면 골라야 저장할 수 있다', () => {
    const saved = toDraftGroups([criterion({ id: 1, name: '발표', maxScore: 5 })])
    expect(validateCriteria(saved).rows.get('c-1')).toEqual({ maxScore: undefined, scoringMethod: '입력 방식을 고르세요.' })
    expect(validateCriteria(setAllMethods(saved, 'GRADE')).ok).toBe(true)
  })
})

describe('등급별 점수표', () => {
  const GRADES = [
    { id: 1, projectId: 1, label: '수', ratio: 100, sortOrder: 1 },
    { id: 2, projectId: 1, label: '우', ratio: 87.5, sortOrder: 2 },
    { id: 3, projectId: 1, label: '미', ratio: 70, sortOrder: 3 },
  ]
  const grades = toDraftGrades(GRADES)
  const scored = (scores: number[] | null, maxScore = 10): Criterion[] => [
    criterion({ id: 1, name: '이해', sortOrder: 1 }),
    criterion({
      id: 11,
      parentId: 1,
      name: '이해도',
      maxScore,
      sortOrder: 2,
      scoringMethod: 'GRADE',
      gradeScores: scores?.map((score, index) => ({ gradeLevelId: index + 1, score })) ?? null,
    }),
    criterion({ id: 12, parentId: 1, name: '전략', maxScore: 5, sortOrder: 3, scoringMethod: 'DIRECT' }),
  ]

  it('등급 선택 문항만, 부문 이름과 배점을 붙여 낸다', () => {
    expect(gradeTableItems(scored([10, 9, 8]))).toEqual([
      { id: 11, name: '이해도', groupName: '이해', maxScore: 10, saved: { 'g-1': 10, 'g-2': 9, 'g-3': 8 } },
    ])
  })

  it('비율에서 바꾸면 비율로 계산한 값을 소수 둘째 자리로 채우고, 고친 칸은 고친 값을 쓴다', () => {
    const [item] = gradeTableItems(scored(null, 12.5))
    expect(grades.map((grade) => scoreCellValue(item, grade, 'RATIO', {}))).toEqual([12.5, 10.94, 8.75])
    const edits = { [scoreCellKey(11, 'g-2')]: 11, [scoreCellKey(11, 'g-3')]: null }
    expect(grades.map((grade) => scoreCellValue(item, grade, 'RATIO', edits))).toEqual([12.5, 11, null])
    expect(toGradeSettingsInput({ mode: 'SCORE', grades }, [item], 'RATIO', { [scoreCellKey(11, 'g-2')]: 11 })).toEqual({
      mode: 'SCORE',
      levels: GRADES.map(({ id, label, ratio }) => ({ id, label, ratio })),
      scores: [{ criterionId: 11, scores: [12.5, 11, 8.75] }],
    })
  })

  it('이미 점수 방식이면 점수가 없는 문항을 비율로 몰래 채우지 않는다', () => {
    const [item] = gradeTableItems(scored(null))
    expect(grades.map((grade) => scoreCellValue(item, grade, 'SCORE', {}))).toEqual([null, null, null])
    expect(validateScoreTable([item], grades, 'SCORE', {}).size).toBe(3)
    expect(scoreTableDirty([item], grades, 'SCORE', {})).toBe(false)
  })

  it('배점 초과, 앞 등급보다 높음, 소수 자릿수, 빈 칸을 칸마다 알린다', () => {
    const items = gradeTableItems(scored([10, 9, 8]))
    const check = (scores: (number | null)[]) => {
      const edits = Object.fromEntries(scores.map((score, index) => [scoreCellKey(11, `g-${index + 1}`), score]))
      const errors = validateScoreTable(items, grades, 'SCORE', edits)
      return grades.map((grade) => errors.get(scoreCellKey(11, grade.key)) ?? null)
    }
    expect(check([10, 10, 0])).toEqual([null, null, null])
    expect(check([10.01, 9, 8])).toEqual(['0점 이상 10점 이하로 입력하세요.', null, null])
    expect(check([8, 9, 8.5])).toEqual([null, '앞 등급(수 8점)보다 높습니다.', null])
    expect(check([10, 9.125, 8])).toEqual([null, '소수 둘째 자리까지만 입력하세요.', null])
    expect(check([10, null, 8])).toEqual([null, '점수를 입력하세요.', null])
    // 빈 칸은 건너뛰고 그 앞의 등급과 견준다.
    expect(check([7, null, 8])[2]).toContain('앞 등급(수 7점)')
  })

  it('다른 문항이 저장되어도 고치던 칸은 남고, 저장된 점수가 바뀐 문항의 칸만 버린다', () => {
    const before = { mode: 'SCORE' as const, items: gradeTableItems([...scored([10, 9, 8]), criterion({ id: 2, name: '발표', maxScore: 5, sortOrder: 9, scoringMethod: 'GRADE' })]) }
    const edits = { [scoreCellKey(11, 'g-2')]: 8.5, [scoreCellKey(2, 'g-1')]: 5 }
    const after = { mode: 'SCORE' as const, items: before.items.map((item) => (item.id === 11 ? { ...item, saved: null } : item)) }
    expect(pruneScoreEdits(edits, before, after)).toEqual({ [scoreCellKey(2, 'g-1')]: 5 })
    expect(pruneScoreEdits(edits, before, before)).toEqual(edits)
    expect(pruneScoreEdits(edits, before, { ...after, mode: 'RATIO' })).toEqual({})
  })

  it('점수 방식에서 새로 만든 등급의 비율은 점수에서 구해 둔다. 비율 방식이면 점수를 보내지 않는다', () => {
    const items = gradeTableItems(scored([10, 9, 8]))
    const added = [...grades, { key: 'new-1', label: ' 양 ', ratio: null }]
    const input = toGradeSettingsInput({ mode: 'SCORE', grades: added }, items, 'SCORE', { [scoreCellKey(11, 'new-1')]: 4.5 })
    expect(input.levels[3]).toEqual({ label: '양', ratio: 45 })
    expect(input.scores).toEqual([{ criterionId: 11, scores: [10, 9, 8, 4.5] }])
    expect(toGradeSettingsInput({ mode: 'RATIO', grades }, items, 'SCORE', {}).scores).toEqual([])
  })

  it('저장하면 등급별 점수가 지워지는 문항을 미리 알린다(서버와 같은 기준)', () => {
    const criteria = scored([10, 9, 8])
    const edit = (change: Partial<DraftChild>): DraftGroup[] =>
      toDraftGroups(criteria).map((row) => ({ ...row, children: row.children.map((item) => (item.id === 11 ? { ...item, ...change } : item)) }))
    expect(clearedGradeScoreNames(criteria, edit({ maxScore: 12 }))).toEqual([])
    expect(clearedGradeScoreNames(criteria, edit({ maxScore: 9 }))).toEqual(['이해도'])
    expect(clearedGradeScoreNames(criteria, edit({ scoringMethod: 'DIRECT' }))).toEqual(['이해도'])
    expect(clearedGradeScoreNames(scored(null), edit({ maxScore: 9 }))).toEqual([])
  })

  it('점수표가 달라지는 변경만 "먼저 저장" 안내의 대상이다', () => {
    const saved = toDraftGroups(scored(null))
    const edit = (id: number, change: Partial<DraftChild>): DraftGroup[] =>
      saved.map((row) => ({ ...row, children: row.children.map((item) => (item.id === id ? { ...item, ...change } : item)) }))
    expect(gradeItemsChanged(saved, edit(11, { description: '설명', name: '새 이름' }))).toBe(false)
    expect(gradeItemsChanged(saved, edit(12, { maxScore: 7 }))).toBe(false)
    expect(gradeItemsChanged(saved, edit(11, { maxScore: 7 }))).toBe(true)
    expect(gradeItemsChanged(saved, edit(12, { scoringMethod: 'GRADE' }))).toBe(true)
  })
})

describe('평가등급과 집계 방식', () => {
  it('등급을 순서대로 읽고 API 입력으로 바꾼다', () => {
    const drafts = toDraftGrades([
      { id: 2, projectId: 1, label: '우', ratio: 90, sortOrder: 2 },
      { id: 1, projectId: 1, label: '수', ratio: 100, sortOrder: 1 },
    ])
    expect(drafts.map((grade) => grade.label)).toEqual(['수', '우'])
    const withNew = [...drafts, { key: 'new-x', label: ' 미 ', ratio: 80 }]
    expect(toGradeSettingsInput({ mode: 'RATIO', grades: withNew }, [], 'RATIO', {}).levels).toEqual([
      { id: 1, label: '수', ratio: 100 },
      { id: 2, label: '우', ratio: 90 },
      { label: '미', ratio: 80 },
    ])
  })

  it('등급명이 비었거나 겹치거나 비율이 범위를 벗어나면 오류다', () => {
    const result = validateGrades([
      { key: 'a', label: '수', ratio: 100 },
      { key: 'b', label: '수', ratio: 90 },
      { key: 'c', label: '', ratio: 80 },
      { key: 'd', label: '양', ratio: 101 },
      { key: 'e', label: '가', ratio: null },
    ], 'RATIO')
    expect(result.ok).toBe(false)
    expect(result.rows.has('a')).toBe(false)
    expect(result.rows.get('b')?.label).toContain('겹칩니다')
    expect(result.rows.get('c')?.label).toBeDefined()
    expect(result.rows.get('d')?.ratio).toBeDefined()
    expect(result.rows.get('e')?.ratio).toBeDefined()
    // 점수로 입력할 때는 화면에 없는 비율 때문에 저장이 막히지 않는다.
    expect(validateGrades([{ key: 'a', label: '수', ratio: null }], 'SCORE').ok).toBe(true)
    expect(validateGrades(exampleGrades(), 'RATIO').ok).toBe(true)
  })

  it('비율 방식에서도 앞 등급보다 높으면 오류다. 같은 비율은 된다', () => {
    const grades = (...ratios: number[]) => ratios.map((ratio, index) => ({ key: String(index), label: '수우미양'[index], ratio }))
    const result = validateGrades(grades(100, 60, 80, 70), 'RATIO')
    expect(result.ok).toBe(false)
    expect([...result.rows]).toEqual([['2', { ratio: '앞 등급(우 60%)보다 높습니다.' }]])
    expect(validateGrades(grades(100, 80, 80, 0), 'RATIO').ok).toBe(true)
    expect(validateGrades(grades(100, 60, 80, 70), 'SCORE').ok).toBe(true)
  })

  it('사업 총점은 0보다 커야 하고 협상적격 기준은 비우거나 0~100이다', () => {
    const base = {
      totalScore: 100,
      commentRequired: true,
      trimMode: 'NONE',
      decimalPlaces: 2,
      roundingMode: 'ROUND',
      tieBreakRule: 'TECH_SCORE',
      negotiationThresholdRate: 85,
    } as const
    expect(validateSettings(base)).toEqual({})
    expect(validateSettings({ ...base, negotiationThresholdRate: null })).toEqual({})
    expect(validateSettings({ ...base, totalScore: null }).totalScore).toBeDefined()
    expect(validateSettings({ ...base, totalScore: 0 }).totalScore).toBeDefined()
    expect(validateSettings({ ...base, negotiationThresholdRate: 120 }).negotiationThresholdRate).toBeDefined()
  })
})
