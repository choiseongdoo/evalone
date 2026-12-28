/**
 * E-04 평가의 평가항목 한 칸: 항목명, 배점, 착안사항, 등급 버튼(또는 점수 입력란), 환산 점수, 의견.
 * 사용 예: <CriterionItem criterion={leaf} byGrade gradeLevels={grades} value={value} onChange={(next, how) => ...} onBlur={flush} />
 */
import type { Criterion, GradeLevel } from '../../domain/types'
import { Field, NumberInput, RadioGroup, Textarea, cx, formatNumber } from '../../ui'
import { criterionAnchor, gradeScore, itemScore } from './model'
import type { ItemValue } from './model'

/** 무엇을 고쳤는지. 저장을 얼마나 기다렸다 보낼지 정할 때 쓴다. */
export type ItemChangeKind = 'grade' | 'score' | 'comment'

export interface CriterionItemProps {
  criterion: Criterion
  byGrade: boolean
  gradeLevels: GradeLevel[]
  value: ItemValue
  /** 제출한 평가처럼 고칠 수 없으면 true */
  readOnly: boolean
  /** 확인 화면에서 "입력하러 가기"로 온 항목이면 눈에 띄게 한다 */
  highlighted: boolean
  onChange: (next: ItemValue, kind: ItemChangeKind) => void
  /** 입력란을 벗어날 때(기다리던 저장을 바로 보낸다) */
  onBlur: () => void
}

export function CriterionItem({ criterion, byGrade, gradeLevels, value, readOnly, highlighted, onChange, onBlur }: CriterionItemProps) {
  const max = criterion.maxScore ?? 0
  const score = itemScore(criterion, value, byGrade, gradeLevels)
  const grade = byGrade ? gradeLevels.find((row) => row.id === value.gradeLevelId) : undefined
  const outOfRange = !byGrade && value.score !== null && score === null
  const scoreWord = byGrade ? '등급을 고르면' : '점수를 입력하면'

  return (
    <div id={criterionAnchor(criterion.id)} tabIndex={-1} className={cx('eval-item', highlighted && 'eval-item--focus')}>
      <div className="eval-item__head">
        <h4 className="eval-item__name">{criterion.name}</h4>
        <span className="eval-item__max">배점 {formatNumber(max)}점</span>
      </div>
      {criterion.description !== null && <p className="text-muted">{criterion.description}</p>}

      {byGrade ? (
        <div className="eval-item__input">
          <RadioGroup
            label={`${criterion.name} 등급`}
            labelHidden
            variant="button"
            disabled={readOnly}
            value={value.gradeLevelId === null ? null : String(value.gradeLevelId)}
            onChange={(id) => onChange({ ...value, gradeLevelId: Number(id) }, 'grade')}
            options={gradeLevels.map((row) => ({
              value: String(row.id),
              label: row.label,
              description: `${formatNumber(gradeScore(criterion, row))}점`,
            }))}
          />
          <span className={cx('eval-item__result', score === null && 'eval-item__result--empty')} aria-live="polite">
            {grade && score !== null ? `선택: ${grade.label} → ${formatNumber(score)}점` : '아직 고르지 않았습니다.'}
          </span>
        </div>
      ) : (
        <Field
          label={`점수 (0점부터 ${formatNumber(max)}점까지)`}
          error={outOfRange ? `0점 이상 ${formatNumber(max)}점 이하로 입력해 주세요. 지금 값은 저장되지 않았습니다.` : undefined}
        >
          <NumberInput
            className="eval-item__score"
            value={value.score}
            onChange={(next) => onChange({ ...value, score: next }, 'score')}
            onBlur={onBlur}
            min={0}
            max={max}
            decimals={2}
            suffix="점"
            disabled={readOnly}
          />
        </Field>
      )}

      <Field label="의견(선택)" hint={score === null && !readOnly ? `${scoreWord} 의견을 적을 수 있습니다.` : undefined}>
        <Textarea
          value={value.comment}
          onChange={(text) => onChange({ ...value, comment: text }, 'comment')}
          onBlur={onBlur}
          rows={2}
          maxLength={1000}
          disabled={readOnly || score === null}
        />
      </Field>
    </div>
  )
}
