import { describe, expect, it } from 'vitest'
import type { Criterion } from '../../domain/types'
import {
  draftTotals,
  groupScore,
  moveItem,
  priceLeafCount,
  toCriterionInputs,
  toDraftGrades,
  toDraftGroups,
  toGradeInputs,
  validateCriteria,
  validateGrades,
  validateSettings,
} from './criteriaModel'
import type { DraftGroup } from './criteriaModel'

function criterion(partial: Partial<Criterion> & Pick<Criterion, 'id' | 'name'>): Criterion {
  return { projectId: 1, parentId: null, evalType: 'QUAL', description: null, maxScore: null, sortOrder: 0, ...partial }
}

const SAVED: Criterion[] = [
  criterion({ id: 3, name: '가격', evalType: 'PRICE', maxScore: 20, sortOrder: 5 }),
  criterion({ id: 1, name: '1. 사업 이해', sortOrder: 1 }),
  criterion({ id: 12, name: '추진 전략', parentId: 1, maxScore: 10, sortOrder: 3, description: '전략이 구체적인가' }),
  criterion({ id: 11, name: '사업 이해도', parentId: 1, maxScore: 10.5, sortOrder: 2 }),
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
      children: [
        { id: 11, evalType: 'QUAL', name: '사업 이해도', description: null, maxScore: 10.5 },
        { id: 12, evalType: 'QUAL', name: '추진 전략', description: '전략이 구체적인가', maxScore: 10 },
      ],
    })
    expect(inputs[2]).toEqual({ id: 3, evalType: 'PRICE', name: '가격', description: null, maxScore: 20 })
  })

  it('새 항목은 id 없이, 이름의 앞뒤 공백을 떼어 보낸다', () => {
    const groups: DraftGroup[] = [
      { key: 'new-a', evalType: 'QUANT', name: '  실적 ', description: '  ', maxScore: 5, children: [] },
    ]
    expect(toCriterionInputs(groups)).toEqual([{ evalType: 'QUANT', name: '실적', description: null, maxScore: 5 }])
  })

  it('유형별 소계와 합계를 부동소수 오차 없이 낸다', () => {
    const groups = toDraftGroups(SAVED)
    expect(groupScore(groups[0])).toBe(20.5)
    expect(draftTotals(groups)).toEqual({ qual: 20.5, quant: 5, price: 20, all: 45.5 })

    const tricky: DraftGroup[] = [
      {
        key: 'a',
        evalType: 'QUAL',
        name: 'a',
        description: '',
        maxScore: null,
        children: [0.1, 0.2, 0.7].map((maxScore, i) => ({ key: `a${i}`, name: 'x', description: '', maxScore })),
      },
    ]
    expect(draftTotals(tricky).all).toBe(1)
  })

  it('세부항목이 있는 부문에 남아 있는 배점은 합계에 넣지 않는다', () => {
    const groups: DraftGroup[] = [
      {
        key: 'a',
        evalType: 'QUAL',
        name: 'a',
        description: '',
        maxScore: 99,
        children: [{ key: 'a1', name: 'x', description: '', maxScore: 10 }],
      },
    ]
    expect(draftTotals(groups).all).toBe(10)
    expect(toCriterionInputs(groups)[0].maxScore).toBeNull()
  })

  it('이름과 배점을 검사한다', () => {
    const groups: DraftGroup[] = [
      {
        key: 'g1',
        evalType: 'QUAL',
        name: ' ',
        description: '',
        maxScore: null,
        children: [
          { key: 'c1', name: '', description: '', maxScore: null },
          { key: 'c2', name: '정상', description: '', maxScore: 0 },
          { key: 'c3', name: '정상', description: '', maxScore: 1.234 },
          { key: 'c4', name: '정상', description: '', maxScore: 7.25 },
        ],
      },
      { key: 'g2', evalType: 'PRICE', name: '가격', description: '', maxScore: null, children: [] },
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
    const one: DraftGroup = { key: 'p1', evalType: 'PRICE', name: '가격', description: '', maxScore: 20, children: [] }
    expect(validateCriteria([one]).ok).toBe(true)
    expect(priceLeafCount([one])).toBe(1)

    const withChildren: DraftGroup = {
      key: 'p2',
      evalType: 'PRICE',
      name: '가격',
      description: '',
      maxScore: null,
      children: [
        { key: 'p2a', name: '가', description: '', maxScore: 10 },
        { key: 'p2b', name: '나', description: '', maxScore: 10 },
      ],
    }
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

describe('평가등급과 집계 방식', () => {
  it('등급을 순서대로 읽고 API 입력으로 바꾼다', () => {
    const drafts = toDraftGrades([
      { id: 2, projectId: 1, label: '우', ratio: 90, sortOrder: 2 },
      { id: 1, projectId: 1, label: '수', ratio: 100, sortOrder: 1 },
    ])
    expect(drafts.map((grade) => grade.label)).toEqual(['수', '우'])
    expect(toGradeInputs([...drafts, { key: 'new-x', label: ' 미 ', ratio: 80 }])).toEqual([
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
    ])
    expect(result.ok).toBe(false)
    expect(result.rows.has('a')).toBe(false)
    expect(result.rows.get('b')?.label).toContain('겹칩니다')
    expect(result.rows.get('c')?.label).toBeDefined()
    expect(result.rows.get('d')?.ratio).toBeDefined()
    expect(result.rows.get('e')?.ratio).toBeDefined()
  })

  it('사업 총점은 0보다 커야 하고 협상적격 기준은 비우거나 0~100이다', () => {
    const base = {
      totalScore: 100,
      scoringMethod: 'GRADE',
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
