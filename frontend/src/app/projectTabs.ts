/**
 * 사업 상세의 탭 목록, 상태별 사용 가능 여부, "다음에 할 일" 안내(docs/01-menu.md 1.2, docs/02-process.md 2.2).
 * 사용 예: projectTabsFor('DRAFT'), nextActionFor(summary)
 */
import type { ProjectSummary } from '../api/contract'
import type { ProjectStatus } from '../domain/types'
import type { ProjectTabKey } from './paths'

export interface ProjectTab {
  key: ProjectTabKey
  label: string
  disabled: boolean
  disabledReason?: string
}

const TABS: { key: ProjectTabKey; label: string; needsOpen: boolean }[] = [
  { key: 'info', label: '기본정보', needsOpen: false },
  { key: 'criteria', label: '평가기준', needsOpen: false },
  { key: 'vendors', label: '참가업체·제안서', needsOpen: false },
  { key: 'evaluators', label: '평가위원', needsOpen: false },
  { key: 'base-scores', label: '정량·가격평가', needsOpen: false },
  { key: 'progress', label: '진행현황', needsOpen: true },
  { key: 'results', label: '집계·순위', needsOpen: true },
  { key: 'changes', label: '변경요청·이력', needsOpen: true },
  { key: 'reports', label: '출력', needsOpen: true },
]

export const TAB_LOCKED_REASON = '평가를 개시한 뒤에 쓸 수 있습니다.'

/** 준비(DRAFT) 상태에서는 진행현황, 집계·순위, 변경요청·이력, 출력을 쓰지 않는다. */
export function projectTabsFor(status: ProjectStatus): ProjectTab[] {
  return TABS.map((tab) => {
    const disabled = tab.needsOpen && status === 'DRAFT'
    return {
      key: tab.key,
      label: tab.label,
      disabled,
      disabledReason: disabled ? TAB_LOCKED_REASON : undefined,
    }
  })
}

export interface NextAction {
  /** 안내 문장 */
  text: string
  /** 바로 가기 탭 */
  tab?: ProjectTabKey
  /** 바로 가기 문구 */
  linkLabel?: string
  tone: 'info' | 'warning' | 'success'
}

/** 사업 상태와 진행 수치로 "다음에 할 일"을 정한다. */
export function nextActionFor(summary: ProjectSummary): NextAction {
  const { project, vendorCount, evaluatorCount, submittedCount, pendingRequestCount } = summary
  if (project.status === 'DRAFT') {
    if (vendorCount === 0) {
      return {
        text: '평가기준을 설정하고 참가업체와 제안서를 등록하세요.',
        tab: 'vendors',
        linkLabel: '참가업체 등록하기',
        tone: 'info',
      }
    }
    if (evaluatorCount === 0) {
      return { text: '평가위원을 배정하세요.', tab: 'evaluators', linkLabel: '평가위원 배정하기', tone: 'info' }
    }
    return {
      text: '평가기준, 참가업체, 평가위원을 확인한 뒤 기본정보에서 평가를 개시하세요. 개시하면 평가기준이 잠깁니다.',
      tab: 'info',
      linkLabel: '기본정보로 가기',
      tone: 'info',
    }
  }
  if (project.status === 'OPEN') {
    // 멈춰 둔 채 잊으면 위원이 평가를 마칠 수 없으므로 가장 먼저 알린다. 모두 제출했으면 게시와 관계없이 확정할 수 있다.
    if (!project.isPublished && (evaluatorCount === 0 || submittedCount < evaluatorCount)) {
      return {
        text: '게시를 중지한 상태여서 평가위원이 평가할 수 없습니다. 준비되면 게시를 시작하세요.',
        tab: 'progress',
        linkLabel: '게시 시작하러 가기',
        tone: 'warning',
      }
    }
    if (pendingRequestCount > 0) {
      return {
        text: `승인을 기다리는 변경 요청이 ${pendingRequestCount}건 있습니다.`,
        tab: 'changes',
        linkLabel: '변경 요청 보기',
        tone: 'warning',
      }
    }
    if (evaluatorCount === 0) {
      return {
        text: '평가에 참여하는 평가위원이 없습니다. 평가위원을 배정하세요.',
        tab: 'evaluators',
        linkLabel: '평가위원 배정하기',
        tone: 'warning',
      }
    }
    if (submittedCount < evaluatorCount) {
      return {
        text: `평가위원 ${evaluatorCount}명 중 ${submittedCount}명이 최종제출했습니다. 모두 제출하면 결과를 확정할 수 있습니다.`,
        tab: 'progress',
        linkLabel: '진행현황 보기',
        tone: 'info',
      }
    }
    return {
      text: '모든 평가위원이 최종제출했습니다. 정량·가격평가 입력을 확인한 뒤 집계·순위에서 결과를 확정하세요.',
      tab: 'results',
      linkLabel: '집계·순위로 가기',
      tone: 'info',
    }
  }
  return {
    text: '결과가 확정되었습니다. 출력에서 평가표, 평가집계표, 결과보고서를 내려받을 수 있습니다.',
    tab: 'reports',
    linkLabel: '출력으로 가기',
    tone: 'success',
  }
}
