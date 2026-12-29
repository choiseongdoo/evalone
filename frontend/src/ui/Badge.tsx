/** 사용 예: <Badge tone="success">제출</Badge> / <StatusBadge kind="projectStatus" value={project.status} /> */
import type { ReactNode } from 'react'
import { LABELS } from '../domain/types'
import type {
  ChangeRequestStatus,
  EvaluationStatus,
  MailStatus,
  NegotiationStatus,
  ParticipationStatus,
  ProjectStatus,
  ResultVersionStatus,
} from '../domain/types'
import type { PledgeState, ProgressCellState } from '../api/contract'
import { cx } from './cx'

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export interface BadgeProps {
  tone?: BadgeTone
  className?: string
  children: ReactNode
}

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return <span className={cx('ui-badge', tone !== 'neutral' && `ui-badge--${tone}`, className)}>{children}</span>
}

interface StatusMeta {
  label: string
  tone: BadgeTone
}

/** 상태 코드 → 표시명과 색. 표시명은 domain/types의 LABELS를 따른다. */
const STATUS_META = {
  projectStatus: {
    DRAFT: { label: LABELS.projectStatus.DRAFT, tone: 'neutral' },
    OPEN: { label: LABELS.projectStatus.OPEN, tone: 'info' },
    CONFIRMED: { label: LABELS.projectStatus.CONFIRMED, tone: 'success' },
  } satisfies Record<ProjectStatus, StatusMeta>,
  evaluationStatus: {
    NOT_STARTED: { label: '미시작', tone: 'neutral' },
    DRAFT: { label: LABELS.evaluationStatus.DRAFT, tone: 'info' },
    SUBMITTED: { label: LABELS.evaluationStatus.SUBMITTED, tone: 'success' },
    REOPENED: { label: LABELS.evaluationStatus.REOPENED, tone: 'warning' },
  } satisfies Record<ProgressCellState | EvaluationStatus, StatusMeta>,
  changeRequestStatus: {
    REQUESTED: { label: LABELS.changeRequestStatus.REQUESTED, tone: 'warning' },
    APPROVED: { label: LABELS.changeRequestStatus.APPROVED, tone: 'info' },
    REJECTED: { label: LABELS.changeRequestStatus.REJECTED, tone: 'danger' },
    COMPLETED: { label: LABELS.changeRequestStatus.COMPLETED, tone: 'success' },
    CANCELLED: { label: LABELS.changeRequestStatus.CANCELLED, tone: 'neutral' },
  } satisfies Record<ChangeRequestStatus, StatusMeta>,
  participationStatus: {
    ACTIVE: { label: LABELS.participationStatus.ACTIVE, tone: 'success' },
    EXCLUDED: { label: LABELS.participationStatus.EXCLUDED, tone: 'danger' },
  } satisfies Record<ParticipationStatus, StatusMeta>,
  pledgeState: {
    NONE: { label: '미제출', tone: 'neutral' },
    PARTIAL: { label: '일부 제출', tone: 'warning' },
    DONE: { label: '완료', tone: 'success' },
    CONFLICT: { label: '이해충돌', tone: 'danger' },
  } satisfies Record<PledgeState, StatusMeta>,
  resultVersionStatus: {
    CONFIRMED: { label: LABELS.resultVersionStatus.CONFIRMED, tone: 'success' },
    CANCELLED: { label: LABELS.resultVersionStatus.CANCELLED, tone: 'neutral' },
  } satisfies Record<ResultVersionStatus, StatusMeta>,
  negotiationStatus: {
    WAITING: { label: LABELS.negotiationStatus.WAITING, tone: 'neutral' },
    IN_PROGRESS: { label: LABELS.negotiationStatus.IN_PROGRESS, tone: 'info' },
    AGREED: { label: LABELS.negotiationStatus.AGREED, tone: 'success' },
    FAILED: { label: LABELS.negotiationStatus.FAILED, tone: 'danger' },
  } satisfies Record<NegotiationStatus, StatusMeta>,
  mailStatus: {
    SIMULATED: { label: LABELS.mailStatus.SIMULATED, tone: 'neutral' },
    SENT: { label: LABELS.mailStatus.SENT, tone: 'success' },
    FAILED: { label: LABELS.mailStatus.FAILED, tone: 'danger' },
  } satisfies Record<MailStatus, StatusMeta>,
} as const

export type StatusKind = keyof typeof STATUS_META

export type StatusBadgeProps = {
  [K in StatusKind]: { kind: K; value: keyof (typeof STATUS_META)[K]; className?: string }
}[StatusKind]

/** 상태 코드를 한국어 표시명과 정해진 색의 배지로 보여준다. */
export function StatusBadge({ kind, value, className }: StatusBadgeProps) {
  const table = STATUS_META[kind] as Record<string, StatusMeta>
  const meta = table[value as string]
  if (!meta) return <Badge className={className}>{String(value)}</Badge>
  return (
    <Badge tone={meta.tone} className={className}>
      {meta.label}
    </Badge>
  )
}

/** 배지 없이 표시명만 필요할 때. 예: statusLabel('changeRequestStatus', 'REQUESTED') → "승인 대기" */
export function statusLabel<K extends StatusKind>(kind: K, value: keyof (typeof STATUS_META)[K]): string {
  const table = STATUS_META[kind] as Record<string, StatusMeta>
  return table[value as string]?.label ?? String(value)
}
