/**
 * A-04 평가기준 ② 평가등급: 등급과, 등급마다 줄 점수를 정한다.
 * - 배점 대비 비율(%): 등급마다 비율 하나. 예: 수 100, 우 90, 미 80, 양 70, 가 60
 * - 점수로 입력: 문항 × 등급 표에 점수를 직접 적는다. 비율에서 바꾸면 비율로 계산한 값을 미리 채운다.
 * 점수표는 저장된 평가항목 가운데 입력 방식이 "등급 선택"인 문항으로 만든다. 그런 문항이 없으면 구역을 접는다.
 */
import { useState } from 'react'
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { gradeToScore, leafCriteria } from '../../domain/scoring'
import { LABELS } from '../../domain/types'
import type { GradeInputMode } from '../../domain/types'
import { useRunAction, useUnsavedChanges } from '../../hooks'
import { Badge, Button, Card, Field, formatNumber, Notice, NumberInput, RadioGroup, TableScroll, TextInput } from '../../ui'
import {
  exampleGrades,
  gradeTableItems,
  moveItem,
  newKey,
  pruneScoreEdits,
  scoreCellKey,
  scoreCellValue,
  scoreTableDirty,
  toDraftGrades,
  toGradeSettingsInput,
  validateGrades,
  validateScoreTable,
} from './criteriaModel'
import type { DraftGrade, GradeDraft, GradeTableItem, ScoreEdits } from './criteriaModel'
import { DraftConflictNotice } from './DraftConflictNotice'
import { useDraft } from './useDraft'
import './criteria.css'

/** 예시 환산에 쓰는 배점 */
const EXAMPLE_MAX_SCORE = 10

const CARD_TITLE = '② 평가등급'

export interface GradeLevelsCardProps {
  bundle: CriteriaBundle
  locked: boolean
  /** 평가항목 구역에 이 표의 문항이나 배점을 바꾸는 저장하지 않은 변경이 있으면 true */
  itemsUnsaved: boolean
  /** bundle이 이 화면에서 방금 저장한 결과면 true. 다른 관리자의 저장과 구분한다. */
  savedHere: boolean
  /** 저장한 뒤의 평가기준을 넘긴다. */
  onSaved: (bundle: CriteriaBundle) => void
}

interface ScoreState {
  signature: string
  mode: GradeInputMode
  items: GradeTableItem[]
  edits: ScoreEdits
  /** 고치는 동안 다른 관리자가 점수를 저장했으면 true */
  conflict: boolean
}

function toGradeDraft(bundle: CriteriaBundle): GradeDraft {
  return { mode: bundle.project.gradeInputMode, grades: toDraftGrades(bundle.gradeLevels) }
}

/** 점수표가 바탕으로 삼은 저장된 값. 고친 칸은 비어 있다. */
function toScoreState(mode: GradeInputMode, items: GradeTableItem[]): ScoreState {
  return { signature: JSON.stringify([mode, items.map((item) => [item.id, item.saved])]), mode, items, edits: {}, conflict: false }
}

function CellError({ message }: { message: string | undefined }) {
  if (message === undefined) return null
  return (
    <div className="crit-issue crit-issue--error" role="alert">
      {message}
    </div>
  )
}

export function GradeLevelsCard({ bundle, locked, itemsUnsaved, savedHere, onSaved }: GradeLevelsCardProps) {
  const { project } = bundle
  const savedMode = project.gradeInputMode
  const items = gradeTableItems(bundle.criteria)
  const draft = useDraft<GradeDraft>(toGradeDraft(bundle))
  const { mode, grades } = draft.value
  const { run, pending } = useRunAction()

  // 점수표에서 고친 칸. 저장된 점수가 바뀌면 맞춘다(렌더 중 상태 맞춤).
  // 이 화면에서 평가항목을 저장해 바뀐 문항의 칸은 버리고 다른 문항에 적던 점수는 남긴다.
  // 다른 관리자가 저장해 바뀌었으면 적던 점수를 모두 남기고 알린다.
  const saved = toScoreState(savedMode, items)
  const [stored, setScoreState] = useState<ScoreState>(saved)
  let scoreState = stored
  if (scoreState.signature !== saved.signature) {
    const kept = pruneScoreEdits(scoreState.edits, scoreState, saved)
    const editing =
      mode === 'SCORE' && (scoreState.mode !== 'SCORE' || scoreTableDirty(scoreState.items, grades, scoreState.mode, scoreState.edits))
    const keepAll = !savedHere && editing && Object.keys(kept).length < Object.keys(scoreState.edits).length
    scoreState = { ...saved, edits: keepAll ? scoreState.edits : kept, conflict: keepAll || (!savedHere && scoreState.conflict) }
    setScoreState(scoreState)
  }
  const edits = scoreState.edits

  const byScore = mode === 'SCORE'
  const gradeErrors = validateGrades(grades, mode)
  const scoreErrors = byScore ? validateScoreTable(items, grades, savedMode, edits) : new Map<string, string>()
  const valid = gradeErrors.ok && scoreErrors.size === 0
  const dirty = draft.dirty || (byScore && scoreTableDirty(items, grades, savedMode, edits))
  // 배점이 바뀔 문항에 적은 점수는 평가항목을 저장할 때 지워질 수 있으므로, 평가항목부터 저장하게 한다.
  const waitForItems = byScore && itemsUnsaved
  const conflict = draft.conflict || (byScore && dirty && scoreState.conflict)
  // 등급 선택 문항이 없어 구역을 접었으면 보이지 않는 편집값은 묻지 않는다.
  useUnsavedChanges(dirty && !locked && items.length > 0)

  function updateGrade(key: string, change: Partial<DraftGrade>) {
    draft.set((current) => ({
      ...current,
      grades: current.grades.map((grade) => (grade.key === key ? { ...grade, ...change } : grade)),
    }))
  }
  function setGrades(next: (grades: DraftGrade[]) => DraftGrade[]) {
    draft.set((current) => ({ ...current, grades: next(current.grades) }))
  }
  function setEdits(next: (edits: ScoreEdits) => ScoreEdits) {
    setScoreState((current) => ({ ...current, edits: next(current.edits) }))
  }
  function changeMode(next: GradeInputMode) {
    // 비율에서 점수로 바꿀 때마다 지금 비율로 다시 채운다.
    if (next === 'SCORE' && savedMode === 'RATIO') setEdits(() => ({}))
    draft.set((current) => ({ ...current, mode: next }))
  }
  function reset() {
    draft.reset()
    setScoreState((current) => ({ ...current, edits: {}, conflict: false }))
  }

  async function save() {
    if (!valid || waitForItems) return
    const result = await run(() => api.saveGradeLevels(project.id, toGradeSettingsInput(draft.value, items, savedMode, edits)), {
      successMessage: '평가등급을 저장했습니다.',
    })
    if (!result.ok) return
    const next = toGradeDraft(result.data)
    draft.commit(draft.value, next)
    // 보낸 칸은 저장되었으므로 비우고, 저장하는 동안 더 고친 칸만 남긴다.
    setScoreState((current) => ({
      ...toScoreState(next.mode, gradeTableItems(result.data.criteria)),
      edits: Object.fromEntries(Object.entries(current.edits).filter(([key, score]) => !Object.hasOwn(edits, key) || edits[key] !== score)),
    }))
    onSaved(result.data)
  }

  if (items.length === 0) {
    const qualCount = leafCriteria(bundle.criteria).filter((row) => row.evalType === 'QUAL').length
    return (
      <Card title={CARD_TITLE}>
        <p className="text-muted">
          {qualCount === 0
            ? '저장된 정성 문항이 없어 평가등급을 정할 수 없습니다. 위 "평가항목"에서 정성 문항을 넣고 저장하면 이 구역이 열립니다.'
            : `저장된 정성 문항 ${qualCount}개의 입력 방식이 모두 "${LABELS.scoringMethod.DIRECT}"이라 평가등급을 쓰지 않습니다. "${LABELS.scoringMethod.GRADE}" 문항을 두고 평가항목을 저장하면 이 구역이 열립니다.`}
        </p>
      </Card>
    )
  }

  const directNames = leafCriteria(bundle.criteria)
    .filter((row) => row.evalType === 'QUAL' && row.scoringMethod === 'DIRECT')
    .map((row) => row.name)
  const undecided = byScore && savedMode === 'SCORE' ? items.filter((item) => grades.some((grade) => scoreCellValue(item, grade, savedMode, edits) === null)) : []
  const columnCount = byScore ? 3 : 5

  return (
    <Card
      title={CARD_TITLE}
      description={`평가위원이 고르는 등급과, 등급마다 줄 점수를 정합니다. 입력 방식이 "${LABELS.scoringMethod.GRADE}"인 문항 ${items.length}개에 씁니다.`}
      actions={
        locked ? undefined : (
          <>
            {dirty && <Badge tone="warning">저장하지 않은 변경</Badge>}
            <Button onClick={reset} disabled={!dirty || pending}>
              되돌리기
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={pending}
              disabled={!dirty || !valid || waitForItems}
              title={
                !valid
                  ? '오류를 고쳐야 저장할 수 있습니다.'
                  : waitForItems
                    ? '평가항목을 먼저 저장하거나 되돌려야 저장할 수 있습니다.'
                    : undefined
              }
            >
              평가등급 저장
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        {conflict && !locked && <DraftConflictNotice onLoad={reset} />}
        <Field label="등급의 점수를 정하는 방법">
          <RadioGroup<GradeInputMode>
            value={mode}
            onChange={changeMode}
            disabled={locked}
            options={[
              { value: 'RATIO', label: LABELS.gradeInputMode.RATIO, description: '문항의 배점 × 등급의 비율이 점수가 됩니다.' },
              { value: 'SCORE', label: LABELS.gradeInputMode.SCORE, description: '문항마다 등급별 점수를 직접 적습니다.' },
            ]}
          />
        </Field>

        {itemsUnsaved && (
          <Notice tone="warning" title="평가항목에 저장하지 않은 변경이 있습니다">
            평가등급은 저장된 문항과 배점을 기준으로 합니다. 바꾼 문항과 배점은 평가항목을 저장한 뒤에 반영되니,{' '}
            {byScore ? '평가항목을 먼저 저장하고 등급별 점수를 저장하세요.' : '평가항목을 먼저 저장하세요.'}
          </Notice>
        )}
        {savedMode !== mode && !locked && (
          <Notice tone="info">
            {byScore
              ? '아래 점수표는 지금 비율로 계산해 미리 채운 값입니다(소수 둘째 자리 반올림). 필요한 칸을 고친 뒤 저장하세요.'
              : '비율로 바꾸어 저장하면 문항마다 적어 둔 등급별 점수는 지워집니다.'}
          </Notice>
        )}

        <TableScroll label="평가등급">
          <table className="ui-table crit-table">
            <caption>평가등급 (높은 등급부터)</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: '5.5rem' }}>
                  순서
                </th>
                <th scope="col">등급명</th>
                {!byScore && (
                  <>
                    <th scope="col" style={{ width: '10rem' }}>
                      배점 대비 비율
                    </th>
                    <th scope="col">예시 (배점 {EXAMPLE_MAX_SCORE}점 항목)</th>
                  </>
                )}
                <th scope="col" style={{ width: '5rem' }}>
                  <span className="visually-hidden">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {grades.length === 0 && (
                <tr>
                  <td colSpan={columnCount} className="ui-table__empty">
                    평가등급이 없습니다.
                  </td>
                </tr>
              )}
              {grades.map((grade, index) => {
                const errors = gradeErrors.rows.get(grade.key)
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
                          onClick={() => setGrades((current) => moveItem(current, index, -1))}
                        >
                          ▲
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${label} 아래로`}
                          title="아래로"
                          disabled={locked || index === grades.length - 1}
                          onClick={() => setGrades((current) => moveItem(current, index, 1))}
                        >
                          ▼
                        </Button>
                      </span>
                    </td>
                    <td>
                      <TextInput
                        aria-label={`${index + 1}번째 등급명`}
                        value={grade.label}
                        onChange={(value) => updateGrade(grade.key, { label: value })}
                        placeholder="예: 수"
                        maxLength={20}
                        disabled={locked}
                        invalid={errors?.label !== undefined}
                      />
                      <CellError message={errors?.label} />
                    </td>
                    {!byScore && (
                      <>
                        <td>
                          <NumberInput
                            aria-label={`${label} 비율`}
                            value={grade.ratio}
                            onChange={(ratio) => updateGrade(grade.key, { ratio })}
                            min={0}
                            max={100}
                            decimals={2}
                            suffix="%"
                            disabled={locked}
                            invalid={errors?.ratio !== undefined}
                          />
                          <CellError message={errors?.ratio} />
                        </td>
                        <td className="text-muted">
                          {ratioOk && grade.ratio !== null
                            ? `${EXAMPLE_MAX_SCORE}점 × ${formatNumber(grade.ratio, 2)}% = ${formatNumber(gradeToScore(EXAMPLE_MAX_SCORE, grade.ratio), 4)}점`
                            : '-'}
                        </td>
                      </>
                    )}
                    <td>
                      <Button
                        size="sm"
                        aria-label={`${label} 삭제`}
                        disabled={locked}
                        onClick={() => setGrades((current) => current.filter((item) => item.key !== grade.key))}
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
            onClick={() => setGrades((current) => [...current, { key: newKey(), label: '', ratio: null }])}
            disabled={locked}
            title={locked ? '평가가 시작되어 평가등급을 바꿀 수 없습니다.' : undefined}
          >
            + 등급
          </Button>
          {grades.length === 0 && !locked && <Button onClick={() => setGrades(exampleGrades)}>예시 등급 넣기 (수·우·미·양·가)</Button>}
        </div>

        {grades.length < 2 && (
          <Notice tone="warning">등급 선택 문항이 있으면 평가등급이 2개 이상 있어야 평가를 개시할 수 있습니다.</Notice>
        )}

        {byScore && grades.length > 0 && (
          <>
            {undecided.length > 0 && (
              <Notice tone="warning" title="등급별 점수를 정해야 하는 문항이 있습니다">
                {undecided.map((item) => item.name).join(', ')}. 점수를 모두 정해야 평가를 개시할 수 있습니다.
              </Notice>
            )}
            <TableScroll stickyFirstColumn label="문항별 등급 점수">
              <table className="ui-table crit-table crit-table--scores">
                <caption>문항별 등급 점수(단위: 점). 점수는 0점 이상 배점 이하, 소수 둘째 자리까지이고 앞 등급보다 높을 수 없습니다.</caption>
                <thead>
                  <tr>
                    <th scope="col">문항</th>
                    <th scope="col" className="is-right">
                      배점
                    </th>
                    {grades.map((grade, index) => (
                      <th key={grade.key} scope="col" className="crit-score-cell">
                        {grade.label.trim() || `${index + 1}번째`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">
                        {item.groupName !== null && <div className="text-muted text-sm">{item.groupName}</div>}
                        {item.name}
                        {undecided.includes(item) && (
                          <div>
                            <Badge tone="warning">점수 정해야 함</Badge>
                          </div>
                        )}
                      </th>
                      <td className="is-right crit-table__sum">{formatNumber(item.maxScore, 2)}점</td>
                      {grades.map((grade, index) => {
                        const key = scoreCellKey(item.id, grade.key)
                        const error = scoreErrors.get(key)
                        return (
                          <td key={grade.key} className="crit-score-cell">
                            <NumberInput
                              aria-label={`${item.name} ${grade.label.trim() || `${index + 1}번째`} 등급 점수`}
                              value={scoreCellValue(item, grade, savedMode, edits)}
                              onChange={(score) => setEdits((current) => ({ ...current, [key]: score }))}
                              // 셋째 자리를 몰래 자르지 않고 오류로 알려 주려고 더 받는다.
                              decimals={4}
                              disabled={locked}
                              invalid={error !== undefined}
                            />
                            <CellError message={error} />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {directNames.length > 0 && (
              <p className="text-muted">
                {LABELS.scoringMethod.DIRECT} 문항 {directNames.length}개({directNames.join(', ')})는 평가위원이 점수를 적으므로 이 표에
                없습니다.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
