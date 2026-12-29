/**
 * 접속·변경 기록(A-17)의 표시명과 화면·엑셀이 함께 쓰는 행 변환.
 * 행위 표시명은 대시보드(src/features/results/auditLabels.ts)와 같은 말을 쓴다.
 */
import type { AuditAction, AuditLog, Id } from '../../../domain/types'
import { formatDateTime } from '../../../ui/format'
import type { DocPage } from '../reports/docModel'

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN: '로그인',
  LOGIN_FAIL: '로그인 실패',
  LOGOUT: '로그아웃',
  PASSWORD_CHANGE: '비밀번호 변경',
  PASSWORD_RESET: '비밀번호 초기화',
  DEPARTMENT_CREATE: '부서 등록',
  DEPARTMENT_UPDATE: '부서 수정',
  USER_CREATE: '사용자 등록',
  USER_UPDATE: '사용자 수정',
  VENDOR_CREATE: '업체 등록',
  VENDOR_UPDATE: '업체 수정',
  PLEDGE_TEMPLATE_CREATE: '서약서 양식 등록',
  PRICE_FORMULA_TEMPLATE_SAVE: '가격 산식 보관함 저장',
  PRICE_FORMULA_TEMPLATE_DELETE: '가격 산식 보관함 삭제',
  PROJECT_CREATE: '사업 등록',
  PROJECT_UPDATE: '사업 기본정보 수정',
  CRITERIA_UPDATE: '평가기준 변경',
  PRICE_FORMULA_UPDATE: '가격 산식 변경',
  PROJECT_OPEN: '평가 개시',
  PROJECT_OPEN_CANCEL: '평가 개시 취소',
  PROJECT_PUBLISH_STOP: '게시 중지',
  PROJECT_PUBLISH_START: '게시 시작',
  PROJECT_VENDOR_ADD: '참가업체 추가',
  PROJECT_VENDOR_REMOVE: '참가업체 삭제',
  PROJECT_VENDOR_EXCLUDE: '참가업체 제외',
  PROJECT_VENDOR_RESTORE: '참가업체 제외 취소',
  PROPOSAL_UPLOAD: '제안서 올리기',
  PROPOSAL_DELETE: '제안서 삭제',
  PROPOSAL_DOWNLOAD: '제안서 열람',
  EVALUATOR_ASSIGN: '평가위원 배정',
  EVALUATOR_UNASSIGN: '평가위원 배정 취소',
  EVALUATOR_EXCLUDE: '평가위원 제외',
  EVALUATOR_RESTORE: '평가위원 제외 취소',
  EVALUATOR_MAIL_SEND: '평가위원 안내 메일',
  PLEDGE_SIGN: '서약서 제출',
  PLEDGE_RESET: '서약 초기화',
  QUANT_SCORE_SAVE: '정량점수 입력',
  BID_PRICE_SAVE: '입찰가격 입력',
  MANUAL_PRICE_SAVE: '가격점수 직접 입력',
  EVALUATION_SUBMIT: '최종제출',
  EVALUATION_RESUBMIT: '재평가 제출',
  EVALUATION_RESET: '평가 초기화',
  CHANGE_REQUEST_CREATE: '변경 요청',
  CHANGE_REQUEST_APPROVE: '변경 요청 승인',
  CHANGE_REQUEST_REJECT: '변경 요청 반려',
  RESULT_CONFIRM: '결과 확정',
  RESULT_CANCEL: '확정 취소',
  NEGOTIATION_UPDATE: '협상 진행 기록',
  EXPORT: '출력',
}

/** 행위 필터의 선택지 순서(유형 선언 순서와 같다) */
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]

export function auditActionLabel(action: AuditAction): string {
  return AUDIT_ACTION_LABELS[action] ?? action
}

const ENTITY_LABELS: Record<string, string> = {
  departments: '부서',
  users: '사용자 계정',
  vendors: '업체',
  projects: '사업',
  criteria: '평가항목',
  grade_levels: '평가등급',
  pledge_templates: '서약서 양식',
  pledges: '서약',
  price_formula_templates: '가격 산식 보관함',
  project_vendors: '참가업체',
  project_evaluators: '평가위원 배정',
  evaluator_mails: '안내 메일',
  proposals: '제안서',
  quant_scores: '정량점수',
  evaluations: '평가표',
  evaluation_resets: '평가 초기화 기록',
  change_requests: '변경 요청',
  result_versions: '확정 결과',
  result_items: '확정 결과(업체)',
  audit_logs: '접속·변경 기록',
}

export function entityLabel(log: Pick<AuditLog, 'entityType' | 'entityId'>): string {
  if (log.entityType === null) return '-'
  const name = ENTITY_LABELS[log.entityType] ?? log.entityType
  return log.entityId === null ? name : `${name} #${log.entityId}`
}

/** 행위자 이름. 로그인 실패는 로그인한 사람이 없으므로 입력한 아이디를 보여준다. */
export function actorLabel(log: Pick<AuditLog, 'action' | 'actorId' | 'actorName'>): string {
  if (log.actorId === null) {
    if (log.action === 'LOGIN_FAIL' && log.actorName) return `(입력한 아이디: ${log.actorName})`
    return log.actorName ?? '-'
  }
  return log.actorName ?? `사용자 #${log.actorId}`
}

/** 변경 전·후 값을 사람이 읽을 수 있는 글로 바꾼다. 값이 없으면 빈 문자열 */
export function detailText(value: unknown, pretty = false): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, pretty ? 2 : undefined) ?? ''
  } catch {
    return String(value)
  }
}

const EXPORT_KIND_LABELS: Record<string, string> = {
  EVALUATION_SHEET: '평가표',
  TALLY: '평가집계표',
  RESULT_REPORT: '결과보고서',
  AUDIT_LOG: '접속·변경 기록',
}
const EXPORT_FORMAT_LABELS: Record<string, string> = { PDF: 'PDF', XLSX: '엑셀' }

/** 표의 "내용" 칸에 넣는 한 줄 요약. 길면 자른다. */
export function summaryText(log: AuditLog, maxLength = 80): string {
  if (log.action === 'EXPORT' && typeof log.after === 'object' && log.after !== null) {
    const after = log.after as { kind?: unknown; format?: unknown }
    const kind = EXPORT_KIND_LABELS[String(after.kind)] ?? String(after.kind ?? '')
    const format = EXPORT_FORMAT_LABELS[String(after.format)] ?? String(after.format ?? '')
    return `${kind} ${format}`.trim()
  }
  const before = detailText(log.before)
  const after = detailText(log.after)
  let text = ''
  if (before !== '' && after !== '') text = `${before} → ${after}`
  else if (after !== '') text = after
  else if (before !== '') text = `(변경 전) ${before}`
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

export interface AuditExportContext {
  projectNames: Map<Id, string>
  /** 조회 조건을 풀어 쓴 문장들 */
  filterLines: string[]
  printedAt: Date
  printedBy: string | null
}

/** 엑셀 한 칸에 넣을 수 있는 글자 수(32,767자)를 넘지 않게 자른다. */
function clip(text: string): string {
  return text.length > 30000 ? `${text.slice(0, 30000)}… (이하 생략)` : text
}

/** 조회한 기록을 엑셀용 출력물 모형으로 만든다. */
export function buildAuditLogPage(logs: AuditLog[], context: AuditExportContext): DocPage {
  return {
    sheetName: '접속·변경 기록',
    title: '접속·변경 기록',
    unconfirmedNote: null,
    blocks: [
      { type: 'keyValues', items: [{ label: '조회 조건', value: context.filterLines.join(' / ') }, { label: '건수', value: `${logs.length}건` }] },
      {
        type: 'table',
        table: {
          columns: [
            { header: '일시' },
            { header: '사용자' },
            { header: '행위' },
            { header: '사업' },
            { header: '대상' },
            { header: '변경 전', wide: true },
            { header: '변경 후', wide: true },
            { header: '접속 주소(IP)' },
            { header: '브라우저', wide: true },
          ],
          rows: logs.map((log) => ({
            cells: [
              formatDateTime(log.createdAt),
              actorLabel(log),
              auditActionLabel(log.action),
              log.projectId === null ? '-' : (context.projectNames.get(log.projectId) ?? `사업 #${log.projectId}`),
              entityLabel(log),
              clip(detailText(log.before)),
              clip(detailText(log.after)),
              log.ipAddress ?? '-',
              log.userAgent ?? '-',
            ],
          })),
          emptyText: '조건에 맞는 기록이 없습니다.',
        },
      },
    ],
    footer: `출력 일시 ${formatDateTime(context.printedAt)}${context.printedBy ? ` · 출력자 ${context.printedBy}` : ''}`,
  }
}
