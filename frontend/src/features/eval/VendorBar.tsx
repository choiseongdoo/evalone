/**
 * E-04 평가의 업체 선택 막대. 업체마다 입력 진행 상태를 보여준다.
 * 사용 예: <VendorBar items={progressList} currentId={pvId} onSelect={(id) => go(id)} busy={leaving} />
 */
import type { Id } from '../../domain/types'
import { cx } from '../../ui'
import { progressLabel } from './model'
import type { VendorProgress } from './model'

export interface VendorBarProps {
  items: VendorProgress[]
  currentId: Id
  onSelect: (projectVendorId: Id) => void
  /** 저장을 마무리하고 옮겨 가는 중이면 true */
  busy?: boolean
}

const SYMBOL = { NOT_STARTED: '○', IN_PROGRESS: '◐', COMPLETE: '●' } as const

function stateOf(item: VendorProgress): { text: string; symbol: string; modifier: string } {
  if (item.evaluationStatus === 'SUBMITTED') return { text: '제출함', symbol: '✓', modifier: 'locked' }
  const label = progressLabel(item)
  if (item.evaluationStatus === 'REOPENED') return { text: `다시 평가 · ${label}`, symbol: SYMBOL[item.state], modifier: 'reopened' }
  const modifier = item.state === 'COMPLETE' ? 'complete' : item.state === 'IN_PROGRESS' ? 'progress' : 'none'
  return { text: label, symbol: SYMBOL[item.state], modifier }
}

export function VendorBar({ items, currentId, onSelect, busy = false }: VendorBarProps) {
  return (
    <nav aria-label="업체 선택">
      <ul className="eval-vendor-bar">
        {items.map((item) => {
          const current = item.projectVendorId === currentId
          const state = stateOf(item)
          return (
            <li key={item.projectVendorId} className="eval-vendor-bar__item">
              <button
                type="button"
                className={cx('eval-vendor-tab', current && 'eval-vendor-tab--current')}
                aria-current={current ? 'page' : undefined}
                disabled={busy && !current}
                onClick={() => {
                  if (!current) onSelect(item.projectVendorId)
                }}
              >
                <span className="eval-vendor-tab__name">{item.vendorName}</span>
                <span className={cx('eval-vendor-tab__state', `eval-vendor-tab__state--${state.modifier}`)}>
                  <span aria-hidden="true">{state.symbol}</span>
                  {state.text}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
