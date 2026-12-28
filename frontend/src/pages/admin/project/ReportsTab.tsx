/**
 * A-11 출력: 평가표, 평가집계표, 결과보고서를 미리 보고 PDF(브라우저 인쇄)와 엑셀로 내려받는다.
 * - 확정 전 출력물에는 "미확정" 표시가 들어간다. 확정 후에는 저장된 결과 버전으로 만든다(API가 그렇게 준다).
 * - 내려받기 직전에 api.logExport로 출력 사실을 기록한다.
 */
import { useMemo, useState } from 'react'
import { api } from '../../../api'
import type { EvaluationSheet, ReportData, ReportFormat, ReportKind } from '../../../api'
import { useAuth, useProjectContext } from '../../../app'
import { buildEvaluationSheetPages, buildResultReportPage, buildTallyPage, REPORT_TITLES } from '../../../features/masters/reports/builders'
import type { PrintStamp } from '../../../features/masters/reports/builders'
import type { DocPage } from '../../../features/masters/reports/docModel'
import { buildXlsxBlob, downloadBlob, safeFileName } from '../../../features/masters/reports/excel'
import { PrintOverlay } from '../../../features/masters/reports/PrintOverlay'
import { ReportDocument } from '../../../features/masters/reports/ReportDocument'
import { useApiQuery, useRunAction } from '../../../hooks'
import { Button, Card, EmptyState, Field, formatDateTime, Notice, QueryView, Select, Tabs, useToast } from '../../../ui'

const KIND_LABELS: Record<ReportKind, string> = {
  EVALUATION_SHEET: '평가표',
  TALLY: '평가집계표',
  RESULT_REPORT: '결과보고서',
}

const KIND_DESCRIPTIONS: Record<ReportKind, string> = {
  EVALUATION_SHEET: '위원 1명이 업체 1곳에 준 항목별 점수, 의견, 제출 시각입니다. 최종제출된 평가표만 나옵니다.',
  TALLY: '업체 × 위원 점수와 제외 표시, 정성·정량·가격·종합점수와 순위입니다.',
  RESULT_REPORT:
    '사업 개요, 평가위원 명단, 평가기준 요약, 집계 결과, 순위, 협상적격과 협상순위, 가격 산식과 업체별 계산 과정, 가격 산식 변경 기록, 확정 정보입니다.',
}

const ALL = 'ALL'

function buildPages(
  kind: ReportKind,
  data: ReportData | undefined,
  sheets: EvaluationSheet[] | undefined,
  stamp: PrintStamp,
): DocPage[] | null {
  if (kind === 'EVALUATION_SHEET') return sheets ? buildEvaluationSheetPages(sheets, stamp) : null
  if (!data) return null
  return [kind === 'TALLY' ? buildTallyPage(data, stamp) : buildResultReportPage(data, stamp)]
}

export default function ReportsTab() {
  const { summary } = useProjectContext()
  const { user } = useAuth()
  const toast = useToast()
  const { run, pending } = useRunAction()
  const project = summary.project
  const confirmed = project.status === 'CONFIRMED'

  const [kind, setKind] = useState<ReportKind>('EVALUATION_SHEET')
  const [evaluatorId, setEvaluatorId] = useState<string>(ALL)
  const [vendorId, setVendorId] = useState<string>(ALL)
  const [printedAt, setPrintedAt] = useState(() => new Date())
  const [printOpen, setPrintOpen] = useState(false)
  const [excelBusy, setExcelBusy] = useState(false)

  const reportQuery = useApiQuery(() => api.getReportData(project.id), [project.id])
  const sheetsQuery = useApiQuery(
    () =>
      api.getEvaluationSheets(project.id, {
        projectEvaluatorId: evaluatorId === ALL ? undefined : Number(evaluatorId),
        projectVendorId: vendorId === ALL ? undefined : Number(vendorId),
      }),
    [project.id, evaluatorId, vendorId],
    { enabled: kind === 'EVALUATION_SHEET' },
  )

  const printedBy = user?.name ?? null
  const pages = useMemo(
    () => buildPages(kind, reportQuery.data, sheetsQuery.data, { printedAt, printedBy }),
    [kind, reportQuery.data, sheetsQuery.data, printedAt, printedBy],
  )

  const data = reportQuery.data
  const hasExcluded =
    data !== undefined &&
    (data.evaluators.some((row) => row.status === 'EXCLUDED') || data.vendors.some((row) => row.status === 'EXCLUDED'))

  // 내려받을 수 없는 이유. 버튼은 숨기지 않고 비활성으로 두고 이유를 옆에 적는다.
  let blockedReason: string | null = null
  if (pages === null) blockedReason = '자료를 불러오는 중입니다.'
  else if (kind === 'EVALUATION_SHEET' && pages.length === 0) blockedReason = '고른 대상에 제출된 평가표가 없습니다.'
  else if (kind === 'RESULT_REPORT' && !confirmed) {
    blockedReason = '결과보고서는 결과를 확정한 뒤에 내려받을 수 있습니다. 확정 전에는 아래 미리보기만 볼 수 있습니다.'
  }
  const blocked = blockedReason !== null

  function fileName(extension: string, at: Date): string {
    const stampText = formatDateTime(at).replace(/[-: ]/g, '').slice(0, 12)
    const parts = [project.code, KIND_LABELS[kind], confirmed ? null : '미확정', stampText].filter((part) => part !== null)
    return `${safeFileName(parts.join('_'))}.${extension}`
  }

  async function logExport(format: ReportFormat): Promise<boolean> {
    // 기록만 남기는 호출이므로 열려 있는 조회를 다시 부르지 않는다(인쇄 직전에 문서가 다시 그려지지 않게).
    const result = await run(() => api.logExport(project.id, kind, format), { notify: false })
    return result.ok
  }

  function openPrintView() {
    setPrintedAt(new Date())
    setPrintOpen(true)
  }

  async function printNow() {
    if (!(await logExport('PDF'))) return
    window.print()
  }

  async function downloadExcel() {
    setExcelBusy(true)
    try {
      const at = new Date()
      const excelPages = buildPages(kind, reportQuery.data, sheetsQuery.data, { printedAt: at, printedBy })
      if (!excelPages || excelPages.length === 0) return
      let blob: Blob
      try {
        blob = await buildXlsxBlob(excelPages, printedBy)
      } catch (e) {
        console.error(e)
        toast.error('엑셀 파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
        return
      }
      if (!(await logExport('XLSX'))) return
      downloadBlob(blob, fileName('xlsx', at))
      toast.success('엑셀 파일을 내려받았습니다.')
    } finally {
      setExcelBusy(false)
    }
  }

  return (
    <div className="stack">
      {!confirmed && (
        <Notice tone="warning" title="결과 확정 전입니다">
          지금 만드는 출력물에는 "미확정" 표시가 들어갑니다. 평가표와 평가집계표는 내려받을 수 있고, 결과보고서는 결과를 확정한
          뒤에 내려받을 수 있습니다.
        </Notice>
      )}

      <Card title="출력할 문서" description="문서 종류와 대상을 고르면 아래에 미리보기가 나옵니다.">
        <div className="stack">
          <Tabs
            label="문서 종류"
            value={kind}
            onChange={setKind}
            items={(Object.keys(KIND_LABELS) as ReportKind[]).map((key) => ({ key, label: KIND_LABELS[key] }))}
          />
          <p className="text-muted">{KIND_DESCRIPTIONS[kind]}</p>

          {kind === 'EVALUATION_SHEET' && (
            <div className="form-grid">
              <Field label="평가위원">
                <Select
                  value={evaluatorId}
                  onChange={setEvaluatorId}
                  options={[
                    { value: ALL, label: '전체 위원' },
                    ...(data?.evaluators ?? []).map((row) => ({
                      value: String(row.projectEvaluatorId),
                      label: `${row.name}${row.status === 'EXCLUDED' ? ' (제외)' : ''}`,
                    })),
                  ]}
                />
              </Field>
              <Field label="업체">
                <Select
                  value={vendorId}
                  onChange={setVendorId}
                  options={[
                    { value: ALL, label: '전체 업체' },
                    ...(data?.vendors ?? []).map((row) => ({
                      value: String(row.projectVendorId),
                      label: `${row.vendorName}${row.status === 'EXCLUDED' ? ' (제외)' : ''}`,
                    })),
                  ]}
                />
              </Field>
              {hasExcluded && (
                <p className="masters-reason form-grid__full">
                  제외된 위원이나 업체의 평가표는 "전체"에 들어가지 않습니다. 필요하면 그 위원이나 업체를 직접 고르세요.
                </p>
              )}
            </div>
          )}

          <div className="row">
            <Button variant="primary" disabled={blocked} onClick={openPrintView}>
              PDF로 저장(인쇄용 화면)
            </Button>
            <Button disabled={blocked} loading={excelBusy} onClick={() => void downloadExcel()}>
              엑셀 내려받기
            </Button>
            {kind === 'EVALUATION_SHEET' && pages !== null && pages.length > 0 && (
              <span className="text-muted">평가표 {pages.length}장</span>
            )}
          </div>
          {blockedReason !== null && pages !== null && <p className="masters-reason">{blockedReason}</p>}
        </div>
      </Card>

      <Card title={`미리보기 · ${REPORT_TITLES[kind]}`}>
        {kind === 'EVALUATION_SHEET' ? (
          <QueryView query={sheetsQuery} loadingLabel="평가표를 불러오는 중입니다">
            {(sheets) =>
              sheets.length === 0 || pages === null ? (
                <EmptyState
                  title="제출된 평가표가 없습니다."
                  description="평가위원이 최종제출한 평가표만 출력할 수 있습니다. 작성 중이거나 재평가 중인 평가표는 나오지 않습니다."
                />
              ) : (
                <ReportDocument pages={pages} />
              )
            }
          </QueryView>
        ) : (
          <QueryView query={reportQuery} loadingLabel="집계 자료를 불러오는 중입니다">
            {() => (pages === null ? null : <ReportDocument pages={pages} />)}
          </QueryView>
        )}
      </Card>

      {printOpen && pages !== null && pages.length > 0 && (
        <PrintOverlay
          title={`${KIND_LABELS[kind]}${confirmed ? '' : ' (미확정)'}`}
          documentTitle={fileName('pdf', printedAt).replace(/\.pdf$/, '')}
          printing={pending}
          onClose={() => setPrintOpen(false)}
          onPrint={() => void printNow()}
        >
          <ReportDocument pages={pages} />
        </PrintOverlay>
      )}
    </div>
  )
}
