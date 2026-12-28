/**
 * 출력물 모형(DocPage)을 엑셀 파일(.xlsx)로 만든다. 한 DocPage가 시트 하나가 된다.
 * exceljs는 크기가 커서 내려받기를 누를 때 동적으로 불러온다(첫 화면 묶음에 넣지 않는다).
 */
import type { Borders, Workbook, Worksheet } from 'exceljs'
import { formatNumber } from '../../../ui/format'
import { cellText, columnAlign, firstColumnSpans } from './docModel'
import type { DocCell, DocPage, DocTable } from './docModel'

type ExcelModule = typeof import('exceljs')

/** exceljs를 불러온다. 브라우저용 묶음(UMD)은 default로, Node용은 이름 그대로 내보내므로 둘 다 받는다. */
async function loadExcel(): Promise<ExcelModule> {
  const loaded = (await import('exceljs')) as ExcelModule & { default?: ExcelModule }
  return loaded.default?.Workbook ? loaded.default : loaded
}

const THIN = { style: 'thin', color: { argb: 'FF000000' } } as const
const BORDER: Partial<Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN }
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEEEEE' } } as const
const MIN_WIDTH = 8
const MAX_WIDTH = 28
const WIDE_WIDTH = 44

/** 시트 이름에 쓸 수 없는 글자를 빼고 31자로 줄인다. 같은 이름이 있으면 번호를 붙인다. */
export function safeSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || '시트'
  let candidate = base
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) {
    const suffix = ` (${n})`
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`
  }
  used.add(candidate.toLowerCase())
  return candidate
}

/** 칸 너비 어림. 한글 등 전각 글자는 두 칸으로 센다. 여러 줄이면 가장 긴 줄 기준. */
export function displayWidth(text: string): number {
  let widest = 0
  for (const line of text.split('\n')) {
    let width = 0
    for (const char of line) width += /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uff00-\uffef]/.test(char) ? 2 : 1
    widest = Math.max(widest, width)
  }
  return widest
}

function scoreFormat(decimals: number, paren: boolean): string {
  const body = decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0'
  return paren ? `"("${body}")"` : body
}

/** 칸 값과 숫자 형식을 정한다. 값이 없는 숫자 칸은 대체 문구(문자열)로 넣는다. */
function excelValue(cell: DocCell): { value: string | number; numFmt?: string } {
  if (cell === null || typeof cell === 'string') return { value: cell ?? '' }
  if (cell.value === null || !Number.isFinite(cell.value)) return { value: cellText(cell) }
  if (cell.kind === 'score') return { value: cell.value, numFmt: scoreFormat(cell.decimals, cell.paren === true) }
  if (cell.kind === 'money') return { value: cell.value, numFmt: '#,##0"원"' }
  // "#,##0.####"은 엑셀에서 정수가 "10."으로 보이므로, 화면에 보이는 소수 자릿수만큼만 적는다.
  const decimals = formatNumber(cell.value, cell.maxDecimals ?? 4).split('.')[1]?.length ?? 0
  const body = decimals > 0 ? `#,##0.${'0'.repeat(decimals)}` : '#,##0'
  return { value: cell.value, numFmt: cell.paren ? `"("${body}")"` : body }
}

interface SheetWriter {
  sheet: Worksheet
  /** 시트의 열 수(가장 넓은 표 기준) */
  columnCount: number
  /** 다음에 쓸 행 번호 */
  row: number
  /** 열별 너비 어림 */
  widths: number[]
}

function writeMergedLine(
  writer: SheetWriter,
  text: string,
  style: { bold?: boolean; size?: number; color?: string; center?: boolean; italic?: boolean } = {},
): void {
  const { sheet, columnCount } = writer
  const cell = sheet.getCell(writer.row, 1)
  cell.value = text
  cell.font = { bold: style.bold, size: style.size, italic: style.italic, color: style.color ? { argb: style.color } : undefined }
  cell.alignment = { wrapText: true, vertical: 'middle', horizontal: style.center ? 'center' : 'left' }
  if (columnCount > 1) sheet.mergeCells(writer.row, 1, writer.row, columnCount)
  // 합친 칸은 줄 높이가 자동으로 늘지 않는다. 글 길이로 줄 수를 어림한다.
  const totalWidth = Math.max(40, writer.columnCount * 12)
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(displayWidth(line) / totalWidth)), 0)
  sheet.getRow(writer.row).height = Math.min(Math.max(1, lines), 20) * (style.size ? style.size + 6 : 17)
  writer.row += 1
}

function writeTable(writer: SheetWriter, table: DocTable): void {
  const { sheet } = writer
  if (table.caption) writeMergedLine(writer, table.caption, { bold: true })

  const note = (index: number, text: string, wide: boolean): void => {
    const width = wide ? WIDE_WIDTH : Math.min(MAX_WIDTH, displayWidth(text) + 2)
    writer.widths[index] = Math.max(writer.widths[index] ?? MIN_WIDTH, width)
  }

  table.columns.forEach((column, index) => {
    const cell = sheet.getCell(writer.row, index + 1)
    cell.value = column.header
    cell.font = { bold: true }
    cell.fill = HEADER_FILL
    cell.border = BORDER
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    note(index, column.header, column.wide === true)
  })
  writer.row += 1

  if (table.rows.length === 0) {
    const cell = sheet.getCell(writer.row, 1)
    cell.value = table.emptyText ?? '자료가 없습니다.'
    cell.border = BORDER
    cell.alignment = { horizontal: 'center' }
    if (table.columns.length > 1) sheet.mergeCells(writer.row, 1, writer.row, table.columns.length)
    writer.row += 1
  }

  const spans = firstColumnSpans(table)
  const firstRow = writer.row
  table.rows.forEach((row) => {
    let lines = 1
    table.columns.forEach((column, index) => {
      const source = row.cells[index] ?? null
      const cell = sheet.getCell(writer.row, index + 1)
      const { value, numFmt } = excelValue(source)
      cell.value = value
      if (numFmt) cell.numFmt = numFmt
      cell.border = BORDER
      cell.font = { bold: row.bold === true }
      cell.alignment = { horizontal: columnAlign(column), vertical: 'middle', wrapText: true }
      const text = cellText(source)
      note(index, text, column.wide === true)
      const columnWidth = column.wide ? WIDE_WIDTH : MAX_WIDTH
      lines = Math.max(
        lines,
        text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(displayWidth(line) / columnWidth)), 0),
      )
    })
    // 엑셀의 행 높이 한도(409)를 넘지 않게 한다.
    if (lines > 1) sheet.getRow(writer.row).height = Math.min(lines, 25) * 16
    writer.row += 1
  })
  // 행을 모두 쓴 뒤에 합친다. 먼저 합치면 아래 행의 빈 값이 합친 칸의 글자를 지운다.
  spans.forEach((span, rowIndex) => {
    if (span > 1) sheet.mergeCells(firstRow + rowIndex, 1, firstRow + rowIndex + span - 1, 1)
  })

  for (const text of table.notes ?? []) writeMergedLine(writer, `※ ${text}`, { color: 'FF444444' })
  writer.row += 1
}

function writePage(sheet: Worksheet, page: DocPage): void {
  const tableColumns = page.blocks.map((block) => (block.type === 'table' ? block.table.columns.length : 0))
  const writer: SheetWriter = { sheet, columnCount: Math.max(4, ...tableColumns), row: 1, widths: [] }

  writeMergedLine(writer, page.title, { bold: true, size: 16, center: true })
  if (page.unconfirmedNote) writeMergedLine(writer, `[미확정] ${page.unconfirmedNote}`, { bold: true, color: 'FFB00020' })
  writer.row += 1

  for (const block of page.blocks) {
    if (block.type === 'heading') {
      writeMergedLine(writer, block.text, { bold: true, size: 12 })
    } else if (block.type === 'paragraph') {
      writeMergedLine(writer, block.text, { bold: block.tone === 'strong', color: block.tone === 'muted' ? 'FF444444' : undefined })
    } else if (block.type === 'list') {
      for (const item of block.items) writeMergedLine(writer, `· ${item}`)
      writer.row += 1
    } else if (block.type === 'keyValues') {
      for (const item of block.items) {
        const label = sheet.getCell(writer.row, 1)
        label.value = item.label
        label.font = { bold: true }
        label.fill = HEADER_FILL
        label.border = BORDER
        label.alignment = { vertical: 'middle', wrapText: true }
        writer.widths[0] = Math.max(writer.widths[0] ?? MIN_WIDTH, Math.min(MAX_WIDTH, displayWidth(item.label) + 2))
        const value = sheet.getCell(writer.row, 2)
        value.value = item.value
        value.alignment = { vertical: 'middle', wrapText: true }
        sheet.mergeCells(writer.row, 2, writer.row, writer.columnCount)
        // 합친 뒤에 테두리를 주어야 합친 범위 전체에 그려진다.
        for (let column = 2; column <= writer.columnCount; column += 1) sheet.getCell(writer.row, column).border = BORDER
        writer.row += 1
      }
      writer.row += 1
    } else {
      writeTable(writer, block.table)
    }
  }

  if (page.footer) writeMergedLine(writer, page.footer, { color: 'FF444444' })

  for (let index = 0; index < writer.columnCount; index += 1) {
    sheet.getColumn(index + 1).width = Math.max(MIN_WIDTH, writer.widths[index] ?? 12)
  }
  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation: writer.columnCount > 8 ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  }
}

/** 출력물 모형으로 통합 문서를 만든다. 시험에서는 이 함수가 돌려준 통합 문서를 바로 검사한다. */
export async function buildWorkbook(pages: DocPage[], creator?: string | null): Promise<Workbook> {
  const ExcelJS = await loadExcel()
  const workbook = new ExcelJS.Workbook()
  if (creator) workbook.creator = creator
  workbook.created = new Date()
  const used = new Set<string>()
  for (const page of pages) {
    writePage(workbook.addWorksheet(safeSheetName(page.sheetName, used)), page)
  }
  return workbook
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** .xlsx 파일 내용을 Blob으로 만든다. */
export async function buildXlsxBlob(pages: DocPage[], creator?: string | null): Promise<Blob> {
  const workbook = await buildWorkbook(pages, creator)
  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], { type: XLSX_MIME })
}

/** 파일 이름에 쓸 수 없는 글자를 밑줄로 바꾼다. */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '')
}

/** 브라우저에서 파일로 내려받게 한다. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 내려받기가 시작된 뒤에 주소를 푼다.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
