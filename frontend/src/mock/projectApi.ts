/**
 * 관리자: 사업, 평가기준, 가격 산식, 평가 개시(AdminProjectApi).
 * 사업 상태별로 고칠 수 있는 범위는 docs/01-menu.md 1.2의 표를 따른다.
 */
import type { AdminProjectApi, CriterionInput, GradeSettingsInput, ProjectBasicInput } from '../api/contract'
import { criteriaTotals, leafCriteria, manualPriceScoreOf } from '../domain/scoring'
import { nextProjectCode } from '../domain/projectCode'
import { canEvaluateFor } from '../domain/types'
import type { Criterion, GradeInputMode, GradeLevel, Id, PriceFormula, Project } from '../domain/types'
import { assertFormulaValid, normalizeFormula } from './authApi'
import {
  activeVendors,
  audit,
  clean,
  clone,
  criteriaBundle,
  decimalsOf,
  departmentNameOf,
  fail,
  isBlank,
  isMoney,
  openChecks,
  priceResults,
  projectCriteria,
  projectEvaluationIds,
  projectEvaluatorsOf,
  projectGradeLevels,
  projectSummary,
  projectVendorsOf,
  ratioOrderProblem,
  requireAdmin,
  scoresOf,
  settingsOf,
  userName,
  vendorNameOf,
} from './core'
import type { AdminScope, Ctx } from './core'
import { nextId } from './store'
import type { Db } from './store'

const LOCKED_CRITERIA = '평가가 시작되어 평가기준을 바꿀 수 없습니다. 바꿔야 하면 입력된 평가가 없을 때 개시를 취소하세요.'

function basicFields(input: ProjectBasicInput) {
  return {
    code: String(input.code ?? '').trim(),
    name: String(input.name ?? '').trim(),
    departmentId: input.departmentId,
    description: clean(input.description),
    budgetAmount: input.budgetAmount ?? null,
    estimatedPrice: input.estimatedPrice ?? null,
    evalAt: clean(input.evalAt),
    evalPlace: clean(input.evalPlace),
  }
}

function assertBasicValid(db: Db, scope: AdminScope, fields: ReturnType<typeof basicFields>, selfId: Id | null): void {
  if (fields.code === '') fail('VALIDATION', '사업번호를 입력해 주세요.')
  if (fields.name === '') fail('VALIDATION', '사업명을 입력해 주세요.')
  if (db.projects.some((row) => row.id !== selfId && row.code === fields.code)) {
    // 부서관리자에게는 다른 부서의 사업이 쓰는 번호인지 알 수 있는 말을 하지 않는다.
    fail(
      'VALIDATION',
      scope.departmentId === null
        ? `사업번호 ${fields.code}은(는) 이미 쓰고 있습니다. 다른 번호를 입력해 주세요.`
        : `사업번호 ${fields.code}은(는) 쓸 수 없습니다. 다른 번호를 입력해 주세요.`,
    )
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

/** 발주부서로 고를 수 있는지. 이미 그 부서의 사업이면 사용하지 않는 부서여도 그대로 둘 수 있다. */
function assertDepartment(db: Db, departmentId: Id, current: Id | null): void {
  const department = db.departments.find((row) => row.id === departmentId)
  if (department === undefined) fail('VALIDATION', '발주부서를 선택해 주세요.')
  if (!department.isActive && departmentId !== current) {
    fail('VALIDATION', `'${department.name}'은(는) 사용하지 않는 부서입니다. 다른 부서를 선택해 주세요.`)
  }
}

/**
 * 발주부서를 바꾸기 전에, 배정된 위원이 모두 새 부서에서도 쓸 수 있는 위원인지 본다.
 * 제외된 위원도 복구할 수 있으므로 함께 본다.
 */
function assertEvaluatorsUsableBy(db: Db, project: Project, departmentId: Id): void {
  if (departmentId === project.departmentId) return
  const blocked = projectEvaluatorsOf(db, project.id).flatMap((row) => {
    const user = db.users.find((item) => item.id === row.userId)
    return user === undefined || user.departmentId === null || canEvaluateFor(user, departmentId)
      ? []
      : [`${user.name}(${departmentNameOf(db, user.departmentId)})`]
  })
  if (blocked.length > 0) {
    fail(
      'CONFLICT',
      `다른 부서 소속 평가위원이 배정되어 있어 발주부서를 '${departmentNameOf(db, departmentId)}'(으)로 바꿀 수 없습니다: ${blocked.join(', ')}. 평가위원 탭에서 배정을 취소하거나, 평가위원 관리에서 관리 부서를 공용으로 바꾼 뒤 다시 저장하세요.`,
    )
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
  // 입력 방식은 정성 최하위 문항에만 있다. 상위 항목, 정량, 가격은 무엇을 보냈든 비운다.
  let scoringMethod: Criterion['scoringMethod'] = null
  if (!hasChildren && item.evalType === 'QUAL') {
    if (item.scoringMethod !== 'GRADE' && item.scoringMethod !== 'DIRECT') {
      fail('VALIDATION', `'${name}' 문항의 입력 방식(등급 선택, 점수 직접 입력)을 선택해 주세요.`)
    }
    scoringMethod = item.scoringMethod
  }
  return { evalType: item.evalType, name, description: clean(item.description), maxScore, scoringMethod }
}

/**
 * 남아 있는 문항의 등급별 점수. 등급 선택 문항이고 모든 점수가 새 배점 안이면 유지하고,
 * 아니면 비운다(비운 상태로는 개시할 수 없으므로 다시 정하게 된다).
 */
function keptGradeScores(
  before: Criterion | undefined,
  after: ReturnType<typeof cleanCriterion>,
  mode: GradeInputMode,
): Criterion['gradeScores'] {
  const scores = before?.gradeScores ?? null
  if (scores === null || mode !== 'SCORE' || after.scoringMethod !== 'GRADE') return null
  return scores.every((entry) => entry.score <= (after.maxScore ?? 0)) ? clone(scores) : null
}

/** 문항마다 적은 등급별 점수를 검사해 저장할 모양으로 바꾼다. 등급 선택 문항이 하나라도 빠지면 저장하지 않는다. */
function gradeScoresByCriterion(
  gradeLeaves: Criterion[],
  levels: GradeLevel[],
  input: GradeSettingsInput['scores'],
): Map<Id, NonNullable<Criterion['gradeScores']>> {
  const result = new Map<Id, NonNullable<Criterion['gradeScores']>>()
  if (levels.length === 0) return result
  for (const row of Array.isArray(input) ? input : []) {
    const leaf = gradeLeaves.find((item) => item.id === row?.criterionId)
    if (leaf === undefined) {
      fail('VALIDATION', '등급 선택 문항이 아닌 항목에 등급별 점수가 들어 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.')
    }
    if (result.has(leaf.id)) fail('VALIDATION', `'${leaf.name}' 문항의 등급별 점수가 두 번 들어 있습니다.`)
    const scores = Array.isArray(row.scores) ? row.scores : []
    if (scores.length !== levels.length) fail('VALIDATION', `'${leaf.name}' 문항의 등급별 점수를 모든 등급에 입력해 주세요.`)
    const max = leaf.maxScore ?? 0
    const entries = levels.map((level, index) => {
      const score = scores[index]
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > max) {
        fail('VALIDATION', `'${leaf.name}' 문항의 '${level.label}' 등급 점수는 0점 이상 ${max}점 이하로 입력해 주세요.`)
      }
      if (decimalsOf(score) > 2) {
        fail('VALIDATION', `'${leaf.name}' 문항의 '${level.label}' 등급 점수는 소수 둘째 자리까지만 입력해 주세요.`)
      }
      if (index > 0 && score > scores[index - 1]) {
        fail('VALIDATION', `'${leaf.name}' 문항의 '${level.label}' 등급 점수(${score}점)가 앞 등급의 점수(${scores[index - 1]}점)보다 높습니다.`)
      }
      return { gradeLevelId: level.id, score }
    })
    result.set(leaf.id, entries)
  }
  const missing = gradeLeaves.filter((leaf) => !result.has(leaf.id))
  if (missing.length > 0) {
    fail('VALIDATION', `등급별 점수를 입력하지 않은 문항이 있습니다: ${missing.map((leaf) => leaf.name).join(', ')}`)
  }
  return result
}

export function createProjectApi(ctx: Ctx): AdminProjectApi {
  return {
    async listProjects() {
      const db = ctx.read()
      return requireAdmin(ctx, db)
        .projects()
        .sort((a, b) => b.id - a.id)
        .map((project) => projectSummary(db, project))
    },

    async getProject(projectId) {
      const db = ctx.read()
      return projectSummary(db, requireAdmin(ctx, db).project(projectId))
    },

    async createProject(input) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const fields = basicFields(input)
        if (fields.code === '') {
          // 번호는 부서와 관계없이 시스템 전체에서 하나로 이어 매긴다.
          const code = nextProjectCode(db.projects.map((row) => row.code), ctx.now())
          if (code === null) fail('CONFLICT', '올해의 사업번호를 모두 썼습니다. 사업번호를 직접 입력해 주세요.')
          fields.code = code
        }
        if (scope.departmentId !== null && fields.departmentId !== scope.departmentId) {
          fail('FORBIDDEN', '부서관리자는 소속 부서의 사업만 등록할 수 있습니다.')
        }
        assertBasicValid(db, scope, fields, null)
        assertDepartment(db, fields.departmentId, null)
        const now = ctx.iso()
        const project: Project = {
          id: nextId(db, 'projects'),
          ...fields,
          status: 'DRAFT',
          isPublished: true,
          openedAt: null,
          createdBy: me.id,
          createdAt: now,
          updatedAt: now,
          // 집계 설정의 기본값(docs/04-erd.md projects, AGENTS.md 8장)
          totalScore: 100,
          gradeInputMode: 'RATIO',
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

    async updateProject(projectId, input, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        if (project.status === 'CONFIRMED') {
          fail('CONFLICT', '결과가 확정된 사업의 기본정보는 바꿀 수 없습니다. 바꿔야 하면 먼저 확정을 취소하세요.')
        }
        const fields = basicFields(input)
        const before = basicFields(project)
        if (scope.departmentId !== null && fields.departmentId !== before.departmentId) {
          fail('FORBIDDEN', '사업의 발주부서는 전체관리자만 바꿀 수 있습니다.')
        }
        assertBasicValid(db, scope, fields, project.id)
        assertDepartment(db, fields.departmentId, before.departmentId)
        if (project.status === 'OPEN') {
          const locked = (['code', 'name', 'departmentId', 'description'] as const).filter((key) => before[key] !== fields[key])
          if (locked.length > 0) {
            fail('CONFLICT', '평가중에는 평가 일시·장소와 추정가격·사업예산만 바꿀 수 있습니다. 사업번호, 사업명, 발주부서, 사업 개요는 바꿀 수 없습니다.')
          }
          // 추정가격·사업예산을 고치면 가격점수가 달라질 수 있으므로 가격 산식을 바꿀 때처럼 사유를 받는다.
          const amountChanged = before.budgetAmount !== fields.budgetAmount || before.estimatedPrice !== fields.estimatedPrice
          if (amountChanged && isBlank(reason)) {
            fail('VALIDATION', '평가중에 추정가격이나 사업예산을 바꾸려면 변경 사유를 적어야 합니다.')
          }
        }
        assertEvaluatorsUsableBy(db, project, fields.departmentId)
        Object.assign(project, fields)
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'PROJECT_UPDATE', {
          projectId,
          entityType: 'projects',
          entityId: projectId,
          before,
          after: isBlank(reason) ? fields : { ...fields, reason: clean(reason) },
        })
        return clone(project)
      })
    },

    async getCriteria(projectId) {
      const db = ctx.read()
      return criteriaBundle(db, requireAdmin(ctx, db).project(projectId))
    },

    async saveCriteria(projectId, items) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        requireDraft(project)
        if (!Array.isArray(items)) fail('VALIDATION', '평가항목 목록이 올바르지 않습니다.')

        const existing = projectCriteria(db, projectId)
        const existingIds = new Set(existing.map((row) => row.id))
        const existingById = new Map(existing.map((row) => [row.id, row]))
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
          next.push({
            id: parentId,
            projectId,
            parentId: null,
            ...parentFields,
            sortOrder: order,
            gradeScores: keptGradeScores(existingById.get(parentId), parentFields, project.gradeInputMode),
          })
          for (const child of children) {
            if ('children' in child && Array.isArray((child as CriterionInput).children) && (child as CriterionInput).children!.length > 0) {
              fail('VALIDATION', '평가항목은 평가부문과 세부항목의 2단까지만 만들 수 있습니다.')
            }
            const childFields = cleanCriterion(child, false)
            if (childFields.evalType !== parentFields.evalType) {
              fail('VALIDATION', `'${childFields.name}' 항목의 유형이 평가부문 '${parentFields.name}'과 다릅니다. 세부항목은 평가부문과 같은 유형이어야 합니다.`)
            }
            order += 1
            const childId = keepId(child.id)
            next.push({
              id: childId,
              projectId,
              parentId,
              ...childFields,
              sortOrder: order,
              gradeScores: keptGradeScores(existingById.get(childId), childFields, project.gradeInputMode),
            })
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

        // 직접 입력한 가격점수도 새 배점보다 크면 저장을 막는다. 가격 항목이 없어지면 함께 지운다.
        const priceLeaf = leaves.find((row) => row.evalType === 'PRICE')
        for (const vendor of projectVendorsOf(db, projectId)) {
          if (priceLeaf === undefined) {
            vendor.manualPriceScore = null
            vendor.manualPriceBasis = null
          } else if (
            project.priceFormula?.mode === 'MANUAL' &&
            vendor.manualPriceScore !== null &&
            vendor.manualPriceScore > (priceLeaf.maxScore ?? 0)
          ) {
            fail(
              'VALIDATION',
              `${vendorNameOf(db, vendor)}에 직접 입력한 가격점수(${vendor.manualPriceScore}점)가 새 배점(${priceLeaf.maxScore}점)보다 큽니다. 정량·가격평가에서 점수를 먼저 고쳐 주세요.`,
            )
          }
        }

        const before = existing
        db.criteria = [...db.criteria.filter((row) => row.projectId !== projectId), ...next]
        // 가격 항목이 없으면 가격 산식도 두지 않는다(docs/04-erd.md price_formula_json).
        if (!leaves.some((row) => row.evalType === 'PRICE')) project.priceFormula = null
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', { projectId, entityType: 'criteria', entityId: projectId, before, after: next })
        return criteriaBundle(db, project)
      })
    },

    async saveGradeLevels(projectId, input) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        requireDraft(project)
        const mode = input?.mode
        const items = input?.levels
        if (mode !== 'RATIO' && mode !== 'SCORE') fail('VALIDATION', '평가등급의 점수를 정하는 방법(비율, 점수)을 선택해 주세요.')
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
        // 점수 방식에서는 비율을 계산에 쓰지 않으므로 순서를 보지 않는다.
        const disorder = mode === 'RATIO' ? ratioOrderProblem(next) : null
        if (disorder !== null) fail('VALIDATION', `${disorder} 비율을 고치거나 등급의 순서를 바꿔 주세요.`)
        // 등급을 고르는 문항마다 등급별 점수를 붙인다. 비율 방식이면 배점 × 비율로 계산하므로 비운다.
        const gradeLeaves = leafCriteria(projectCriteria(db, projectId)).filter((row) => row.evalType === 'QUAL' && row.scoringMethod === 'GRADE')
        const scores = mode === 'SCORE' ? gradeScoresByCriterion(gradeLeaves, next, input.scores) : null
        const scoresBefore = gradeLeaves.map((row) => ({ criterionId: row.id, gradeScores: row.gradeScores }))
        const modeBefore = project.gradeInputMode
        for (const row of projectCriteria(db, projectId)) row.gradeScores = scores?.get(row.id) ?? null
        project.gradeInputMode = mode
        db.gradeLevels = [...db.gradeLevels.filter((row) => row.projectId !== projectId), ...next]
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'CRITERIA_UPDATE', {
          projectId,
          entityType: 'grade_levels',
          entityId: projectId,
          before: { mode: modeBefore, levels: existing, scores: scoresBefore },
          after: { mode, levels: next, scores: gradeLeaves.map((row) => ({ criterionId: row.id, gradeScores: row.gradeScores })) },
        })
        return criteriaBundle(db, project)
      })
    },

    async saveSettings(projectId, settings) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        requireDraft(project)
        if (typeof settings.totalScore !== 'number' || !Number.isFinite(settings.totalScore) || settings.totalScore <= 0) {
          fail('VALIDATION', '사업 총점을 0보다 큰 숫자로 입력해 주세요.')
        }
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
        if (
          project.priceFormula?.mode === 'MANUAL' &&
          projectVendorsOf(db, projectId).some((row) => row.manualPriceScore !== null && decimalsOf(row.manualPriceScore) > settings.decimalPlaces)
        ) {
          fail('VALIDATION', `직접 입력한 가격점수 중에 소수 ${settings.decimalPlaces}자리보다 긴 값이 있습니다. 정량·가격평가에서 점수를 먼저 고쳐 주세요.`)
        }
        const { priceFormula: _formula, gradeInputMode: _mode, ...before } = settingsOf(project)
        const next = {
          totalScore: settings.totalScore,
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
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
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
              const priceMax = criteriaTotals(projectCriteria(db, projectId)).price
              for (const vendor of vendors) map.set(vendor.id, manualPriceScoreOf(vendor.manualPriceScore, priceMax, project).score)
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
      requireAdmin(ctx, db).project(projectId)
      return db.priceFormulaChanges
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => b.id - a.id)
        .map((row) => ({ ...clone(row), changedByName: userName(db, row.changedBy) }))
    },

    async copyCriteriaFrom(projectId, sourceProjectId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        requireDraft(project)
        if (projectId === sourceProjectId) fail('VALIDATION', '같은 사업에서는 복사할 수 없습니다. 다른 사업을 선택해 주세요.')
        // 원본도 자기 범위 안의 사업이어야 한다.
        const source = scope.project(sourceProjectId)

        const sourceCriteria = projectCriteria(db, sourceProjectId)
        const idMap = new Map<Id, Id>()
        for (const row of sourceCriteria) idMap.set(row.id, nextId(db, 'criteria'))
        const gradeIdMap = new Map<Id, Id>()
        const grades = projectGradeLevels(db, sourceProjectId).map((row) => {
          const id = nextId(db, 'gradeLevels')
          gradeIdMap.set(row.id, id)
          return { ...clone(row), id, projectId }
        })
        const copied: Criterion[] = sourceCriteria.map((row) => ({
          ...clone(row),
          id: idMap.get(row.id) ?? row.id,
          projectId,
          parentId: row.parentId === null ? null : (idMap.get(row.parentId) ?? null),
          // 등급별 점수도 새로 만든 등급을 가리키게 한다.
          gradeScores:
            row.gradeScores?.flatMap((entry) => {
              const gradeLevelId = gradeIdMap.get(entry.gradeLevelId)
              return gradeLevelId === undefined ? [] : [{ gradeLevelId, score: entry.score }]
            }) ?? null,
        }))
        const vendorIds = new Set(projectVendorsOf(db, projectId).map((row) => row.id))

        db.criteria = [...db.criteria.filter((row) => row.projectId !== projectId), ...copied]
        db.gradeLevels = [...db.gradeLevels.filter((row) => row.projectId !== projectId), ...grades]
        // 평가항목이 통째로 바뀌므로 이 사업에 입력해 둔 정량점수와 직접 입력한 가격점수는 지운다.
        db.quantScores = db.quantScores.filter((row) => !vendorIds.has(row.projectVendorId))
        for (const vendor of projectVendorsOf(db, projectId)) {
          vendor.manualPriceScore = null
          vendor.manualPriceBasis = null
        }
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
      return openChecks(db, requireAdmin(ctx, db).project(projectId))
    },

    async openProject(projectId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        if (project.status !== 'DRAFT') fail('CONFLICT', '준비 상태의 사업만 평가를 개시할 수 있습니다. 이 사업은 이미 개시되었습니다.')
        const failed = openChecks(db, project).filter((item) => !item.ok)
        if (failed.length > 0) {
          fail('CHECK_FAILED', `개시 전 점검에서 ${failed.length}건이 통과하지 못해 평가를 개시할 수 없습니다.`, failed)
        }
        project.status = 'OPEN'
        project.isPublished = true
        project.openedAt = ctx.iso()
        project.updatedAt = project.openedAt
        audit(ctx, db, me, 'PROJECT_OPEN', { projectId, entityType: 'projects', entityId: projectId })
        return clone(project)
      })
    },

    async setPublished(projectId, published, reason) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const project = scope.project(projectId)
        if (project.status === 'DRAFT') fail('CONFLICT', '평가를 개시한 사업에서만 게시를 중지하거나 시작할 수 있습니다.')
        if (typeof published !== 'boolean') fail('VALIDATION', '게시를 중지할지 시작할지 선택해 주세요.')
        if (project.isPublished === published) {
          fail('CONFLICT', published ? '이미 평가위원에게 게시 중인 사업입니다.' : '이미 게시를 중지한 사업입니다.')
        }
        if (!published && isBlank(reason)) fail('VALIDATION', '게시를 중지하는 사유를 적어 주세요.')
        project.isPublished = published
        project.updatedAt = ctx.iso()
        audit(ctx, db, scope.me, published ? 'PROJECT_PUBLISH_START' : 'PROJECT_PUBLISH_STOP', {
          projectId,
          entityType: 'projects',
          entityId: projectId,
          after: isBlank(reason) ? undefined : { reason: clean(reason) },
        })
        return clone(project)
      })
    },

    async cancelOpen(projectId) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const project = scope.project(projectId)
        if (project.status !== 'OPEN') fail('CONFLICT', '평가중인 사업만 개시를 취소할 수 있습니다.')
        const evaluationIds = projectEvaluationIds(db, projectId)
        const hasContent = db.evaluations.some(
          (row) =>
            evaluationIds.has(row.id) &&
            (row.status !== 'DRAFT' || !isBlank(row.overallComment) || scoresOf(db, row.id).length > 0),
        )
        if (hasContent) fail('CONFLICT', '평가위원이 이미 평가를 입력해 개시를 취소할 수 없습니다.')
        // 평가를 초기화한 뒤에도 변경 요청 기록은 남아 있고, 그 기록이 가리키는 평가표를 지울 수 없다.
        if (db.changeRequests.some((row) => evaluationIds.has(row.evaluationId))) {
          fail('CONFLICT', '변경 요청 기록이 있는 사업은 개시를 취소할 수 없습니다.')
        }
        // 입력했다가 지워 내용이 없는 평가표 행은 남기지 않는다.
        db.evaluations = db.evaluations.filter((row) => !evaluationIds.has(row.id))
        // 준비 상태에서 업체 구성이 바뀔 수 있으므로 이해충돌 확인서는 다시 받는다. 보안서약서는 그대로 유효하다.
        const evaluatorIds = new Set(projectEvaluatorsOf(db, projectId).map((row) => row.id))
        const voided = db.pledges.filter(
          (row) => evaluatorIds.has(row.projectEvaluatorId) && row.pledgeType === 'CONFLICT' && row.voidedAt === null,
        )
        for (const pledge of voided) pledge.voidedAt = ctx.iso()
        project.status = 'DRAFT'
        project.isPublished = true
        project.openedAt = null
        project.updatedAt = ctx.iso()
        audit(ctx, db, me, 'PROJECT_OPEN_CANCEL', {
          projectId,
          entityType: 'projects',
          entityId: projectId,
          after: { deletedEmptyEvaluationCount: evaluationIds.size, voidedConflictPledgeCount: voided.length },
        })
        return clone(project)
      })
    },
  }
}
