/**
 * 출력물(평가표, 평가집계표, 결과보고서)의 내용을 담는 중간 모형.
 * 화면 미리보기·인쇄용 화면(ReportDocument)과 엑셀(excel.ts)이 같은 모형을 그리므로 내용이 서로 어긋나지 않는다.
 * React와 브라우저 API에 의존하지 않는다.
 */
import { formatMoney, formatNumber, formatScore } from '../../../ui/format'

export type DocAlign = 'left' | 'center' | 'right'

/** 표의 한 칸. 문자열은 그대로, 숫자는 종류에 따라 화면과 엑셀에서 형식을 맞춘다. */
export type DocCell =
  | string
  | null
  /** 점수. 정해진 소수 자릿수로 보여준다. paren이면 ( ) 안에 넣는다(최고·최저점으로 제외된 점수). */
  | { kind: 'score'; value: number | null; decimals: number; paren?: boolean; fallback?: string }
  /** 일반 숫자. 천 단위 쉼표를 넣고 소수는 있는 만큼만(최대 maxDecimals, 기본 4) 보여준다. paren은 score와 같다. */
  | { kind: 'number'; value: number | null; maxDecimals?: number; paren?: boolean; fallback?: string }
  /** 금액(원) */
  | { kind: 'money'; value: number | null; fallback?: string }

export interface DocColumn {
  header: string
  align?: DocAlign
  /** 긴 글이 들어가는 열(의견, 사유). 엑셀에서 넓게 잡고 줄바꿈한다. */
  wide?: boolean
  /** 칸 안에서 줄을 바꾸지 않는다(업체 이름처럼 끊기면 읽기 어려운 열). 글에 든 줄바꿈은 그대로 둔다. */
  nowrap?: boolean
}

export interface DocRow {
  cells: DocCell[]
  /** 합계 행처럼 굵게 */
  bold?: boolean
}

export interface DocTable {
  caption?: string
  columns: DocColumn[]
  rows: DocRow[]
  /** 첫 열이 null인 행은 위 행의 첫 칸과 합친다(평가부문 묶음) */
  mergeFirstColumn?: boolean
  /** 표 아래 설명 */
  notes?: string[]
  /** 행이 없을 때의 문구 */
  emptyText?: string
}

export type DocBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string; tone?: 'muted' | 'strong' }
  | { type: 'list'; items: string[] }
  | { type: 'keyValues'; items: { label: string; value: string }[] }
  | { type: 'table'; table: DocTable }

/** 출력물 한 건(인쇄하면 새 쪽에서 시작하고, 엑셀에서는 시트 하나가 된다) */
export interface DocPage {
  /** 엑셀 시트 이름으로 쓴다 */
  sheetName: string
  title: string
  /** 미확정 출력물이면 표시할 문구. 확정된 결과로 만든 출력물이면 null */
  unconfirmedNote: string | null
  blocks: DocBlock[]
  /** 문서 끝에 붙는 한 줄(출력 일시, 출력자) */
  footer: string | null
}

/** 칸을 화면에 보일 문자열로 바꾼다. 엑셀에서 숫자로 넣지 못하는 경우(값 없음)에도 쓴다. */
export function cellText(cell: DocCell): string {
  if (cell === null) return ''
  if (typeof cell === 'string') return cell
  if (cell.kind === 'score') {
    if (cell.value === null) return cell.fallback ?? '-'
    const text = formatScore(cell.value, cell.decimals)
    return cell.paren ? `(${text})` : text
  }
  if (cell.kind === 'money') return formatMoney(cell.value, cell.fallback ?? '-')
  const text = formatNumber(cell.value, cell.maxDecimals ?? 4, cell.fallback ?? '-')
  return cell.paren && cell.value !== null ? `(${text})` : text
}

/** 열의 정렬. 지정하지 않으면 왼쪽 */
export function columnAlign(column: DocColumn | undefined): DocAlign {
  return column?.align ?? 'left'
}

/**
 * mergeFirstColumn 표에서 첫 열의 병합 범위를 계산한다.
 * 결과의 i번째 값은 i번째 행의 첫 칸이 차지하는 행 수이며, 위 칸에 합쳐진 행은 0이다.
 */
export function firstColumnSpans(table: DocTable): number[] {
  const spans = table.rows.map(() => 1)
  if (!table.mergeFirstColumn) return spans
  let anchor = -1
  table.rows.forEach((row, index) => {
    if (row.cells[0] === null && anchor >= 0 && !row.bold) {
      spans[anchor] += 1
      spans[index] = 0
    } else {
      anchor = row.bold ? -1 : index
    }
  })
  return spans
}
