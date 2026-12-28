/**
 * 가격점수 한 건의 계산 과정: 변수 값, 보조 값, 적용 구간, 자릿수 처리 전·후 값, 범위 제한.
 * 보고서를 받은 사람이 계산기로 검산할 수 있는 만큼을 보여준다(docs/05-price-formula.md 5.6).
 */
import type { PriceCalcTrace, PriceFormula } from '../../domain/types'
import { formatNumber, formatScore } from '../../ui'
import { groupDigits } from './formulaEditorModel'
import './criteria.css'

export interface PriceTraceDetailProps {
  trace: PriceCalcTrace
  formula: PriceFormula
  /** 최종 가격점수. 범위 밖이라 계산 불가가 된 경우 null */
  score: number | null
  maxScore: number
  decimalPlaces: number
  roundingLabel: string
}

export function PriceTraceDetail({ trace, formula, score, maxScore, decimalPlaces, roundingLabel }: PriceTraceDetailProps) {
  const branch = formula.branches[trace.branchIndex]
  const isElse = branch === undefined || branch.condition === null || branch.condition.trim() === ''
  return (
    <div className="crit-trace">
      <div>
        <h4>변수 값</h4>
        {trace.variables.length === 0 ? (
          <span className="text-muted">쓰인 변수가 없습니다.</span>
        ) : (
          <dl className="crit-kv">
            {trace.variables.map((item) => (
              <div key={item.name} className="crit-kv__pair">
                <dt>{item.name}</dt>
                <dd className="crit-mono">{groupDigits(item.value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div>
        <h4>보조 값</h4>
        {trace.definitions.length === 0 ? (
          <span className="text-muted">보조 값이 없습니다.</span>
        ) : (
          <dl className="crit-kv">
            {trace.definitions.map((item) => (
              <div key={item.name} className="crit-kv__pair">
                <dt>{item.name}</dt>
                <dd className="crit-mono">{groupDigits(item.value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div>
        <h4>계산</h4>
        <dl className="crit-kv">
          <dt>적용 구간</dt>
          <dd>
            {trace.branchIndex + 1}구간 {isElse ? '(그 밖의 경우)' : <span className="crit-mono">({branch.condition})</span>}
          </dd>
          <dt>수식</dt>
          <dd className="crit-mono">{branch?.expression ?? '-'}</dd>
          <dt>자릿수 처리 전</dt>
          <dd className="crit-mono">{trace.rawValue}</dd>
          <dt>
            자릿수 처리 후
            <div className="text-sm">
              (소수 {decimalPlaces}자리 {roundingLabel})
            </div>
          </dt>
          <dd className="crit-mono">{formatScore(trace.roundedValue, decimalPlaces)}</dd>
          <dt>범위 제한</dt>
          <dd>
            {trace.clamped === 'MAX' && `배점 ${formatNumber(maxScore, 2)}점을 넘어 배점으로 맞춤`}
            {trace.clamped === 'MIN' && '0점보다 작아 0점으로 맞춤'}
            {trace.clamped === 'NONE' && (score === null ? '범위 밖(범위 제한 꺼짐) — 계산 불가' : '적용 안 함')}
          </dd>
          <dt>가격점수</dt>
          <dd>
            <strong>{score === null ? '계산 불가' : `${formatScore(score, decimalPlaces)}점`}</strong>
          </dd>
        </dl>
      </div>
    </div>
  )
}
