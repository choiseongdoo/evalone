/**
 * 출력물 모형과 엑셀 변환 시험. 자료는 mock API의 시연 시나리오에서 받는다
 * (화면 코드가 아니라 시험이므로 mock의 시험 도구를 쓴다).
 */
import { describe, expect, it } from 'vitest'
import type { Api, ReportData } from '../../../api/contract'
import { openBrowser } from '../../../mock/testkit'
import { buildAuditLogPage } from '../audit/auditModel'
import {
  buildEvaluationSheetPages,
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

const stamp: PrintStamp = { printedAt: new Date('2027-01-12T03:00:00.000Z'), printedBy: '구매담당1' }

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
    expect(after.footer).toContain('구매담당1')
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
      expect(confirmInfo.items.find((item) => item.label === '확정자')?.value).toBe('구매담당1')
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
    expect(row[2]).toBe('구매담당1')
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
    expect(total?.cells[scoreIndex]).toEqual({ kind: 'number', value: sheets[0].total })
    // 부문 칸이 합쳐져도 항목 행 수는 최하위 정성 항목 수와 같다.
    expect(table.rows.length - 1).toBe(sheets[0].scores.length)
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

describe('엑셀 변환', () => {
  it('문서마다 시트를 만들고 점수는 숫자와 자릿수 형식으로 넣는다', async () => {
    const api = await adminWith('ALL_SUBMITTED')
    const data = await api.getReportData(1)
    const sheets = await api.getEvaluationSheets(1, { projectVendorId: data.vendors[0].projectVendorId })
    const pages = [buildTallyPage(data, stamp), buildResultReportPage(data, stamp), ...buildEvaluationSheetPages(sheets, stamp)]
    const workbook = await buildWorkbook(pages, '구매담당1')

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
    expect(safeFileName('2027-001_평가집계표 미확정:1')).toBe('2027-001_평가집계표_미확정_1')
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
