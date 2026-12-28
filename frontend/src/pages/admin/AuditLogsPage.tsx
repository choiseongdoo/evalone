/** A-17 접속·변경 기록: 기간·사용자·행위로 걸러 조회하고 엑셀로 내려받는다. 기록은 고치거나 지울 수 없다. */
import { useMemo, useState } from 'react'
import { api } from '../../api'
import { useAuth } from '../../app'
import type { AuditAction, AuditLog, Id } from '../../domain/types'
import {
  actorLabel,
  AUDIT_ACTIONS,
  auditActionLabel,
  buildAuditLogPage,
  detailText,
  entityLabel,
  summaryText,
} from '../../features/masters/audit/auditModel'
import { buildXlsxBlob, downloadBlob, safeFileName } from '../../features/masters/reports/excel'
import '../../features/masters/masters.css'
import { useApiQuery } from '../../hooks'
import {
  Button,
  Card,
  Field,
  formatDateTime,
  kstInputToIso,
  Modal,
  Notice,
  PageHeader,
  QueryView,
  Select,
  Table,
  TextInput,
  useToast,
} from '../../ui'
import type { TableColumn } from '../../ui'

const ALL = 'ALL'
/** 한 번에 화면에 그리는 행 수. [더 보기]로 늘린다. */
const PAGE_SIZE = 100

/** 날짜 입력값(한국 시간의 하루)을 조회 범위의 시작·끝 시각으로 바꾼다. */
function dayStartIso(date: string): string | undefined {
  return date === '' ? undefined : (kstInputToIso(`${date}T00:00`) ?? undefined)
}
function dayEndIso(date: string): string | undefined {
  const start = dayStartIso(date)
  if (start === undefined) return undefined
  return new Date(Date.parse(start) + 24 * 60 * 60 * 1000 - 1).toISOString()
}

export default function AuditLogsPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [actorId, setActorId] = useState<string>(ALL)
  const [action, setAction] = useState<AuditAction | typeof ALL>(ALL)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [detail, setDetail] = useState<AuditLog | null>(null)
  const [excelBusy, setExcelBusy] = useState(false)

  const rangeError = fromDate !== '' && toDate !== '' && fromDate > toDate ? '시작일이 종료일보다 늦습니다.' : null

  // 필터 선택지와 사업 이름. 기록 조회와 따로 읽어, 기록을 다시 읽어도 선택지가 흔들리지 않게 한다.
  const lookupQuery = useApiQuery(async () => {
    const [users, projects] = await Promise.all([api.listUsers(), api.listProjects()])
    return { users, projects }
  }, [])

  const logsQuery = useApiQuery(
    () =>
      api.listAuditLogs({
        actorId: actorId === ALL ? undefined : Number(actorId),
        action: action === ALL ? undefined : action,
        from: dayStartIso(fromDate),
        to: dayEndIso(toDate),
      }),
    [actorId, action, fromDate, toDate],
    { enabled: rangeError === null },
  )

  const projectNames = useMemo(
    () => new Map<Id, string>((lookupQuery.data?.projects ?? []).map((row) => [row.project.id, row.project.name])),
    [lookupQuery.data],
  )
  const users = lookupQuery.data?.users ?? []

  function projectLabel(log: AuditLog): string {
    return log.projectId === null ? '-' : (projectNames.get(log.projectId) ?? `사업 #${log.projectId}`)
  }

  function resetFilters() {
    setFromDate('')
    setToDate('')
    setActorId(ALL)
    setAction(ALL)
    setVisibleCount(PAGE_SIZE)
  }

  function filterLines(): string[] {
    const actor = actorId === ALL ? '전체' : (users.find((row) => String(row.id) === actorId)?.name ?? actorId)
    return [
      `기간: ${fromDate === '' ? '처음' : fromDate} ~ ${toDate === '' ? '지금' : toDate}`,
      `사용자: ${actor}`,
      `행위: ${action === ALL ? '전체' : auditActionLabel(action)}`,
    ]
  }

  async function downloadExcel(logs: AuditLog[]) {
    setExcelBusy(true)
    try {
      const at = new Date()
      const page = buildAuditLogPage(logs, { projectNames, filterLines: filterLines(), printedAt: at, printedBy: user?.name ?? null })
      const blob = await buildXlsxBlob([page], user?.name ?? null)
      // 개인정보가 든 기록이므로 누가 내려받았는지 남긴 뒤에 파일을 준다. 기록하지 못하면 내려받지 않는다.
      await api.logAuditExport()
      const stamp = formatDateTime(at).replace(/[-: ]/g, '').slice(0, 12)
      downloadBlob(blob, `${safeFileName(`접속변경기록_${stamp}`)}.xlsx`)
      toast.success(`기록 ${logs.length}건을 엑셀 파일로 내려받았습니다.`)
    } catch (e) {
      console.error(e)
      toast.error('엑셀 파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setExcelBusy(false)
    }
  }

  const columns: TableColumn<AuditLog>[] = [
    { key: 'createdAt', header: '일시', nowrap: true, render: (row) => formatDateTime(row.createdAt) },
    { key: 'actor', header: '사용자', nowrap: true, render: (row) => actorLabel(row) },
    { key: 'action', header: '행위', nowrap: true, render: (row) => auditActionLabel(row.action) },
    {
      key: 'project',
      header: '사업',
      render: (row) => (row.projectId === null ? '-' : <span className="masters-project-name">{projectLabel(row)}</span>),
    },
    { key: 'entity', header: '대상', nowrap: true, render: (row) => entityLabel(row) },
    { key: 'summary', header: '내용', render: (row) => <span className="masters-clip">{summaryText(row) || '-'}</span> },
    {
      key: 'detail',
      header: '상세',
      nowrap: true,
      render: (row) => (
        <Button size="sm" onClick={() => setDetail(row)}>
          상세 보기
        </Button>
      ),
    },
  ]

  return (
    <div className="stack">
      <PageHeader
        title="접속·변경 기록"
        description="로그인, 제안서 열람, 확정, 출력 등의 기록을 조회합니다. 기록은 고치거나 지울 수 없습니다."
      />

      <Card title="조회 조건">
        <div className="stack">
          <div className="masters-filter">
            <Field label="시작일" error={rangeError}>
              <TextInput
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(value) => {
                  setFromDate(value)
                  setVisibleCount(PAGE_SIZE)
                }}
              />
            </Field>
            <Field label="종료일">
              <TextInput
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(value) => {
                  setToDate(value)
                  setVisibleCount(PAGE_SIZE)
                }}
              />
            </Field>
            <Field label="사용자">
              <Select
                value={actorId}
                onChange={(value) => {
                  setActorId(value)
                  setVisibleCount(PAGE_SIZE)
                }}
                options={[
                  { value: ALL, label: '전체' },
                  ...users.map((row) => ({ value: String(row.id), label: `${row.name} (${row.loginId})` })),
                ]}
              />
            </Field>
            <Field label="행위">
              <Select<AuditAction | typeof ALL>
                value={action}
                onChange={(value) => {
                  setAction(value)
                  setVisibleCount(PAGE_SIZE)
                }}
                options={[
                  { value: ALL, label: '전체' },
                  ...AUDIT_ACTIONS.map((key) => ({ value: key, label: auditActionLabel(key) })),
                ]}
              />
            </Field>
          </div>
          <div className="row">
            <Button onClick={resetFilters}>조건 지우기</Button>
            <span className="text-muted text-sm">날짜는 한국 시간 기준이며, 비워 두면 전체 기간을 조회합니다.</span>
          </div>
        </div>
      </Card>

      {rangeError !== null ? (
        <Notice tone="warning">{rangeError} 기간을 다시 골라 주세요.</Notice>
      ) : (
        <QueryView query={logsQuery} loadingLabel="기록을 불러오는 중입니다">
          {(logs) => {
            const visible = logs.slice(0, visibleCount)
            return (
              <Card
                title={`기록 ${logs.length}건`}
                description="최근 기록부터 보여줍니다. 행을 누르면 변경 전·후 값을 볼 수 있습니다."
                actions={
                  <Button
                    disabled={logs.length === 0}
                    title={logs.length === 0 ? '내려받을 기록이 없습니다.' : undefined}
                    loading={excelBusy}
                    onClick={() => void downloadExcel(logs)}
                  >
                    엑셀 내려받기
                  </Button>
                }
              >
                <div className="stack">
                  <Table
                    caption="접속·변경 기록"
                    dense
                    columns={columns}
                    rows={visible}
                    rowKey={(row) => row.id}
                    onRowClick={(row) => setDetail(row)}
                    empty="조건에 맞는 기록이 없습니다."
                  />
                  {logs.length > visible.length && (
                    <div className="row">
                      <Button onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                        더 보기 ({visible.length} / {logs.length}건)
                      </Button>
                      <span className="text-muted text-sm">엑셀에는 조회된 {logs.length}건이 모두 들어갑니다.</span>
                    </div>
                  )}
                </div>
              </Card>
            )
          }}
        </QueryView>
      )}

      <Modal
        open={detail !== null}
        size="lg"
        title={detail ? `기록 상세 · ${auditActionLabel(detail.action)}` : ''}
        onClose={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>닫기</Button>}
      >
        {detail && (
          <div className="stack">
            <Table
              caption="기록 상세"
              dense
              rows={[
                { label: '일시', value: formatDateTime(detail.createdAt) },
                { label: '사용자', value: actorLabel(detail) },
                { label: '행위', value: auditActionLabel(detail.action) },
                { label: '사업', value: projectLabel(detail) },
                { label: '대상', value: entityLabel(detail) },
                { label: '접속 주소(IP)', value: detail.ipAddress ?? '-' },
                { label: '브라우저', value: detail.userAgent ?? '-' },
              ]}
              rowKey={(row) => row.label}
              columns={[
                { key: 'label', header: '항목', nowrap: true, width: 140, render: (row) => row.label },
                { key: 'value', header: '값', render: (row) => row.value },
              ]}
            />
            <div className="stack stack--sm">
              <h3>변경 전</h3>
              <pre className="masters-pre masters-pre--mono masters-pre--scroll" tabIndex={0}>
                {detailText(detail.before, true) || '(없음)'}
              </pre>
            </div>
            <div className="stack stack--sm">
              <h3>변경 후</h3>
              <pre className="masters-pre masters-pre--mono masters-pre--scroll" tabIndex={0}>
                {detailText(detail.after, true) || '(없음)'}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
