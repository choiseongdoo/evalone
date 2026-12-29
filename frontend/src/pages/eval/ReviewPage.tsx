/**
 * E-05 확인·제출: 업체별 내 점수 비교표, 빠진 곳 안내와 이동, 확인 체크, 최종제출.
 * 최종제출은 되돌릴 수 없으므로 확인 창에서 한 번 더 묻는다.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../api'
import { paths } from '../../app'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import { MissingList } from '../../features/eval/MissingList'
import {
  OVERALL_ANCHOR,
  QUANT_MISSING_NOTE,
  buildSections,
  criterionAnchor,
  gradeLabelOf,
  groupMissing,
  isBlank,
  leavesOf,
  vendorProgressList,
  vendorQuant,
} from '../../features/eval/model'
import type { VendorProgress } from '../../features/eval/model'
import { sumScores } from '../../domain/scoring'
import type { Criterion } from '../../domain/types'
import { useApiQuery, useRunAction } from '../../hooks'
import { Badge, BottomBar, Button, Card, Checkbox, Notice, TableScroll, cx, formatNumber, useConfirm } from '../../ui'

export default function ReviewPage() {
  const { view, projectId, setView } = useEvalProject()
  const { run, pending } = useRunAction()
  const confirm = useConfirm()
  const [agreed, setAgreed] = useState(false)

  const sections = useMemo(() => buildSections(view.criteria), [view.criteria])
  const leaves = useMemo(() => leavesOf(sections), [sections])
  const quantSections = useMemo(() => buildSections(view.quantCriteria), [view.quantCriteria])
  const vendors = vendorProgressList(view).map((vendor) => ({ ...vendor, quant: vendorQuant(view, vendor.projectVendorId) }))
  const reevaluating = view.step === 'REEVALUATE'
  const targets = vendors.filter((vendor) => vendor.editable)

  // 빠진 곳은 서버의 최종제출 점검 결과를 쓴다. 내 평가가 바뀌면 다시 묻는다.
  const checks = useApiQuery(() => api.checkSubmit(projectId), [projectId])
  const reloadChecks = checks.reload
  useEffect(() => {
    void reloadChecks()
  }, [view, reloadChecks])

  const missingGroups = checks.data ? groupMissing(view, checks.data) : []
  const missingCount = checks.data ? checks.data.filter((item) => !item.ok).length : 0
  const checked = checks.data !== undefined
  const canSubmit = checked && missingCount === 0 && targets.length > 0

  // 빠진 곳이 생기면 확인 표시를 푼다.
  if (agreed && !canSubmit) setAgreed(false)

  let reason: string
  if (!checked) reason = checks.error ? '빠진 곳을 확인하지 못했습니다. 아래의 [다시 확인]을 눌러 주세요.' : '빠진 곳이 있는지 확인하는 중입니다…'
  else if (targets.length === 0) reason = '제출할 평가가 없습니다.'
  else if (missingCount > 0) reason = `빠진 곳 ${missingCount}건을 채워야 제출할 수 있습니다.`
  else if (!agreed) reason = '위의 확인 칸에 표시하면 제출할 수 있습니다.'
  else reason = '제출할 수 있습니다.'

  const submitLabel = reevaluating ? '다시 제출(이후 수정 불가)' : '최종제출(이후 수정 불가)'

  async function submit() {
    const names = targets.map((vendor) => vendor.vendorName).join(', ')
    const { confirmed } = await confirm({
      title: reevaluating ? '다시 제출' : '최종제출',
      message: reevaluating
        ? `다시 평가한 ${names}의 점수를 제출합니다.\n제출하면 수정할 수 없습니다. 제출하시겠습니까?`
        : `업체 ${targets.length}곳(${names})의 평가를 한꺼번에 제출합니다.\n제출하면 수정할 수 없습니다. 제출하시겠습니까?`,
      confirmLabel: reevaluating ? '다시 제출' : '최종제출',
    })
    if (!confirmed) return
    const result = await run(() => api.submit(projectId), {
      successMessage: reevaluating ? '다시 제출했습니다.' : '최종제출했습니다.',
    })
    // 제출되면 사업 틀이 완료 화면으로 보낸다.
    if (result.ok) setView(result.data)
    else void reloadChecks()
  }

  function scoreCell(vendor: VendorProgress, leaf: Criterion) {
    const evaluation = view.evaluations.find((row) => row.projectVendorId === vendor.projectVendorId)
    const score = evaluation?.scores.find((row) => row.criterionId === leaf.id)
    const grade = gradeLabelOf(score, view.gradeLevels)
    const content =
      score === undefined ? (
        '(미입력)'
      ) : (
        <>
          {grade !== null && <span className="eval-review-cell__grade">{grade}</span>}
          <span>{formatNumber(score.score)}</span>
        </>
      )
    if (!vendor.editable) return <span className="eval-review-cell__text">{content}</span>
    const label =
      score === undefined
        ? `${vendor.vendorName} ${leaf.name}: 아직 입력하지 않았습니다. 입력하러 가기`
        : `${vendor.vendorName} ${leaf.name}: ${grade !== null ? `${grade}, ` : ''}${formatNumber(score.score)}점. 고치러 가기`
    return (
      <Link
        to={`${paths.eval.vendor(projectId, vendor.projectVendorId)}#${criterionAnchor(leaf.id)}`}
        className={cx('eval-review-cell__link', score === undefined && 'eval-review-cell__link--missing')}
        aria-label={label}
      >
        {content}
      </Link>
    )
  }

  function commentCell(vendor: VendorProgress) {
    const evaluation = view.evaluations.find((row) => row.projectVendorId === vendor.projectVendorId)
    const written = !isBlank(evaluation?.overallComment)
    const missing = !written && view.project.commentRequired
    const content = written ? '적음' : view.project.commentRequired ? '(미작성)' : '적지 않음'
    if (!vendor.editable) return <span className="eval-review-cell__text">{content}</span>
    return (
      <Link
        to={`${paths.eval.vendor(projectId, vendor.projectVendorId)}#${OVERALL_ANCHOR}`}
        className={cx('eval-review-cell__link', missing && 'eval-review-cell__link--missing')}
        aria-label={`${vendor.vendorName} 종합의견: ${content}. ${written ? '고치러 가기' : '적으러 가기'}`}
      >
        {content}
      </Link>
    )
  }

  return (
    <>
      <div className="stack">
        <div className="eval-intro">
          <h2 className="eval-intro__title">내가 입력한 점수를 확인해 주세요.</h2>
          <p>
            {reevaluating
              ? '다시 평가하는 업체의 칸을 누르면 그 항목으로 가서 고칠 수 있습니다. 이미 제출한 업체는 고칠 수 없습니다.'
              : '점수를 누르면 그 항목으로 가서 고칠 수 있습니다. 최종제출한 뒤에는 고칠 수 없습니다.'}
          </p>
        </div>

        <TableScroll stickyFirstColumn label="업체별 내 점수">
          <table className="ui-table eval-review-table">
            <caption className="visually-hidden">업체별 내 점수</caption>
            <thead>
              <tr>
                <th scope="col">평가항목</th>
                <th scope="col" className="is-right">
                  배점
                </th>
                {vendors.map((vendor) => (
                  <th key={vendor.projectVendorId} scope="col" className="eval-review-vendor">
                    {vendor.vendorName}
                    {reevaluating && (
                      <>
                        {' '}
                        <Badge tone={vendor.editable ? 'warning' : 'neutral'}>{vendor.editable ? '다시 평가' : '제출함'}</Badge>
                      </>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            {sections.map((section) => (
              <tbody key={section.key}>
                {section.title !== null && (
                  <tr className="eval-review-section">
                    <th scope="rowgroup" colSpan={2 + vendors.length}>
                      {section.title}
                    </th>
                  </tr>
                )}
                {section.leaves.map((leaf) => (
                  <tr key={leaf.id}>
                    <th scope="row">{leaf.name}</th>
                    <td className="is-right">{formatNumber(leaf.maxScore ?? 0)}</td>
                    {vendors.map((vendor) => (
                      <td key={vendor.projectVendorId} className="eval-review-cell">
                        {scoreCell(vendor, leaf)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
            <tbody>
              <tr>
                <th scope="row">종합의견{view.project.commentRequired ? '(필수)' : ''}</th>
                <td />
                {vendors.map((vendor) => (
                  <td key={vendor.projectVendorId} className="eval-review-cell">
                    {commentCell(vendor)}
                  </td>
                ))}
              </tr>
            </tbody>
            {quantSections.map((section) => (
              <tbody key={section.key}>
                {section.title !== null && (
                  <tr className="eval-review-section">
                    <th scope="rowgroup" colSpan={2 + vendors.length}>
                      {section.title}
                    </th>
                  </tr>
                )}
                {section.leaves.map((leaf) => (
                  <tr key={leaf.id}>
                    <th scope="row">
                      {leaf.name}
                      <span className="eval-quant__description">정량평가(담당 부서 평가)</span>
                    </th>
                    <td className="is-right">{formatNumber(leaf.maxScore ?? 0)}</td>
                    {vendors.map((vendor) => (
                      <td key={vendor.projectVendorId} className="is-center">
                        {vendor.quant.scores.has(leaf.id) ? (
                          formatNumber(vendor.quant.scores.get(leaf.id))
                        ) : (
                          <span className="text-muted">담당 부서 미입력</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr>
                <th scope="row">합계</th>
                <td className="is-right">{formatNumber(sumScores([view.qualMax, view.quantMax]))}</td>
                {vendors.map((vendor) => (
                  <td key={vendor.projectVendorId} className="is-center">
                    {vendor.filled >= leaves.length && leaves.length > 0 ? formatNumber(sumScores([vendor.sum, vendor.quant.sum])) : '-'}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </TableScroll>
        {vendors.some((vendor) => vendor.quant.missing > 0) && <p className="text-muted">{QUANT_MISSING_NOTE}</p>}

        {!checked && checks.error && (
          <Notice tone="danger" title="빠진 곳을 확인하지 못했습니다." actions={<Button onClick={() => void reloadChecks()}>다시 확인</Button>}>
            {checks.error.message}
          </Notice>
        )}
        {checked && missingCount > 0 && (
          <Card title={`빠진 곳이 ${missingCount}건 있습니다.`} description="모두 채워야 제출할 수 있습니다." headingLevel={2}>
            <MissingList projectId={projectId} groups={missingGroups} />
          </Card>
        )}
        {checked && missingCount === 0 && targets.length > 0 && (
          <Notice tone="success" title="빠진 곳이 없습니다.">
            점수를 한 번 더 확인하신 뒤 아래에서 제출해 주세요.
          </Notice>
        )}
      </div>

      <BottomBar
        info={
          <div className="eval-bar-info">
            <Checkbox checked={agreed} onChange={setAgreed} disabled={!canSubmit}>
              {reevaluating ? '다시 제출한 뒤에는 점수를 고칠 수 없음을 확인했습니다.' : '최종제출 후에는 점수를 고칠 수 없음을 확인했습니다.'}
            </Checkbox>
            <span className="eval-bar-info__reason">{reason}</span>
          </div>
        }
      >
        <Button variant="primary" size="lg" disabled={!canSubmit || !agreed} loading={pending} onClick={() => void submit()}>
          {submitLabel}
        </Button>
      </BottomBar>
    </>
  )
}
