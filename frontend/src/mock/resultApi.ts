/**
 * 관리자: 진행현황, 집계, 확정, 출력, 기록(AdminResultApi, AdminReportApi)과
 * 관리자·평가위원이 함께 쓰는 변경 요청(ChangeRequestApi).
 */
import type {
  AdminReportApi,
  AdminResultApi,
  ChangeRequestApi,
  ConfirmAdjustment,
  EvaluationResetView,
  ProgressRow,
  ProgressView,
  ReportData,
  ResultsView,
} from '../api/contract'
import { describePriceFormula } from '../domain/priceFormula'
import { isAdminRole } from '../domain/types'
import type {
  ChangeRequest,
  EvaluationReset,
  EvaluationResetItem,
  Id,
  Project,
  ResultVersion,
  VendorAggregate,
  Evaluation,
} from '../domain/types'
import {
  activeVendors,
  aggregateOfVersion,
  audit,
  changeRequestView,
  changeRequestsOf,
  clean,
  clone,
  computeAggregate,
  confirmChecks,
  confirmedExtraOf,
  confirmedVersionOf,
  evaluationSheet,
  fail,
  filledCount,
  findEvaluation,
  hasSubmittedAll,
  isBlank,
  isUntouched,
  myAssignment,
  pledgeStateOf,
  projectCriteria,
  projectEvaluationIds,
  projectEvaluatorsOf,
  projectGradeLevels,
  projectParties,
  projectSummary,
  projectVendorsOf,
  qualLeavesOf,
  requireAdmin,
  requireSystemAdmin,
  requireUser,
  resultItemsOf,
  scoresOf,
  settingsOf,
  SUSPENDED_MESSAGE,
  userName,
  vendorNameOf,
} from './core'
import type { Ctx } from './core'
import { nextId } from './store'
import type { Db } from './store'

const NEGOTIATION_STATUSES = ['WAITING', 'IN_PROGRESS', 'AGREED', 'FAILED']

function resultsView(db: Db, project: Project): ResultsView {
  const confirmed = confirmedVersionOf(db, project.id)
  // 확정 상태면 저장해 둔 확정 버전의 값을 그대로 보여준다. 다시 계산하지 않는다.
  const result = project.status === 'CONFIRMED' && confirmed !== null ? aggregateOfVersion(db, confirmed.version, confirmed.items) : computeAggregate(db, project)
  const evaluatorIds = new Set(projectEvaluatorsOf(db, project.id).map((row) => row.id))
  const versions = db.resultVersions.filter((row) => row.projectId === project.id).sort((a, b) => b.versionNo - a.versionNo)
  const userIds = new Set(versions.flatMap((row) => (row.cancelledBy === null ? [row.confirmedBy] : [row.confirmedBy, row.cancelledBy])))
  return {
    project: clone(project),
    aggregate: result,
    confirmChecks: confirmChecks(db, project, computeAggregate(db, project)),
    confirmed: clone(confirmed),
    versions: clone(versions),
    evaluationIndex: db.evaluations
      .filter((row) => row.status === 'SUBMITTED' && evaluatorIds.has(row.projectEvaluatorId))
      .map((row) => ({ projectEvaluatorId: row.projectEvaluatorId, projectVendorId: row.projectVendorId, evaluationId: row.id })),
    userNames: Object.fromEntries([...userIds].map((id) => [id, userName(db, id)])),
  }
}

function resetView(db: Db, reset: EvaluationReset): EvaluationResetView {
  return { reset: clone(reset), resetByName: userName(db, reset.resetBy) }
}

/** 초기화하면 지워질 내용이 있는 평가인지 */
function hasInput(db: Db, evaluation: Evaluation): boolean {
  return evaluation.status !== 'DRAFT' || !isBlank(evaluation.overallComment) || scoresOf(db, evaluation.id).length > 0
}

export function createResultApi(ctx: Ctx): AdminResultApi {
  return {
    async getDashboard() {
      const db = ctx.read()
      const scope = requireAdmin(ctx, db)
      const order = { OPEN: 0, DRAFT: 1, CONFIRMED: 2 }
      const projectIds = new Set(scope.projects().map((row) => row.id))
      // 부서관리자에게는 자기 부서 사업의 기록만 준다. 전후 값에는 다른 부서의 정보가 섞일 수 있어 비운다.
      const logs =
        scope.departmentId === null
          ? db.auditLogs
          : db.auditLogs
              .filter((row) => row.projectId !== null && projectIds.has(row.projectId))
              .map((row) => ({ ...row, before: null, after: null }))
      return {
        projects: scope
          .projects()
          .sort((a, b) => order[a.status] - order[b.status] || b.id - a.id)
          .map((project) => projectSummary(db, project)),
        pendingRequests: scope
          .changeRequests()
          .filter((row) => row.status === 'REQUESTED')
          .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id - b.id)
          .map((row) => changeRequestView(db, row, 'ADMIN')),
        recentLogs: clone(logs.slice(-20).reverse()),
      }
    },

    async getProgress(projectId): Promise<ProgressView> {
      const db = ctx.read()
      const project = requireAdmin(ctx, db).project(projectId)
      const vendors = activeVendors(db, projectId)
      const leaves = qualLeavesOf(db, projectId)
      // 점수는 싣지 않는다. 상태와 입력한 항목 수만 싣는다.
      const rows: ProgressRow[] = projectEvaluatorsOf(db, projectId).map((projectEvaluator) => {
        const user = db.users.find((row) => row.id === projectEvaluator.userId)
        return {
          projectEvaluator: clone(projectEvaluator),
          userName: user?.name ?? '(알 수 없음)',
          evaluatorType: user?.evaluatorType ?? null,
          affiliation: user?.affiliation ?? null,
          pledgeState: pledgeStateOf(db, projectEvaluator.id),
          cells: vendors.map((vendor) => {
            const evaluation = findEvaluation(db, projectEvaluator.id, vendor.id)
            return {
              projectVendorId: vendor.id,
              state: evaluation === undefined || isUntouched(evaluation) ? 'NOT_STARTED' : evaluation.status,
              filled: filledCount(db, evaluation, leaves),
              total: leaves.length,
            }
          }),
          allSubmitted: hasSubmittedAll(db, projectEvaluator, vendors),
          hasInput: db.evaluations.some((row) => row.projectEvaluatorId === projectEvaluator.id && hasInput(db, row)),
          lastSeenAt: db.lastSeen[String(projectEvaluator.id)] ?? null,
        }
      })
      const active = rows.filter((row) => row.projectEvaluator.status === 'ACTIVE')
      return {
        project: clone(project),
        vendors: vendors.map((vendor) => ({ projectVendorId: vendor.id, vendorName: vendorNameOf(db, vendor), orderNo: vendor.orderNo })),
        rows,
        activeCount: active.length,
        submittedCount: active.filter((row) => row.allSubmitted).length,
      }
    },

    async getResults(projectId) {
      const db = ctx.read()
      return resultsView(db, requireAdmin(ctx, db).project(projectId))
    },

    async getResultVersion(resultVersionId) {
      const db = ctx.read()
      const { version } = requireAdmin(ctx, db).resultVersion(resultVersionId)
      return clone({ version, items: resultItemsOf(db, version.id) })
    },

    async getEvaluationSheet(evaluationId) {
      const db = ctx.read()
      const { evaluation, project } = requireAdmin(ctx, db).evaluation(evaluationId)
      // 관리자는 제출되지 않은(작성 중, 재평가 중) 평가의 점수를 볼 수 없다.
      if (evaluation.status !== 'SUBMITTED') {
        fail('FORBIDDEN', '제출되지 않은 평가는 볼 수 없습니다. 평가위원이 최종제출한 뒤에 볼 수 있습니다.')
      }
      return evaluationSheet(db, project, evaluation)
    },

    async resetEvaluations(projectEvaluatorId, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const { projectEvaluator, project } = scope.projectEvaluator(projectEvaluatorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', '결과가 확정된 사업입니다. 평가를 초기화하려면 먼저 확정을 취소하세요.')
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업에서만 평가를 초기화할 수 있습니다.')
        if (projectEvaluator.status !== 'ACTIVE') fail('CONFLICT', '제외된 위원의 평가는 초기화할 수 없습니다. 먼저 제외를 취소하세요.')
        if (isBlank(reason)) fail('VALIDATION', '평가를 초기화하는 사유를 적어 주세요.')

        const criteria = projectCriteria(db, project.id)
        const grades = projectGradeLevels(db, project.id)
        const criterionName = (id: Id) => criteria.find((row) => row.id === id)?.name ?? '(알 수 없음)'
        const vendors = new Map(projectVendorsOf(db, project.id).map((row) => [row.id, row]))
        const leaves = qualLeavesOf(db, project.id)
        const now = ctx.iso()
        const items: EvaluationResetItem[] = []
        let cancelledRequestCount = 0
        // 제외된 업체의 평가도 함께 지운다. 업체를 복구했을 때 예전 점수가 되살아나지 않게 한다.
        for (const evaluation of db.evaluations.filter((row) => row.projectEvaluatorId === projectEvaluator.id)) {
          const vendor = vendors.get(evaluation.projectVendorId)
          const scores = scoresOf(db, evaluation.id)
          if (!hasInput(db, evaluation)) continue

          // 제출된 적이 있는 값만 기록에 남긴다. 재평가 중에 고치던 값과 작성 중인 값은 관리자가 볼 수 없는 것이다.
          let submitted: EvaluationResetItem['submitted'] = null
          if (evaluation.status === 'SUBMITTED') {
            submitted = {
              overallComment: evaluation.overallComment,
              scores: scores.map((row) => ({
                criterionId: row.criterionId,
                criterionName: criterionName(row.criterionId),
                gradeLabel: grades.find((grade) => grade.id === row.gradeLevelId)?.label ?? null,
                score: row.score,
                comment: row.comment,
              })),
            }
          } else if (evaluation.status === 'REOPENED') {
            const request = db.changeRequests.find((row) => row.evaluationId === evaluation.id && row.status === 'APPROVED')
            const snapshot = db.reopenSnapshots.find((row) => row.changeRequestId === request?.id)
            submitted =
              snapshot === undefined
                ? null
                : {
                    overallComment: snapshot.overallComment,
                    scores: snapshot.scores.map((row) => ({
                      criterionId: row.criterionId,
                      criterionName: criterionName(row.criterionId),
                      gradeLabel: row.gradeLabel,
                      score: row.score,
                      comment: row.comment,
                    })),
                  }
          }
          items.push({
            evaluationId: evaluation.id,
            projectVendorId: evaluation.projectVendorId,
            vendorName: vendor === undefined ? '(알 수 없음)' : vendorNameOf(db, vendor),
            status: evaluation.status,
            submittedAt: evaluation.submittedAt,
            filled: filledCount(db, evaluation, leaves),
            submitted,
          })

          for (const request of db.changeRequests) {
            if (request.evaluationId !== evaluation.id || (request.status !== 'REQUESTED' && request.status !== 'APPROVED')) continue
            request.status = 'CANCELLED'
            request.completedAt = now
            cancelledRequestCount += 1
          }
          // 평가표 행은 변경 요청 기록이 가리키므로 지우지 않고 처음 상태로 되돌린다.
          db.scores = db.scores.filter((row) => row.evaluationId !== evaluation.id)
          evaluation.status = 'DRAFT'
          evaluation.overallComment = null
          evaluation.savedAt = null
          evaluation.submittedAt = null
          evaluation.submitCount = 0
        }
        if (items.length === 0) fail('CONFLICT', '이 위원이 입력한 평가가 없어 초기화할 것이 없습니다.')
        projectEvaluator.submittedAt = null

        const reset: EvaluationReset = {
          id: nextId(db, 'evaluationResets'),
          projectId: project.id,
          projectEvaluatorId: projectEvaluator.id,
          evaluatorName: userName(db, projectEvaluator.userId),
          reason: reason.trim(),
          items,
          resetBy: me.id,
          resetAt: now,
        }
        db.evaluationResets.push(reset)
        audit(ctx, db, me, 'EVALUATION_RESET', {
          projectId: project.id,
          entityType: 'evaluation_resets',
          entityId: reset.id,
          after: {
            evaluatorName: reset.evaluatorName,
            reason: reset.reason,
            vendors: items.map((item) => ({ vendorName: item.vendorName, status: item.status })),
            cancelledRequestCount,
          },
        })
        return resetView(db, reset)
      })
    },

    async listEvaluationResets(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db).project(projectId)
      return db.evaluationResets
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => b.id - a.id)
        .map((row) => resetView(db, row))
    },

    async confirmResults(projectId, adjustments) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', '이미 결과가 확정된 사업입니다.')
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업만 결과를 확정할 수 있습니다.')

        const result = computeAggregate(db, project)
        const failed = confirmChecks(db, project, result).filter((item) => !item.ok)
        if (failed.length > 0) {
          fail('CHECK_FAILED', `확정 전 점검에서 ${failed.length}건이 통과하지 못해 결과를 확정할 수 없습니다.`, failed)
        }

        // 관리자 조정(동점 순위 지정, 협상적격 조정)을 검사한다.
        const rows = result.vendors
        const adjustmentByVendor = new Map<Id, ConfirmAdjustment>()
        for (const adjustment of adjustments ?? []) {
          const row = rows.find((item) => item.projectVendorId === adjustment.projectVendorId)
          if (row === undefined) fail('VALIDATION', '집계 대상이 아닌 업체가 조정 목록에 들어 있습니다.')
          if (adjustmentByVendor.has(row.projectVendorId)) fail('VALIDATION', `${row.vendorName}의 조정이 두 번 들어 있습니다.`)
          if (adjustment.rank === undefined && adjustment.isNegotiationEligible === undefined) continue
          if (isBlank(adjustment.note)) fail('VALIDATION', `${row.vendorName}의 순위나 협상적격 여부를 지정한 사유를 적어 주세요.`)
          if (adjustment.rank !== undefined && !row.tied) {
            fail('VALIDATION', `${row.vendorName}은(는) 동점이 아니어서 순위를 지정할 수 없습니다.`)
          }
          adjustmentByVendor.set(row.projectVendorId, adjustment)
        }
        const tiedGroups = new Map<number, VendorAggregate[]>()
        for (const row of rows) {
          if (!row.tied || row.rank === null) continue
          tiedGroups.set(row.rank, [...(tiedGroups.get(row.rank) ?? []), row])
        }
        for (const [rank, group] of tiedGroups) {
          const names = group.map((row) => row.vendorName).join(', ')
          const assigned = group.map((row) => adjustmentByVendor.get(row.projectVendorId)?.rank)
          if (assigned.some((value) => value === undefined)) {
            fail('VALIDATION', `동점으로 순위가 갈리지 않은 업체가 있습니다(${names}). 업체마다 순위를 지정하고 사유를 적어 주세요.`)
          }
          const wanted = group.map((_, index) => rank + index)
          const sorted = [...(assigned as number[])].sort((a, b) => a - b)
          if (sorted.some((value, index) => value !== wanted[index])) {
            fail('VALIDATION', `동점인 업체(${names})의 순위는 ${wanted[0]}위부터 ${wanted[wanted.length - 1]}위까지를 겹치지 않게 지정해 주세요.`)
          }
        }

        const finalRows = rows.map((row) => {
          const adjustment = adjustmentByVendor.get(row.projectVendorId)
          return {
            row,
            rank: adjustment?.rank ?? (row.rank as number),
            eligible: adjustment?.isNegotiationEligible ?? row.isNegotiationEligible,
            note: adjustment === undefined ? null : clean(adjustment.note),
          }
        })
        // 협상순위는 조정이 끝난 순위로 협상적격 업체만 놓고 다시 매긴다.
        const eligibleOrder = finalRows.filter((item) => item.eligible).sort((a, b) => a.rank - b.rank)

        // 그 시점의 평가기준, 집계 설정, 업체별 결과를 결과 버전으로 저장한다.
        const previous = db.resultVersions.filter((row) => row.projectId === projectId)
        const version: ResultVersion = {
          id: nextId(db, 'resultVersions'),
          projectId,
          versionNo: Math.max(0, ...previous.map((row) => row.versionNo)) + 1,
          status: 'CONFIRMED',
          settingsSnapshot: clone({
            settings: settingsOf(project),
            criteria: projectCriteria(db, projectId),
            gradeLevels: projectGradeLevels(db, projectId),
            estimatedPrice: project.estimatedPrice,
            budgetAmount: project.budgetAmount,
          }),
          evaluatorCount: result.evaluatorCount,
          confirmedBy: me.id,
          confirmedAt: ctx.iso(),
          cancelledBy: null,
          cancelledAt: null,
          cancelReason: null,
        }
        db.resultVersions.push(version)
        db.resultExtras.push({
          resultVersionId: version.id,
          // 확정한 뒤 업체, 계정, 부서의 이름을 고쳐도 이 버전의 보고서는 확정 시점의 이름으로 나온다.
          ...clone(projectParties(db, project)),
          confirmedByName: me.name,
          formulaChangerNames: Object.fromEntries(
            db.priceFormulaChanges.filter((row) => row.projectId === projectId).map((row) => [String(row.changedBy), userName(db, row.changedBy)]),
          ),
          qualMax: result.qualMax,
          quantMax: result.quantMax,
          techMax: result.techMax,
          priceMax: result.priceMax,
          trimApplied: result.trimApplied,
          notices: [...result.notices],
        })
        for (const item of finalRows) {
          const negotiationRank = item.eligible ? eligibleOrder.indexOf(item) + 1 : null
          const detail: VendorAggregate = clone({
            ...item.row,
            rank: item.rank,
            isNegotiationEligible: item.eligible,
            negotiationRank,
          })
          db.resultItems.push({
            id: nextId(db, 'resultItems'),
            resultVersionId: version.id,
            projectVendorId: item.row.projectVendorId,
            qualScore: item.row.qualScore,
            quantScore: item.row.quantScore,
            techScore: item.row.techScore,
            priceScore: item.row.priceScore as number,
            totalScore: item.row.totalScore as number,
            rank: item.rank,
            isNegotiationEligible: item.eligible,
            negotiationRank,
            adjustNote: item.note,
            detail,
            negotiationStatus: item.eligible ? 'WAITING' : null,
            negotiationNote: null,
          })
        }

        project.status = 'CONFIRMED'
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'RESULT_CONFIRM', {
          projectId,
          entityType: 'result_versions',
          entityId: version.id,
          after: {
            versionNo: version.versionNo,
            // 순위·협상적격을 손으로 조정했으면 그 내용도 남긴다.
            adjustments: finalRows
              .filter((item) => item.note !== null)
              .map((item) => ({ vendorName: item.row.vendorName, rank: item.rank, isNegotiationEligible: item.eligible, note: item.note })),
            results: finalRows.map((item) => ({ vendorName: item.row.vendorName, totalScore: item.row.totalScore, rank: item.rank })),
          },
        })
        return resultsView(db, project)
      })
    },

    async cancelConfirm(projectId, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        const confirmed = confirmedVersionOf(db, projectId)
        if (project.status !== 'CONFIRMED' || confirmed === null) fail('CONFLICT', '확정된 사업이 아니어서 확정을 취소할 수 없습니다.')
        if (isBlank(reason)) fail('VALIDATION', '확정을 취소하는 사유를 적어 주세요.')
        // 버전은 지우지 않고 취소 상태로 남긴다. 다시 확정하면 다음 번호의 버전이 생긴다.
        confirmed.version.status = 'CANCELLED'
        confirmed.version.cancelledBy = me.id
        confirmed.version.cancelledAt = ctx.iso()
        confirmed.version.cancelReason = reason.trim()
        project.status = 'OPEN'
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'RESULT_CANCEL', {
          projectId,
          entityType: 'result_versions',
          entityId: confirmed.version.id,
          after: { versionNo: confirmed.version.versionNo, reason: confirmed.version.cancelReason },
        })
        return resultsView(db, project)
      })
    },

    async updateNegotiation(resultItemId, input) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const { item, version } = scope.resultItem(resultItemId)
        if (version.status !== 'CONFIRMED') fail('CONFLICT', '취소된 확정 버전에는 협상 진행을 기록할 수 없습니다.')
        if (!item.isNegotiationEligible) fail('CONFLICT', '협상적격이 아닌 업체에는 협상 진행을 기록할 수 없습니다.')
        if (!NEGOTIATION_STATUSES.includes(input?.status)) fail('VALIDATION', '협상 진행 상태를 선택해 주세요.')
        const before = { negotiationStatus: item.negotiationStatus, negotiationNote: item.negotiationNote }
        // 확정 결과에서 바꿀 수 있는 것은 이 두 컬럼뿐이다.
        item.negotiationStatus = input.status
        item.negotiationNote = clean(input.note)
        audit(ctx, db, me, 'NEGOTIATION_UPDATE', {
          projectId: version.projectId,
          entityType: 'result_items',
          entityId: item.id,
          before,
          after: { vendorName: item.detail.vendorName, negotiationStatus: item.negotiationStatus, negotiationNote: item.negotiationNote },
        })
        return clone(item)
      })
    },
  }
}

export function createChangeRequestApi(ctx: Ctx): ChangeRequestApi {
  function review(requestId: Id, comment: string, approve: boolean) {
    return ctx.write((db) => {
      const scope = requireAdmin(ctx, db)
      const { me } = scope
      const { request, evaluation, project } = scope.changeRequest(requestId)
      if (request.status !== 'REQUESTED') fail('CONFLICT', '이미 처리된 변경 요청입니다.')
      if (request.requestedBy === me.id) {
        fail('FORBIDDEN', '본인이 등록한 변경 요청은 직접 승인하거나 반려할 수 없습니다. 다른 관리자가 처리해야 합니다.')
      }
      if (isBlank(comment)) fail('VALIDATION', approve ? '승인하는 검토 의견을 적어 주세요.' : '반려하는 사유를 적어 주세요.')
      if (approve) {
        if (project.status === 'CONFIRMED') {
          fail('CONFLICT', '결과가 확정된 사업입니다. 변경 요청을 승인하려면 먼저 확정을 취소하세요.')
        }
        if (evaluation.status !== 'SUBMITTED') fail('CONFLICT', '제출 상태의 평가가 아니어서 승인할 수 없습니다.')
        // 승인 시점의 점수를 보관한다. 다시 제출할 때 이 값과 달라진 것만 변경이력에 남긴다.
        const grades = projectGradeLevels(db, project.id)
        db.reopenSnapshots.push({
          changeRequestId: request.id,
          overallComment: evaluation.overallComment,
          scores: scoresOf(db, evaluation.id).map((row) => ({
            criterionId: row.criterionId,
            gradeLevelId: row.gradeLevelId,
            gradeLabel: grades.find((grade) => grade.id === row.gradeLevelId)?.label ?? null,
            score: row.score,
            comment: row.comment,
          })),
        })
        evaluation.status = 'REOPENED'
      }
      request.status = approve ? 'APPROVED' : 'REJECTED'
      request.reviewedBy = me.id
      request.reviewComment = comment.trim()
      request.reviewedAt = ctx.iso()
      audit(ctx, db, me, approve ? 'CHANGE_REQUEST_APPROVE' : 'CHANGE_REQUEST_REJECT', {
        projectId: project.id,
        entityType: 'change_requests',
        entityId: request.id,
        after: { evaluationId: evaluation.id, reviewComment: request.reviewComment },
      })
      return changeRequestView(db, request, 'ADMIN')
    })
  }

  return {
    async listChangeRequests(filter) {
      const db = ctx.read()
      const me = requireUser(ctx, db)
      let visible: ChangeRequest[]
      if (isAdminRole(me.role)) {
        const scope = requireAdmin(ctx, db)
        if (filter?.projectId !== undefined) scope.project(filter.projectId)
        visible = scope.changeRequests()
      } else {
        // 평가위원에게는 본인 평가에 대한 요청만, 제외되지 않았고 게시 중인 사업의 것만 내려보낸다.
        visible = changeRequestsOf(
          db,
          db.projectEvaluators.filter((row) => row.userId === me.id),
        )
      }
      const inProject = filter?.projectId === undefined ? null : projectEvaluationIds(db, filter.projectId)
      return visible
        .filter(
          (row) => (filter?.status === undefined || row.status === filter.status) && (inProject === null || inProject.has(row.evaluationId)),
        )
        .sort((a, b) => b.id - a.id)
        .map((row) => changeRequestView(db, row, isAdminRole(me.role) ? 'ADMIN' : 'EVALUATOR'))
    },

    async createChangeRequest(evaluationId, reason) {
      return ctx.write((db) => {
        const me = requireUser(ctx, db)
        const byAdmin = isAdminRole(me.role)
        const findMine = () => {
          const evaluation = db.evaluations.find((row) => row.id === evaluationId)
          const projectEvaluator = db.projectEvaluators.find((row) => row.id === evaluation?.projectEvaluatorId)
          const projectVendor = db.projectVendors.find((row) => row.id === evaluation?.projectVendorId)
          const project = db.projects.find((row) => row.id === projectEvaluator?.projectId)
          // 평가위원은 본인 평가에 대해서만 요청할 수 있다. 남의 평가는 있는지조차 알려주지 않는다.
          if (!evaluation || !projectVendor || !project || projectEvaluator?.userId !== me.id) {
            fail('FORBIDDEN', '본인의 평가에 대해서만 변경을 요청할 수 있습니다.')
          }
          return { evaluation, projectEvaluator, projectVendor, project }
        }
        const { evaluation, projectEvaluator, projectVendor, project } = byAdmin ? requireAdmin(ctx, db).evaluation(evaluationId) : findMine()
        if (!byAdmin && !project.isPublished) fail('CONFLICT', SUSPENDED_MESSAGE)
        if (isBlank(reason)) fail('VALIDATION', '변경을 요청하는 사유를 적어 주세요.')
        if (projectEvaluator.status !== 'ACTIVE' || projectVendor.status !== 'ACTIVE') {
          fail('CONFLICT', '제외된 위원이나 제외된 업체의 평가는 변경을 요청할 수 없습니다.')
        }
        if (byAdmin && project.status !== 'OPEN') {
          fail('CONFLICT', '평가중인 사업에서만 변경 요청을 등록할 수 있습니다. 확정된 사업이면 먼저 확정을 취소하세요.')
        }
        if (db.changeRequests.some((row) => row.evaluationId === evaluationId && (row.status === 'REQUESTED' || row.status === 'APPROVED'))) {
          fail('CONFLICT', '이 평가에는 이미 진행 중인 변경 요청이 있습니다. 처리가 끝난 뒤에 다시 요청해 주세요.')
        }
        if (evaluation.status !== 'SUBMITTED') fail('CONFLICT', '최종제출한 평가에 대해서만 변경을 요청할 수 있습니다.')
        const request: ChangeRequest = {
          id: nextId(db, 'changeRequests'),
          evaluationId,
          requestedBy: me.id,
          reason: reason.trim(),
          status: 'REQUESTED',
          requestedAt: ctx.iso(),
          reviewedBy: null,
          reviewComment: null,
          reviewedAt: null,
          completedAt: null,
        }
        db.changeRequests.push(request)
        audit(ctx, db, me, 'CHANGE_REQUEST_CREATE', {
          projectId: project.id,
          entityType: 'change_requests',
          entityId: request.id,
          after: { evaluationId, evaluatorName: userName(db, projectEvaluator.userId), vendorName: vendorNameOf(db, projectVendor), reason: request.reason },
        })
        return changeRequestView(db, request, byAdmin ? 'ADMIN' : 'EVALUATOR')
      })
    },

    async approveChangeRequest(requestId, comment) {
      return review(requestId, comment, true)
    },

    async rejectChangeRequest(requestId, comment) {
      return review(requestId, comment, false)
    },
  }
}

export function createReportApi(ctx: Ctx): AdminReportApi {
  return {
    async getEvaluationSheets(projectId, filter) {
      const db = ctx.read()
      const project = requireAdmin(ctx, db).project(projectId)
      // 제외된 위원·업체의 평가표는 그 위원이나 업체를 직접 고른 경우에만 준다.
      const evaluators = new Map(projectEvaluatorsOf(db, projectId).map((row) => [row.id, row]))
      const vendors = new Map(projectVendorsOf(db, projectId).map((row) => [row.id, row]))
      return db.evaluations
        .filter((row) => {
          const evaluator = evaluators.get(row.projectEvaluatorId)
          const vendor = vendors.get(row.projectVendorId)
          // 제출된 평가표만. 작성 중이거나 재평가 중인 평가는 관리자에게 주지 않는다.
          if (row.status !== 'SUBMITTED' || evaluator === undefined || vendor === undefined) return false
          if (filter?.projectEvaluatorId !== undefined) {
            if (row.projectEvaluatorId !== filter.projectEvaluatorId) return false
          } else if (evaluator.status !== 'ACTIVE') return false
          if (filter?.projectVendorId !== undefined) {
            if (row.projectVendorId !== filter.projectVendorId) return false
          } else if (vendor.status !== 'ACTIVE') return false
          return true
        })
        .sort(
          (a, b) =>
            a.projectEvaluatorId - b.projectEvaluatorId ||
            (vendors.get(a.projectVendorId)?.orderNo ?? 0) - (vendors.get(b.projectVendorId)?.orderNo ?? 0),
        )
        .map((row) => evaluationSheet(db, project, row))
    },

    async getReportData(projectId): Promise<ReportData> {
      const db = ctx.read()
      const project = requireAdmin(ctx, db).project(projectId)
      const confirmed = project.status === 'CONFIRMED' ? confirmedVersionOf(db, projectId) : null
      const snapshot = confirmed?.version.settingsSnapshot ?? null
      // 확정 상태면 부서, 위원, 업체의 이름도 확정할 때 저장한 값으로 낸다.
      const extra = confirmedExtraOf(db, project)
      const parties = extra ?? projectParties(db, project)
      return {
        project: clone(project),
        // 확정 상태면 확정할 때 저장한 평가기준과 결과로 만든다.
        criteria: clone(snapshot?.criteria ?? projectCriteria(db, projectId)),
        gradeLevels: clone(snapshot?.gradeLevels ?? projectGradeLevels(db, projectId)),
        departmentName: parties.departmentName,
        evaluators: clone(parties.evaluators),
        vendors: clone(parties.vendors),
        aggregate: confirmed !== null ? aggregateOfVersion(db, confirmed.version, confirmed.items) : computeAggregate(db, project),
        confirmed:
          confirmed === null
            ? null
            : clone({ version: confirmed.version, items: confirmed.items, confirmedByName: extra?.confirmedByName ?? userName(db, confirmed.version.confirmedBy) }),
        priceFormulaText: describePriceFormula(snapshot !== null ? snapshot.settings.priceFormula : project.priceFormula),
        // 보고서에는 일어난 순서대로 싣는다.
        priceFormulaChanges: db.priceFormulaChanges
          .filter((row) => row.projectId === projectId)
          .sort((a, b) => a.id - b.id)
          .map((row) => ({
            ...clone(row),
            changedByName: extra?.formulaChangerNames[String(row.changedBy)] ?? userName(db, row.changedBy),
          })),
      }
    },

    async logExport(projectId, kind, format) {
      ctx.write((db) => {
        const me = requireUser(ctx, db)
        if (!['EVALUATION_SHEET', 'TALLY', 'RESULT_REPORT'].includes(kind) || !['PDF', 'XLSX'].includes(format)) {
          fail('VALIDATION', '출력할 문서의 종류와 형식을 선택해 주세요.')
        }
        if (!isAdminRole(me.role)) {
          // 배정되지 않았거나 준비 중인 사업은 없는 사업과 똑같이 답한다.
          const { project, projectEvaluator } = myAssignment(db, me, projectId)
          if (projectEvaluator.status !== 'ACTIVE') fail('FORBIDDEN', '이 사업의 평가에서 제외되었습니다. 담당자에게 문의해 주세요.')
          if (!project.isPublished) fail('CONFLICT', SUSPENDED_MESSAGE)
          // 평가위원은 최종제출한 본인 평가표만 출력할 수 있다.
          const submitted = db.evaluations.some((row) => row.projectEvaluatorId === projectEvaluator.id && row.status === 'SUBMITTED')
          if (kind !== 'EVALUATION_SHEET' || !submitted) {
            fail('FORBIDDEN', '평가위원은 최종제출한 본인 평가표만 출력할 수 있습니다.')
          }
        } else {
          const project = requireAdmin(ctx, db).project(projectId)
          if (project.status === 'DRAFT') fail('CONFLICT', '평가를 개시한 뒤에 출력할 수 있습니다.')
          if (kind === 'RESULT_REPORT' && project.status !== 'CONFIRMED') {
            fail('CONFLICT', '결과보고서는 결과를 확정한 뒤에 출력할 수 있습니다.')
          }
        }
        audit(ctx, db, me, 'EXPORT', { projectId, entityType: 'projects', entityId: projectId, after: { kind, format } })
      })
    },

    async logAuditExport() {
      ctx.write((db) => {
        const { me } = requireSystemAdmin(ctx, db)
        audit(ctx, db, me, 'EXPORT', { entityType: 'audit_logs', after: { kind: 'AUDIT_LOG', format: 'XLSX' } })
      })
    },

    async listAuditLogs(filter) {
      const db = ctx.read()
      requireSystemAdmin(ctx, db)
      const from = filter?.from ? Date.parse(filter.from) : Number.NaN
      const to = filter?.to ? Date.parse(filter.to) : Number.NaN
      return clone(
        db.auditLogs
          .filter((row) => {
            if (filter?.projectId !== undefined && row.projectId !== filter.projectId) return false
            if (filter?.actorId !== undefined && row.actorId !== filter.actorId) return false
            if (filter?.action !== undefined && row.action !== filter.action) return false
            const at = Date.parse(row.createdAt)
            if (!Number.isNaN(from) && at < from) return false
            if (!Number.isNaN(to) && at > to) return false
            return true
          })
          .reverse(),
      )
    },
  }
}
