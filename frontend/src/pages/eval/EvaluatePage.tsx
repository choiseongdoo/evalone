/**
 * E-04 평가: 업체 선택 막대, 평가부문별 항목 카드, 등급 버튼이나 점수 입력란(문항마다 다르다), 항목 의견, 종합의견.
 * 입력할 때마다 자동으로 저장하고, 아래 고정 막대에 진행 상황과 저장 시각을 보여준다.
 * 다른 위원의 점수, 평균, 순위, 가격은 이 화면에 없다(API가 내려보내지 않는다).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { api } from '../../api'
import type { MyProjectView } from '../../api'
import { paths } from '../../app'
import { CriterionItem } from '../../features/eval/CriterionItem'
import type { ItemChangeKind } from '../../features/eval/CriterionItem'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import {
  OVERALL_ANCHOR,
  buildSections,
  criterionAnchor,
  isBlank,
  isGradeItem,
  itemScore,
  leavesOf,
  progressState,
  unsettledReason,
  vendorProgressList,
  vendorQuant,
} from '../../features/eval/model'
import type { ItemValue, VendorProgress } from '../../features/eval/model'
import { ProposalButtons } from '../../features/eval/ProposalButtons'
import { QuantCriteriaCard } from '../../features/eval/QuantCriteriaCard'
import type { SavePatch } from '../../features/eval/saveLine'
import { useAutoSave } from '../../features/eval/useAutoSave'
import { VendorBar } from '../../features/eval/VendorBar'
import { sumScores } from '../../domain/scoring'
import type { Criterion, Id, Score } from '../../domain/types'
import { useUnsavedChanges } from '../../hooks'
import { BottomBar, Button, ButtonLink, Card, Field, Modal, Notice, Textarea, formatNumber, formatTime } from '../../ui'

type Vendor = MyProjectView['vendors'][number]

type ScorePatch = Parameters<typeof api.saveScore>[3]

/** 글자를 치는 동안 저장을 미루는 시간(ms). 입력란을 벗어나면 바로 저장한다. */
const SCORE_DELAY = 600
const TEXT_DELAY = 800

const EMPTY_VALUE: ItemValue = { gradeLevelId: null, score: null, comment: '' }

const OVERALL_KEY = 'overall'
const itemKey = (criterionId: Id): string => `c:${criterionId}`
/** 의견을 적는 중임을 나타내는 표시. 저장은 점수와 함께 itemKey로 한다. */
const commentKey = (criterionId: Id): string => `c:${criterionId}:comment`

function valueOf(score: Score | undefined): ItemValue {
  return score === undefined ? EMPTY_VALUE : { gradeLevelId: score.gradeLevelId, score: score.score, comment: score.comment ?? '' }
}

function sameValue(a: ItemValue, b: ItemValue): boolean {
  return a.gradeLevelId === b.gradeLevelId && a.score === b.score && a.comment === b.comment
}

const hasScore = (patch: SavePatch | null): boolean => patch !== null && ('score' in patch || 'gradeLevelId' in patch)
const hasComment = (patch: SavePatch | null): boolean => patch !== null && 'comment' in patch

/** 저장된 값에 아직 저장이 끝나지 않은 값을 얹은 것. 점수를 지우면 서버처럼 의견도 지운다. */
function withUnsaved(value: ItemValue, patch: ScorePatch): ItemValue {
  if (patch.score === null) return EMPTY_VALUE
  return {
    gradeLevelId: patch.gradeLevelId === undefined ? value.gradeLevelId : patch.gradeLevelId,
    score: patch.score === undefined ? value.score : patch.score,
    comment: patch.comment === undefined ? value.comment : (patch.comment ?? ''),
  }
}

/** 이 업체의 저장된 값 */
interface Stored {
  items: Record<Id, ItemValue>
  overall: string
}

function storedValues(view: MyProjectView, projectVendorId: Id): Stored {
  const evaluation = view.evaluations.find((row) => row.projectVendorId === projectVendorId)
  return {
    items: Object.fromEntries((evaluation?.scores ?? []).map((score) => [score.criterionId, valueOf(score)])),
    overall: evaluation?.overallComment ?? '',
  }
}

function VendorForm({ vendor }: { vendor: Vendor }) {
  const { view, projectId, reload, saveLine, setLeaveGuard } = useEvalProject()
  const navigate = useNavigate()
  const location = useLocation()
  const projectVendorId = vendor.projectVendorId
  const { gradeInputMode } = view.project
  const commentRequired = view.project.commentRequired

  const evaluation = view.evaluations.find((row) => row.projectVendorId === projectVendorId)
  const sections = useMemo(() => buildSections(view.criteria), [view.criteria])
  const leaves = useMemo(() => leavesOf(sections), [sections])
  const readOnly = view.project.status !== 'OPEN' || evaluation?.status === 'SUBMITTED'
  const reopened = evaluation?.status === 'REOPENED'

  const autoSave = useAutoSave(saveLine, String(projectVendorId), view.resetAt)

  // 화면의 값. 저장된 값(앞서 떠날 때 보낸 저장이 남아 있으면 그 값)으로 시작하고, 고치는 중이 아닌 칸은 새로 읽은 저장값을 따라간다.
  const stored = useMemo(() => storedValues(view, projectVendorId), [view, projectVendorId])
  const [items, setItems] = useState(() => {
    const values = { ...stored.items }
    for (const leaf of leaves) {
      const patch = readOnly ? null : autoSave.unsaved(itemKey(leaf.id))
      if (patch !== null) values[leaf.id] = withUnsaved(values[leaf.id] ?? EMPTY_VALUE, patch)
    }
    return values
  })
  const [overall, setOverall] = useState(() => {
    const patch = readOnly ? null : autoSave.unsaved(OVERALL_KEY)
    return typeof patch?.comment === 'string' ? patch.comment : stored.overall
  })
  const [leaving, setLeaving] = useState(false)
  const [proposalsOpen, setProposalsOpen] = useState(false)

  /** 이대로는 저장할 수 없어 고쳐야 하는 문항인지 */
  const isUnsettled = (leaf: Criterion): boolean => !readOnly && unsettledReason(leaf, items[leaf.id] ?? EMPTY_VALUE) !== null

  /** 고친 뒤 아직 입력란을 벗어나지 않은 칸 */
  const editing = useRef(new Set<string>())
  /** 화면에 마지막으로 반영한 저장값. 여기서 달라진 칸만 맞춘다. */
  const applied = useRef(stored)

  /** 저장된 값이 바뀐 칸을 화면에 반영한다(같은 계정의 다른 탭에서 고친 값 등). 고치는 중이거나 저장이 남은 칸은 두었다가 나중에 맞춘다. */
  function followStored() {
    if (applied.current === stored) return
    const next: Stored = { items: { ...applied.current.items }, overall: applied.current.overall }
    const changed: Record<Id, ItemValue> = {}
    let waiting = false
    for (const leaf of leaves) {
      const before = applied.current.items[leaf.id] ?? EMPTY_VALUE
      const now = stored.items[leaf.id] ?? EMPTY_VALUE
      if (sameValue(before, now)) continue
      const unsaved = readOnly ? null : autoSave.unsaved(itemKey(leaf.id))
      if ((!readOnly && editing.current.has(itemKey(leaf.id))) || hasScore(unsaved) || isUnsettled(leaf)) {
        waiting = true
        continue
      }
      // 의견을 적는 중이거나 의견의 저장이 남았으면 점수만 맞추고, 의견은 그 뒤에 맞춘다.
      if (!readOnly && (editing.current.has(commentKey(leaf.id)) || hasComment(unsaved))) {
        if (before.comment !== now.comment) waiting = true
        const scoreOnly = { ...now, comment: before.comment }
        if (sameValue(before, scoreOnly)) continue
        next.items[leaf.id] = scoreOnly
        changed[leaf.id] = { ...now, comment: (items[leaf.id] ?? EMPTY_VALUE).comment }
        continue
      }
      next.items[leaf.id] = now
      changed[leaf.id] = now
    }
    if (applied.current.overall !== stored.overall) {
      if (!readOnly && (editing.current.has(OVERALL_KEY) || autoSave.unsaved(OVERALL_KEY) !== null)) waiting = true
      else {
        next.overall = stored.overall
        setOverall(stored.overall)
      }
    }
    applied.current = waiting ? next : stored
    if (Object.keys(changed).length > 0) setItems((prev) => ({ ...prev, ...changed }))
  }
  // 새로 읽었을 때와 저장이 끝났을 때 맞춘다. 맞출 것이 없으면 아무 일도 하지 않는다.
  useEffect(followStored)

  /**
   * Tab으로 옮긴 입력란이 아래 고정 막대에 걸치면 마저 끌어 올린다. 브라우저는 여러 줄 입력란을 글자가 있는 곳까지만 올린다.
   * 마우스로 누를 때 화면이 움직이면 엉뚱한 곳이 눌리므로 키보드로 옮길 때만 한다.
   */
  function showFocused(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Tab' && event.target instanceof HTMLElement) event.target.scrollIntoView?.({ block: 'nearest' })
  }

  /** 입력란을 벗어나면 기다리던 저장을 바로 보낸다. */
  function finishEditing(...keys: string[]) {
    keys.forEach((key) => editing.current.delete(key))
    autoSave.sendWaiting()
    followStored()
  }

  // 확인 화면에서 "입력하러 가기"로 왔으면 그 항목으로 간다. 아니면 맨 위에서 시작한다.
  const anchor = location.hash.startsWith('#') ? location.hash.slice(1) : ''
  useEffect(() => {
    if (anchor === '') {
      window.scrollTo(0, 0)
      return
    }
    const element = document.getElementById(anchor)
    if (!element) return
    element.scrollIntoView?.({ block: 'center' })
    const focusTarget = anchor === OVERALL_ANCHOR ? element.querySelector<HTMLElement>('textarea:not(:disabled)') : element
    focusTarget?.focus({ preventScroll: true })
  }, [anchor])

  // 화면에 입력된 값 기준의 진행 상황
  const scoreOf = (leaf: Criterion): number | null => itemScore(leaf, items[leaf.id] ?? EMPTY_VALUE, view.gradeLevels, gradeInputMode)
  const unsettled = leaves.filter(isUnsettled)
  const filled = leaves.filter((leaf) => scoreOf(leaf) !== null).length
  const sum = sumScores(leaves.map((leaf) => scoreOf(leaf) ?? 0))
  const quant = vendorQuant(view, projectVendorId)
  const hasOverall = !isBlank(overall)

  const progressList: VendorProgress[] = vendorProgressList(view).map((row) =>
    row.projectVendorId === projectVendorId && !readOnly
      ? {
          ...row,
          filled,
          sum,
          hasOverallComment: hasOverall,
          commentMissing: commentRequired && !hasOverall,
          state: progressState(filled, leaves.length, hasOverall, commentRequired),
        }
      : row,
  )

  function saveItem(leaf: Criterion, patch: ScorePatch, delay: number) {
    autoSave.schedule(itemKey(leaf.id), patch, (merged) => api.saveScore(projectId, projectVendorId, leaf.id, merged, view.resetAt), delay)
  }

  /** 보내지 않은 점수를 버린다. 저장된 점수가 없으면 의견만 따로 저장할 수 없으므로 의견도 화면에만 둔다. */
  function holdScore(leaf: Criterion) {
    autoSave.cancel(itemKey(leaf.id), stored.items[leaf.id] === undefined ? undefined : ['gradeLevelId', 'score'])
  }

  // 다른 탭에서 점수를 비워 의견만 남은 문항은 보내도 거절된다. 점수를 다시 넣을 때 함께 저장한다.
  useLayoutEffect(() => {
    for (const leaf of leaves) if (stored.items[leaf.id] === undefined && isUnsettled(leaf)) holdScore(leaf)
  })

  function changeItem(leaf: Criterion, next: ItemValue, kind: ItemChangeKind) {
    setItems((prev) => ({ ...prev, [leaf.id]: next }))
    // 등급 버튼은 누르는 것으로 끝나므로 고치는 중으로 두지 않는다.
    if (kind === 'score') editing.current.add(itemKey(leaf.id))
    if (kind === 'comment') editing.current.add(commentKey(leaf.id))
    if (kind === 'comment') {
      // 점수를 함께 보내면 다른 탭에서 고친 점수를 화면에 남은 예전 점수로 되돌리게 된다.
      saveItem(leaf, { comment: next.comment }, TEXT_DELAY)
      return
    }
    if (unsettledReason(leaf, next) !== null) {
      // 저장된 점수와 의견은 그대로 두고, 고칠 때까지 이 화면에 머물게 한다.
      holdScore(leaf)
      return
    }
    if (!isGradeItem(leaf) && next.score === null) {
      saveItem(leaf, { gradeLevelId: null, score: null }, SCORE_DELAY)
      return
    }
    const saved = stored.items[leaf.id]
    saveItem(
      leaf,
      {
        ...(isGradeItem(leaf) ? { gradeLevelId: next.gradeLevelId } : { score: next.score }),
        // 저장된 것과 다른 의견이 화면에 있으면 함께 저장한다.
        ...(saved === undefined || saved.comment.trim() !== next.comment.trim() ? { comment: next.comment } : {}),
      },
      kind === 'grade' ? 0 : SCORE_DELAY,
    )
  }

  function focusScore(leaf: Criterion) {
    document.getElementById(criterionAnchor(leaf.id))?.querySelector('input')?.focus()
  }

  function restoreScore(leaf: Criterion) {
    const saved = stored.items[leaf.id]
    if (saved === undefined) return
    holdScore(leaf)
    setItems((prev) => ({ ...prev, [leaf.id]: { ...(prev[leaf.id] ?? saved), score: saved.score } }))
    focusScore(leaf)
  }

  function clearItem(leaf: Criterion) {
    setItems((prev) => ({ ...prev, [leaf.id]: EMPTY_VALUE }))
    autoSave.cancel(itemKey(leaf.id))
    saveItem(leaf, { gradeLevelId: null, score: null }, 0)
    focusScore(leaf)
  }

  function changeOverall(text: string) {
    setOverall(text)
    editing.current.add(OVERALL_KEY)
    autoSave.schedule(
      OVERALL_KEY,
      { comment: text },
      (patch) => api.saveOverallComment(projectId, projectVendorId, patch.comment, view.resetAt),
      TEXT_DELAY,
    )
  }

  /** 저장할 수 없는 문항이 있으면 그 문항으로 데려가고 true를 돌려준다. */
  function stopAtUnsettled(): boolean {
    if (unsettled.length === 0) return false
    focusScore(unsettled[0])
    return true
  }
  // 단계 표시줄과 목록 링크로 떠날 때도 그 문항으로 데려간다.
  useEffect(() => {
    setLeaveGuard(stopAtUnsettled)
    return () => setLeaveGuard(null)
  })

  // 그 밖의 길(뒤로가기, 위쪽 막대, 새로고침)로 떠날 때는 확인받는다. 기다리는 저장은 떠나도 보내므로 묻지 않지만,
  // 한 번 실패한 저장은 다시 보내는 중이어도 성공할 때까지 묻는다.
  const unsaved = useUnsavedChanges(!readOnly && (autoSave.hasFailed || unsettled.length > 0))

  /** 남은 저장을 끝내고 다른 화면으로 간다. 고칠 문항이 있거나 저장하지 못하면 이 화면에 남는다. */
  async function go(path: string) {
    if (readOnly) {
      navigate(path)
      return
    }
    if (stopAtUnsettled()) return
    setLeaving(true)
    const saved = await autoSave.flush()
    if (!saved) {
      setLeaving(false)
      return
    }
    await reload()
    // 기다리는 사이에 다른 화면으로 떠났으면 끌고 오지 않는다.
    if (unsaved.release()) return
    navigate(path)
  }

  // 다음에 갈 곳: 고칠 수 있는 다음 업체, 없으면 확인·제출
  const editable = progressList.filter((row) => row.editable)
  const index = editable.findIndex((row) => row.projectVendorId === projectVendorId)
  const nextVendor = index >= 0 ? editable[index + 1] : editable[0]
  const next =
    nextVendor !== undefined
      ? { label: index >= 0 ? '다음 업체' : '다시 평가할 업체로 가기', path: paths.eval.vendor(projectId, nextVendor.projectVendorId) }
      : { label: '확인하러 가기', path: paths.eval.project(projectId, 'review') }

  const failed = autoSave.status === 'failed'
  let saveText: string
  if (readOnly) saveText = '제출한 평가입니다. 고칠 수 없습니다.'
  else if (failed) saveText = `저장하지 못했습니다. ${autoSave.errorMessage ?? '잠시 후 [다시 저장]을 눌러 주세요.'}`
  else if (unsettled.length > 0) saveText = `저장하지 않은 문항이 ${unsettled.length}개 있습니다. 점수를 고쳐 주세요.`
  else if (autoSave.status === 'saving') saveText = '저장하는 중입니다…'
  else if (autoSave.status === 'saved') saveText = `${formatTime(autoSave.savedAt)} 자동 저장됨`
  else if (evaluation?.savedAt) saveText = `${formatTime(evaluation.savedAt)} 자동 저장됨`
  else saveText = '입력하면 자동으로 저장됩니다.'

  return (
    <>
      {/* 다음 화면이 그려지기 전까지 이 업체의 입력란이 남아 있다. 그 사이의 입력이 앞 업체의 점수를 바꾸지 않게 막는다. */}
      <div className="stack" inert={leaving} onKeyUp={showFocused}>
        <VendorBar
          items={progressList}
          currentId={projectVendorId}
          busy={leaving}
          onSelect={(id) => void go(paths.eval.vendor(projectId, id))}
        />

        <div className="eval-vendor-title">
          <h2>{vendor.vendorName} 평가</h2>
          <Button onClick={() => setProposalsOpen(true)}>제안서 보기</Button>
        </div>

        {reopened && (
          <Notice tone="warning" title="변경 요청이 승인되어 이 업체를 다시 평가할 수 있습니다.">
            점수와 의견을 고친 뒤 아래의 버튼으로 확인 화면에 가서 다시 제출해 주세요. 다시 제출하면 또 고칠 수 없습니다.
          </Notice>
        )}
        {readOnly && view.project.status === 'OPEN' && (
          <Notice
            tone="info"
            title="이 업체의 평가는 제출을 마쳐 고칠 수 없습니다."
            actions={<ButtonLink to={paths.eval.project(projectId, 'change-request')}>점수를 고쳐야 합니다(변경 요청)</ButtonLink>}
          >
            아래는 제출한 내용입니다.
          </Notice>
        )}
        {view.project.status !== 'OPEN' && (
          <Notice tone="info" title="평가가 끝나 더 이상 입력할 수 없습니다.">
            궁금한 점은 구매 담당자에게 문의해 주세요.
          </Notice>
        )}

        {sections.map((section) => (
          <Card
            key={section.key}
            title={section.title ?? undefined}
            description={section.title !== null ? `배점 ${formatNumber(section.maxScore)}점` : undefined}
            headingLevel={3}
          >
            {section.leaves.map((leaf) => (
              <CriterionItem
                key={leaf.id}
                criterion={leaf}
                gradeLevels={view.gradeLevels}
                gradeInputMode={gradeInputMode}
                value={items[leaf.id] ?? EMPTY_VALUE}
                savedScore={stored.items[leaf.id]?.score ?? null}
                readOnly={readOnly}
                highlighted={anchor === criterionAnchor(leaf.id)}
                onChange={(value, kind) => changeItem(leaf, value, kind)}
                onBlur={() => finishEditing(itemKey(leaf.id), commentKey(leaf.id))}
                onRestore={() => restoreScore(leaf)}
                onClear={() => clearItem(leaf)}
              />
            ))}
          </Card>
        ))}

        <QuantCriteriaCard criteria={view.quantCriteria} quant={quant} />

        <Card title={commentRequired ? '종합의견(필수)' : '종합의견(선택)'} headingLevel={3}>
          <div id={OVERALL_ANCHOR} className="eval-overall">
            <Field
              label={`${vendor.vendorName}에 대한 종합의견`}
              required={commentRequired}
              hint={commentRequired ? '이 업체 제안서 전체에 대한 의견입니다. 최종제출 전에 꼭 적어야 합니다.' : '이 업체 제안서 전체에 대한 의견입니다.'}
            >
              <Textarea
                value={overall}
                onChange={changeOverall}
                onBlur={() => finishEditing(OVERALL_KEY)}
                rows={4}
                maxLength={2000}
                disabled={readOnly}
              />
            </Field>
          </div>
        </Card>
      </div>

      <BottomBar
        tone={!readOnly && (failed || unsettled.length > 0) ? 'warning' : 'default'}
        info={
          <div className="eval-bar-info">
            <span className="eval-bar-info__main">
              입력 {filled} / {leaves.length} 항목 · 합계 {formatNumber(sumScores([sum, quant.sum]))} /{' '}
              {formatNumber(sumScores([view.qualMax, view.quantMax]))}점
              {view.quantCriteria.length > 0 && ` (정성 ${formatNumber(sum)} + 정량 ${formatNumber(quant.sum)})`}
            </span>
            <span className="eval-bar-info__reason">{saveText}</span>
          </div>
        }
      >
        {failed && !readOnly && (
          <Button size="lg" onClick={() => void autoSave.flush()}>
            다시 저장
          </Button>
        )}
        <Button variant="primary" size="lg" loading={leaving} onClick={() => void go(next.path)}>
          {next.label}
        </Button>
      </BottomBar>

      <Modal
        open={proposalsOpen}
        title={`${vendor.vendorName} 제안서`}
        onClose={() => setProposalsOpen(false)}
        footer={<Button onClick={() => setProposalsOpen(false)}>닫기</Button>}
      >
        <ProposalButtons vendorName={vendor.vendorName} proposals={vendor.proposals} />
      </Modal>
    </>
  )
}

export default function EvaluatePage() {
  const { view } = useEvalProject()
  const params = useParams()
  const projectVendorId = Number(params.pvId)
  const vendor = view.vendors.find((row) => row.projectVendorId === projectVendorId)
  // 없는 업체 주소는 사업 틀이 알맞은 화면으로 보낸다.
  if (vendor === undefined) return null
  // 업체가 바뀌거나 담당자가 평가를 초기화하면 입력 상태를 새로 만든다.
  return <VendorForm key={`${projectVendorId}:${view.resetAt}`} vendor={vendor} />
}
