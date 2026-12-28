/** A-14 서약서 양식: 종류별(보안서약서, 이해충돌 확인서) 현재 문안과 이전 버전을 보고, 새 버전을 등록한다. */
import { useMemo, useState } from 'react'
import { api } from '../../api'
import { LABELS } from '../../domain/types'
import type { PledgeTemplate, PledgeType } from '../../domain/types'
import { PledgeVersionModal } from '../../features/masters/pledges/PledgeVersionModal'
import '../../features/masters/masters.css'
import { useApiQuery } from '../../hooks'
import { Badge, Button, Card, EmptyState, formatDateTime, Modal, PageHeader, QueryView, Table } from '../../ui'

const PLEDGE_TYPES: PledgeType[] = ['SECURITY', 'CONFLICT']

const TYPE_DESCRIPTIONS: Record<PledgeType, string> = {
  SECURITY: '평가위원이 평가를 시작하기 전에 읽고 동의하는 보안서약서입니다.',
  CONFLICT: '평가위원이 참가업체와의 이해관계를 "해당 없음 / 해당 있음"으로 확인하는 문서입니다.',
}

export default function PledgeTemplatesPage() {
  const query = useApiQuery(
    async () => {
      const [templates, admins] = await Promise.all([api.listPledgeTemplates(), api.listUsers({ role: 'ADMIN' })])
      return { templates, admins }
    },
    [],
  )
  const [creating, setCreating] = useState<PledgeType | null>(null)
  const [viewing, setViewing] = useState<PledgeTemplate | null>(null)

  const adminName = useMemo(
    () => new Map((query.data?.admins ?? []).map((user) => [user.id, user.name])),
    [query.data],
  )

  /** 종류별로 현재 문안과 이전 버전(최신부터)을 나눈다. */
  function split(templates: PledgeTemplate[], pledgeType: PledgeType) {
    const versions = templates.filter((row) => row.pledgeType === pledgeType).sort((a, b) => b.version - a.version)
    const current = versions.find((row) => row.isActive) ?? null
    return { current, previous: versions.filter((row) => row !== current) }
  }

  const creatingCurrent = creating !== null && query.data ? split(query.data.templates, creating).current : null

  return (
    <div className="stack">
      <PageHeader
        title="서약서 양식"
        description="보안서약서와 이해충돌 확인서의 문안을 관리합니다. 문안은 고치지 않고 새 버전으로 등록하며, 이전 버전은 그대로 남습니다."
      />

      <QueryView query={query} loadingLabel="서약서 양식을 불러오는 중입니다">
        {({ templates }) => (
          <>
            {PLEDGE_TYPES.map((pledgeType) => {
              const { current, previous } = split(templates, pledgeType)
              return (
                <Card
                  key={pledgeType}
                  title={
                    <span className="row">
                      {LABELS.pledgeType[pledgeType]}
                      {current && <Badge tone="success">현재 버전 {current.version}</Badge>}
                    </span>
                  }
                  description={TYPE_DESCRIPTIONS[pledgeType]}
                  actions={
                    <Button variant="primary" onClick={() => setCreating(pledgeType)}>
                      새 버전 등록
                    </Button>
                  }
                >
                  <div className="stack">
                    {current === null ? (
                      <EmptyState
                        title="등록된 문안이 없습니다."
                        description="현재 문안이 없으면 평가를 개시할 수 없습니다. [새 버전 등록]으로 문안을 등록해 주세요."
                      />
                    ) : (
                      <div className="stack stack--sm">
                        <h3>{current.title}</h3>
                        <p className="text-muted text-sm">
                          등록 {formatDateTime(current.createdAt)} · 등록자 {adminName.get(current.createdBy) ?? '-'}
                        </p>
                        <pre className="masters-pre masters-pre--scroll" tabIndex={0} aria-label={`${current.title} 현재 문안`}>
                          {current.body}
                        </pre>
                      </div>
                    )}

                    <div className="stack stack--sm">
                      <h3>이전 버전 ({previous.length}건)</h3>
                      <Table
                        caption={`${LABELS.pledgeType[pledgeType]} 이전 버전`}
                        dense
                        rows={previous}
                        rowKey={(row) => row.id}
                        empty="이전 버전이 없습니다."
                        columns={[
                          { key: 'version', header: '버전', align: 'center', nowrap: true, width: 80, render: (row) => row.version },
                          { key: 'title', header: '제목', render: (row) => row.title },
                          { key: 'createdAt', header: '등록 일시', nowrap: true, render: (row) => formatDateTime(row.createdAt) },
                          { key: 'createdBy', header: '등록자', nowrap: true, render: (row) => adminName.get(row.createdBy) ?? '-' },
                          {
                            key: 'actions',
                            header: '문안',
                            nowrap: true,
                            render: (row) => (
                              <Button size="sm" onClick={() => setViewing(row)}>
                                문안 보기
                              </Button>
                            ),
                          },
                        ]}
                      />
                    </div>
                  </div>
                </Card>
              )
            })}
          </>
        )}
      </QueryView>

      {creating !== null && (
        <PledgeVersionModal open pledgeType={creating} current={creatingCurrent} onClose={() => setCreating(null)} />
      )}

      <Modal
        open={viewing !== null}
        size="lg"
        title={viewing ? `${LABELS.pledgeType[viewing.pledgeType]} 버전 ${viewing.version} (이전 버전)` : ''}
        onClose={() => setViewing(null)}
        footer={<Button onClick={() => setViewing(null)}>닫기</Button>}
      >
        {viewing && (
          <div className="stack stack--sm">
            <h3>{viewing.title}</h3>
            <p className="text-muted text-sm">
              등록 {formatDateTime(viewing.createdAt)} · 등록자 {adminName.get(viewing.createdBy) ?? '-'}
            </p>
            <pre className="masters-pre">{viewing.body}</pre>
          </div>
        )}
      </Modal>
    </div>
  )
}
