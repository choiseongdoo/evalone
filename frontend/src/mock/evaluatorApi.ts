/**
 * 평가위원: 내 평가, 서약, 점수 입력, 최종제출(EvaluatorApi).
 * 모든 함수는 로그인한 위원 본인의 배정과 평가만 다룬다. 다른 위원의 것은 볼 수도 고칠 수도 없다.
 */
import type { EvaluatorApi, MyProjectCard } from '../api/contract'
import { gradeScoreOf } from '../domain/scoring'
import type { Evaluation, Id, Project, ProjectEvaluator, ProjectVendor } from '../domain/types'
import {
  activeVendors,
  audit,
  clean,
  decimalsOf,
  evaluatorStep,
  fail,
  findEvaluation,
  isFilledIn,
  myAssignment,
  myProjectView,
  pendingResetAt,
  pledgeStateOf,
  projectGradeLevels,
  qualLeavesOf,
  requireEvaluator,
  scoresOf,
  submitChecks,
  SUSPENDED_MESSAGE,
  validPledges,
  vendorNameOf,
} from './core'
import type { Ctx } from './core'
import { nextId } from './store'
import type { Db, UserRow } from './store'

/** 마지막 접속 시각을 이 간격보다 자주 고쳐 쓰지 않는다(탭끼리 서로 다시 읽게 만드는 일을 막는다). */
const LAST_SEEN_INTERVAL_MS = 60_000

function touch(ctx: Ctx, db: Db, projectEvaluatorId: Id): void {
  db.lastSeen[String(projectEvaluatorId)] = ctx.iso()
}

/** 제외된 위원은 서약, 입력, 점검, 제출을 할 수 없다. 관리자가 게시를 중지한 동안에는 아무도 할 수 없다. */
function requireActive(project: Project, projectEvaluator: ProjectEvaluator): void {
  if (projectEvaluator.status !== 'ACTIVE') fail('FORBIDDEN', '이 사업의 평가에서 제외되었습니다. 담당자에게 문의해 주세요.')
  if (!project.isPublished) fail('CONFLICT', SUSPENDED_MESSAGE)
}

/**
 * 평가를 입력하거나 제출할 수 있는 상태인지 본다.
 * 사업이 평가중이고 게시되어 있고, 위원이 제외되지 않았고, 서약 두 가지를 모두 냈고, 이해충돌 신고가 없어야 한다.
 */
function requireEvaluable(db: Db, project: Project, projectEvaluator: ProjectEvaluator): void {
  requireActive(project, projectEvaluator)
  if (project.status === 'CONFIRMED') fail('CONFLICT', '평가 결과가 확정되어 더 이상 입력하거나 제출할 수 없습니다.')
  if (project.status !== 'OPEN') fail('CONFLICT', '아직 평가가 시작되지 않았습니다.')
  const state = pledgeStateOf(db, projectEvaluator.id)
  if (state === 'CONFLICT') {
    fail('CONFLICT', '이해충돌 "해당 있음"으로 제출되어 평가를 진행할 수 없습니다. 담당자가 확인하고 있습니다.')
  }
  if (state !== 'DONE') fail('CONFLICT', '보안서약서와 이해충돌 확인서를 먼저 제출해야 평가할 수 있습니다.')
}

/** 초기화하기 전의 화면에서 보낸 저장인지 본다. */
function requireSameReset(db: Db, projectEvaluator: ProjectEvaluator, resetAt: string | null | undefined): void {
  if (resetAt !== undefined && resetAt !== pendingResetAt(db, projectEvaluator)) {
    fail('CONFLICT', '담당자가 평가를 초기화했습니다. 화면을 새로 고친 뒤 처음부터 다시 평가해 주세요.')
  }
}

/** 입력 대상 평가표를 찾거나(없으면 만든다) 수정할 수 있는 상태인지 본다. */
function editableEvaluation(ctx: Ctx, db: Db, projectEvaluator: ProjectEvaluator, projectVendor: ProjectVendor): Evaluation {
  let evaluation = findEvaluation(db, projectEvaluator.id, projectVendor.id)
  if (evaluation === undefined) {
    // "미시작"은 행이 없는 것이다. 처음 입력할 때 만든다.
    evaluation = {
      id: nextId(db, 'evaluations'),
      projectEvaluatorId: projectEvaluator.id,
      projectVendorId: projectVendor.id,
      status: 'DRAFT',
      overallComment: null,
      savedAt: null,
      submittedAt: null,
      submitCount: 0,
    }
    db.evaluations.push(evaluation)
  }
  if (evaluation.status === 'SUBMITTED') {
    fail('CONFLICT', '최종제출한 평가는 고칠 수 없습니다. 고쳐야 하면 변경 요청을 해 주세요.')
  }
  evaluation.savedAt = ctx.iso()
  return evaluation
}

function myVendor(db: Db, project: Project, projectVendorId: Id): ProjectVendor {
  const projectVendor = activeVendors(db, project.id).find((row) => row.id === projectVendorId)
  if (projectVendor === undefined) fail('NOT_FOUND', '평가할 업체를 찾을 수 없습니다. 제외된 업체일 수 있습니다.')
  return projectVendor
}

export function createEvaluatorApi(ctx: Ctx): EvaluatorApi {
  function scope(db: Db, projectId: Id): { me: UserRow; project: Project; projectEvaluator: ProjectEvaluator } {
    const me = requireEvaluator(ctx, db)
    return { me, ...myAssignment(db, me, projectId) }
  }

  return {
    async listMyProjects() {
      const db = ctx.read()
      const me = requireEvaluator(ctx, db)
      const cards: MyProjectCard[] = []
      for (const projectEvaluator of db.projectEvaluators.filter((row) => row.userId === me.id)) {
        const project = db.projects.find((row) => row.id === projectEvaluator.projectId)
        // 준비 중인 사업은 평가위원에게 보이지 않는다.
        if (project === undefined || project.status === 'DRAFT') continue
        const step = evaluatorStep(db, project, projectEvaluator)
        const vendors = step === 'EXCLUDED' || step === 'SUSPENDED' ? [] : activeVendors(db, project.id)
        const leaves = qualLeavesOf(db, project.id)
        cards.push({
          projectId: project.id,
          projectName: project.name,
          evalAt: project.evalAt,
          evalPlace: project.evalPlace,
          projectStatus: project.status,
          step,
          vendorCount: vendors.length,
          completedVendorCount: vendors.filter((vendor) =>
            isFilledIn(db, project, findEvaluation(db, projectEvaluator.id, vendor.id), leaves),
          ).length,
          submittedAt: projectEvaluator.submittedAt,
        })
      }
      return cards.sort((a, b) => b.projectId - a.projectId)
    },

    async getMyProject(projectId) {
      const db = ctx.read()
      const { project, projectEvaluator } = scope(db, projectId)
      // 진행현황의 "최근 접속"을 위해 가끔 접속 시각을 남긴다. 화면에는 변경을 알리지 않는다.
      const seen = Date.parse(db.lastSeen[String(projectEvaluator.id)] ?? '')
      if (projectEvaluator.status === 'ACTIVE' && !(ctx.now().getTime() - seen < LAST_SEEN_INTERVAL_MS)) {
        ctx.write((fresh) => touch(ctx, fresh, projectEvaluator.id), { silent: true })
      }
      return myProjectView(db, project, projectEvaluator)
    },

    async signPledge(projectId, pledgeType, input) {
      return ctx.write((db) => {
        const { me, project, projectEvaluator } = scope(db, projectId)
        requireActive(project, projectEvaluator)
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업에서만 서약서를 제출할 수 있습니다.')
        if (pledgeType !== 'SECURITY' && pledgeType !== 'CONFLICT') fail('VALIDATION', '서약서의 종류가 올바르지 않습니다.')
        const template = db.pledgeTemplates.find((row) => row.pledgeType === pledgeType && row.isActive)
        if (template === undefined) fail('CONFLICT', '서약서 양식이 등록되어 있지 않습니다. 담당자에게 문의해 주세요.')
        // 위원이 읽지 않은 문안에 동의한 것으로 저장하지 않는다.
        if (input?.templateId !== template.id) {
          fail('CONFLICT', '서약서 양식이 새로 바뀌었습니다. 화면을 새로 고쳐 바뀐 내용을 읽은 뒤 다시 제출해 주세요.')
        }
        if (validPledges(db, projectEvaluator.id).some((row) => row.pledgeType === pledgeType)) {
          fail('CONFLICT', '이미 제출한 서약서입니다.')
        }
        // 한글 자모가 풀어져 들어와도(NFD) 같은 이름으로 본다.
        if (String(input?.signerName ?? '').trim().normalize('NFC') !== me.name.normalize('NFC')) {
          fail('VALIDATION', '입력한 성명이 계정의 성명과 다릅니다. 성명을 정확히 입력해 주세요.')
        }
        let hasConflict: boolean | null = null
        let conflictDetail: string | null = null
        if (pledgeType === 'CONFLICT') {
          if (typeof input.hasConflict !== 'boolean') fail('VALIDATION', '이해충돌 "해당 없음" 또는 "해당 있음"을 선택해 주세요.')
          hasConflict = input.hasConflict
          if (hasConflict) {
            conflictDetail = clean(input.conflictDetail)
            if (conflictDetail === null) fail('VALIDATION', '"해당 있음"을 고르셨습니다. 어떤 관계인지 내용을 적어 주세요.')
          }
        }
        const pledgeId = nextId(db, 'pledges')
        db.pledges.push({
          id: pledgeId,
          projectEvaluatorId: projectEvaluator.id,
          templateId: template.id,
          pledgeType,
          signerName: me.name,
          hasConflict,
          conflictDetail,
          signedAt: ctx.iso(),
          ipAddress: null,
          voidedAt: null,
        })
        touch(ctx, db, projectEvaluator.id)
        audit(ctx, db, me, 'PLEDGE_SIGN', {
          projectId,
          entityType: 'pledges',
          entityId: pledgeId,
          after: { pledgeType, templateVersion: template.version, hasConflict },
        })
        return myProjectView(db, project, projectEvaluator)
      })
    },

    async saveScore(projectId, projectVendorId, criterionId, input, resetAt) {
      return ctx.write((db) => {
        const { project, projectEvaluator } = scope(db, projectId)
        requireEvaluable(db, project, projectEvaluator)
        requireSameReset(db, projectEvaluator, resetAt)
        const projectVendor = myVendor(db, project, projectVendorId)
        const criterion = qualLeavesOf(db, projectId).find((row) => row.id === criterionId)
        if (criterion === undefined) fail('NOT_FOUND', '평가항목을 찾을 수 없습니다.')
        const evaluation = editableEvaluation(ctx, db, projectEvaluator, projectVendor)
        const max = criterion.maxScore ?? 0
        const existing = db.scores.find((row) => row.evaluationId === evaluation.id && row.criterionId === criterionId)

        // 문항의 입력 방식에 맞는 값만 본다. null이면 그 항목의 입력을 지우고, 주지 않았으면(undefined) 그대로 둔다.
        const byGrade = criterion.scoringMethod === 'GRADE'
        const given = byGrade ? input?.gradeLevelId : input?.score
        if (given === null) {
          db.scores = db.scores.filter((row) => row !== existing)
          touch(ctx, db, projectEvaluator.id)
          return myProjectView(db, project, projectEvaluator)
        }

        let gradeLevelId: Id | null = existing?.gradeLevelId ?? null
        let score: number | undefined = existing?.score
        if (given !== undefined) {
          if (byGrade) {
            const grade = projectGradeLevels(db, projectId).find((row) => row.id === given)
            if (grade === undefined) fail('VALIDATION', '고른 등급을 찾을 수 없습니다. 등급을 다시 선택해 주세요.')
            gradeLevelId = grade.id
            // 등급의 점수는 서버가 구해 넣는다(배점 × 비율, 또는 문항에 정해 둔 등급별 점수).
            const graded = gradeScoreOf(criterion, grade, project.gradeInputMode)
            if (graded === null) fail('CONFLICT', '이 문항의 등급별 점수가 정해지지 않았습니다. 담당자에게 문의해 주세요.')
            score = graded
          } else {
            if (typeof given !== 'number' || !Number.isFinite(given) || given < 0 || given > max) {
              fail('VALIDATION', `'${criterion.name}' 점수는 0점 이상 ${max}점 이하로 입력해 주세요.`)
            }
            if (decimalsOf(given) > 2) fail('VALIDATION', '점수는 소수 둘째 자리까지만 입력해 주세요.')
            gradeLevelId = null
            score = given
          }
        }
        if (score === undefined) {
          fail('VALIDATION', byGrade ? '등급을 먼저 선택한 뒤에 의견을 적어 주세요.' : '점수를 먼저 입력한 뒤에 의견을 적어 주세요.')
        }
        const comment = input?.comment === undefined ? (existing?.comment ?? null) : clean(input.comment)
        if (existing) {
          existing.gradeLevelId = gradeLevelId
          existing.score = score
          existing.comment = comment
          existing.updatedAt = ctx.iso()
        } else {
          db.scores.push({
            id: nextId(db, 'scores'),
            evaluationId: evaluation.id,
            criterionId,
            gradeLevelId,
            score,
            comment,
            updatedAt: ctx.iso(),
          })
        }
        touch(ctx, db, projectEvaluator.id)
        return myProjectView(db, project, projectEvaluator)
      })
    },

    async saveOverallComment(projectId, projectVendorId, comment, resetAt) {
      return ctx.write((db) => {
        const { project, projectEvaluator } = scope(db, projectId)
        requireEvaluable(db, project, projectEvaluator)
        requireSameReset(db, projectEvaluator, resetAt)
        const evaluation = editableEvaluation(ctx, db, projectEvaluator, myVendor(db, project, projectVendorId))
        evaluation.overallComment = clean(comment)
        touch(ctx, db, projectEvaluator.id)
        return myProjectView(db, project, projectEvaluator)
      })
    },

    async checkSubmit(projectId) {
      const db = ctx.read()
      const { project, projectEvaluator } = scope(db, projectId)
      requireActive(project, projectEvaluator)
      return submitChecks(db, project, projectEvaluator)
    },

    async submit(projectId) {
      return ctx.write((db) => {
        const { me, project, projectEvaluator } = scope(db, projectId)
        requireEvaluable(db, project, projectEvaluator)
        const vendors = activeVendors(db, projectId)
        const pending = vendors.filter((vendor) => findEvaluation(db, projectEvaluator.id, vendor.id)?.status !== 'SUBMITTED')
        if (vendors.length === 0) fail('CONFLICT', '평가할 업체가 없습니다. 담당자에게 문의해 주세요.')
        if (pending.length === 0) fail('CONFLICT', '이미 최종제출했습니다. 고쳐야 하면 변경 요청을 해 주세요.')
        const failed = submitChecks(db, project, projectEvaluator).filter((item) => !item.ok)
        if (failed.length > 0) {
          fail('CHECK_FAILED', `아직 입력하지 않은 곳이 ${failed.length}건 있어 제출할 수 없습니다. 빠진 곳을 채운 뒤 다시 제출해 주세요.`, failed)
        }

        const now = ctx.iso()
        const grades = projectGradeLevels(db, projectId)
        const gradeLabel = (id: Id | null): string | null => grades.find((row) => row.id === id)?.label ?? null
        const firstSubmit: string[] = []
        const resubmit: { vendorName: string; changeRequestId: Id | null; changeCount: number }[] = []

        for (const vendor of pending) {
          const evaluation = findEvaluation(db, projectEvaluator.id, vendor.id)
          if (evaluation === undefined) continue
          if (evaluation.status === 'REOPENED') {
            // 재평가: 승인 시점의 값과 달라진 항목만 변경이력에 남기고, 요청을 완료 처리한다.
            const request = db.changeRequests.find((row) => row.evaluationId === evaluation.id && row.status === 'APPROVED')
            const snapshot = db.reopenSnapshots.find((row) => row.changeRequestId === request?.id)
            let changeCount = 0
            if (request !== undefined && snapshot !== undefined) {
              const current = scoresOf(db, evaluation.id)
              for (const leaf of qualLeavesOf(db, projectId)) {
                const before = snapshot.scores.find((row) => row.criterionId === leaf.id)
                const after = current.find((row) => row.criterionId === leaf.id)
                const same =
                  (before?.score ?? null) === (after?.score ?? null) &&
                  (before?.gradeLevelId ?? null) === (after?.gradeLevelId ?? null) &&
                  (before?.comment ?? null) === (after?.comment ?? null)
                if (same) continue
                changeCount += 1
                db.scoreChanges.push({
                  id: nextId(db, 'scoreChanges'),
                  changeRequestId: request.id,
                  criterionId: leaf.id,
                  oldScore: before?.score ?? null,
                  newScore: after?.score ?? null,
                  oldGradeLabel: before?.gradeLabel ?? null,
                  newGradeLabel: gradeLabel(after?.gradeLevelId ?? null),
                  oldComment: before?.comment ?? null,
                  newComment: after?.comment ?? null,
                  changedBy: me.id,
                  changedAt: now,
                })
              }
              if ((snapshot.overallComment ?? null) !== (evaluation.overallComment ?? null)) {
                changeCount += 1
                db.scoreChanges.push({
                  id: nextId(db, 'scoreChanges'),
                  changeRequestId: request.id,
                  criterionId: null,
                  oldScore: null,
                  newScore: null,
                  oldGradeLabel: null,
                  newGradeLabel: null,
                  oldComment: snapshot.overallComment,
                  newComment: evaluation.overallComment,
                  changedBy: me.id,
                  changedAt: now,
                })
              }
            }
            if (request !== undefined) {
              request.status = 'COMPLETED'
              request.completedAt = now
            }
            resubmit.push({ vendorName: vendorNameOf(db, vendor), changeRequestId: request?.id ?? null, changeCount })
          } else {
            firstSubmit.push(vendorNameOf(db, vendor))
          }
          // 제출하면 잠긴다. 이후에는 변경 요청이 승인되어야만 고칠 수 있다.
          evaluation.status = 'SUBMITTED'
          evaluation.submittedAt = now
          evaluation.submitCount += 1
        }

        projectEvaluator.submittedAt ??= now
        touch(ctx, db, projectEvaluator.id)
        if (firstSubmit.length > 0) {
          audit(ctx, db, me, 'EVALUATION_SUBMIT', {
            projectId,
            entityType: 'project_evaluators',
            entityId: projectEvaluator.id,
            after: { vendors: firstSubmit },
          })
        }
        if (resubmit.length > 0) {
          audit(ctx, db, me, 'EVALUATION_RESUBMIT', {
            projectId,
            entityType: 'project_evaluators',
            entityId: projectEvaluator.id,
            after: { vendors: resubmit },
          })
        }
        return myProjectView(db, project, projectEvaluator)
      })
    },
  }
}
