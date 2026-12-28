/**
 * A-04 평가기준 ② 평가등급: 등급명과 배점 대비 비율(%). 입력 방식이 "등급 선택"일 때만 보인다.
 * 예: 수 100, 우 90, 미 80, 양 70, 가 60
 */
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { gradeToScore } from '../../domain/scoring'
import { useRunAction } from '../../hooks'
import { Badge, Button, Card, formatNumber, Notice, NumberInput, TableScroll, TextInput } from '../../ui'
import { exampleGrades, moveItem, newKey, toDraftGrades, toGradeInputs, validateGrades } from './criteriaModel'
import type { DraftGrade } from './criteriaModel'
import { useDraft } from './useDraft'
import './criteria.css'

/** 예시 환산에 쓰는 배점 */
const EXAMPLE_MAX_SCORE = 10

export interface GradeLevelsCardProps {
  bundle: CriteriaBundle
  locked: boolean
}

export function GradeLevelsCard({ bundle, locked }: GradeLevelsCardProps) {
  const { project } = bundle
  const draft = useDraft<DraftGrade[]>(toDraftGrades(bundle.gradeLevels))
  const grades = draft.value
  const { run, pending } = useRunAction()
  const validation = validateGrades(grades)

  function update(key: string, change: Partial<DraftGrade>) {
    draft.set((current) => current.map((grade) => (grade.key === key ? { ...grade, ...change } : grade)))
  }

  async function save() {
    if (!validation.ok) return
    await run(() => api.saveGradeLevels(project.id, toGradeInputs(grades)), { successMessage: '평가등급을 저장했습니다.' })
  }

  return (
    <Card
      title="② 평가등급"
      description="평가위원이 고르는 등급과, 등급마다 배점의 몇 %를 줄지 정합니다."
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
              disabled={!draft.dirty || !validation.ok}
              title={!validation.ok ? '오류를 고쳐야 저장할 수 있습니다.' : undefined}
            >
              평가등급 저장
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        <TableScroll label="평가등급">
          <table className="ui-table crit-table">
            <caption>평가등급</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: '5.5rem' }}>
                  순서
                </th>
                <th scope="col">등급명</th>
                <th scope="col" style={{ width: '10rem' }}>
                  배점 대비 비율
                </th>
                <th scope="col">예시 (배점 {EXAMPLE_MAX_SCORE}점 항목)</th>
                <th scope="col" style={{ width: '5rem' }}>
                  <span className="visually-hidden">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {grades.length === 0 && (
                <tr>
                  <td colSpan={5} className="ui-table__empty">
                    평가등급이 없습니다.
                  </td>
                </tr>
              )}
              {grades.map((grade, index) => {
                const errors = validation.rows.get(grade.key)
                const label = grade.label.trim() === '' ? `${index + 1}번째 등급` : `${grade.label.trim()} 등급`
                const ratioOk = grade.ratio !== null && errors?.ratio === undefined
                return (
                  <tr key={grade.key}>
                    <td>
                      <span className="crit-order">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${label} 위로`}
                          title="위로"
                          disabled={locked || index === 0}
                          onClick={() => draft.set((current) => moveItem(current, index, -1))}
                        >
                          ▲
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${label} 아래로`}
                          title="아래로"
                          disabled={locked || index === grades.length - 1}
                          onClick={() => draft.set((current) => moveItem(current, index, 1))}
                        >
                          ▼
                        </Button>
                      </span>
                    </td>
                    <td>
                      <TextInput
                        aria-label={`${index + 1}번째 등급명`}
                        value={grade.label}
                        onChange={(value) => update(grade.key, { label: value })}
                        placeholder="예: 수"
                        maxLength={20}
                        disabled={locked}
                        invalid={errors?.label !== undefined}
                      />
                      {errors?.label !== undefined && (
                        <div className="crit-issue crit-issue--error" role="alert">
                          {errors.label}
                        </div>
                      )}
                    </td>
                    <td>
                      <NumberInput
                        aria-label={`${label} 비율`}
                        value={grade.ratio}
                        onChange={(ratio) => update(grade.key, { ratio })}
                        min={0}
                        max={100}
                        decimals={2}
                        suffix="%"
                        disabled={locked}
                        invalid={errors?.ratio !== undefined}
                      />
                      {errors?.ratio !== undefined && (
                        <div className="crit-issue crit-issue--error" role="alert">
                          {errors.ratio}
                        </div>
                      )}
                    </td>
                    <td className="text-muted">
                      {ratioOk && grade.ratio !== null
                        ? `${EXAMPLE_MAX_SCORE}점 × ${formatNumber(grade.ratio, 2)}% = ${formatNumber(gradeToScore(EXAMPLE_MAX_SCORE, grade.ratio), 4)}점`
                        : '-'}
                    </td>
                    <td>
                      <Button
                        size="sm"
                        aria-label={`${label} 삭제`}
                        disabled={locked}
                        onClick={() => draft.set((current) => current.filter((item) => item.key !== grade.key))}
                      >
                        삭제
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>

        <div className="row">
          <Button
            onClick={() => draft.set((current) => [...current, { key: newKey(), label: '', ratio: null }])}
            disabled={locked}
            title={locked ? '평가가 시작되어 평가등급을 바꿀 수 없습니다.' : undefined}
          >
            + 등급
          </Button>
          {grades.length === 0 && !locked && (
            <Button onClick={() => draft.set(exampleGrades())}>예시 등급 넣기 (수·우·미·양·가)</Button>
          )}
        </div>

        {grades.length < 2 && (
          <Notice tone="warning">등급 선택 방식은 평가등급이 2개 이상 있어야 평가를 개시할 수 있습니다.</Notice>
        )}
      </div>
    </Card>
  )
}
