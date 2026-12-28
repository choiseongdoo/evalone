/**
 * 집계·순위 화면(A-09)이 쓰는 계산 없는 도우미. 점수 계산은 하지 않는다(계산은 src/domain/scoring).
 * 표를 그리기 위한 정렬과, 확정할 때 보낼 조정 목록(ConfirmAdjustment)을 만드는 일만 한다.
 */
import type { ConfirmAdjustment } from '../../api/contract'
import { roundScore } from '../../domain/scoring'
import type { Id, VendorAggregate } from '../../domain/types'
import { formatScore } from '../../ui/format'

export interface EvaluatorColumn {
  projectEvaluatorId: Id
  evaluatorName: string
}

/** 집계표의 위원 열. 업체마다 평가표가 들어온 위원이 다를 수 있어 합쳐서 만든다(위원 배정 번호 순). */
export function evaluatorColumns(vendors: VendorAggregate[]): EvaluatorColumn[] {
  const names = new Map<Id, string>()
  for (const vendor of vendors) {
    for (const entry of vendor.evaluatorTotals) {
      if (!names.has(entry.projectEvaluatorId)) names.set(entry.projectEvaluatorId, entry.evaluatorName)
    }
  }
  return [...names.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([projectEvaluatorId, evaluatorName]) => ({ projectEvaluatorId, evaluatorName }))
}

/** 평가 순서대로 */
export function sortByOrder(vendors: VendorAggregate[]): VendorAggregate[] {
  return [...vendors].sort((a, b) => a.orderNo - b.orderNo || a.projectVendorId - b.projectVendorId)
}

/** 순위대로. 순위가 없는(가격점수 계산 불가) 업체는 뒤에 둔다. */
export function sortByRank(vendors: VendorAggregate[]): VendorAggregate[] {
  return [...vendors].sort((a, b) => {
    if (a.rank === null && b.rank === null) return a.orderNo - b.orderNo
    if (a.rank === null) return 1
    if (b.rank === null) return -1
    return a.rank - b.rank || a.orderNo - b.orderNo
  })
}

export interface TiedGroup {
  /** 동점인 업체들이 함께 받은 순위 */
  rank: number
  vendors: VendorAggregate[]
  /** 이 업체들에게 나눠 줄 순위(rank부터 업체 수만큼) */
  ranks: number[]
}

/** 동점 기준을 다 적용하고도 순위가 갈리지 않은 업체 묶음 */
export function tiedGroups(vendors: VendorAggregate[]): TiedGroup[] {
  const groups = new Map<number, VendorAggregate[]>()
  for (const vendor of sortByOrder(vendors)) {
    if (!vendor.tied || vendor.rank === null) continue
    groups.set(vendor.rank, [...(groups.get(vendor.rank) ?? []), vendor])
  }
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rank, members]) => ({ rank, vendors: members, ranks: members.map((_, index) => rank + index) }))
}

/** 확정 전에 관리자가 업체 한 곳에 대해 입력한 조정 */
export interface AdjustDraft {
  /** 동점 업체에 지정한 순위. 지정하지 않았으면 null */
  rank: number | null
  /** 협상적격 여부를 바꿀 값. null이면 자동 산정대로 둔다. */
  eligible: boolean | null
  note: string
}

export type AdjustDrafts = Record<Id, AdjustDraft | undefined>

export const EMPTY_DRAFT: AdjustDraft = { rank: null, eligible: null, note: '' }

export interface AdjustmentBuild {
  adjustments: ConfirmAdjustment[]
  /** 확정을 막는 문제. 비어 있어야 확정할 수 있다. */
  errors: string[]
}

/**
 * 입력한 조정을 API에 보낼 목록으로 바꾸고, 빠진 것을 찾는다.
 * - 동점 묶음은 업체마다 순위를 겹치지 않게 지정해야 한다.
 * - 자동 산정과 같은 협상적격 값은 조정으로 보지 않는다.
 * - 조정한 업체는 사유가 필수다.
 */
export function buildAdjustments(vendors: VendorAggregate[], drafts: AdjustDrafts): AdjustmentBuild {
  const errors: string[] = []
  const rankByVendor = new Map<Id, number>()

  for (const group of tiedGroups(vendors)) {
    const names = group.vendors.map((vendor) => vendor.vendorName).join(', ')
    const assigned = group.vendors.map((vendor) => drafts[vendor.projectVendorId]?.rank ?? null)
    const range = `${group.ranks[0]}위부터 ${group.ranks[group.ranks.length - 1]}위까지`
    if (assigned.some((rank) => rank === null || !group.ranks.includes(rank))) {
      errors.push(`동점인 업체(${names})의 순위를 ${range} 지정해 주세요.`)
      continue
    }
    if (new Set(assigned).size !== assigned.length) {
      errors.push(`동점인 업체(${names})의 순위가 겹칩니다. ${range} 겹치지 않게 지정해 주세요.`)
      continue
    }
    group.vendors.forEach((vendor, index) => rankByVendor.set(vendor.projectVendorId, assigned[index] as number))
  }

  const adjustments: ConfirmAdjustment[] = []
  for (const vendor of sortByOrder(vendors)) {
    const draft = drafts[vendor.projectVendorId]
    const rank = rankByVendor.get(vendor.projectVendorId)
    const eligibleChanged =
      draft !== undefined && draft.eligible !== null && draft.eligible !== vendor.isNegotiationEligible
    if (rank === undefined && !eligibleChanged) continue
    const note = (draft?.note ?? '').trim()
    if (note === '') {
      errors.push(`${vendor.vendorName}: 순위나 협상적격 여부를 지정한 사유를 적어 주세요.`)
      continue
    }
    adjustments.push({
      projectVendorId: vendor.projectVendorId,
      ...(rank !== undefined ? { rank } : {}),
      ...(eligibleChanged ? { isNegotiationEligible: draft?.eligible as boolean } : {}),
      note,
    })
  }
  return { adjustments, errors }
}

function decimalsOf(value: number): number {
  const text = String(value)
  if (text.includes('e')) return 6
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/**
 * 점수 표시. 사업의 소수점 자릿수에 맞추되, 값이 그보다 잘게 나뉘어 있으면(자릿수 처리를 하지 않는
 * 위원 합계, 정량점수 등) 잘라내지 않고 있는 그대로 보여준다.
 */
export function scoreText(value: number | null | undefined, decimalPlaces: number, fallback = '-'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback
  return formatScore(value, Math.max(decimalPlaces, Math.min(decimalsOf(value), 6)))
}

/** 화면에서 소계를 낼 때 부동소수 오차 없이 더한다. */
export function sumClean(values: number[]): number {
  return roundScore(
    values.reduce((sum, value) => sum + value, 0),
    6,
    'ROUND',
  )
}

/** 협상적격 기준 점수(기술 배점 × 기준 %). 기준이 없으면 null */
export function negotiationThreshold(techMax: number, rate: number | null): number | null {
  if (rate === null || rate === undefined) return null
  return roundScore((techMax * rate) / 100, 6, 'ROUND')
}
