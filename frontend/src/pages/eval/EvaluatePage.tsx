/**
 * E-04 평가: 업체 선택 막대, 평가부문별 항목 카드, 등급 버튼(또는 점수 입력), 항목 의견, 종합의견.
 * 입력할 때마다 자동으로 저장하고, 아래 고정 막대에 진행 상황과 저장 시각을 보여준다.
 * 다른 위원의 점수, 평균, 순위, 가격은 이 화면에 없다(API가 내려보내지 않는다).
 */
import { useEffect, useMemo, useState } from 'react'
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
  itemScore,
  leavesOf,
  progressState,
  tidy,
  vendorProgressList,
} from '../../features/eval/model'
import type { ItemValue, VendorProgress } from '../../features/eval/model'
import { ProposalButtons } from '../../features/eval/ProposalButtons'
import { useAutoSave } from '../../features/eval/useAutoSave'
import { VendorBar } from '../../features/eval/VendorBar'
import type { Criterion, Id } from '../../domain/types'
import { BottomBar, Button, ButtonLink, Card, Field, Modal, Notice, Textarea, formatNumber, formatTime } from '../../ui'

type Vendor = MyProjectView['vendors'][number]

/** 글자를 치는 동안 저장을 미루는 시간(ms). 입력란을 벗어나면 바로 저장한다. */
const SCORE_DELAY = 600
const TEXT_DELAY = 800

const EMPTY_VALUE: ItemValue = { gradeLevelId: null, score: null, comment: '' }

function initialItems(view: MyProjectView, projectVendorId: Id): Record<Id, ItemValue> {
  const evaluation = view.evaluations.find((row) => row.projectVendorId === projectVendorId)
  const items: Record<Id, ItemValue> = {}
  for (const score of evaluation?.scores ?? []) {
    items[score.criterionId] = { gradeLevelId: score.gradeLevelId, score: score.score, comment: score.comment ?? '' }
  }
  return items
}

function VendorForm({ vendor }: { vendor: Vendor }) {
  const { view, projectId, setView, reload } = useEvalProject()
  const navigate = useNavigate()
  const location = useLocation()
  const projectVendorId = vendor.projectVendorId
  const byGrade = view.project.scoringMethod === 'GRADE'
  const commentRequired = view.project.commentRequired

  const evaluation = view.evaluations.find((row) => row.projectVendorId === projectVendorId)
  const sections = useMemo(() => buildSections(view.criteria), [view.criteria])
  const leaves = useMemo(() => leavesOf(sections), [sections])
  const readOnly = view.project.status !== 'OPEN' || evaluation?.status === 'SUBMITTED'
  const reopened = evaluation?.status === 'REOPENED'

  // 이 업체 화면에 들어올 때 저장된 값으로 시작하고, 그 뒤로는 화면의 값이 기준이다(입력 중에 덮어쓰지 않는다).
  const [items, setItems] = useState<Record<Id, ItemValue>>(() => initialItems(view, projectVendorId))
  const [overall, setOverall] = useState(() => evaluation?.overallComment ?? '')
  const [leaving, setLeaving] = useState(false)
  const [proposalsOpen, setProposalsOpen] = useState(false)

  const autoSave = useAutoSave<MyProjectView>(setView, () => void reload())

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
  const scoreOf = (leaf: Criterion): number | null => itemScore(leaf, items[leaf.id] ?? EMPTY_VALUE, byGrade, view.gradeLevels)
  const filled = leaves.filter((leaf) => scoreOf(leaf) !== null).length
  const sum = tidy(leaves.reduce((total, leaf) => total + (scoreOf(leaf) ?? 0), 0))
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

  function changeItem(leaf: Criterion, next: ItemValue, kind: ItemChangeKind) {
    setItems((prev) => ({ ...prev, [leaf.id]: next }))
    const score = itemScore(leaf, next, byGrade, view.gradeLevels)
    const delay = kind === 'grade' ? 0 : kind === 'score' ? SCORE_DELAY : TEXT_DELAY
    autoSave.schedule(
      `c:${leaf.id}`,
      () =>
        api.saveScore(
          projectId,
          projectVendorId,
          leaf.id,
          // 점수가 비었거나 범위를 벗어났으면 저장된 값을 지운다(화면에 보이는 것과 저장된 것이 달라지지 않게 한다).
          score === null
            ? { gradeLevelId: null, score: null }
            : byGrade
              ? { gradeLevelId: next.gradeLevelId, comment: next.comment }
              : { score: next.score, comment: next.comment },
        ),
      delay,
    )
  }

  function changeOverall(text: string) {
    setOverall(text)
    autoSave.schedule('overall', () => api.saveOverallComment(projectId, projectVendorId, text), TEXT_DELAY)
  }

  /** 남은 저장을 끝내고 다른 화면으로 간다. 저장하지 못하면 이 화면에 남는다. */
  async function go(path: string) {
    if (readOnly) {
      navigate(path)
      return
    }
    setLeaving(true)
    const saved = await autoSave.flush()
    if (!saved) {
      setLeaving(false)
      return
    }
    await reload()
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
  else if (autoSave.status === 'saving') saveText = '저장하는 중입니다…'
  else if (autoSave.status === 'saved') saveText = `${formatTime(autoSave.savedAt)} 자동 저장됨`
  else if (evaluation?.savedAt) saveText = `${formatTime(evaluation.savedAt)} 자동 저장됨`
  else saveText = '입력하면 자동으로 저장됩니다.'

  return (
    <>
      <div className="stack">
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
                byGrade={byGrade}
                gradeLevels={view.gradeLevels}
                value={items[leaf.id] ?? EMPTY_VALUE}
                readOnly={readOnly}
                highlighted={anchor === criterionAnchor(leaf.id)}
                onChange={(value, kind) => changeItem(leaf, value, kind)}
                onBlur={() => void autoSave.flush()}
              />
            ))}
          </Card>
        ))}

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
                onBlur={() => void autoSave.flush()}
                rows={4}
                maxLength={2000}
                disabled={readOnly}
              />
            </Field>
          </div>
        </Card>
      </div>

      <BottomBar
        tone={failed && !readOnly ? 'warning' : 'default'}
        info={
          <div className="eval-bar-info">
            <span className="eval-bar-info__main">
              입력 {filled} / {leaves.length} 항목 · 합계 {formatNumber(sum)} / {formatNumber(view.qualMax)}점
            </span>
            <span className="eval-bar-info__reason">{saveText}</span>
          </div>
        }
      >
        {failed && !readOnly && (
          <Button size="lg" onClick={autoSave.retry}>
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
  // 업체가 바뀌면 입력 상태를 새로 만든다.
  return <VendorForm key={projectVendorId} vendor={vendor} />
}
