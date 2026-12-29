/**
 * 출력물 모형과 엑셀 변환 시험. 자료는 mock API의 시연 시나리오에서 받는다
 * (화면 코드가 아니라 시험이므로 mock의 시험 도구를 쓴다).
 */
import { describe, expect, it } from 'vitest'
import type { Api, ReportData } from '../../../api/contract'
import { leafCriteria } from '../../../domain/scoring'
import { openBrowser } from '../../../mock/testkit'
import { formatNumber } from '../../../ui/format'
import { buildAuditLogPage } from '../audit/auditModel'
import {
  buildEvaluationSheetPages,
  buildCriteriaTable,
  buildPriceTraceTable,
  buildRankingTable,
  buildResultReportPage,
  buildTallyPage,
  buildTallyTable,
  groupDecimalText,
  shortDecimalText,
} from './builders'
import type { PrintStamp } from './builders'
import { cellText, firstColumnSpans } from './docModel'
import type { DocBlock, DocPage, DocTable } from './docModel'
import { buildWorkbook, displayWidth, safeFileName, safeSheetName } from './excel'

const stamp: PrintStamp = { printedAt: new Date('2027-01-12T03:00:00.000Z'), printedBy: '전체관리자1' }

async function adminWith(scenario: 'IN_PROGRESS' | 'ALL_SUBMITTED'): Promise<Api> {
  const browser = await openBrowser(scenario)
  return browser.as('admin1')
}

function tables(page: DocPage): DocTable[] {
  return page.blocks.filter((block): block is Extract<DocBlock, { type: 'table' }> => block.type === 'table').map((block) => block.table)
}

function rowTexts(table: DocTable): string[][] {
  return table.rows.map((row) => row.cells.map((cell) => cellText(cell)))
}

function headers(table: DocTable): string[] {
  return table.columns.map((column) => column.header)
}

describe('평가집계표', () => {
  it('전원 제출 시나리오의 종합점수와 순위를 그대로 옮긴다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const data = await api.getReportData(1)
    const table = buildTallyTable(data)

    // 업체 + 위원 7명 + 정성 + 정량 + 기술 + 가격 + 종합 + 순위
    expect(headers(table)).toHaveLength(1 + 7 + 6)
    expect(headers(table)[0]).toBe('업체')
    expect(headers(table).at(-1)).toBe('순위')

    const rows = rowTexts(table)
    expect(rows.map((row) => row[0])).toEqual(['가나정보기술', '다라시스템즈', '마바소프트'])
    // 정성, 정량, 기술, 가격, 종합, 순위
    expect(rows[0].slice(-6)).toEqual(['63.00', '9.50', '72.50', '16.94', '89.44', '1'])
    expect(rows[1].slice(-6)).toEqual(['60.80', '8.00', '68.80', '18.43', '87.23', '2'])
    expect(rows[2].slice(-6)).toEqual(['55.40', '7.50', '62.90', '19.98', '82.88', '3'])
  })

  it('최고·최저점으로 제외된 점수는 ( ) 안에 넣고 설명을 붙인다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const data = await api.getReportData(1)
    const table = buildTallyTable(data)
    const trimmedCount = data.aggregate.vendors.flatMap((vendor) => vendor.evaluatorTotals).filter((total) => total.trimmed).length
    const parenCount = rowTexts(table)
      .flat()
      .filter((text) => /^\(.+\)$/.test(text)).length
    expect(parenCount).toBe(trimmedCount)
    if (trimmedCount > 0) expect(table.notes?.[0]).toContain('최고·최저점으로 제외된 점수')
  })

  it('확정 전에는 미확정 표시가 있고, 확정하면 없어지며 확정 정보가 붙는다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const before = buildTallyPage(await api.getReportData(1), stamp)
    expect(before.unconfirmedNote).toContain('미확정')
    expect(before.blocks.some((block) => block.type === 'heading' && block.text.includes('확정 정보'))).toBe(false)

    await api.confirmResults(1)
    const after = buildTallyPage(await api.getReportData(1), stamp)
    expect(after.unconfirmedNote).toBeNull()
    expect(after.blocks.some((block) => block.type === 'heading' && block.text.includes('확정 정보'))).toBe(true)
    expect(after.footer).toContain('전체관리자1')
  })

  it('일부만 제출한 상태에서는 집계에 들어간 위원만 열로 둔다', async () => {
    const api = await adminWith('IN_PROGRESS')
    const data = await api.getReportData(1)
    const page = buildTallyPage(data, stamp)
    expect(page.unconfirmedNote).toContain('위원 5명 / 평가위원 7명')
    expect(headers(buildTallyTable(data))).toHaveLength(1 + 5 + 6)
  })
})

describe('결과보고서', () => {
  async function confirmedData(): Promise<ReportData> {
    const api = await adminWith('ALL_SUBMITTED')
    await api.confirmResults(1)
    return api.getReportData(1)
  }

  it('사업 개요부터 확정 정보까지 일곱 부분을 순서대로 담는다', async () => {
    const page = buildResultReportPage(await confirmedData(), stamp)
    const headings = page.blocks.filter((block) => block.type === 'heading').map((block) => (block.type === 'heading' ? block.text : ''))
    expect(headings).toEqual([
      '1. 사업 개요',
      '2. 평가위원 명단',
      '3. 평가기준 요약',
      '4. 집계 결과',
      '5. 종합점수, 순위, 협상적격',
      '6. 가격평가',
      '7. 확정 정보',
    ])
    expect(page.unconfirmedNote).toBeNull()
    const confirmInfo = page.blocks.at(-1)
    expect(confirmInfo?.type).toBe('keyValues')
    if (confirmInfo?.type === 'keyValues') {
      expect(confirmInfo.items.find((item) => item.label === '확정 버전')?.value).toBe('제1차')
      expect(confirmInfo.items.find((item) => item.label === '확정자')?.value).toBe('전체관리자1')
    }
  })

  it('가격 산식 요약문, 업체별 계산 과정, 산식 변경 건수를 담는다', async () => {
    const data = await confirmedData()
    const page = buildResultReportPage(data, stamp)

    const list = page.blocks.find((block) => block.type === 'list')
    expect(list?.type === 'list' ? list.items : []).toEqual(data.priceFormulaText)
    expect(data.priceFormulaText.length).toBeGreaterThan(0)

    const trace = buildPriceTraceTable(data)
    const rows = rowTexts(trace)
    expect(rows).toHaveLength(3)
    // 입찰가격, 산식에 쓴 값, 자릿수 처리 전 값, 가격점수가 모두 채워져 있다.
    for (const row of rows) {
      expect(row[1]).toMatch(/원$/)
      expect(row[3]).toContain('입찰가격 = ')
      expect(row[5]).not.toBe('-')
    }
    expect(rows.map((row) => row.at(-1))).toEqual(['16.94', '18.43', '19.98'])

    const changeCount = page.blocks.find((block) => block.type === 'paragraph' && block.text.startsWith('가격 산식 변경'))
    expect(changeCount?.type === 'paragraph' ? changeCount.text : '').toBe(`가격 산식 변경 ${data.priceFormulaChanges.length}건`)
  })

  it('가격점수를 직접 입력하는 사업은 업체별 산정 근거를 싣는다', async () => {
    const api = await (await openBrowser('READY')).as('admin1')
    await api.savePriceFormula(1, {
      mode: 'MANUAL',
      name: '직접 입력',
      description: '순위별 점수 규정이라 산식으로 표현할 수 없음',
      definitions: [],
      branches: [],
      clampToRange: false,
      grammarVersion: 1,
    })
    const base = await api.getBaseScores(1)
    const first = base.vendors[0].projectVendor.id
    await api.saveManualPriceScore(first, { score: 18, basis: '규정 별표 2의 1순위 점수' })

    const table = buildPriceTraceTable(await api.getReportData(1))
    expect(headers(table)).toEqual(['업체', '입찰가격', '가격점수', '산정 근거(관리자 직접 입력)'])
    const rows = rowTexts(table)
    expect(rows[0].slice(-2)).toEqual(['18.00', '규정 별표 2의 1순위 점수'])
    // 아직 입력하지 않은 업체는 0점으로 채우지 않는다.
    expect(rows[1].slice(-2)).toEqual(['계산 불가', '산정 근거 미입력'])
  })

  it('평가중에 가격 산식을 바꾸면 변경 기록 표에 일시, 변경자, 사유가 실린다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const project = (await api.getProject(1)).project
    if (project.priceFormula === null) throw new Error('샘플 사업에 가격 산식이 없습니다.')
    await api.savePriceFormula(1, { ...project.priceFormula, name: '바꾼 산식' }, '공고문의 산식 이름과 맞춤')
    const data = await api.getReportData(1)
    const page = buildResultReportPage(data, stamp)
    const changeTable = tables(page).find((table) => headers(table).includes('변경 일시'))
    expect(changeTable).toBeDefined()
    const row = rowTexts(changeTable as DocTable)[0]
    expect(row[2]).toBe('전체관리자1')
    expect(row[3]).toBe('공고문의 산식 이름과 맞춤')
    expect(row[5]).toContain('바꾼 산식')
  })

  it('순위표는 순위 순서이고 협상 부적격 업체를 표시한다', async () => {
    const table = buildRankingTable(await confirmedData())
    const rows = rowTexts(table)
    expect(rows.map((row) => `${row[0]} ${row[1]}`)).toEqual(['1 가나정보기술', '2 다라시스템즈', '3 마바소프트'])
    const eligibleIndex = headers(table).indexOf('협상적격')
    expect(rows.map((row) => row[eligibleIndex])).toEqual(['적격', '적격', '부적격'])
  })
})

describe('평가표', () => {
  it('제출된 평가표마다 한 장씩 만들고 합계는 API가 준 값과 같다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const sheets = await api.getEvaluationSheets(1)
    const pages = buildEvaluationSheetPages(sheets, stamp)
    expect(pages).toHaveLength(21)

    const first = pages[0]
    expect(first.unconfirmedNote).toContain('미확정')
    const table = tables(first)[0]
    const total = table.rows.at(-1)
    expect(total?.bold).toBe(true)
    expect(cellText(total?.cells[0] ?? null)).toBe('합계')
    const scoreIndex = headers(table).indexOf('점수')
    expect(table.rows.slice(-3).map((row) => [cellText(row.cells[0]), row.cells[2], row.cells[scoreIndex]])).toEqual([
      ['정성 소계', { kind: 'number', value: 70 }, { kind: 'number', value: 65.5 }],
      ['정량 소계', { kind: 'number', value: 10 }, { kind: 'number', value: 9.5 }],
      ['합계', { kind: 'number', value: 80 }, { kind: 'number', value: 75 }],
    ])
    expect(sheets[0].total).toBe(75)
    // 부문 칸이 합쳐져도 항목 행 수는 최하위 정성 항목과 정량 항목을 더한 수와 같다.
    const quant = leafCriteria(sheets[0].quantCriteria)
    expect(quant.length).toBeGreaterThan(0)
    expect(table.rows.length - 3).toBe(sheets[0].scores.length + quant.length)
    // 정량 항목은 담당 부서가 입력한 점수를 싣고, 가격 항목은 싣지 않는다.
    const texts = table.rows.map((row) => row.cells.map(cellText).join('|'))
    for (const leaf of quant) {
      const score = sheets[0].quantScores.find((row) => row.criterionId === leaf.id)!.score
      expect(texts.some((text) => text.includes(leaf.name) && text.endsWith(`-|${score}|정량평가(담당 부서 평가)`))).toBe(true)
    }
    expect(JSON.stringify(first)).not.toContain('미입력')
    // 담당 부서가 아직 입력하지 않은 항목은 0점으로 보이지 않게 하고, 합계에 없다고 알린다.
    const missing = JSON.stringify(buildEvaluationSheetPages([{ ...sheets[0], quantScores: [] }], stamp)[0])
    expect(missing).toContain('"미입력"')
    expect(missing).toContain('합계에 들어 있지 않습니다')
    expect(texts.join()).not.toContain('가격')
  })

  it('위원과 업체로 좁힌 결과를 그대로 쓴다', async () => {
    const api = await adminWith('IN_PROGRESS')
    const report = await api.getReportData(1)
    const evaluator = report.evaluators[0]
    const sheets = await api.getEvaluationSheets(1, { projectEvaluatorId: evaluator.projectEvaluatorId })
    const pages = buildEvaluationSheetPages(sheets, stamp)
    expect(pages).toHaveLength(3)
    expect(pages.every((page) => page.sheetName.startsWith(evaluator.name))).toBe(true)
  })
})

describe('위원별 정성 합계의 자릿수', () => {
  it('사업 자릿수가 0이어도 출력물과 엑셀이 화면과 같은 값을 보인다', async () => {
    const admin = await adminWith('ALL_SUBMITTED')
    const data = await admin.getReportData(1)
    data.project.decimalPlaces = 0
    data.project.roundingMode = 'FLOOR'
    const totals = data.aggregate.vendors[0].evaluatorTotals
    totals[0].total = 65.5
    totals[0].trimmed = null
    totals[1].total = 53.25
    totals[1].trimmed = 'LOW'
    totals[2].total = 63
    totals[2].trimmed = null

    const row = rowTexts(buildTallyTable(data))[0]
    // 화면(TallyTable)은 formatNumber로 있는 자릿수를 그대로 보여준다.
    expect(row.slice(1, 4)).toEqual(['65.5', '(53.25)', '63'])
    expect(row.slice(1, 8)).toEqual(
      totals.map((total) => (total.trimmed ? `(${formatNumber(total.total)})` : formatNumber(total.total))),
    )

    const sheet = (await buildWorkbook([buildTallyPage(data, stamp)])).worksheets[0]
    let formats: unknown[] = []
    sheet.eachRow((line) => {
      if (formats.length === 0 && line.getCell(1).value === '가나정보기술') {
        formats = [2, 3, 4].map((column) => [line.getCell(column).value, line.getCell(column).numFmt])
      }
    })
    expect(formats).toEqual([
      [65.5, '#,##0.0'],
      [53.25, '"("#,##0.00")"'],
      [63, '#,##0'],
    ])
  }, 20_000)
})

describe('문항별 입력 방식', () => {
  /** 첫 문항은 점수 직접 입력, 나머지는 등급 점수를 적는 방식으로 바꾼 사업을 개시하고 eval1이 제출한 자료 */
  async function mixedProject(): Promise<{ admin: Api; directId: number }> {
    const browser = await openBrowser('READY')
    const admin = await browser.as('dept1')
    const before = await admin.getCriteria(1)
    const parents = before.criteria.filter((item) => item.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder)
    const firstQual = before.criteria.find((item) => item.scoringMethod !== null)
    if (!firstQual) throw new Error('정성 문항이 없습니다.')
    const inputOf = (item: (typeof before.criteria)[number]) => ({
      id: item.id,
      evalType: item.evalType,
      name: item.name,
      description: item.description,
      maxScore: item.maxScore,
      scoringMethod: item.id === firstQual.id ? ('DIRECT' as const) : item.scoringMethod,
    })
    const saved = await admin.saveCriteria(
      1,
      parents.map((parent) => {
        const children = before.criteria.filter((item) => item.parentId === parent.id).sort((a, b) => a.sortOrder - b.sortOrder)
        return children.length > 0 ? { ...inputOf(parent), children: children.map(inputOf) } : inputOf(parent)
      }),
    )
    const gradeItems = saved.criteria.filter((item) => item.scoringMethod === 'GRADE')
    await admin.saveGradeLevels(1, {
      mode: 'SCORE',
      levels: saved.gradeLevels.map((grade) => ({ id: grade.id, label: grade.label, ratio: grade.ratio })),
      // 비율로 나온 값과 다른 점수: 등급마다 1점씩 낮춘다(배점, 배점-1, ...).
      scores: gradeItems.map((item) => ({
        criterionId: item.id,
        scores: saved.gradeLevels.map((_, index) => Math.max(0, (item.maxScore ?? 0) - index)),
      })),
    })
    await admin.openProject(1)

    const evaluator = await browser.as('eval1')
    const view = await evaluator.getMyProject(1)
    for (const template of view.pledgeTemplates) {
      await evaluator.signPledge(1, template.pledgeType, {
        templateId: template.id,
        signerName: '평가위원1',
        ...(template.pledgeType === 'CONFLICT' ? { hasConflict: false } : {}),
      })
    }
    for (const vendor of view.vendors) {
      for (const item of saved.criteria.filter((criterion) => criterion.scoringMethod !== null)) {
        await evaluator.saveScore(
          1,
          vendor.projectVendorId,
          item.id,
          item.scoringMethod === 'DIRECT'
            ? { score: 7.25, gradeLevelId: null, comment: null }
            : { score: null, gradeLevelId: saved.gradeLevels[1].id, comment: null },
        )
      }
      await evaluator.saveOverallComment(1, vendor.projectVendorId, '종합의견')
    }
    await evaluator.submit(1)
    return { admin, directId: firstQual.id }
  }

  it('평가표: 직접 입력 문항의 등급 칸은 "-"이고 점수는 그대로 나온다', async () => {
    const { admin, directId } = await mixedProject()
    const sheet = (await admin.getEvaluationSheets(1))[0]
    const table = tables(buildEvaluationSheetPages([sheet], stamp)[0])[0]
    const gradeIndex = headers(table).indexOf('등급')
    const scoreIndex = headers(table).indexOf('점수')
    const directIndex = sheet.criteria.filter((item) => item.scoringMethod !== null).findIndex((item) => item.id === directId)
    const rows = rowTexts(table)
    expect(rows[directIndex][gradeIndex]).toBe('-')
    expect(rows[directIndex][scoreIndex]).toBe('7.25')
    // 정성 문항 아래에는 정량 항목과 소계 2줄, 합계 줄이 온다.
    const quantCount = sheet.quantCriteria.filter((item) => item.parentId !== null).length
    expect(quantCount).toBeGreaterThan(0)
    const others = rows.slice(0, -3 - quantCount).filter((_, index) => index !== directIndex)
    expect(others.length).toBeGreaterThan(0)
    expect(others.every((row) => row[gradeIndex] === sheet.gradeLevels[1].label)).toBe(true)
  })

  it('평가표: 모두 직접 입력이면 등급 열을 두지 않는다', async () => {
    const { admin } = await mixedProject()
    const sheet = (await admin.getEvaluationSheets(1))[0]
    for (const item of sheet.criteria) if (item.scoringMethod !== null) item.scoringMethod = 'DIRECT'
    expect(headers(tables(buildEvaluationSheetPages([sheet], stamp)[0])[0])).not.toContain('등급')
  })

  it('결과보고서의 평가기준 표에 입력 방식과 등급별 점수, 발주부서를 싣는다', async () => {
    const { admin, directId } = await mixedProject()
    const data = await admin.getReportData(1)
    const table = buildCriteriaTable(data)
    expect(headers(table)).toEqual(['평가부문', '평가항목', '유형', '배점', '입력 방식', ...data.gradeLevels.map((grade) => grade.label)])
    const direct = data.criteria.find((item) => item.id === directId)
    const rows = rowTexts(table)
    const directRow = rows.find((row) => row[1] === direct?.name || row[0] === direct?.name)
    expect(directRow?.slice(4)).toEqual(['점수 직접 입력', ...data.gradeLevels.map(() => '-')])
    const grade = data.criteria.find((item) => item.scoringMethod === 'GRADE')
    const max = grade?.maxScore ?? 0
    expect(rows.find((row) => row[1] === grade?.name)?.slice(4)).toEqual([
      '등급 선택',
      ...data.gradeLevels.map((_, index) => String(Math.max(0, max - index))),
    ])
    // 정량·가격 항목에는 입력 방식이 없다.
    expect(rows.find((row) => row[2] === '정량평가' || row[2] === '정량')?.[4]).toBe('-')

    const items = buildResultReportPage(data, stamp).blocks.flatMap((block) => (block.type === 'keyValues' ? block.items : []))
    expect(items.find((item) => item.label === '발주부서')?.value).toBe('정보전산원')
    expect(items.find((item) => item.label === '정성 문항 입력 방식')?.value).toMatch(/^등급 선택 \d+문항, 점수 직접 입력 1문항$/)
    expect(items.find((item) => item.label === '평가등급')?.value).toMatch(/^점수로 입력: .*아래 표/)
  })

  it('비율 방식이면 배점 × 비율로 계산한 점수를 싣는다', async () => {
    const data = await (await adminWith('ALL_SUBMITTED')).getReportData(1)
    const table = buildCriteriaTable(data)
    const leaf = data.criteria.find((item) => item.scoringMethod === 'GRADE')
    const row = rowTexts(table).find((cells) => cells[1] === leaf?.name)
    expect(row?.slice(5)).toEqual(data.gradeLevels.map((grade) => formatNumber(((leaf?.maxScore ?? 0) * grade.ratio) / 100)))
  })
})

describe('확정 뒤 이름을 고쳤을 때', () => {
  it('확정된 보고서는 확정할 때의 부서·업체·위원 이름으로 나온다', async () => {
    const admin = await adminWith('ALL_SUBMITTED')
    await admin.confirmResults(1)
    const before = buildResultReportPage(await admin.getReportData(1), stamp)
    const vendor = (await admin.listVendors()).find((item) => item.name === '가나정보기술')
    const evaluator = (await admin.listUsers({ role: 'EVALUATOR' })).find((item) => item.name === '평가위원3')
    const department = (await admin.listDepartments()).find((item) => item.name === '정보전산원')
    if (!vendor || !evaluator || !department) throw new Error('시연 자료가 바뀌었습니다.')
    await admin.updateVendor(vendor.id, { ...vendor, name: '바뀐업체' })
    await admin.updateUser(evaluator.id, { ...evaluator, name: '바뀐위원' })
    await admin.updateDepartment(department.id, { name: '바뀐부서', isActive: true })
    expect(buildResultReportPage(await admin.getReportData(1), stamp)).toEqual(before)
  })
})

describe('엑셀 변환', () => {
  it('문서마다 시트를 만들고 점수는 숫자와 자릿수 형식으로 넣는다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const data = await api.getReportData(1)
    const sheets = await api.getEvaluationSheets(1, { projectVendorId: data.vendors[0].projectVendorId })
    const pages = [buildTallyPage(data, stamp), buildResultReportPage(data, stamp), ...buildEvaluationSheetPages(sheets, stamp)]
    const workbook = await buildWorkbook(pages, '전체관리자1')

    // 파일로 쓴 뒤 다시 읽어 내용이 남아 있는지 본다.
    const buffer = await workbook.xlsx.writeBuffer()
    const { Workbook } = await import('exceljs')
    const reread = new Workbook()
    await reread.xlsx.load(buffer)

    expect(reread.worksheets.map((sheet) => sheet.name)).toEqual([
      '평가집계표',
      '결과보고서',
      ...sheets.map((sheet) => `${sheet.evaluatorName}-${sheet.vendorName}`),
    ])

    const tally = reread.getWorksheet('평가집계표')
    if (!tally) throw new Error('평가집계표 시트가 없습니다.')
    expect(tally.getCell(1, 1).value).toBe('제안서 평가집계표')
    expect(String(tally.getCell(2, 1).value)).toContain('[미확정]')

    // 업체 이름이 있는 행에서 종합점수(숫자)를 찾는다.
    let found = false
    tally.eachRow((row) => {
      if (found || row.getCell(1).value !== '가나정보기술') return
      const values = (row.values as unknown[]).filter((value) => typeof value === 'number')
      expect(values).toContain(89.44)
      const totalCell = row.getCell(1 + 7 + 5)
      expect(totalCell.value).toBe(89.44)
      expect(totalCell.numFmt).toBe('0.00')
      found = true
    })
    expect(found).toBe(true)
    // exceljs를 처음 불러오는 데 시간이 걸린다. 다른 작업과 함께 돌 때 기본 5초를 넘긴 적이 있어 넉넉히 준다.
  }, 20_000)

  it('평가부문 칸을 합쳐도 부문 이름이 남는다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const data = await api.getReportData(1)
    const sheet = (await buildWorkbook([buildResultReportPage(data, stamp)])).worksheets[0]
    const firstColumn: unknown[] = []
    sheet.eachRow((row) => firstColumn.push(row.getCell(1).value))
    const sections = data.criteria.filter((item) => item.parentId === null).map((item) => item.name)
    expect(sections.length).toBeGreaterThan(1)
    for (const name of sections) expect(firstColumn).toContain(name)
  }, 20_000)

  it('접속·변경 기록을 시트 하나로 만든다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const logs = await api.listAuditLogs()
    expect(logs.length).toBeGreaterThan(0)
    const page = buildAuditLogPage(logs, {
      projectNames: new Map([[1, '시험 사업']]),
      filterLines: ['기간: 처음 ~ 지금', '사용자: 전체', '행위: 전체'],
      printedAt: stamp.printedAt,
      printedBy: stamp.printedBy,
    })
    const table = tables(page)[0]
    expect(table.rows).toHaveLength(logs.length)
    const workbook = await buildWorkbook([page])
    expect(workbook.worksheets[0].name).toBe('접속·변경 기록')
    expect(workbook.worksheets[0].rowCount).toBeGreaterThan(logs.length)
  })
})

describe('도우미', () => {
  it('시트 이름에서 못 쓰는 글자를 빼고, 길이를 줄이고, 겹치면 번호를 붙인다', () => {
    const used = new Set<string>()
    expect(safeSheetName('위원1/가나:정보[기술]', used)).toBe('위원1 가나 정보 기술')
    expect(safeSheetName('위원1/가나:정보[기술]', used)).toBe('위원1 가나 정보 기술 (2)')
    const long = safeSheetName('가'.repeat(40), used)
    expect(long).toHaveLength(31)
    expect(safeSheetName('가'.repeat(40), used)).toHaveLength(31)
    expect(used.size).toBe(4)
    expect(safeSheetName('  ', used)).toBe('시트')
  })

  it('파일 이름에서 못 쓰는 글자와 공백을 밑줄로 바꾼다', () => {
    expect(safeFileName('20270001_평가집계표 미확정:1')).toBe('20270001_평가집계표_미확정_1')
  })

  it('첫 열이 빈 행을 위 칸과 합친다. 굵은 행은 합치지 않는다', () => {
    const table: DocTable = {
      columns: [{ header: '부문' }, { header: '항목' }],
      mergeFirstColumn: true,
      rows: [
        { cells: ['가', '1'] },
        { cells: [null, '2'] },
        { cells: [null, '3'] },
        { cells: ['나', '4'] },
        { cells: ['합계', ''], bold: true },
      ],
    }
    expect(firstColumnSpans(table)).toEqual([3, 0, 0, 1, 1])
    expect(firstColumnSpans({ ...table, mergeFirstColumn: false })).toEqual([1, 1, 1, 1, 1])
  })

  it('십진수 문자열에 천 단위 쉼표를 넣는다', () => {
    expect(groupDecimalText('95000000')).toBe('95,000,000')
    expect(groupDecimalText('-1234567.8912')).toBe('-1,234,567.8912')
    expect(groupDecimalText('15.789473684')).toBe('15.789473684')
    expect(groupDecimalText('계산 불가')).toBe('계산 불가')
  })

  it('긴 소수는 열 자리에서 끊고 말줄임표를 붙인다', () => {
    expect(shortDecimalText('16.93617021276595744680851063829787234043')).toBe('16.9361702127…')
    expect(shortDecimalText('1234567.123456789012')).toBe('1,234,567.1234567890…')
    expect(shortDecimalText('19.98')).toBe('19.98')
    expect(shortDecimalText('398000000')).toBe('398,000,000')
  })

  it('칸 표시: 점수는 자릿수를 맞추고 제외 점수는 괄호, 없는 값은 대체 문구', () => {
    expect(cellText({ kind: 'score', value: 65.5, decimals: 2, paren: true })).toBe('(65.50)')
    expect(cellText({ kind: 'score', value: null, decimals: 2, fallback: '계산 불가' })).toBe('계산 불가')
    expect(cellText({ kind: 'money', value: 95000000 })).toBe('95,000,000원')
    expect(cellText({ kind: 'number', value: 13.5 })).toBe('13.5')
    expect(cellText(null)).toBe('')
  })

  it('한글은 두 칸으로 센다', () => {
    expect(displayWidth('가나 ab')).toBe(7)
    expect(displayWidth('ab\n가나다')).toBe(6)
  })
})
