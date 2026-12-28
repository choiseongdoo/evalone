/**
 * A-04 평가기준 ③ 집계 방식: 입력 방식, 최고·최저점 제외, 소수점, 동점 기준, 협상적격 기준.
 * 설정마다 옆에 예시 계산을 보여준다. 규칙은 docs/02-process.md 2.4.
 */
import type { ReactNode } from 'react'
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { gradeToScore, roundScore } from '../../domain/scoring'
import { LABELS } from '../../domain/types'
import type { RoundingMode, ScoringMethod, TieBreakRule, TrimMode } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Badge, Button, Card, Checkbox, Field, formatNumber, formatScore, NumberInput, RadioGroup, Select } from '../../ui'
import { validateSettings } from './criteriaModel'
import type { SettingsDraft } from './criteriaModel'
import type { Draft } from './useDraft'
import './criteria.css'

export interface SettingsCardProps {
  bundle: CriteriaBundle
  draft: Draft<SettingsDraft>
  locked: boolean
}

/** 예시에 쓰는 위원 5명의 정성 합계 */
const SAMPLE_TOTALS = [62, 65.5, 60, 55, 63]
/** 예시에 쓰는 한 항목의 위원별 점수 */
const SAMPLE_ITEM_SCORES = [9, 8, 10, 7, 9]

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** 최고 1개, 최저 1개를 뺀 나머지 */
function trimmed(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.slice(1, sorted.length - 1)
}

function Example({ children }: { children: ReactNode }) {
  return (
    <div className="crit-example">
      <span className="crit-example__title">예시 </span>
      {children}
    </div>
  )
}

export function SettingsCard({ bundle, draft, locked }: SettingsCardProps) {
  const { project, totals } = bundle
  const settings = draft.value
  const { run, pending } = useRunAction()
  const errors = validateSettings(settings)
  const valid = errors.totalScore === undefined && errors.negotiationThresholdRate === undefined

  const set = (change: Partial<SettingsDraft>): void => draft.set((current) => ({ ...current, ...change }))
  const round = (value: number): string =>
    formatScore(roundScore(value, settings.decimalPlaces, settings.roundingMode), settings.decimalPlaces)

  async function save() {
    if (!valid || settings.totalScore === null) return
    await run(() => api.saveSettings(project.id, { ...settings, totalScore: settings.totalScore ?? 0 }), {
      successMessage: '집계 방식을 저장했습니다.',
    })
  }

  const techMax = Math.round((totals.qual + totals.quant) * 100) / 100
  const rate = settings.negotiationThresholdRate
  const sampleList = SAMPLE_TOTALS.map((value) => formatNumber(value, 2)).join(', ')
  const high = Math.max(...SAMPLE_TOTALS)
  const low = Math.min(...SAMPLE_TOTALS)
  const itemList = SAMPLE_ITEM_SCORES.join(', ')
  const sampleRaw = 61.666666

  return (
    <Card
      title="③ 집계 방식"
      description="점수를 어떻게 입력받고 어떻게 집계할지 정합니다. 예시는 지금 고른 설정으로 계산한 것입니다."
      actions={
        locked ? undefined : (
          <>
            {draft.dirty && <Badge tone="warning">저장하지 않은 변경</Badge>}
            <Button onClick={draft.reset} disabled={!draft.dirty || pending}>
              되돌리기
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={pending}
              disabled={!draft.dirty || !valid}
              title={!valid ? '오류를 고쳐야 저장할 수 있습니다.' : undefined}
            >
              집계 방식 저장
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        <div className="crit-setting">
          <Field label="사업 총점" required error={errors.totalScore} hint="평가항목 배점 합계가 이 값과 같아야 평가를 개시할 수 있습니다.">
            <NumberInput
              value={settings.totalScore}
              onChange={(totalScore) => set({ totalScore })}
              decimals={2}
              suffix="점"
              disabled={locked}
            />
          </Field>
          <Example>
            지금 저장된 평가항목의 배점 합계는 {formatNumber(totals.all, 2)}점입니다(정성 {formatNumber(totals.qual, 2)}, 정량{' '}
            {formatNumber(totals.quant, 2)}, 가격 {formatNumber(totals.price, 2)}).
          </Example>
        </div>

        <div className="crit-setting">
          <div className="stack stack--sm">
            <Field label="정성평가 입력 방식">
              <RadioGroup<ScoringMethod>
                value={settings.scoringMethod}
                onChange={(scoringMethod) => set({ scoringMethod })}
                disabled={locked}
                direction="column"
                options={[
                  { value: 'GRADE', label: LABELS.scoringMethod.GRADE, description: '평가위원이 항목마다 등급을 고릅니다.' },
                  { value: 'DIRECT', label: LABELS.scoringMethod.DIRECT, description: '평가위원이 항목마다 점수를 적습니다.' },
                ]}
              />
            </Field>
            <Checkbox
              checked={settings.commentRequired}
              onChange={(commentRequired) => set({ commentRequired })}
              disabled={locked}
              hint="켜면 평가위원이 업체마다 종합의견을 적어야 최종제출할 수 있습니다."
            >
              업체별 종합의견을 반드시 적게 한다
            </Checkbox>
          </div>
          <Example>
            {settings.scoringMethod === 'GRADE'
              ? `배점 10점 항목에서 비율 90%인 등급을 고르면 10 × 90% = ${formatNumber(gradeToScore(10, 90), 4)}점입니다. 등급과 비율은 위 "평가등급"에서 정합니다.`
              : '배점 10점 항목이면 0점 이상 10점 이하의 점수를 직접 적습니다. 평가등급은 쓰지 않습니다.'}
          </Example>
        </div>

        <div className="crit-setting">
          <Field label="최고·최저점 제외">
            <RadioGroup<TrimMode>
              value={settings.trimMode}
              onChange={(trimMode) => set({ trimMode })}
              disabled={locked}
              direction="column"
              options={[
                { value: 'NONE', label: LABELS.trimMode.NONE, description: '위원별 정성 합계를 모두 평균합니다.' },
                {
                  value: 'TOTAL',
                  label: LABELS.trimMode.TOTAL,
                  description: '위원별 정성 합계 중 최고 1명, 최저 1명을 빼고 평균합니다.',
                },
                {
                  value: 'CRITERION',
                  label: LABELS.trimMode.CRITERION,
                  description: '항목마다 최고 1개, 최저 1개 점수를 빼고 평균한 뒤 항목을 더합니다.',
                },
              ]}
            />
          </Field>
          <Example>
            {settings.trimMode === 'NONE' && (
              <>
                위원 5명의 정성 합계가 {sampleList}점이면 5명을 모두 평균해 정성점수는 {round(average(SAMPLE_TOTALS))}점입니다.
              </>
            )}
            {settings.trimMode === 'TOTAL' && (
              <>
                위원 5명의 정성 합계가 {sampleList}점이면 최고 {formatNumber(high, 2)}점과 최저 {formatNumber(low, 2)}점을 빼고
                남은 3명을 평균해 정성점수는 {round(average(trimmed(SAMPLE_TOTALS)))}점입니다(제외하지 않으면{' '}
                {round(average(SAMPLE_TOTALS))}점).
              </>
            )}
            {settings.trimMode === 'CRITERION' && (
              <>
                한 항목의 위원별 점수가 {itemList}점이면 최고 {Math.max(...SAMPLE_ITEM_SCORES)}점과 최저{' '}
                {Math.min(...SAMPLE_ITEM_SCORES)}점을 빼고 평균해 그 항목은{' '}
                {formatNumber(average(trimmed(SAMPLE_ITEM_SCORES)), 4)}…점입니다. 항목별 평균을 모두 더한 뒤에 소수점을 맞춥니다.
              </>
            )}
            {settings.trimMode !== 'NONE' && (
              <div>
                최고점이나 최저점이 여러 명이어도 1명(1개)씩만 뺍니다. 제출한 위원이 3명 미만이면 제외하지 않고 평균하며 집계표에
                표시합니다. 이 방식을 쓰면 평가위원이 3명 이상 배정되어야 개시할 수 있습니다.
              </div>
            )}
          </Example>
        </div>

        <div className="crit-setting">
          <div className="form-grid">
            <Field label="소수점 자릿수">
              <Select
                value={String(settings.decimalPlaces)}
                onChange={(value) => set({ decimalPlaces: Number(value) })}
                disabled={locked}
                options={[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 0 ? '정수(0자리)' : `소수 ${n}자리` }))}
              />
            </Field>
            <Field label="소수점 처리 방식">
              <Select<RoundingMode>
                value={settings.roundingMode}
                onChange={(roundingMode) => set({ roundingMode })}
                disabled={locked}
                options={(['ROUND', 'FLOOR', 'CEIL'] as const).map((mode) => ({ value: mode, label: LABELS.roundingMode[mode] }))}
              />
            </Field>
          </div>
          <Example>
            평균이 61.666666…점이면 {round(sampleRaw)}점이 됩니다. 정성점수와 가격점수를 각각 먼저 이 자릿수로 맞춘 뒤 더해
            종합점수를 내므로, 집계표의 부문 점수를 더하면 종합점수와 정확히 맞습니다. 정량점수는 이 자릿수까지만 입력할 수
            있습니다.
          </Example>
        </div>

        <div className="crit-setting">
          <Field label="동점 기준">
            <RadioGroup<TieBreakRule>
              value={settings.tieBreakRule}
              onChange={(tieBreakRule) => set({ tieBreakRule })}
              disabled={locked}
              direction="column"
              options={[
                { value: 'TECH_SCORE', label: LABELS.tieBreakRule.TECH_SCORE },
                { value: 'NONE', label: LABELS.tieBreakRule.NONE },
              ]}
            />
          </Field>
          <Example>
            {settings.tieBreakRule === 'TECH_SCORE'
              ? '두 업체의 종합점수가 88.50점으로 같고 기술점수가 70.00점과 69.20점이면 70.00점인 업체가 앞섭니다. 기술점수도 같으면 배점이 큰 평가항목의 점수가 높은 업체가 앞서고, 그래도 같으면 같은 순위로 두고 확정할 때 관리자가 사유를 적어 순위를 지정합니다.'
              : '두 업체의 종합점수가 88.50점으로 같으면 같은 순위로 두고, 확정할 때 관리자가 사유를 적어 순위를 지정합니다.'}
          </Example>
        </div>

        <div className="crit-setting">
          <Field
            label="협상적격 기준"
            error={errors.negotiationThresholdRate}
            hint="기술 배점(정성 + 정량) 대비 비율입니다. 비워 두면 모든 업체를 협상적격으로 봅니다."
          >
            <NumberInput
              value={settings.negotiationThresholdRate}
              onChange={(negotiationThresholdRate) => set({ negotiationThresholdRate })}
              min={0}
              max={100}
              decimals={2}
              suffix="%"
              disabled={locked}
            />
          </Field>
          <Example>
            {rate === null
              ? '기준을 비워 두어 모든 업체가 협상적격입니다.'
              : errors.negotiationThresholdRate !== undefined
                ? '기준을 0 이상 100 이하로 입력하면 예시를 보여줍니다.'
                : `지금 저장된 기술 배점은 ${formatNumber(techMax, 2)}점입니다. ${formatNumber(techMax, 2)} × ${formatNumber(rate, 2)}% = ${formatNumber(gradeToScore(techMax, rate), 4)}점 이상인 업체가 협상적격입니다.`}
          </Example>
        </div>
      </div>
    </Card>
  )
}
