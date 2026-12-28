/**
 * 관리자: 참가업체, 제안서, 평가위원 배정, 정량·가격 입력(AdminParticipantApi).
 * openProposal만은 평가위원도 쓴다(배정된 사업의 공개 파일만).
 */
import type { AdminParticipantApi, BaseScoresView } from '../api/contract'
import { criteriaTotals, leafCriteria, roundScore } from '../domain/scoring'
import type { Id, Project, ProjectEvaluator, ProjectVendor, Proposal } from '../domain/types'
import {
  audit,
  clean,
  clone,
  decimalsOf,
  fail,
  findProject,
  findProjectEvaluator,
  findProjectVendor,
  isBlank,
  isMoney,
  pledgeStateOf,
  priceResults,
  projectCriteria,
  projectEvaluatorView,
  projectEvaluatorsOf,
  projectVendorView,
  projectVendorsOf,
  requireAdmin,
  requireUser,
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

function projectOfVendor(db: Db, projectVendor: ProjectVendor): Project {
  return findProject(db, projectVendor.projectId)
}

function findProposal(db: Db, proposalId: Id): Proposal {
  const row = db.proposals.find((item) => item.id === proposalId)
  if (row === undefined) fail('NOT_FOUND', '제안서 파일을 찾을 수 없습니다.')
  return row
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
        return projectVendor.manualPriceScore === null
          ? { ...base, priceScore: null, priceError: '가격점수가 입력되지 않았습니다. 가격점수와 산정 근거를 입력하세요.', priceTrace: null }
          : {
              ...base,
              priceScore: roundScore(projectVendor.manualPriceScore, project.decimalPlaces, project.roundingMode),
              priceError: null,
              priceTrace: null,
            }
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
      requireAdmin(ctx, db)
      findProject(db, projectId)
      return projectVendorsOf(db, projectId).map((row) => projectVendorView(db, row))
    },

    async addProjectVendor(projectId, vendorId) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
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
        audit(ctx, db, me, 'PROJECT_VENDOR_ADD', { projectId, entityType: 'project_vendors', entityId: row.id, after: { vendorName: vendor.name } })
        return projectVendorView(db, row)
      })
    },

    async removeProjectVendor(projectVendorId) {
      const removed = ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, row)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        const proposals = db.proposals.filter((item) => item.projectVendorId === row.id)
        db.proposals = db.proposals.filter((item) => item.projectVendorId !== row.id)
        db.quantScores = db.quantScores.filter((item) => item.projectVendorId !== row.id)
        db.projectVendors = db.projectVendors.filter((item) => item.id !== row.id)
        // 남은 업체의 평가 순서를 1부터 다시 매긴다.
        projectVendorsOf(db, project.id).forEach((item, index) => {
          item.orderNo = index + 1
        })
        audit(ctx, db, me, 'PROJECT_VENDOR_REMOVE', {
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
        requireAdmin(ctx, db)
        const project = findProject(db, projectId)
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
        const me = requireAdmin(ctx, db)
        const row = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, row)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (isBlank(reason)) fail('VALIDATION', '업체를 제외하는 사유를 적어 주세요.')
        if (row.status === 'EXCLUDED') fail('CONFLICT', '이미 제외된 업체입니다.')
        row.status = 'EXCLUDED'
        row.excludeReason = reason.trim()
        audit(ctx, db, me, 'PROJECT_VENDOR_EXCLUDE', {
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
        const me = requireAdmin(ctx, db)
        const row = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, row)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (row.status !== 'EXCLUDED') fail('CONFLICT', '제외된 업체가 아닙니다.')
        const before = { reason: row.excludeReason }
        row.status = 'ACTIVE'
        row.excludeReason = null
        audit(ctx, db, me, 'PROJECT_VENDOR_RESTORE', {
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
        const db = ctx.read()
        requireAdmin(ctx, db)
        if (projectOfVendor(db, findProjectVendor(db, projectVendorId)).status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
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
          const me = requireAdmin(ctx, db)
          const projectVendor = findProjectVendor(db, projectVendorId)
          const project = projectOfVendor(db, projectVendor)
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
            uploadedBy: me.id,
            uploadedAt: ctx.iso(),
          }
          db.proposals.push(row)
          audit(ctx, db, me, 'PROPOSAL_UPLOAD', {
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
        const me = requireAdmin(ctx, db)
        const row = findProposal(db, proposalId)
        const projectVendor = findProjectVendor(db, row.projectVendorId)
        const project = projectOfVendor(db, projectVendor)
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        db.proposals = db.proposals.filter((item) => item.id !== row.id)
        audit(ctx, db, me, 'PROPOSAL_DELETE', {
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
        requireAdmin(ctx, db)
        const row = findProposal(db, proposalId)
        const project = projectOfVendor(db, findProjectVendor(db, row.projectVendorId))
        if (project.status !== 'DRAFT') fail('CONFLICT', DRAFT_ONLY_VENDORS)
        if (row.docType === 'PRICE' && evaluatorVisible) fail('VALIDATION', '가격제안서는 평가위원에게 공개할 수 없습니다.')
        row.evaluatorVisible = evaluatorVisible === true
        return clone(row)
      })
    },

    async openProposal(proposalId) {
      const found = ctx.write((db) => {
        const me = requireUser(ctx, db)
        const row = db.proposals.find((item) => item.id === proposalId)
        const projectVendor = db.projectVendors.find((item) => item.id === row?.projectVendorId)
        const project = db.projects.find((item) => item.id === projectVendor?.projectId)
        if (me.role !== 'ADMIN') {
          // 평가위원: 배정된(제외되지 않은) 사업의, 서약을 마친 뒤의, 공개 파일만. 없는 파일과 구별해 알려주지 않는다.
          const assignment = db.projectEvaluators.find((item) => item.projectId === project?.id && item.userId === me.id)
          const allowed =
            row !== undefined &&
            projectVendor !== undefined &&
            project !== undefined &&
            project.status !== 'DRAFT' &&
            assignment !== undefined &&
            assignment.status === 'ACTIVE' &&
            projectVendor.status === 'ACTIVE' &&
            row.evaluatorVisible &&
            row.docType !== 'PRICE' &&
            pledgeStateOf(db, assignment.id) === 'DONE'
          if (!allowed) fail('FORBIDDEN', '이 제안서를 열 권한이 없습니다.')
        }
        if (row === undefined || projectVendor === undefined || project === undefined) fail('NOT_FOUND', '제안서 파일을 찾을 수 없습니다.')
        // 열람할 때마다 기록한다.
        audit(ctx, db, me, 'PROPOSAL_DOWNLOAD', {
          projectId: project.id,
          entityType: 'proposals',
          entityId: row.id,
          after: { vendorName: vendorNameOf(db, projectVendor), docType: row.docType, originalName: row.originalName },
        })
        return clone(row)
      })
      const blob = (await ctx.files.get(found.storedName)) ?? regenerateSampleProposal(found.storedName)
      if (blob === null) {
        fail('NOT_FOUND', '파일 본문을 찾을 수 없습니다. 이 브라우저에 저장된 파일이 지워진 것 같습니다. 파일을 다시 올려 주세요.')
      }
      const typed = blob.type === found.mimeType ? blob : new Blob([blob], { type: found.mimeType })
      return { url: await ctx.toUrl(typed), fileName: found.originalName, mimeType: found.mimeType }
    },

    async listProjectEvaluators(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      findProject(db, projectId)
      return projectEvaluatorsOf(db, projectId).map((row) => projectEvaluatorView(db, row))
    },

    async assignEvaluator(projectId, userId) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        const user = db.users.find((row) => row.id === userId)
        if (user === undefined) fail('NOT_FOUND', '평가위원 계정을 찾을 수 없습니다.')
        if (user.role !== 'EVALUATOR') fail('VALIDATION', '평가위원 계정만 배정할 수 있습니다. 관리자가 평가해야 하면 평가위원 계정을 따로 만드세요.')
        if (!user.isActive) fail('VALIDATION', `${user.name} 계정은 정지되어 있어 배정할 수 없습니다.`)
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
          assignedBy: me.id,
          assignedAt: ctx.iso(),
        }
        db.projectEvaluators.push(row)
        audit(ctx, db, me, 'EVALUATOR_ASSIGN', { projectId, entityType: 'project_evaluators', entityId: row.id, after: { evaluatorName: user.name } })
        return projectEvaluatorView(db, row)
      })
    },

    async unassignEvaluator(projectEvaluatorId) {
      ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = findProjectEvaluator(db, projectEvaluatorId)
        const project = findProject(db, row.projectId)
        if (project.status !== 'DRAFT') fail('CONFLICT', '평가가 시작된 뒤에는 배정을 취소할 수 없습니다. 위원을 빼야 하면 제외 처리를 하세요.')
        if (db.pledges.some((item) => item.projectEvaluatorId === row.id) || db.evaluations.some((item) => item.projectEvaluatorId === row.id)) {
          fail('CONFLICT', '서약서를 제출한 기록이 있는 위원은 배정을 취소할 수 없습니다. 제외 처리를 하세요.')
        }
        db.projectEvaluators = db.projectEvaluators.filter((item) => item.id !== row.id)
        delete db.lastSeen[String(row.id)]
        audit(ctx, db, me, 'EVALUATOR_UNASSIGN', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          before: { evaluatorName: db.users.find((item) => item.id === row.userId)?.name ?? null },
        })
      })
    },

    async excludeEvaluator(projectEvaluatorId, reason) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = findProjectEvaluator(db, projectEvaluatorId)
        const project = findProject(db, row.projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (isBlank(reason)) fail('VALIDATION', '위원을 제외하는 사유를 적어 주세요.')
        if (row.status === 'EXCLUDED') fail('CONFLICT', '이미 제외된 위원입니다.')
        row.status = 'EXCLUDED'
        row.excludeReason = reason.trim()
        audit(ctx, db, me, 'EVALUATOR_EXCLUDE', {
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
        const me = requireAdmin(ctx, db)
        const row = findProjectEvaluator(db, projectEvaluatorId)
        const project = findProject(db, row.projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (row.status !== 'EXCLUDED') fail('CONFLICT', '제외된 위원이 아닙니다.')
        const before = { reason: row.excludeReason }
        row.status = 'ACTIVE'
        row.excludeReason = null
        audit(ctx, db, me, 'EVALUATOR_RESTORE', {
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
        const me = requireAdmin(ctx, db)
        const row = findProjectEvaluator(db, projectEvaluatorId)
        const project = findProject(db, row.projectId)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        if (db.evaluations.some((item) => item.projectEvaluatorId === row.id && item.status !== 'DRAFT')) {
          fail('CONFLICT', '이미 최종제출한 위원의 서약은 초기화할 수 없습니다.')
        }
        const pledges = validPledges(db, row.id)
        if (pledges.length === 0) fail('CONFLICT', '초기화할 서약이 없습니다. 이 위원은 아직 서약서를 제출하지 않았습니다.')
        const now = ctx.iso()
        for (const pledge of pledges) pledge.voidedAt = now
        audit(ctx, db, me, 'PLEDGE_RESET', {
          projectId: project.id,
          entityType: 'project_evaluators',
          entityId: row.id,
          before: pledges.map((pledge) => ({ pledgeType: pledge.pledgeType, hasConflict: pledge.hasConflict, signedAt: pledge.signedAt })),
        })
        return projectEvaluatorView(db, row)
      })
    },

    async getBaseScores(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return baseScoresView(db, findProject(db, projectId))
    },

    async saveQuantScore(projectVendorId, criterionId, input) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const projectVendor = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, projectVendor)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        const criterion = leafCriteria(projectCriteria(db, project.id)).find((row) => row.id === criterionId)
        if (criterion === undefined || criterion.evalType !== 'QUANT') fail('VALIDATION', '정량평가 항목이 아닙니다. 화면을 새로 고친 뒤 다시 입력해 주세요.')
        const max = criterion.maxScore ?? 0
        const score = input?.score
        if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > max) {
          fail('VALIDATION', `'${criterion.name}' 점수는 0점 이상 ${max}점 이하로 입력해 주세요.`)
        }
        if (decimalsOf(score) > project.decimalPlaces) {
          fail('VALIDATION', `점수는 이 사업의 소수점 자릿수(${project.decimalPlaces}자리)까지만 입력해 주세요.`)
        }
        const basis = clean(input.basis)
        const existing = db.quantScores.find((row) => row.projectVendorId === projectVendorId && row.criterionId === criterionId)
        const before = existing ? { score: existing.score, basis: existing.basis } : null
        if (existing) {
          existing.score = score
          existing.basis = basis
          existing.enteredBy = me.id
          existing.updatedAt = ctx.iso()
        } else {
          db.quantScores.push({
            id: nextId(db, 'quantScores'),
            projectVendorId,
            criterionId,
            score,
            basis,
            enteredBy: me.id,
            updatedAt: ctx.iso(),
          })
        }
        audit(ctx, db, me, 'QUANT_SCORE_SAVE', {
          projectId: project.id,
          entityType: 'quant_scores',
          entityId: projectVendorId,
          before,
          after: { vendorName: vendorNameOf(db, projectVendor), criterionName: criterion.name, score, basis },
        })
        return baseScoresView(db, project)
      })
    },

    async saveBidPrice(projectVendorId, bidPrice) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const projectVendor = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, projectVendor)
        if (project.status === 'CONFIRMED') fail('CONFLICT', CONFIRMED_LOCK)
        const next = bidPrice ?? null
        if (next !== null && !isMoney(next)) fail('VALIDATION', '입찰가격은 1원 이상의 금액(원 단위 정수)으로 입력해 주세요.')
        const before = { bidPrice: projectVendor.bidPrice }
        projectVendor.bidPrice = next
        audit(ctx, db, me, 'BID_PRICE_SAVE', {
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
        const me = requireAdmin(ctx, db)
        const projectVendor = findProjectVendor(db, projectVendorId)
        const project = projectOfVendor(db, projectVendor)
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
        // 가격점수 직접 입력도 입찰가격 입력과 같은 행위 코드로 기록한다.
        audit(ctx, db, me, 'BID_PRICE_SAVE', {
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
