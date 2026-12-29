/**
 * E-03 안내·제안서: 평가 방법을 서너 줄로 안내하고, 업체별 제안서를 새 창으로 연다.
 * 아래 고정 막대의 [평가 시작하기]로 평가 화면에 들어간다.
 */
import { paths } from '../../app'
import { sumScores } from '../../domain/scoring'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import { buildSections, isGradeItem, leavesOf, nextVendorToEvaluate } from '../../features/eval/model'
import { ProposalButtons } from '../../features/eval/ProposalButtons'
import { BottomBar, ButtonLink, Card, Notice, formatNumber } from '../../ui'

export default function GuidePage() {
  const { view, projectId } = useEvalProject()
  const leaves = leavesOf(buildSections(view.criteria))
  const quantLeaves = leavesOf(buildSections(view.quantCriteria))
  const gradeCount = leaves.filter(isGradeItem).length
  const directCount = leaves.length - gradeCount
  const mixed = gradeCount > 0 && directCount > 0
  const byRatio = view.project.gradeInputMode === 'RATIO'
  const target = nextVendorToEvaluate(view)
  const started = view.evaluations.length > 0
  const startLabel = view.step === 'REEVALUATE' ? '다시 평가하기' : started ? '이어서 평가하기' : '평가 시작하기'

  return (
    <>
      <div className="stack">
        <div className="eval-intro">
          <h2 className="eval-intro__title">평가 방법 안내</h2>
        </div>

        <Card>
          <ol className="eval-guide-list">
            <li>
              참가업체 <strong>{view.vendors.length}곳</strong>을 업체마다 <strong>{leaves.length}개 항목</strong>(합계{' '}
              {formatNumber(view.qualMax)}점)으로 평가합니다. 업체는 오가며 평가할 수 있습니다.
              {view.vendorsBlinded && ' 공정한 평가를 위해 업체명은 A업체, B업체처럼 가려서 보여드립니다.'}
            </li>
            {quantLeaves.length > 0 && (
              <li>
                정량평가 {quantLeaves.length}개 항목({formatNumber(sumScores(quantLeaves.map((leaf) => leaf.maxScore ?? 0)))}점)은 담당 부서가
                평가합니다. 담당 부서가 입력한 점수가 평가표와 합계에 자동으로 들어가므로 입력하지 않으셔도 됩니다.
              </li>
            )}
            <li>
              {mixed && <>항목에 따라 등급을 고르거나 점수를 직접 적습니다. 어느 쪽인지는 평가 화면의 항목마다 나와 있습니다. </>}
              {gradeCount > 0 && (
                <>
                  {mixed ? `${gradeCount}개 항목은 ` : '항목마다 '}
                  <strong>등급</strong>을 하나 고릅니다.{' '}
                  {byRatio
                    ? '고른 등급에 따라 그 항목 배점의 일정 비율이 점수가 됩니다.'
                    : '등급마다 받는 점수는 항목마다 정해져 있고, 등급 버튼에 함께 나옵니다.'}
                  <ul className="eval-grade-list" aria-label={byRatio ? '등급별 점수 비율' : '등급(높은 등급부터)'}>
                    {view.gradeLevels.map((grade) => (
                      <li key={grade.id}>{byRatio ? `${grade.label} = 배점의 ${formatNumber(grade.ratio)}%` : grade.label}</li>
                    ))}
                  </ul>
                </>
              )}
              {directCount > 0 && (
                <>
                  {mixed ? `${directCount}개 항목은 ` : '항목마다 '}
                  <strong>0점부터 그 항목의 배점까지</strong> 점수를 직접 입력합니다. 소수 둘째 자리까지 넣을 수 있습니다.
                </>
              )}
            </li>
            <li>
              입력한 내용은 <strong>자동으로 저장</strong>됩니다. 중간에 나갔다가 다시 들어와도 이어서 할 수 있습니다.
              {view.project.commentRequired
                ? ' 업체마다 종합의견은 반드시 적어야 하고, 항목별 의견은 적지 않아도 됩니다.'
                : ' 의견은 적지 않아도 됩니다.'}
            </li>
            <li>
              모든 업체의 평가를 마치면 한꺼번에 <strong>최종제출</strong>합니다. 최종제출한 뒤에는 점수를 고칠 수 없습니다.
            </li>
          </ol>
        </Card>

        <div className="eval-intro">
          <h2 className="eval-intro__title">제안서</h2>
          <p>버튼을 누르면 제안서가 새 창에서 열립니다. 평가하는 중에도 다시 볼 수 있습니다.</p>
        </div>

        {view.vendors.length === 0 ? (
          <Notice tone="warning" title="평가할 업체가 없습니다.">
            구매 담당자에게 문의해 주세요.
          </Notice>
        ) : (
          view.vendors.map((vendor) => (
            <Card key={vendor.projectVendorId} title={vendor.vendorName} headingLevel={3}>
              <ProposalButtons vendorName={vendor.vendorName} proposals={vendor.proposals} />
            </Card>
          ))
        )}
      </div>

      <BottomBar
        info={
          <span className="eval-bar-info__main">
            {started ? '안내를 다시 보셨으면 평가를 이어서 해 주세요.' : '안내를 읽으셨으면 평가를 시작해 주세요.'}
          </span>
        }
      >
        {target !== null && (
          <ButtonLink to={paths.eval.vendor(projectId, target)} variant="primary" size="lg">
            {startLabel}
          </ButtonLink>
        )}
      </BottomBar>
    </>
  )
}
