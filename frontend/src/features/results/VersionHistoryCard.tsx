/**
 * A-09의 확정 이력: 전체 확정 버전(취소된 것 포함)과, 고른 버전의 결과 보기.
 * 사용 예: <VersionHistoryCard versions={view.versions} userName={(id) => names.get(id)} />
 */
import { useState } from 'react'
import { api } from '../../api'
import { criteriaTotals } from '../../domain/scoring'
import type { Id, ResultItem, ResultVersion } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Button, Card, formatDateTime, Modal, Notice, QueryView, StatusBadge, Table } from '../../ui'
import { RankingTable } from './RankingTable'
import { sumClean } from './resultHelpers'
import { TallyTable } from './TallyTable'
import './results.css'

export interface VersionHistoryCardProps {
  /** 전체 버전, 최신부터 */
  versions: ResultVersion[]
  /** 사용자 번호 → 이름. 모르면 undefined */
  userName: (userId: Id | null) => string | undefined
}

function nameOrId(userName: VersionHistoryCardProps['userName'], userId: Id | null): string {
  if (userId === null) return '-'
  return userName(userId) ?? `사용자 #${userId}`
}

export function VersionHistoryCard({ versions, userName }: VersionHistoryCardProps) {
  const [openId, setOpenId] = useState<Id | null>(null)

  return (
    <Card
      title="확정 이력"
      description="확정할 때마다 그 시점의 결과가 버전으로 저장됩니다. 취소한 버전도 지워지지 않고 남습니다."
      flush
    >
      <Table
        caption="확정 이력"
        rows={versions}
        rowKey={(version) => version.id}
        empty="아직 확정한 적이 없습니다."
        columns={[
          { key: 'no', header: '버전', align: 'center', nowrap: true, render: (version) => `버전 ${version.versionNo}` },
          {
            key: 'status',
            header: '상태',
            align: 'center',
            render: (version) => <StatusBadge kind="resultVersionStatus" value={version.status} />,
          },
          { key: 'count', header: '집계 위원', align: 'right', render: (version) => `${version.evaluatorCount}명` },
          { key: 'by', header: '확정자', nowrap: true, render: (version) => nameOrId(userName, version.confirmedBy) },
          { key: 'at', header: '확정 시각', nowrap: true, render: (version) => formatDateTime(version.confirmedAt) },
          {
            key: 'cancel',
            header: '취소',
            render: (version) =>
              version.status === 'CANCELLED' ? (
                <>
                  <span className="nowrap">
                    {nameOrId(userName, version.cancelledBy)} · {formatDateTime(version.cancelledAt)}
                  </span>
                  <span className="results-cell-sub">사유: {version.cancelReason ?? '-'}</span>
                </>
              ) : (
                <span className="text-muted">-</span>
              ),
          },
          {
            key: 'open',
            header: <span className="visually-hidden">결과 보기</span>,
            nowrap: true,
            render: (version) => (
              <Button size="sm" onClick={() => setOpenId(version.id)}>
                결과 보기
              </Button>
            ),
          },
        ]}
      />
      {openId !== null && <VersionModal resultVersionId={openId} userName={userName} onClose={() => setOpenId(null)} />}
    </Card>
  )
}

function VersionModal({
  resultVersionId,
  userName,
  onClose,
}: {
  resultVersionId: Id
  userName: VersionHistoryCardProps['userName']
  onClose: () => void
}) {
  const query = useApiQuery(() => api.getResultVersion(resultVersionId), [resultVersionId])
  const versionNo = query.data?.version.versionNo
  return (
    <Modal
      open
      size="xl"
      title={versionNo !== undefined ? `확정 버전 ${versionNo}의 결과` : '확정 버전의 결과'}
      onClose={onClose}
      footer={
        <Button onClick={onClose} data-autofocus="">
          닫기
        </Button>
      }
    >
      <QueryView query={query}>
        {(data) => <VersionBody version={data.version} items={data.items} userName={userName} />}
      </QueryView>
    </Modal>
  )
}

function VersionBody({
  version,
  items,
  userName,
}: {
  version: ResultVersion
  items: ResultItem[]
  userName: VersionHistoryCardProps['userName']
}) {
  const { settings, criteria } = version.settingsSnapshot
  const totals = criteriaTotals(criteria)
  const techMax = sumClean([totals.qual, totals.quant])
  const vendors = items.map((item) => item.detail)

  return (
    <div className="stack">
      {version.status === 'CANCELLED' && (
        <Notice tone="warning" title="취소된 버전입니다.">
          {nameOrId(userName, version.cancelledBy)} · {formatDateTime(version.cancelledAt)} · 사유:{' '}
          {version.cancelReason ?? '-'}
        </Notice>
      )}
      <dl className="results-meta">
        <div>
          <dt>확정자</dt>
          <dd>{nameOrId(userName, version.confirmedBy)}</dd>
        </div>
        <div>
          <dt>확정 시각</dt>
          <dd>{formatDateTime(version.confirmedAt)}</dd>
        </div>
        <div>
          <dt>집계 위원</dt>
          <dd>{version.evaluatorCount}명</dd>
        </div>
      </dl>
      <div className="stack stack--sm">
        <h3 className="text-bold">종합점수와 순위</h3>
        <RankingTable
          vendors={vendors}
          items={items}
          decimalPlaces={settings.decimalPlaces}
          techMax={techMax}
          priceMax={totals.price}
        />
      </div>
      <div className="stack stack--sm">
        <h3 className="text-bold">평가집계표</h3>
        <TallyTable
          vendors={vendors}
          qualMax={totals.qual}
          quantMax={totals.quant}
          techMax={techMax}
          decimalPlaces={settings.decimalPlaces}
          trimMode={settings.trimMode}
        />
      </div>
    </div>
  )
}
