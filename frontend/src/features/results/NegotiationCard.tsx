/**
 * A-09의 협상 진행 기록. 결과 확정 후 협상적격 업체마다 진행 상태(대기, 협상중, 타결, 결렬)와 비고를 적는다.
 * 사용 예: <NegotiationCard items={view.confirmed?.items ?? null} decimalPlaces={project.decimalPlaces} />
 */
import { useState } from 'react'
import { api } from '../../api'
import { LABELS } from '../../domain/types'
import type { NegotiationStatus, ResultItem } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Button, Card, Notice, Select, TableScroll, TextInput } from '../../ui'
import { scoreText } from './resultHelpers'
import './results.css'

const STATUS_OPTIONS = (Object.keys(LABELS.negotiationStatus) as NegotiationStatus[]).map((value) => ({
  value,
  label: LABELS.negotiationStatus[value],
}))

export interface NegotiationCardProps {
  /** 유효한 확정 버전의 업체별 결과. 확정 전이면 null */
  items: ResultItem[] | null
  decimalPlaces: number
}

export function NegotiationCard({ items, decimalPlaces }: NegotiationCardProps) {
  if (items === null) {
    return (
      <Card title="협상 진행 기록">
        <Notice tone="neutral">결과를 확정한 뒤에 협상순위에 따라 협상 진행 상태를 기록할 수 있습니다.</Notice>
      </Card>
    )
  }
  const eligible = items
    .filter((item) => item.isNegotiationEligible)
    .sort((a, b) => (a.negotiationRank ?? 0) - (b.negotiationRank ?? 0) || a.rank - b.rank)
  const ineligible = items.filter((item) => !item.isNegotiationEligible)

  return (
    <Card
      title="협상 진행 기록"
      description="협상순위에 따라 진행 상태와 비고를 기록합니다. 점수와 순위는 바뀌지 않습니다."
    >
      <div className="stack stack--sm">
        {eligible.length === 0 ? (
          <Notice tone="warning">협상적격 업체가 없습니다.</Notice>
        ) : (
          <TableScroll label="협상 진행 기록">
            <table className="ui-table">
              <caption className="visually-hidden">협상 진행 기록</caption>
              <thead>
                <tr>
                  <th scope="col" className="is-center">
                    협상순위
                  </th>
                  <th scope="col">업체</th>
                  <th scope="col" className="is-right">
                    종합점수
                  </th>
                  <th scope="col">진행 상태</th>
                  <th scope="col">비고</th>
                  <th scope="col">
                    <span className="visually-hidden">저장</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {eligible.map((item) => (
                  // 저장된 값이 바뀌면(다른 탭에서 저장 등) 입력란을 그 값으로 다시 맞춘다.
                  <NegotiationRow
                    key={`${item.id}:${item.negotiationStatus ?? ''}:${item.negotiationNote ?? ''}`}
                    item={item}
                    decimalPlaces={decimalPlaces}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
        {ineligible.length > 0 && (
          <p className="text-muted text-sm">
            협상 부적격 업체({ineligible.map((item) => item.detail.vendorName).join(', ')})에는 협상 진행을 기록하지 않습니다.
          </p>
        )}
      </div>
    </Card>
  )
}

function NegotiationRow({ item, decimalPlaces }: { item: ResultItem; decimalPlaces: number }) {
  const { run, pending } = useRunAction()
  const savedStatus: NegotiationStatus = item.negotiationStatus ?? 'WAITING'
  const savedNote = item.negotiationNote ?? ''
  const [status, setStatus] = useState<NegotiationStatus>(savedStatus)
  const [note, setNote] = useState(savedNote)
  const dirty = status !== savedStatus || note.trim() !== savedNote
  const vendorName = item.detail.vendorName

  async function save() {
    await run(() => api.updateNegotiation(item.id, { status, note: note.trim() === '' ? null : note.trim() }), {
      successMessage: `${vendorName}의 협상 진행 상태를 기록했습니다.`,
    })
  }

  return (
    <tr>
      <td className="is-center">{item.negotiationRank ?? '-'}</td>
      <th scope="row" className="is-nowrap">
        {vendorName}
      </th>
      <td className="is-right">{scoreText(item.totalScore, decimalPlaces)}</td>
      <td>
        <Select<NegotiationStatus>
          aria-label={`${vendorName}의 협상 진행 상태`}
          value={status}
          onChange={setStatus}
          options={STATUS_OPTIONS}
        />
      </td>
      <td>
        <TextInput
          className="results-negotiation-note"
          aria-label={`${vendorName}의 협상 비고`}
          value={note}
          onChange={setNote}
          maxLength={500}
          placeholder="비고(선택)"
        />
      </td>
      <td className="is-nowrap">
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} loading={pending} onClick={() => void save()}>
          저장
        </Button>
      </td>
    </tr>
  )
}
