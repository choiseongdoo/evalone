/**
 * E-01 내 평가: 배정된 사업을 카드로 보여준다. 카드마다 내 상태와 "다음에 할 일" 버튼 하나만 둔다.
 * 사업이 하나뿐이면 목록을 건너뛰고 바로 그 사업으로 들어간다.
 */
import { Navigate, useLocation } from 'react-router'
import { api } from '../../api'
import type { MyProjectCard } from '../../api'
import { paths } from '../../app'
import '../../features/eval/eval.css'
import { useApiQuery } from '../../hooks'
import { Badge, ButtonLink, Card, EmptyState, Notice, QueryView, formatDateTimeLong } from '../../ui'
import type { BadgeTone } from '../../ui'

interface CardGuide {
  /** 내 상태 */
  status: string
  tone: BadgeTone
  /** 상태 옆에 덧붙이는 설명 */
  detail: string | null
  /** 다음에 할 일 버튼. 할 일이 없으면 null */
  action: string | null
  /** 가장 먼저 해야 할 일이면 강조한다 */
  primary: boolean
}

function guideFor(card: MyProjectCard): CardGuide {
  const progress = `업체 ${card.vendorCount}곳 중 ${card.completedVendorCount}곳 입력 완료`
  switch (card.step) {
    case 'PLEDGE':
      return { status: '서약 필요', tone: 'warning', detail: '서약서를 내야 평가를 시작할 수 있습니다.', action: '서약서 작성하기', primary: true }
    case 'CONFLICT_HOLD':
      return {
        status: '담당자 확인 중',
        tone: 'warning',
        detail: '이해충돌 "해당 있음"으로 제출하셨습니다. 담당자가 확인하고 있습니다.',
        action: '제출한 내용 보기',
        primary: false,
      }
    case 'EVALUATE':
      return {
        status: '평가 중',
        tone: 'info',
        detail: progress,
        action: card.completedVendorCount > 0 ? '이어서 평가하기' : '평가하기',
        primary: true,
      }
    case 'REVIEW':
      return { status: '제출 전', tone: 'info', detail: `${progress}. 확인한 뒤 최종제출해 주세요.`, action: '확인하고 최종제출하기', primary: true }
    case 'DONE':
      return {
        status: '제출 완료',
        tone: 'success',
        detail: card.submittedAt !== null ? `${formatDateTimeLong(card.submittedAt)} 제출` : null,
        action: '내 평가표 보기',
        primary: false,
      }
    case 'REEVALUATE':
      return {
        status: '재평가 요청됨',
        tone: 'warning',
        detail: '재평가 요청이 승인되었습니다. 해당 업체의 점수를 고친 뒤 다시 제출해 주세요.',
        action: '다시 평가하기',
        primary: true,
      }
    case 'SUSPENDED':
      return {
        status: '게시 중지',
        tone: 'warning',
        detail: '담당자가 평가를 잠시 멈췄습니다. 다시 시작하면 멈춘 곳부터 이어서 할 수 있습니다.',
        action: null,
        primary: false,
      }
    case 'EXCLUDED':
      return { status: '제외됨', tone: 'neutral', detail: '이 사업의 평가에서 제외되었습니다. 궁금한 점은 구매 담당자에게 문의해 주세요.', action: null, primary: false }
  }
}

function ProjectCard({ card }: { card: MyProjectCard }) {
  const guide = guideFor(card)
  return (
    <Card title={card.projectName} headingLevel={2}>
      <div className="stack">
        <dl className="eval-card__meta">
          <div>
            <dt>평가 일시</dt>
            <dd>{formatDateTimeLong(card.evalAt, '정해지지 않음')}</dd>
          </div>
          {card.evalPlace !== null && (
            <div>
              <dt>평가 장소</dt>
              <dd>{card.evalPlace}</dd>
            </div>
          )}
        </dl>
        <div className="eval-card__status">
          <Badge tone={guide.tone}>{guide.status}</Badge>
          {card.projectStatus === 'CONFIRMED' && <Badge tone="neutral">평가 종료</Badge>}
          {guide.detail !== null && <span>{guide.detail}</span>}
        </div>
        {guide.action !== null && (
          <div>
            {/* 어느 화면으로 갈지는 사업 틀(EvalProjectLayout)이 지금 단계를 보고 정한다. */}
            <ButtonLink to={paths.eval.project(card.projectId)} variant={guide.primary ? 'primary' : 'secondary'} size="lg">
              {guide.action}
            </ButtonLink>
          </div>
        )}
      </div>
    </Card>
  )
}

export default function MyProjectsPage() {
  const location = useLocation()
  const query = useApiQuery(() => api.listMyProjects(), [])
  // 사업 화면의 "내 평가 목록"을 눌러 온 경우에는 사업이 하나여도 목록을 보여준다.
  const showList = (location.state as { showList?: boolean } | null)?.showList === true

  return (
    <div className="stack">
      <div className="eval-intro">
        <h1 className="eval-intro__title">내 평가</h1>
        <p>평가할 사업입니다. 버튼을 누르면 지금 해야 할 단계로 바로 갑니다.</p>
      </div>
      <QueryView query={query}>
        {(cards) => {
          if (cards.length === 1 && !showList && cards[0].step !== 'EXCLUDED' && cards[0].step !== 'SUSPENDED') {
            return <Navigate to={paths.eval.project(cards[0].projectId)} replace />
          }
          if (cards.length === 0) {
            return (
              <Card>
                <EmptyState
                  title="지금 평가할 사업이 없습니다."
                  description="평가가 시작되면 이 화면에 사업이 나타납니다. 평가 일정은 구매 담당자에게 문의해 주세요."
                />
              </Card>
            )
          }
          const urgent = cards.filter((card) => card.step === 'REEVALUATE')
          return (
            <>
              {urgent.length > 0 && (
                <Notice tone="warning" title="재평가 요청이 승인되었습니다.">
                  아래에서 [다시 평가하기]를 눌러 해당 업체의 점수를 고친 뒤 다시 제출해 주세요.
                </Notice>
              )}
              <ul className="eval-cards">
                {cards.map((card) => (
                  <li key={card.projectId}>
                    <ProjectCard card={card} />
                  </li>
                ))}
              </ul>
            </>
          )
        }}
      </QueryView>
    </div>
  )
}
