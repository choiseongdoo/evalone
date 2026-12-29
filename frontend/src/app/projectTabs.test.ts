import { describe, expect, it } from 'vitest'
import type { ProjectSummary } from '../api/contract'
import type { Project, ProjectStatus } from '../domain/types'
import { nextActionFor, projectTabsFor } from './projectTabs'

function summary(status: ProjectStatus, counts: Partial<Omit<ProjectSummary, 'project'>> = {}): ProjectSummary {
  return {
    project: { id: 1, status, isPublished: true } as Project,
    departmentName: '총무처 구매팀',
    vendorCount: 3,
    evaluatorCount: 7,
    submittedCount: 0,
    pendingRequestCount: 0,
    ...counts,
  }
}

describe('사업 상세 탭', () => {
  it('준비 상태에서는 진행현황, 집계·순위, 변경요청·이력, 출력을 잠근다', () => {
    const disabled = projectTabsFor('DRAFT')
      .filter((tab) => tab.disabled)
      .map((tab) => tab.key)
    expect(disabled).toEqual(['progress', 'results', 'changes', 'reports'])
    expect(projectTabsFor('DRAFT').find((tab) => tab.key === 'progress')?.disabledReason).toBeTruthy()
  })

  it('평가중과 확정 상태에서는 모든 탭을 쓴다', () => {
    expect(projectTabsFor('OPEN').every((tab) => !tab.disabled)).toBe(true)
    expect(projectTabsFor('CONFIRMED').every((tab) => !tab.disabled)).toBe(true)
    expect(projectTabsFor('OPEN').map((tab) => tab.key)).toEqual([
      'info',
      'criteria',
      'vendors',
      'evaluators',
      'base-scores',
      'progress',
      'results',
      'changes',
      'reports',
    ])
  })
})

describe('다음에 할 일', () => {
  it('준비: 업체, 위원, 개시 순으로 안내한다', () => {
    expect(nextActionFor(summary('DRAFT', { vendorCount: 0 })).tab).toBe('vendors')
    expect(nextActionFor(summary('DRAFT', { evaluatorCount: 0 })).tab).toBe('evaluators')
    expect(nextActionFor(summary('DRAFT')).tab).toBe('info')
  })

  it('평가중: 승인 대기 요청이 있으면 먼저 알린다', () => {
    const action = nextActionFor(summary('OPEN', { submittedCount: 7, pendingRequestCount: 2 }))
    expect(action.tab).toBe('changes')
    expect(action.text).toContain('2건')
    expect(action.tone).toBe('warning')
  })

  it('평가중: 제출 현황을 알리고, 전원 제출하면 확정을 안내한다', () => {
    const waiting = nextActionFor(summary('OPEN', { submittedCount: 4 }))
    expect(waiting.tab).toBe('progress')
    expect(waiting.text).toContain('7명 중 4명')
    expect(nextActionFor(summary('OPEN', { submittedCount: 7 })).tab).toBe('results')
  })

  it('평가중: 게시를 중지했으면 승인 대기보다 먼저 알리고, 전원 제출했으면 그대로 확정을 안내한다', () => {
    const stopped = (counts: Partial<Omit<ProjectSummary, 'project'>>) => {
      const row = summary('OPEN', counts)
      return nextActionFor({ ...row, project: { ...row.project, isPublished: false } })
    }
    const action = stopped({ submittedCount: 4, pendingRequestCount: 1 })
    expect(action).toMatchObject({ tab: 'progress', tone: 'warning' })
    expect(action.text).toContain('게시를 중지')
    expect(stopped({ submittedCount: 7 }).tab).toBe('results')
  })

  it('확정: 출력을 안내한다', () => {
    expect(nextActionFor(summary('CONFIRMED', { submittedCount: 7 })).tab).toBe('reports')
  })
})
