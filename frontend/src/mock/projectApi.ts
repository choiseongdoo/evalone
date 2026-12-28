/**
 * 관리자: 사업, 평가기준, 가격 산식, 평가 개시(AdminProjectApi).
 * 사업 상태별로 고칠 수 있는 범위는 docs/01-menu.md 1.2의 표를 따른다.
 */
import type { AdminProjectApi, CriterionInput, ProjectBasicInput } from '../api/contract'
import { leafCriteria } from '../domain/scoring'
import type { Criterion, Id, PriceFormula, Project } from '../domain/types'
import { assertFormulaValid, normalizeFormula } from './authApi'
import {
  activeVendors,
  audit,
  clean,
  clone,
  criteriaBundle,
  decimalsOf,
  fail,
  findProject,
  isBlank,
  isMoney,
  openChecks,
  priceResults,
  projectCriteria,
  projectEvaluationIds,
  projectGradeLevels,
  projectSummary,
  projectVendorsOf,
  requireAdmin,
  settingsOf,
  userName,
  vendorNameOf,
} from './core'
import type { Ctx } from './core'
import { nextId } from './store'
import type { Db } from './store'

const LOCKED_CRITERIA = '평가가 시작되어 평가기준을 바꿀 수 없습니다. 바꿔야 하면 입력된 평가가 없을 때 개시를 취소하세요.'

function basicFields(input: ProjectBasicInput) {
  return {
    code: String(input.code ?? '').trim(),
    name: String(input.name ?? '').trim(),
    department: clean(input.department),
    description: clean(input.description),
    budgetAmount: input.budgetAmount ?? null,
    estimatedPrice: input.estimatedPrice ?? null,
    evalAt: clean(input.evalAt),
    evalPlace: clean(input.evalPlace),
  }
}

function assertBasicValid(db: Db, fields: ReturnType<typeof basicFields>, selfId: Id | null): void {
  if (fields.code === '') fail('VALIDATION', '사업번호를 입력해 주세요.')
  if (fields.name === '') fail('VALIDATION', '사업명을 입력해 주세요.')
  if (db.projects.some((row) => row.id !== selfId && row.code === fields.code)) {
    fail('VALIDATION', `사업번호 ${fields.code}은(는) 이미 쓰고 있습니다. 다른 번호를 입력해 주세요.`)
  }
  if (fields.budgetAmount !== null && !isMoney(fields.budgetAmount)) {
    fail('VALIDATION', '사업예산은 1원 이상의 금액(원 단위 정수)으로 입력해 주세요.')
  }
  if (fields.estimatedPrice !== null && !isMoney(fields.estimatedPrice)) {
    fail('VALIDATION', '추정가격은 1원 이상의 금액(원 단위 정수)으로 입력해 주세요.')
  }
  if (fields.evalAt !== null && Number.isNaN(Date.parse(fields.evalAt))) {
    fail('VALIDATION', '평가 일시가 올바르지 않습니다. 날짜와 시각을 다시 입력해 주세요.')
  }
}

function requireDraft(project: Project): void {
  if (project.status !== 'DRAFT') fail('CONFLICT', LOCKED_CRITERIA)
}

/** 화면에서 받은 평가항목 한 건의 검사와 정리 */
function cleanCriterion(item: Omit<CriterionInput, 'children'>, hasChildren: boolean) {
  const name = String(item.name ?? '').trim()
  if (name === '') fail('VALIDATION', '이름이 비어 있는 평가항목이 있습니다. 항목명을 입력해 주세요.')
  if (item.evalType !== 'QUAL' && item.evalType !== 'QUANT' && item.evalType !== 'PRICE') {
    fail('VALIDATION', `'${name}' 항목의 유형(정성·정량·가격)을 선택해 주세요.`)
  }
  let maxScore: number | null = null
  if (!hasChildren) {
    if (typeof item.maxScore !== 'number' || !Number.isFinite(item.maxScore) || item.maxScore <= 0) {
      fail('VALIDATION', `'${name}' 항목의 배점을 0보다 큰 숫자로 입력해 주세요.`)
    }
    if (decimalsOf(item.maxScore) > 2) fail('VALIDATION', `'${name}' 항목의 배점은 소수 둘째 자리까지만 입력해 주세요.`)
    maxScore = item.maxScore
  }
  return { evalType: item.evalType, name, description: clean(item.description), maxScore }
}

export function createProjectApi(ctx: Ctx): AdminProjectApi {
  return {
    async listProjects() {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return [...db.projects].sort((a, b) => b.id - a.id).map((project) => projectSummary(db, project))
    },

    async getProject(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return projectSummary(db, findProject(db, projectId))
    },

    async createProject(input) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const fields = basicFields(input)
        assertBasicValid(db, fields, null)
        const now = ctx.iso()
        const project: Project = {
          id: nextId(db, 'projects'),
          ...fields,
          status: 'DRAFT',
          openedAt: null,
          createdBy: me.id,
          createdAt: now,
          updatedAt: now,
          // 집계 설정의 기본값(docs/04-erd.md projects, AGENTS.md 8장)
          totalScore: 100,
          scoringMethod: 'GRADE',
          commentRequired: true,
          trimMode: 'NONE',
          decimalPlaces: 2,
          roundingMode: 'ROUND',
          tieBreakRule: 'TECH_SCORE',
          negotiationThresholdRate: 85,
          priceFormula: null,
        }
        db.projects.push(project)
        audit(ctx, db, me, 'PROJECT_CREATE', { projectId: project.id, entityType: 'projects', entityId: project.id, after: fields })
        return clone(project)
      })
    },

    async updateProject(projectId, input) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        if (project.status === 'CONFIRMED') {
          fail('CONFLICT', '결과가 확정된 사업의 기본정보는 바꿀 수 없습니다. 바꿔야 하면 먼저 확정을 취소하세요.')
        }
        const fields = basicFields(input)
        assertBasicValid(db, fields, project.id)
        const before = basicFields(project)
        if (project.status === 'OPEN') {
          const locked = (['code', 'name', 'department', 'description'] as const).filter((key) => before[key] !== fields[key])
          if (locked.length > 0) {
            fail('CONFLICT', '평가중에는 평가 일시·장소와 추정가격·사업예산만 바꿀 수 있습니다. 사업번호, 사업명, 발주부서, 사업 개요는 바꿀 수 없습니다.')
          }
        }
        Object.assign(project, fields)
        project.updatedAt = ctx.iso()
        // 평가중에 추정가격·사업예산을 고치면 가격점수가 달라지므로 전후 값을 남긴다.
        audit(ctx, db, me, 'PROJECT_UPDATE', { projectId, entityType: 'projects', entityId: projectId, before, after: fields })
        return clone(project)
      })
    },

    async getCriteria(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return criteriaBundle(db, findProject(db, projectId))
    },

    async saveCriteria(projectId, items) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        requireDraft(project)
        if (!Array.isArray(items)) fail('VALIDATION', '평가항목 목록이 올바르지 않습니다.')

        const existing = projectCriteria(db, projectId)
        const existingIds = new Set(existing.map((row) => row.id))
        const usedIds = new Set<Id>()
        const keepId = (id: Id | undefined): Id => {
          if (id === undefined) return nextId(db, 'criteria')
          if (!existingIds.has(id) || usedIds.has(id)) fail('VALIDATION', '이 사업에 없는 평가항목이 들어 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.')
          usedIds.add(id)
          return id
        }

        const next: Criterion[] = []
        let order = 0
        for (const item of items) {
          const children = item.children ?? []
          const parentFields = cleanCriterion(item, children.length > 0)
          const parentId = keepId(item.id)
          order += 1
          next.push({ id: parentId, projectId, parentId: null, ...parentFields, sortOrder: order })
          for (const child of children) {
            if ('children' in child && Array.isArray((child as CriterionInput).children) && (child as CriterionInput).children!.length > 0) {
              fail('VALIDATION', '평가항목은 평가부문과 세부항목의 2단까지만 만들 수 있습니다.')
            }
            const childFields = cleanCriterion(child, false)
            if (childFields.evalType !== parentFields.evalType) {
              fail('VALIDATION', `'${childFields.name}' 항목의 유형이 평가부문 '${parentFields.name}'과 다릅니다. 세부항목은 평가부문과 같은 유형이어야 합니다.`)
            }
            order += 1
            next.push({ id: keepId(child.id), projectId, parentId, ...childFields, sortOrder: order })
          }
        }

        const leaves = leafCriteria(next)
        if (leaves.filter((row) => row.evalType === 'PRICE').length > 1) {
          fail('VALIDATION', '가격평가 항목은 한 사업에 1개만 둘 수 있습니다.')
        }

        // 이미 입력된 정량점수: 없어진 항목의 점수는 함께 지우고, 배점보다 큰 점수가 남으면 저장을 막는다.
        const quantLeafById = new Map(leaves.filter((row) => row.evalType === 'QUANT').map((row) => [row.id, row]))
        const vendorIds = new Set(projectVendorsOf(db, projectId).map((row) => row.id))
        for (const score of db.quantScores) {
          if (!vendorIds.has(score.projectVendorId)) continue
          const leaf = quantLeafById.get(score.criterionId)
          if (leaf !== undefined && leaf.maxScore !== null && score.score > leaf.maxScore) {
            fail('VALIDATION', `'${leaf.name}' 항목에 이미 입력된 정량점수(${score.score}점)가 새 배점(${leaf.maxScore}점)보다 큽니다. 정량·가격평가에서 점수를 먼저 고쳐 주세요.`)
          }
        }
        db.quantScores = db.quantScores.filter(
          (score) => !vendorIds.has(score.projectVendorId) || quantLeafById.has(score.criterionId),
        )

        const before = existing
        db.criteria = [...db.criteria.filter((row) => row.projectId !== projectId), ...next]
        // 가격 항목이 없으면 가격 산식도 두지 않는다(docs/04-erd.md price_formula_json).
        if (!leaves.some((row) => row.evalType === 'PRICE')) project.priceFormula = null
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', { projectId, entityType: 'criteria', entityId: projectId, before, after: next })
        return criteriaBundle(db, project)
      })
    },

    async saveGradeLevels(projectId, items) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        requireDraft(project)
        if (!Array.isArray(items)) fail('VALIDATION', '평가등급 목록이 올바르지 않습니다.')
        const existing = projectGradeLevels(db, projectId)
        const existingIds = new Set(existing.map((row) => row.id))
        const labels = new Set<string>()
        const usedIds = new Set<Id>()
        const next = items.map((item, index) => {
          const label = String(item.label ?? '').trim()
          if (label === '') fail('VALIDATION', '이름이 비어 있는 평가등급이 있습니다. 등급명을 입력해 주세요.')
          if (labels.has(label)) fail('VALIDATION', `등급명 '${label}'이(가) 겹칩니다. 서로 다른 이름을 입력해 주세요.`)
          labels.add(label)
          if (typeof item.ratio !== 'number' || !Number.isFinite(item.ratio) || item.ratio < 0 || item.ratio > 100) {
            fail('VALIDATION', `'${label}' 등급의 비율을 0 이상 100 이하의 숫자로 입력해 주세요.`)
          }
          let id: Id
          if (item.id === undefined) {
            id = nextId(db, 'gradeLevels')
          } else {
            if (!existingIds.has(item.id) || usedIds.has(item.id)) fail('VALIDATION', '이 사업에 없는 평가등급이 들어 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.')
            usedIds.add(item.id)
            id = item.id
          }
          return { id, projectId, label, ratio: item.ratio, sortOrder: index + 1 }
        })
        db.gradeLevels = [...db.gradeLevels.filter((row) => row.projectId !== projectId), ...next]
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', { projectId, entityType: 'grade_levels', entityId: projectId, before: existing, after: next })
        return criteriaBundle(db, project)
      })
    },

    async saveSettings(projectId, settings) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        requireDraft(project)
        if (typeof settings.totalScore !== 'number' || !Number.isFinite(settings.totalScore) || settings.totalScore <= 0) {
          fail('VALIDATION', '사업 총점을 0보다 큰 숫자로 입력해 주세요.')
        }
        if (settings.scoringMethod !== 'GRADE' && settings.scoringMethod !== 'DIRECT') fail('VALIDATION', '정성평가 입력 방식을 선택해 주세요.')
        if (!['NONE', 'TOTAL', 'CRITERION'].includes(settings.trimMode)) fail('VALIDATION', '최고·최저점 제외 방식을 선택해 주세요.')
        if (!Number.isInteger(settings.decimalPlaces) || settings.decimalPlaces < 0 || settings.decimalPlaces > 4) {
          fail('VALIDATION', '소수점 자릿수는 0부터 4까지의 정수로 입력해 주세요.')
        }
        if (!['ROUND', 'FLOOR', 'CEIL'].includes(settings.roundingMode)) fail('VALIDATION', '소수점 처리 방식을 선택해 주세요.')
        if (settings.tieBreakRule !== 'TECH_SCORE' && settings.tieBreakRule !== 'NONE') fail('VALIDATION', '동점 기준을 선택해 주세요.')
        const rate = settings.negotiationThresholdRate ?? null
        if (rate !== null && (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100)) {
          fail('VALIDATION', '협상적격 기준은 0 이상 100 이하의 숫자로 입력하거나 비워 두세요.')
        }
        // 정량점수는 자릿수를 맞추지 않고 더하므로, 이미 입력된 점수가 새 자릿수보다 길면 막는다.
        const vendorIds = new Set(projectVendorsOf(db, projectId).map((row) => row.id))
        if (db.quantScores.some((row) => vendorIds.has(row.projectVendorId) && decimalsOf(row.score) > settings.decimalPlaces)) {
          fail('VALIDATION', `이미 입력된 정량점수 중에 소수 ${settings.decimalPlaces}자리보다 긴 값이 있습니다. 정량·가격평가에서 점수를 먼저 고쳐 주세요.`)
        }
        const { priceFormula: _formula, ...before } = settingsOf(project)
        const next = {
          totalScore: settings.totalScore,
          scoringMethod: settings.scoringMethod,
          commentRequired: settings.commentRequired === true,
          trimMode: settings.trimMode,
          decimalPlaces: settings.decimalPlaces,
          roundingMode: settings.roundingMode,
          tieBreakRule: settings.tieBreakRule,
          negotiationThresholdRate: rate,
        }
        Object.assign(project, next)
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', { projectId, entityType: 'projects', entityId: projectId, before, after: next })
        return clone(project)
      })
    },

    async savePriceFormula(projectId, formula, reason) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        if (project.status === 'CONFIRMED') {
          fail('CONFLICT', '결과가 확정된 사업의 가격 산식은 바꿀 수 없습니다. 바꿔야 하면 먼저 확정을 취소하세요.')
        }
        const hasPrice = leafCriteria(projectCriteria(db, projectId)).some((row) => row.evalType === 'PRICE')
        let next: PriceFormula | null = null
        if (formula !== null) {
          if (!hasPrice) fail('VALIDATION', '가격평가 항목이 없습니다. 평가항목에 가격평가 항목을 먼저 추가해 주세요.')
          next = normalizeFormula(formula)
          assertFormulaValid(next)
        }
        const before = project.priceFormula
        const unchanged = JSON.stringify(before) === JSON.stringify(next)

        if (project.status === 'OPEN') {
          if (next === null && hasPrice) fail('VALIDATION', '평가중에는 가격 산식을 비울 수 없습니다. 산식을 고쳐서 저장해 주세요.')
          if (unchanged) return clone(project)
          if (isBlank(reason)) fail('VALIDATION', '평가중에 가격 산식을 바꾸려면 변경 사유를 적어야 합니다.')
          // 변경 시점에 입찰가격이 입력되어 있던 업체의 변경 전·후 가격점수를 함께 남긴다.
          const vendors = activeVendors(db, projectId).filter((row) => row.bidPrice !== null)
          const scoresWith = (target: PriceFormula | null): Map<Id, number | null> => {
            const map = new Map<Id, number | null>()
            if (target === null) return map
            if (target.mode === 'MANUAL') {
              for (const vendor of vendors) map.set(vendor.id, vendor.manualPriceScore)
            } else {
              for (const result of priceResults(db, project, target)) map.set(result.key, result.score)
            }
            return map
          }
          const beforeScores = scoresWith(before)
          const afterScores = scoresWith(next)
          db.priceFormulaChanges.push({
            id: nextId(db, 'priceFormulaChanges'),
            projectId,
            reason: String(reason).trim(),
            before: clone(before),
            after: clone(next),
            scoreComparison:
              vendors.length === 0
                ? null
                : vendors.map((vendor) => ({
                    projectVendorId: vendor.id,
                    vendorName: vendorNameOf(db, vendor),
                    before: beforeScores.get(vendor.id) ?? null,
                    after: afterScores.get(vendor.id) ?? null,
                  })),
            changedBy: me.id,
            changedAt: ctx.iso(),
          })
        }

        project.priceFormula = next
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'PRICE_FORMULA_UPDATE', {
          projectId,
          entityType: 'projects',
          entityId: projectId,
          before: { priceFormula: before },
          after: { priceFormula: next, reason: clean(reason) },
        })
        return clone(project)
      })
    },

    async listPriceFormulaChanges(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      findProject(db, projectId)
      return db.priceFormulaChanges
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => b.id - a.id)
        .map((row) => ({ ...clone(row), changedByName: userName(db, row.changedBy) }))
    },

    async copyCriteriaFrom(projectId, sourceProjectId) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        requireDraft(project)
        if (projectId === sourceProjectId) fail('VALIDATION', '같은 사업에서는 복사할 수 없습니다. 다른 사업을 선택해 주세요.')
        const source = db.projects.find((row) => row.id === sourceProjectId)
        if (source === undefined) fail('NOT_FOUND', '복사해 올 사업을 찾을 수 없습니다.')

        const sourceCriteria = projectCriteria(db, sourceProjectId)
        const idMap = new Map<Id, Id>()
        for (const row of sourceCriteria) idMap.set(row.id, nextId(db, 'criteria'))
        const copied: Criterion[] = sourceCriteria.map((row) => ({
          ...clone(row),
          id: idMap.get(row.id) ?? row.id,
          projectId,
          parentId: row.parentId === null ? null : (idMap.get(row.parentId) ?? null),
        }))
        const grades = projectGradeLevels(db, sourceProjectId).map((row) => ({ ...clone(row), id: nextId(db, 'gradeLevels'), projectId }))
        const vendorIds = new Set(projectVendorsOf(db, projectId).map((row) => row.id))

        db.criteria = [...db.criteria.filter((row) => row.projectId !== projectId), ...copied]
        db.gradeLevels = [...db.gradeLevels.filter((row) => row.projectId !== projectId), ...grades]
        // 평가항목이 통째로 바뀌므로 이 사업에 입력해 둔 정량점수는 지운다.
        db.quantScores = db.quantScores.filter((row) => !vendorIds.has(row.projectVendorId))
        Object.assign(project, clone(settingsOf(source)))
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', {
          projectId,
          entityType: 'projects',
          entityId: projectId,
          after: { copiedFromProjectId: sourceProjectId, copiedFromCode: source.code },
        })
        return criteriaBundle(db, project)
      })
    },

    async checkOpen(projectId) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return openChecks(db, findProject(db, projectId))
    },

    async openProject(projectId) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        if (project.status !== 'DRAFT') fail('CONFLICT', '준비 상태의 사업만 평가를 개시할 수 있습니다. 이 사업은 이미 개시되었습니다.')
        const failed = openChecks(db, project).filter((item) => !item.ok)
        if (failed.length > 0) {
          fail('CHECK_FAILED', `개시 전 점검에서 ${failed.length}건이 통과하지 못해 평가를 개시할 수 없습니다.`, failed)
        }
        project.status = 'OPEN'
        project.openedAt = ctx.iso()
        project.updatedAt = project.openedAt
        audit(ctx, db, me, 'PROJECT_OPEN', { projectId, entityType: 'projects', entityId: projectId })
        return clone(project)
      })
    },

    async cancelOpen(projectId) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const project = findProject(db, projectId)
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업만 개시를 취소할 수 있습니다.')
        if (projectEvaluationIds(db, projectId).size > 0) {
          fail('CONFLICT', '평가위원이 이미 평가를 입력해 개시를 취소할 수 없습니다.')
        }
        project.status = 'DRAFT'
        project.openedAt = null
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'PROJECT_OPEN_CANCEL', { projectId, entityType: 'projects', entityId: projectId })
        return clone(project)
      })
    },
  }
}
