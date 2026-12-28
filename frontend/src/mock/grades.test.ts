/** 문항별 입력 방식(등급 선택, 점수 직접 입력)과 평가등급의 점수 입력(비율, 점수) */
import { describe, expect, it } from 'vitest'
import type { Api, CriteriaBundle, CriterionInput, GradeSettingsInput } from '../api/contract'
import { leafCriteria } from '../domain/scoring'
import type { PriceFormula } from '../domain/types'
import { mutateDb } from './store'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const MANUAL: PriceFormula = { mode: 'MANUAL', name: '직접 입력', description: '외부 통보', definitions: [], branches: [], clampToRange: false, grammarVersion: 1 }

/** 저장된 평가항목을 다시 저장할 입력으로 바꾼다. */
function inputOf(bundle: CriteriaBundle): CriterionInput[] {
  const pick = ({ id, evalType, name, description, maxScore, scoringMethod }: CriteriaBundle['criteria'][number]) => ({ id, evalType, name, description, maxScore, scoringMethod })
  return bundle.criteria
    .filter((row) => row.parentId === null)
    .map((top) => ({ ...pick(top), children: bundle.criteria.filter((row) => row.parentId === top.id).map(pick) }))
}

const gradeLeavesOf = (bundle: CriteriaBundle) => leafCriteria(bundle.criteria).filter((row) => row.scoringMethod === 'GRADE')

/** 모든 등급 문항에 배점의 100, 95, 80, 60, 40%를 점수로 적은 입력 */
function scoreInput(bundle: CriteriaBundle): GradeSettingsInput {
  return {
    mode: 'SCORE',
    levels: bundle.gradeLevels.map(({ id, label, ratio }) => ({ id, label, ratio })),
    scores: gradeLeavesOf(bundle).map((row) => ({ criterionId: row.id, scores: [1, 0.95, 0.8, 0.6, 0.4].map((rate) => Number(((row.maxScore ?? 0) * rate).toFixed(2))) })),
  }
}

async function failedKeys(admin: Api): Promise<string[]> {
  return (await admin.checkOpen(PROJECT)).filter((item) => !item.ok).map((item) => item.key)
}

describe('문항별 입력 방식', () => {
  it('한 사업에 등급 문항과 직접 입력 문항을 섞을 수 있고, 저장은 문항의 방식에 맞는 값만 받는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const items = inputOf(await admin.getCriteria(PROJECT))
    items[0].children![0].scoringMethod = 'DIRECT'
    const saved = await admin.saveCriteria(PROJECT, items)
    const direct = saved.criteria.find((row) => row.name === '사업 이해도')!
    const graded = saved.criteria.find((row) => row.name === '추진 전략')!
    expect([direct.scoringMethod, graded.scoringMethod]).toEqual(['DIRECT', 'GRADE'])
    // 정성 최하위 문항이 아닌 곳에는 입력 방식을 두지 않는다.
    expect(saved.criteria.filter((row) => row.maxScore === null || row.evalType !== 'QUAL').every((row) => row.scoringMethod === null)).toBe(true)
    await admin.openProject(PROJECT)

    const evaluator = await browser.as('eval1')
    await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원1' })
    const view = await evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: '평가위원1', hasConflict: false })
    expect(view.criteria.find((row) => row.id === direct.id)?.scoringMethod).toBe('DIRECT')
    const gradeId = view.gradeLevels[1].id
    await evaluator.saveScore(PROJECT, 1, direct.id, { score: 8.25 })
    const after = await evaluator.saveScore(PROJECT, 1, graded.id, { gradeLevelId: gradeId })
    expect(after.evaluations[0].scores).toMatchObject([
      { criterionId: direct.id, score: 8.25, gradeLevelId: null },
      { criterionId: graded.id, score: 9, gradeLevelId: gradeId },
    ])
    // 방식에 맞지 않는 값만 보내면 저장되지 않는다.
    const other = saved.criteria.find((row) => row.name === '시스템 구성')!
    await expectApiError(evaluator.saveScore(PROJECT, 1, other.id, { score: 10 }), 'VALIDATION')
    await expectApiError(evaluator.saveScore(PROJECT, 2, direct.id, { gradeLevelId: gradeId }), 'VALIDATION')
  })

  it('정성 최하위 문항의 입력 방식은 필수이고, 상위 항목·정량·가격에 적어 보낸 값은 버린다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const items = inputOf(await admin.getCriteria(PROJECT))
    items[0].children![0].scoringMethod = null
    const error = await expectApiError(admin.saveCriteria(PROJECT, items), 'VALIDATION')
    expect(error.message).toContain('사업 이해도')
    items[0].children![0].scoringMethod = 'GRADE'
    for (const item of items) item.scoringMethod = 'DIRECT'
    items[3].children![0].scoringMethod = 'DIRECT'
    const saved = await admin.saveCriteria(PROJECT, items)
    expect(saved.criteria.filter((row) => row.scoringMethod !== null)).toHaveLength(8)
    expect(saved.criteria.filter((row) => row.scoringMethod === 'DIRECT')).toEqual([])
  })

  it('등급 문항이 하나도 없으면 평가등급이 없어도 개시할 수 있고, 하나라도 있으면 등급이 있어야 한다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.saveGradeLevels(PROJECT, { mode: 'RATIO', levels: [], scores: [] })
    expect(await failedKeys(admin)).toEqual(['grade-levels'])
    const items = inputOf(await admin.getCriteria(PROJECT))
    for (const item of items.slice(0, 3)) for (const child of item.children!) child.scoringMethod = 'DIRECT'
    await admin.saveCriteria(PROJECT, items)
    expect(await failedKeys(admin)).toEqual([])
    items[2].children![2].scoringMethod = 'GRADE'
    await admin.saveCriteria(PROJECT, items)
    expect(await failedKeys(admin)).toEqual(['grade-levels'])
  })
})

describe('비율 방식의 등급 순서', () => {
  it('앞 등급보다 높은 비율은 저장하지 않고, 같은 비율은 받는다. 점수 방식에서는 비율을 보지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const bundle = await admin.getCriteria(PROJECT)
    // 우를 90 대신 60으로 잘못 적었다.
    const levelsOf = (ratios: number[]) => bundle.gradeLevels.map(({ id, label }, index) => ({ id, label, ratio: ratios[index] }))
    const wrong = levelsOf([100, 60, 80, 70, 60])
    const error = await expectApiError(admin.saveGradeLevels(PROJECT, { mode: 'RATIO', levels: wrong, scores: [] }), 'VALIDATION')
    for (const text of ['미', '80', '우', '60']) expect(error.message).toContain(text)
    expect(browser.db().gradeLevels.map((row) => row.ratio)).toEqual([100, 90, 80, 70, 60])

    await admin.saveGradeLevels(PROJECT, { mode: 'RATIO', levels: levelsOf([100, 90, 90, 70, 70]), scores: [] })
    expect(await failedKeys(admin)).toEqual([])
    await admin.saveGradeLevels(PROJECT, { ...scoreInput(bundle), levels: wrong })
    expect(await failedKeys(admin)).toEqual([])
  })

  it('이미 저장되어 있던 거꾸로 된 비율은 개시 전 점검에서 걸린다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    mutateDb(browser.storage, (db) => (db.gradeLevels[1].ratio = 60))
    const [failed] = (await admin.checkOpen(PROJECT)).filter((item) => !item.ok)
    expect(failed).toMatchObject({ key: 'grade-levels', target: { tab: 'criteria' } })
    expect(failed.message).toContain("'미'")
    await expectApiError(admin.openProject(PROJECT), 'CHECK_FAILED')
  })
})

describe('평가등급을 점수로 입력', () => {
  it('문항마다 적은 점수가 그대로 평가점수가 된다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const input = scoreInput(await admin.getCriteria(PROJECT))
    const saved = await admin.saveGradeLevels(PROJECT, input)
    expect(saved.project.gradeInputMode).toBe('SCORE')
    const five = saved.criteria.find((row) => row.name === '투입 인력')!
    expect(five.gradeScores).toEqual(saved.gradeLevels.map((row, index) => ({ gradeLevelId: row.id, score: [5, 4.75, 4, 3, 2][index] })))
    expect(saved.criteria.filter((row) => row.scoringMethod !== 'GRADE').every((row) => row.gradeScores === null)).toBe(true)
    await admin.openProject(PROJECT)

    const evaluator = await browser.as('eval1')
    await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원1' })
    await evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: '평가위원1', hasConflict: false })
    // 비율(우 90% → 4.5점)이 아니라 적어 둔 4.75점이 들어간다.
    const view = await evaluator.saveScore(PROJECT, 1, five.id, { gradeLevelId: saved.gradeLevels[1].id })
    expect(view.project.gradeInputMode).toBe('SCORE')
    expect(view.evaluations[0].scores[0]).toMatchObject({ score: 4.75, gradeLevelId: saved.gradeLevels[1].id })
    // 개시한 뒤에는 바꿀 수 없다.
    await expectApiError(admin.saveGradeLevels(PROJECT, input), 'CONFLICT')
  })

  it('빠진 문항, 배점 초과, 앞 등급보다 높은 점수, 긴 소수, 모르는 문항은 저장하지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const bundle = await admin.getCriteria(PROJECT)
    const before = JSON.stringify(bundle)
    const changed = (change: (input: GradeSettingsInput) => void) => {
      const input = scoreInput(bundle)
      change(input)
      return admin.saveGradeLevels(PROJECT, input)
    }
    const missing = await expectApiError(changed((input) => input.scores.pop()), 'VALIDATION')
    expect(missing.message).toContain('유지보수·교육')
    const cases: [string, (input: GradeSettingsInput) => void][] = [
      ['배점 초과', (input) => (input.scores[0].scores[0] = 10.5)],
      ['음수', (input) => (input.scores[0].scores[4] = -1)],
      ['숫자가 아님', (input) => (input.scores[0].scores[4] = Number.NaN)],
      ['긴 소수', (input) => (input.scores[0].scores[1] = 9.125)],
      ['앞 등급보다 높음', (input) => (input.scores[0].scores[2] = 9.6)],
      ['등급 수와 다름', (input) => input.scores[0].scores.pop()],
      ['같은 문항이 두 번', (input) => input.scores.push(input.scores[0])],
      ['정량 항목', (input) => input.scores.push({ criterionId: 13, scores: [5, 4, 3, 2, 1] })],
      ['모르는 방식', (input) => ((input as { mode: string }).mode = 'ETC')],
    ]
    for (const [name, change] of cases) {
      await expectApiError(changed(change), 'VALIDATION').catch((error: Error) => {
        throw new Error(`${name}: ${error.message}`)
      })
    }
    expect(JSON.stringify(await admin.getCriteria(PROJECT))).toBe(before)
    // 앞 등급과 같은 점수와 0점은 된다.
    await expect(changed((input) => (input.scores[0].scores = [10, 10, 5, 5, 0]))).resolves.toBeDefined()
  })

  it('배점이 점수보다 낮아지거나 문항이 새로 생기면 그 문항만 비워지고, 다시 정할 때까지 개시할 수 없다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const saved = await admin.saveGradeLevels(PROJECT, scoreInput(await admin.getCriteria(PROJECT)))
    expect(await failedKeys(admin)).toEqual([])

    // 추진 전략 10 → 8점, 사업 이해도 10 → 12점: 배점 안에 드는 사업 이해도의 점수는 유지된다.
    const items = inputOf(saved)
    items[0].children![0].maxScore = 12
    items[0].children![1].maxScore = 8
    const lowered = await admin.saveCriteria(PROJECT, items)
    const [kept, cleared] = [2, 3].map((id) => lowered.criteria.find((row) => row.id === id)!)
    expect([kept.name, kept.gradeScores?.[0].score, cleared.name, cleared.gradeScores]).toEqual(['사업 이해도', 10, '추진 전략', null])
    const failed = await expectApiError(admin.openProject(PROJECT), 'CHECK_FAILED')
    expect(failed.details).toMatchObject([{ key: 'grade-scores', ok: false, target: { tab: 'criteria', criterionId: cleared.id } }])
    expect(failed.details[0].message).toContain('추진 전략')
    expect(failed.details[0].message).not.toContain('사업 이해도')

    // 입력 방식을 직접 입력으로 바꾸면 등급별 점수는 비워지고 더 묻지 않는다. 되돌려도 살아나지 않는다.
    items[0].children![0].scoringMethod = 'DIRECT'
    items[0].children![1].scoringMethod = 'DIRECT'
    const switched = await admin.saveCriteria(PROJECT, items)
    expect(switched.criteria.find((row) => row.id === kept.id)?.gradeScores).toBeNull()
    expect(await failedKeys(admin)).toEqual([])
    items[0].children![0].scoringMethod = 'GRADE'
    await admin.saveCriteria(PROJECT, items)
    expect(await failedKeys(admin)).toEqual(['grade-scores'])

    // 비율 방식으로 돌아가면 점수를 모두 비우고 배점 × 비율로 계산한다.
    const ratio = await admin.saveGradeLevels(PROJECT, { ...scoreInput(switched), mode: 'RATIO', scores: [] })
    expect(ratio.criteria.every((row) => row.gradeScores === null)).toBe(true)
    expect(await failedKeys(admin)).toEqual([])
  })

  it('다른 사업으로 복사하면 등급별 점수가 새 사업의 등급을 가리킨다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.saveGradeLevels(PROJECT, scoreInput(await admin.getCriteria(PROJECT)))
    const target = await admin.createProject({ code: '2027-300', name: '복사본', departmentId: 1, description: null, budgetAmount: null, estimatedPrice: 1000, evalAt: null, evalPlace: null })
    const copied = await admin.copyCriteriaFrom(target.id, PROJECT)
    expect(copied.project).toMatchObject({ gradeInputMode: 'SCORE', departmentId: 1 })
    const levelIds = copied.gradeLevels.map((row) => row.id)
    expect(levelIds.some((id) => id <= 5)).toBe(false)
    for (const row of gradeLeavesOf(copied)) expect(row.gradeScores?.map((entry) => entry.gradeLevelId)).toEqual(levelIds)
    expect((await admin.checkOpen(target.id)).find((item) => item.key === 'grade-scores')?.ok).toBe(true)
  })
})

describe('배점과 직접 입력한 가격점수', () => {
  it('직접 입력한 가격점수보다 가격 배점을 낮출 수 없고, 가격 항목을 없애면 점수도 지워진다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.savePriceFormula(PROJECT, MANUAL)
    await admin.saveManualPriceScore(1, { score: 18, basis: '통보 공문' })
    const items = inputOf(await admin.getCriteria(PROJECT))
    const price = items[4]
    price.maxScore = 17.99
    const error = await expectApiError(admin.saveCriteria(PROJECT, items), 'VALIDATION')
    expect(error.message).toContain('가나정보기술')
    expect((await admin.getCriteria(PROJECT)).totals.price).toBe(20)
    price.maxScore = 18
    expect((await admin.saveCriteria(PROJECT, items)).totals.price).toBe(18)
    expect((await admin.getBaseScores(PROJECT)).vendors[0]).toMatchObject({ priceScore: 18, priceError: null })

    await admin.saveCriteria(PROJECT, items.slice(0, 4))
    expect(browser.db().projectVendors[0]).toMatchObject({ manualPriceScore: null, manualPriceBasis: null })
  })

  it('산식 방식으로 바꾼 사이 배점을 낮췄다가 직접 입력으로 돌아와도 배점을 넘는 점수는 쓰이지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const formula = (await admin.getProject(PROJECT)).project.priceFormula!
    await admin.savePriceFormula(PROJECT, MANUAL)
    await admin.saveManualPriceScore(1, { score: 18, basis: '통보 공문' })
    await admin.savePriceFormula(PROJECT, formula)
    const items = inputOf(await admin.getCriteria(PROJECT))
    items[4].maxScore = 10
    await admin.saveCriteria(PROJECT, items)
    await admin.savePriceFormula(PROJECT, MANUAL)
    const [base] = (await admin.getBaseScores(PROJECT)).vendors
    expect(base.priceScore).toBeNull()
    expect(base.priceError).toContain('범위를 벗어납니다')
    const results = await admin.getResults(PROJECT)
    expect(results.aggregate.vendors[0]).toMatchObject({ priceScore: null, totalScore: null, rank: null })
    expect(results.confirmChecks.find((item) => item.key === 'price-scores')?.message).toContain('범위를 벗어납니다')
  })
})
