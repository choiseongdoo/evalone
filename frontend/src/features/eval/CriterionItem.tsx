/**
 * E-04 평가의 평가항목 한 칸: 항목명, 배점, 착안사항, 등급 버튼 또는 점수 입력란, 받는 점수, 의견.
 * 등급을 고를지 점수를 적을지는 문항의 입력 방식(scoringMethod)을 따른다.
 * 사용 예: <CriterionItem criterion={leaf} gradeLevels={grades} gradeInputMode={mode} value={value} onChange={(next, how) => ...} onBlur={flush} />
 */
import { gradeScoreOf } from '../../domain/scoring'
import type { Criterion, GradeInputMode, GradeLevel } from '../../domain/types'
import { Button, Field, NumberInput, RadioGroup, Textarea, cx, formatNumber } from '../../ui'
import { criterionAnchor, isGradeItem, itemScore, unsettledReason } from './model'
import type { ItemValue } from './model'

/** 무엇을 고쳤는지. 저장을 얼마나 기다렸다 보낼지 정할 때 쓴다. */
export type ItemChangeKind = 'grade' | 'score' | 'comment'

export interface CriterionItemProps {
  criterion: Criterion
  gradeLevels: GradeLevel[]
  /** 등급의 점수를 정하는 방법(배점 대비 비율, 문항마다 정한 점수) */
  gradeInputMode: GradeInputMode
  value: ItemValue
  /** 저장되어 있는 점수. 없으면 null */
  savedScore: number | null
  /** 제출한 평가처럼 고칠 수 없으면 true */
  readOnly: boolean
  /** 확인 화면에서 "입력하러 가기"로 온 항목이면 눈에 띄게 한다 */
  highlighted: boolean
  onChange: (next: ItemValue, kind: ItemChangeKind) => void
  /** 입력란을 벗어날 때(기다리던 저장을 바로 보낸다) */
  onBlur: () => void
  /** 저장하지 않은 점수를 버리고 저장된 점수로 되돌린다 */
  onRestore: () => void
  /** 점수와 의견을 모두 지운다 */
  onClear: () => void
}

export function CriterionItem({
  criterion,
  gradeLevels,
  gradeInputMode,
  value,
  savedScore,
  readOnly,
  highlighted,
  onChange,
  onBlur,
  onRestore,
  onClear,
}: CriterionItemProps) {
  const byGrade = isGradeItem(criterion)
  const max = criterion.maxScore ?? 0
  const score = itemScore(criterion, value, gradeLevels, gradeInputMode)
  const grade = byGrade ? gradeLevels.find((row) => row.id === value.gradeLevelId) : undefined
  const problem = readOnly ? null : unsettledReason(criterion, value)
  let problemText: string | undefined
  if (problem === 'OUT_OF_RANGE') problemText = `0점 이상 ${formatNumber(max)}점 이하로 입력해 주세요. 지금 값은 저장되지 않았습니다.`
  if (problem === 'COMMENT_ONLY') problemText = '점수를 비우면 이 문항의 의견도 지워집니다. 점수를 다시 입력하거나 아래에서 골라 주세요.'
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
            options={gradeLevels.map((row) => {
              const gradeScore = gradeScoreOf(criterion, row, gradeInputMode)
              return {
                value: String(row.id),
                label: row.label,
                description: gradeScore === null ? '점수 미정' : `${formatNumber(gradeScore)}점`,
                disabled: gradeScore === null,
              }
            })}
          />
          <span className={cx('eval-item__result', score === null && 'eval-item__result--empty')} aria-live="polite">
            {grade && score !== null ? `선택: ${grade.label} → ${formatNumber(score)}점` : '아직 고르지 않았습니다.'}
          </span>
        </div>
      ) : (
        <>
          <Field label={`점수 (0점부터 ${formatNumber(max)}점까지)`} error={problemText}>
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
          {problem !== null && (savedScore !== null || problem === 'COMMENT_ONLY') && (
            <div className="row">
              {savedScore !== null && <Button onClick={onRestore}>저장된 점수 {formatNumber(savedScore)}점으로 되돌리기</Button>}
              {problem === 'COMMENT_ONLY' && <Button onClick={onClear}>점수와 의견 모두 지우기</Button>}
            </div>
          )}
        </>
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
