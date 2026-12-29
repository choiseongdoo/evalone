/**
 * 관리자: 참가업체, 제안서, 평가위원 배정, 정량·가격 입력(AdminParticipantApi).
 * openProposal만은 평가위원도 쓴다(배정된 사업의 공개 파일만).
 */
import type { AdminParticipantApi, BaseScoresView, EvaluatorMailView } from '../api/contract'
import { evaluatorMailLink, isEmailAddress, mailTemplateProblems, mailValuesOf, renderEvaluatorMail } from '../domain/mailRules'
import { criteriaTotals, leafCriteria, manualPriceScoreOf } from '../domain/scoring'
import { canEvaluateFor, isAdminRole } from '../domain/types'
import type { EvaluatorMail, Project, ProjectEvaluator, ProjectVendor, Proposal } from '../domain/types'
import {
  audit,
  clean,
  clone,
  decimalsOf,
  departmentNameOf,
  fail,
  isBlank,
  isMoney,
  pledgeStateOf,
  priceResults,
  projectCriteria,
  projectEvaluatorView,
  projectEvaluatorsOf,
  evaluatorFileName,
  projectVendorView,
  projectVendorsOf,
  requireAdmin,
  requireUser,
  SUSPENDED_MESSAGE,
  userName,
  validPledges,
  vendorNameOf,
} from './core'
import type { Ctx } from './core'
import { randomToken, readBlobBytes, sha256Hex } from './crypto'
import { regenerateSampleProposal } from './seed'
import { nextId } from './store'
import type { Db } from './store'

/** 올릴 수 있는 제안서 파일의 최대 크기 */
const MAX_FILE_BYTES = 50 * 1024 * 1024

const DRAFT_ONLY_VENDORS = '평가가 시작된 뒤에는 참가업체와 제안서를 바꿀 수 없습니다. 업체를 빼야 하면 제외 처리를 하세요.'
const CONFIRMED_LOCK = '결과가 확정된 사업은 바꿀 수 없습니다. 바꿔야 하면 먼저 확정을 취소하세요.'

function mailView(db: Db, mail: EvaluatorMail): EvaluatorMailView {
  const projectEvaluator = db.projectEvaluators.find((row) => row.id === mail.projectEvaluatorId)
  return {
    mail: clone(mail),
    evaluatorName: userName(db, projectEvaluator?.userId ?? null),
    sentByName: userName(db, mail.sentBy),
  }
}

function baseScoresView(db: Db, project: Project): BaseScoresView {
  const leaves = leafCriteria(projectCriteria(db, project.id))
  const priceCriterion = leaves.find((row) => row.evalType === 'PRICE') ?? null
  const formula = project.priceFormula
  const results =
    priceCriterion !== null && formula !== null && formula.mode === 'FORMULA'
      ? new Map(priceResults(db, project, formula).map((row) => [row.key, row]))
      : null
  return {
    project: clone(project),
    quantCriteria: clone(leaves.filter((row) => row.evalType === 'QUANT')),
    priceCriterion: clone(priceCriterion),
    vendors: projectVendorsOf(db, project.id).map((projectVendor) => {
      const base = {
        projectVendor: clone(projectVendor),
        vendorName: vendorNameOf(db, projectVendor),
        quantScores: clone(db.quantScores.filter((row) => row.projectVendorId === projectVendor.id)),
      }
      // 가격 항목이 없거나 제외된 업체는 가격점수를 계산하지 않는다.
      if (priceCriterion === null || projectVendor.status !== 'ACTIVE') {
        return { ...base, priceScore: null, priceError: null, priceTrace: null }
      }
      if (formula === null) {
        return { ...base, priceScore: null, priceError: '가격 산식이 정해지지 않았습니다. 평가기준에서 가격 산식을 저장하세요.', priceTrace: null }
      }
      if (formula.mode === 'MANUAL') {
        const { score, error } = manualPriceScoreOf(projectVendor.manualPriceScore, priceCriterion.maxScore ?? 0, project)
        return { ...base, priceScore: score, priceError: error, priceTrace: null }
      }
      const result = results?.get(projectVendor.id)
      return {
        ...base,
        priceScore: result?.score ?? null,
        priceError: result === undefined ? '가격점수를 계산할 수 없습니다.' : result.error,
        // 범위 밖이어서 계산 불가인 경우에도 계산 과정을 보여준다.
        priceTrace: result?.trace ?? null,
      }
    }),
  }
}

export function createParticipantApi(ctx: Ctx): AdminParticipantApi {
  return {
    async listProjectVendors(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db).project(projectId)
      return projectVendorsOf(db, projectId).map((row) => projectVendorView(db, row))
    },

    async addProjectVendor(projectId, vendorId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const project = scope.project(projectId)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        const vendor = db.vendors.find((row) => row.id === vendorId)
        if (vendor === undefined) fail('NOT_FOUND', '업체를 찾을 수 없습니다.')
        const existing = projectVendorsOf(db, projectId)
        if (existing.some((row) => row.vendorId === vendorId)) fail('CONFLICT', `${vendor.name}은(는) 이미 이 사업의 참가업체입니다.`)
        const row: ProjectVendor = {
          id: nextId(db, 'projectVendors'),
          projectId,
          vendorId,
          orderNo: Math.max(0, ...existing.map((item) => item.orderNo)) + 1,
          bidPrice: null,
          manualPriceScore: null,
          manualPriceBasis: null,
          status: 'ACTIVE',
          excludeReason: null,
        }
        db.projectVendors.push(row)
        audit(ctx, db, scope.me, 'PROJECT_VENDOR_ADD', { projectId, entityType: 'project_vendors', entityId: row.id, after: { vendorName: vendor.name } })
        return projectVendorView(db, row)
      })
    },

    async removeProjectVendor(projectVendorId) {
      const removed = ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor: row, project } = scope.projectVendor(projectVendorId)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        const proposals = db.proposals.filter((item) => item.projectVendorId === row.id)
        db.proposals = db.proposals.filter((item) => item.projectVendorId !== row.id)
        db.quantScores = db.quantScores.filter((item) => item.projectVendorId !== row.id)
        db.projectVendors = db.projectVendors.filter((item) => item.id !== row.id)
        // 남은 업체의 평가 순서를 1부터 다시 매긴다.
        projectVendorsOf(db, project.id).forEach((item, index) => {
          item.orderNo = index + 1
        })
        audit(ctx, db, scope.me, 'PROJECT_VENDOR_REMOVE', {
          projectId: project.id,
          entityType: 'project_vendors',
          entityId: row.id,
          before: { vendorName: vendorNameOf(db, row), proposalCount: proposals.length },
        })
        return proposals.map((item) => item.storedName)
      })
      await Promise.all(removed.map((storedName) => ctx.files.delete(storedName).catch(() => undefined)))
    },

    async reorderProjectVendors(projectId, projectVendorIds) {
      return ctx.write((db) => {
        const project = requireAdmin(ctx, db).project(projectId)
        if (project.status !== 'DRAFT') fail('CONFLICT', '평가가 시작된 뒤에는 평가 순서를 바꿀 수 없습니다.')
        const rows = projectVendorsOf(db, projectId)
        const ids = Array.isArray(projectVendorIds) ? projectVendorIds : []
        if (ids.length !== rows.length || new Set(ids).size !== ids.length || !rows.every((row) => ids.includes(row.id))) {
          fail('VALIDATION', '참가업체 목록이 바뀌었습니다. 화면을 새로 고친 뒤 다시 순서를 정해 주세요.')
        }
        for (const row of rows) row.orderNo = ids.indexOf(row.id) + 1
        return projectVendorsOf(db, projectId).map((row) => projectVendorView(db, row))
      })
    },

    async excludeProjectVendor(projectVendorId, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor: row, project } = scope.projectVendor(projectVendorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (isBlank(reason)) fail('VALIDATION', '업체를 제외하는 사유를 적어 주세요.')
        if (row.status === 'EXCLUDED') fail('CONFLICT', '이미 제외된 업체입니다.')
        row.status = 'EXCLUDED'
        row.excludeReason = reason.trim()
        audit(ctx, db, scope.me, 'PROJECT_VENDOR_EXCLUDE', {
          projectId: project.id,
          entityType: 'project_vendors',
          entityId: row.id,
          after: { vendorName: vendorNameOf(db, row), reason: row.excludeReason },
        })
        return projectVendorView(db, row)
      })
    },

    async restoreProjectVendor(projectVendorId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor: row, project } = scope.projectVendor(projectVendorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (row.status !== 'EXCLUDED') fail('CONFLICT', '제외된 업체가 아닙니다.')
        const before = { reason: row.excludeReason }
        row.status = 'ACTIVE'
        row.excludeReason = null
        audit(ctx, db, scope.me, 'PROJECT_VENDOR_RESTORE', {
          projectId: project.id,
          entityType: 'project_vendors',
          entityId: row.id,
          before,
          after: { vendorName: vendorNameOf(db, row) },
        })
        return projectVendorView(db, row)
      })
    },

    async uploadProposal(projectVendorId, file, docType, evaluatorVisible) {
      {
        // 파일을 읽기 전에 권한과 상태부터 본다.
        const { project } = requireAdmin(ctx, ctx.read()).projectVendor(projectVendorId)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
      }
      if (!['PROPOSAL', 'SUMMARY', 'PRICE', 'ETC'].includes(docType)) fail('VALIDATION', '문서 종류를 선택해 주세요.')
      if (!(file instanceof Blob) || file.size === 0) fail('VALIDATION', '빈 파일은 올릴 수 없습니다. 파일을 다시 선택해 주세요.')
      if (file.size > MAX_FILE_BYTES) fail('VALIDATION', '파일이 너무 큽니다. 50MB 이하의 파일만 올릴 수 있습니다.')
      const bytes = await readBlobBytes(file)
      const sha256 = await sha256Hex(bytes)
      const storedName = randomToken(16)
      await ctx.files.put(storedName, file)
      try {
        return ctx.write((db) => {
          const scope = requireAdmin(ctx, db)
          const { projectVendor, project } = scope.projectVendor(projectVendorId)
          if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
          const row: Proposal = {
            id: nextId(db, 'proposals'),
            projectVendorId,
            docType,
            // 가격제안서는 평가위원에게 공개하지 않는다.
            evaluatorVisible: docType === 'PRICE' ? false : evaluatorVisible === true,
            originalName: clean(file.name) ?? '이름 없는 파일',
            storedName,
            fileSize: bytes.length,
            mimeType: file.type || 'application/octet-stream',
            sha256,
            uploadedBy: scope.me.id,
            uploadedAt: ctx.iso(),
          }
          db.proposals.push(row)
          audit(ctx, db, scope.me, 'PROPOSAL_UPLOAD', {
            projectId: project.id,
            entityType: 'proposals',
            entityId: row.id,
            after: { vendorName: vendorNameOf(db, projectVendor), docType, originalName: row.originalName, sha256 },
          })
          return clone(row)
        })
      } catch (error) {
        await ctx.files.delete(storedName).catch(() => undefined)
        throw error
      }
    },

    async deleteProposal(proposalId) {
      const storedName = ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { proposal: row, projectVendor, project } = scope.proposal(proposalId)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        db.proposals = db.proposals.filter((item) => item.id !== row.id)
        audit(ctx, db, scope.me, 'PROPOSAL_DELETE', {
          projectId: project.id,
          entityType: 'proposals',
          entityId: row.id,
          before: { vendorName: vendorNameOf(db, projectVendor), docType: row.docType, originalName: row.originalName },
        })
        return row.storedName
      })
      await ctx.files.delete(storedName).catch(() => undefined)
    },

    async setProposalVisibility(proposalId, evaluatorVisible) {
      return ctx.write((db) => {
        const { proposal: row, project } = requireAdmin(ctx, db).proposal(proposalId)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        if (row.docType === 'PRICE' && evaluatorVisible) fail('VALIDATION', '가격제안서는 평가위원에게 공개할 수 없습니다.')
        row.evaluatorVisible = evaluatorVisible === true
        return clone(row)
      })
    },

    async openProposal(proposalId) {
      const found = ctx.write((db) => {
        const me = requireUser(ctx, db)
        const findMine = () => {
          // 평가위원: 배정된(제외되지 않은) 사업의, 서약을 마친 뒤의, 공개 파일만. 없는 파일과 구별해 알려주지 않는다.
          const row = db.proposals.find((item) => item.id === proposalId)
          const projectVendor = db.projectVendors.find((item) => item.id === row?.projectVendorId)
          const project = db.projects.find((item) => item.id === projectVendor?.projectId)
          const assignment = db.projectEvaluators.find((item) => item.projectId === project?.id && item.userId === me.id)
          if (
            row === undefined ||
            projectVendor === undefined ||
            project === undefined ||
            project.status === 'DRAFT' ||
            assignment === undefined ||
            assignment.status !== 'ACTIVE' ||
            projectVendor.status !== 'ACTIVE' ||
            !row.evaluatorVisible ||
            row.docType === 'PRICE' ||
            pledgeStateOf(db, assignment.id) !== 'DONE'
          ) {
            fail('FORBIDDEN', '이 제안서를 열 권한이 없습니다.')
          }
          return { proposal: row, projectVendor, project }
        }
        const byAdmin = isAdminRole(me.role)
        const { proposal: row, projectVendor, project } = byAdmin ? requireAdmin(ctx, db).proposal(proposalId) : findMine()
        if (!byAdmin && !project.isPublished) fail('CONFLICT', SUSPENDED_MESSAGE)
        // 열람할 때마다 기록한다.
        audit(ctx, db, me, 'PROPOSAL_DOWNLOAD', {
          projectId: project.id,
          entityType: 'proposals',
          entityId: row.id,
          after: { vendorName: vendorNameOf(db, projectVendor), docType: row.docType, originalName: row.originalName },
        })
        return { ...clone(row), fileName: byAdmin ? row.originalName : evaluatorFileName(db, projectVendor, row) }
      })
      // 샘플 제안서는 저장된 파일보다 새로 만든 본문을 쓴다. 예전에 만든 시연 자료의 파일에는 업체명이 적혀 있다.
      const blob = regenerateSampleProposal(found.storedName) ?? (await ctx.files.get(found.storedName))
      if (blob === null) {
        fail('NOT_FOUND', '파일 본문을 찾을 수 없습니다. 이 브라우저에 저장된 파일이 지워진 것 같습니다. 파일을 다시 올려 주세요.')
      }
      const typed = blob.type === found.mimeType ? blob : new Blob([blob], { type: found.mimeType })
      return { url: await ctx.toUrl(typed), fileName: found.fileName, mimeType: found.mimeType }
    },

    async listProjectEvaluators(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db).project(projectId)
      return projectEvaluatorsOf(db, projectId).map((row) => projectEvaluatorView(db, row))
    },

    async assignEvaluator(projectId, userId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const project = scope.project(projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        // 부서관리자는 공용 위원과 자기 부서 위원만 찾을 수 있다.
        const user = scope.user(userId)
        if (user.role !== 'EVALUATOR') fail('VALIDATION', '평가위원 계정만 배정할 수 있습니다. 관리자가 평가해야 하면 평가위원 계정을 따로 만드세요.')
        if (!user.isActive) fail('VALIDATION', `${user.name} 계정은 정지되어 있어 배정할 수 없습니다.`)
        // 전체관리자도 다른 부서 소속 위원은 배정할 수 없다(docs/01-menu.md 1.4).
        if (user.departmentId !== null && !canEvaluateFor(user, project.departmentId)) {
          fail(
            'VALIDATION',
            `${user.name} 위원은 '${departmentNameOf(db, user.departmentId)}' 소속이어서 '${departmentNameOf(db, project.departmentId)}'의 사업에 배정할 수 없습니다. 함께 쓸 위원이면 평가위원 관리에서 관리 부서를 공용으로 바꾼 뒤 배정하세요.`,
          )
        }
        if (projectEvaluatorsOf(db, projectId).some((row) => row.userId === userId)) {
          fail('CONFLICT', `${user.name} 위원은 이미 이 사업에 배정되어 있습니다.`)
        }
        const row: ProjectEvaluator = {
          id: nextId(db, 'projectEvaluators'),
          projectId,
          userId,
          status: 'ACTIVE',
          excludeReason: null,
          submittedAt: null,
          assignedBy: scope.me.id,
          assignedAt: ctx.iso(),
        }
        db.projectEvaluators.push(row)
        audit(ctx, db, scope.me, 'EVALUATOR_ASSIGN', { projectId, entityType: 'project_evaluators', entityId: row.id, after: { evaluatorName: user.name } })
        return projectEvaluatorView(db, row)
      })
    },

    async unassignEvaluator(projectEvaluatorId) {
      ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectEvaluator: row, project } = scope.projectEvaluator(projectEvaluatorId)
        if (project.status !== 'DRAFT') fail('CONFLICT', '평가가 시작된 뒤에는 배정을 취소할 수 없습니다. 위원을 빼야 하면 제외 처리를 하세요.')
        if (db.pledges.some((item) => item.projectEvaluatorId === row.id) || db.evaluations.some((item) => item.projectEvaluatorId === row.id)) {
          fail('CONFLICT', '서약서를 제출한 기록이 있는 위원은 배정을 취소할 수 없습니다. 제외 처리를 하세요.')
        }
        // 메일 기록은 지울 수 없으므로 기록이 가리키는 배정도 남겨야 한다.
        if (db.evaluatorMails.some((item) => item.projectEvaluatorId === row.id)) {
          fail('CONFLICT', '안내 메일을 보낸 기록이 있는 위원은 배정을 취소할 수 없습니다. 제외 처리를 하세요.')
        }
        db.projectEvaluators = db.projectEvaluators.filter((item) => item.id !== row.id)
        delete db.lastSeen[String(row.id)]
        audit(ctx, db, scope.me, 'EVALUATOR_UNASSIGN', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          before: { evaluatorName: db.users.find((item) => item.id === row.userId)?.name ?? null },
        })
      })
    },

    async excludeEvaluator(projectEvaluatorId, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectEvaluator: row, project } = scope.projectEvaluator(projectEvaluatorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (isBlank(reason)) fail('VALIDATION', '위원을 제외하는 사유를 적어 주세요.')
        if (row.status === 'EXCLUDED') fail('CONFLICT', '이미 제외된 위원입니다.')
        row.status = 'EXCLUDED'
        row.excludeReason = reason.trim()
        audit(ctx, db, scope.me, 'EVALUATOR_EXCLUDE', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          after: { evaluatorName: db.users.find((item) => item.id === row.userId)?.name ?? null, reason: row.excludeReason },
        })
        return projectEvaluatorView(db, row)
      })
    },

    async restoreEvaluator(projectEvaluatorId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectEvaluator: row, project } = scope.projectEvaluator(projectEvaluatorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (row.status !== 'EXCLUDED') fail('CONFLICT', '제외된 위원이 아닙니다.')
        const before = { reason: row.excludeReason }
        row.status = 'ACTIVE'
        row.excludeReason = null
        audit(ctx, db, scope.me, 'EVALUATOR_RESTORE', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          before,
          after: { evaluatorName: db.users.find((item) => item.id === row.userId)?.name ?? null },
        })
        return projectEvaluatorView(db, row)
      })
    },

    async resetPledges(projectEvaluatorId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectEvaluator: row, project } = scope.projectEvaluator(projectEvaluatorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (db.evaluations.some((item) => item.projectEvaluatorId === row.id && item.status !== 'DRAFT')) {
          fail('CONFLICT', '이미 최종제출한 위원의 서약은 초기화할 수 없습니다.')
        }
        const pledges = validPledges(db, row.id)
        if (pledges.length === 0) fail('CONFLICT', '초기화할 서약이 없습니다. 이 위원은 아직 서약서를 제출하지 않았습니다.')
        const now = ctx.iso()
        for (const pledge of pledges) pledge.voidedAt = now
        audit(ctx, db, scope.me, 'PLEDGE_RESET', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          before: pledges.map((pledge) => ({ pledgeType: pledge.pledgeType, hasConflict: pledge.hasConflict, signedAt: pledge.signedAt })),
        })
        return projectEvaluatorView(db, row)
      })
    },

    async sendEvaluatorMail(projectId, input) {
      return ctx.write((db) => {
        const { me, project: projectOf } = requireAdmin(ctx, db)
        const project = projectOf(projectId)
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업에서만 안내 메일을 보낼 수 있습니다.')
        if (!project.isPublished) fail('CONFLICT', '게시를 중지한 동안에는 안내 메일을 보낼 수 없습니다. 게시를 시작한 뒤에 보내세요.')
        const template = { subject: String(input?.subject ?? ''), body: String(input?.body ?? '') }
        const problems = mailTemplateProblems(template)
        if (problems.length > 0) fail('VALIDATION', problems[0])
        const link = evaluatorMailLink(String(input?.appBaseUrl ?? ''), projectId)
        if (link === null) fail('VALIDATION', '평가 화면의 주소가 올바르지 않습니다. http:// 또는 https://로 시작하는 주소여야 합니다.')

        const ids = Array.isArray(input?.projectEvaluatorIds) ? input.projectEvaluatorIds : []
        if (ids.length === 0) fail('VALIDATION', '메일을 받을 평가위원을 1명 이상 선택해 주세요.')
        if (new Set(ids).size !== ids.length) fail('VALIDATION', '같은 평가위원이 두 번 들어 있습니다. 화면을 새로 고친 뒤 다시 선택해 주세요.')
        // 받는 사람을 모두 확인한 뒤에 만든다. 한 명이라도 보낼 수 없으면 한 통도 보내지 않는다.
        const targets = ids.map((id) => {
          const projectEvaluator = projectEvaluatorsOf(db, projectId).find((row) => row.id === id)
          const user = db.users.find((row) => row.id === projectEvaluator?.userId)
          if (projectEvaluator === undefined || user === undefined) fail('NOT_FOUND', '배정된 평가위원을 찾을 수 없습니다.')
          if (projectEvaluator.status !== 'ACTIVE') fail('VALIDATION', `${user.name} 위원은 이 사업의 평가에서 제외되어 메일을 보낼 수 없습니다.`)
          if (isBlank(user.email)) fail('VALIDATION', `${user.name} 위원은 이메일이 등록되어 있지 않습니다. 계정에 이메일을 입력하거나 받는 사람에서 빼 주세요.`)
          const toEmail = String(user.email).trim()
          if (!isEmailAddress(toEmail)) fail('VALIDATION', `${user.name} 위원의 이메일 주소 형식이 올바르지 않습니다. 계정의 이메일을 고쳐 주세요.`)
          return { projectEvaluator, user, toEmail }
        })

        const departmentName = departmentNameOf(db, project.departmentId)
        const now = ctx.iso()
        return targets.map(({ projectEvaluator, user, toEmail }) => {
          const values = mailValuesOf({
            evaluatorName: user.name,
            loginId: user.loginId,
            projectName: project.name,
            departmentName,
            evalAt: project.evalAt,
            evalPlace: project.evalPlace,
            link,
          })
          const mail: EvaluatorMail = {
            id: nextId(db, 'evaluatorMails'),
            projectId,
            projectEvaluatorId: projectEvaluator.id,
            toEmail,
            ...renderEvaluatorMail(template, values),
            // 프로토타입은 메일 서버에 잇지 않는다. 보낼 내용을 기록만 한다.
            status: 'SIMULATED',
            errorMessage: null,
            sentBy: me.id,
            sentAt: now,
          }
          db.evaluatorMails.push(mail)
          // 본문은 evaluator_mails에 있으므로 기록에는 받는 위원과 제목만 남긴다.
          audit(ctx, db, me, 'EVALUATOR_MAIL_SEND', {
            projectId,
            entityType: 'evaluator_mails',
            entityId: mail.id,
            after: { evaluatorName: user.name, subject: mail.subject },
          })
          return mailView(db, mail)
        })
      })
    },

    async listEvaluatorMails(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db).project(projectId)
      return db.evaluatorMails
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => b.id - a.id)
        .map((row) => mailView(db, row))
    },

    async getBaseScores(projectId) {
      const db = ctx.read()
      return baseScoresView(db, requireAdmin(ctx, db).project(projectId))
    },

    async saveQuantScore(projectVendorId, criterionId, input) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor, project } = scope.projectVendor(projectVendorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        const criterion = leafCriteria(projectCriteria(db, project.id)).find((row) => row.id === criterionId)
        if (criterion === undefined || criterion.evalType !== 'QUANT') fail('VALIDATION', '정량평가 항목이 아닙니다. 화면을 새로 고친 뒤 다시 입력해 주세요.')
        const existing = db.quantScores.find((row) => row.projectVendorId === projectVendorId && row.criterionId === criterionId)
        const before = existing ? { score: existing.score, basis: existing.basis } : null
        const names = { vendorName: vendorNameOf(db, projectVendor), criterionName: criterion.name }
        const max = criterion.maxScore ?? 0
        const score = input?.score
        if (score === null) {
          // 점수를 지우면 "입력하지 않음"으로 돌아간다. 지울 것이 없으면 기록도 남기지 않는다.
          if (existing !== undefined) {
            db.quantScores = db.quantScores.filter((row) => row !== existing)
            audit(ctx, db, scope.me, 'QUANT_SCORE_SAVE', {
              projectId: project.id,
              entityType: 'quant_scores',
              entityId: existing.id,
              before,
              after: { ...names, score: null, basis: null },
            })
          }
          return baseScoresView(db, project)
        }
        if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > max) {
          fail('VALIDATION', `'${criterion.name}' 점수는 0점 이상 ${max}점 이하로 입력해 주세요.`)
        }
        if (decimalsOf(score) > project.decimalPlaces) {
          fail('VALIDATION', `점수는 이 사업의 소수점 자릿수(${project.decimalPlaces}자리)까지만 입력해 주세요.`)
        }
        const basis = clean(input.basis)
        const row = existing ?? { id: nextId(db, 'quantScores'), projectVendorId, criterionId, score, basis, enteredBy: scope.me.id, updatedAt: ctx.iso() }
        if (existing === undefined) db.quantScores.push(row)
        Object.assign(row, { score, basis, enteredBy: scope.me.id, updatedAt: ctx.iso() })
        audit(ctx, db, scope.me, 'QUANT_SCORE_SAVE', {
          projectId: project.id,
          entityType: 'quant_scores',
          entityId: row.id,
          before,
          after: { ...names, score, basis },
        })
        return baseScoresView(db, project)
      })
    },

    async saveBidPrice(projectVendorId, bidPrice) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor, project } = scope.projectVendor(projectVendorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        const next = bidPrice ?? null
        if (next !== null && !isMoney(next)) fail('VALIDATION', '입찰가격은 1원 이상의 금액(원 단위 정수)으로 입력해 주세요.')
        const before = { bidPrice: projectVendor.bidPrice }
        projectVendor.bidPrice = next
        audit(ctx, db, scope.me, 'BID_PRICE_SAVE', {
          projectId: project.id,
          entityType: 'project_vendors',
          entityId: projectVendor.id,
          before,
          after: { vendorName: vendorNameOf(db, projectVendor), bidPrice: next },
        })
        return baseScoresView(db, project)
      })
    },

    async saveManualPriceScore(projectVendorId, input) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { projectVendor, project } = scope.projectVendor(projectVendorId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (project.priceFormula?.mode !== 'MANUAL') {
          fail('CONFLICT', '가격점수를 직접 입력하는 방식이 아닙니다. 이 사업은 가격 산식으로 계산합니다.')
        }
        const priceMax = criteriaTotals(projectCriteria(db, project.id)).price
        const score = input?.score ?? null
        if (score !== null) {
          if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > priceMax) {
            fail('VALIDATION', `가격점수는 0점 이상 ${priceMax}점 이하로 입력해 주세요.`)
          }
          if (decimalsOf(score) > project.decimalPlaces) {
            fail('VALIDATION', `가격점수는 이 사업의 소수점 자릿수(${project.decimalPlaces}자리)까지만 입력해 주세요.`)
          }
        }
        const before = { manualPriceScore: projectVendor.manualPriceScore, manualPriceBasis: projectVendor.manualPriceBasis }
        projectVendor.manualPriceScore = score
        projectVendor.manualPriceBasis = clean(input?.basis)
        audit(ctx, db, scope.me, 'MANUAL_PRICE_SAVE', {
          projectId: project.id,
          entityType: 'project_vendors',
          entityId: projectVendor.id,
          before,
          after: {
            vendorName: vendorNameOf(db, projectVendor),
            manualPriceScore: projectVendor.manualPriceScore,
            manualPriceBasis: projectVendor.manualPriceBasis,
          },
        })
        return baseScoresView(db, project)
      })
    },
  }
}
