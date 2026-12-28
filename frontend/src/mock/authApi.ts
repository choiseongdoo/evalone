/**
 * 인증과 부서·계정·업체·서약서 양식·가격 산식 보관함(AuthApi, AdminMasterApi).
 * 로그인 방식은 이 파일에만 있다. UWIN·SSO를 연계할 때는 이 부분만 바꾼다.
 */
import type { AdminMasterApi, AuthApi, IssuedAccount, UpdatedUser, UserInput, VendorInput } from '../api/contract'
import { validatePriceFormula } from '../domain/priceFormula'
import { isEmailAddress } from '../domain/mailRules'
import { canEvaluateFor } from '../domain/types'
import type { Id, PriceFormula, Role } from '../domain/types'
import {
  audit,
  clean,
  clone,
  currentUser,
  departmentNameOf,
  fail,
  isBlank,
  requireAdmin,
  requireSystemAdmin,
  requireUser,
  setSession,
  toSessionUser,
  toUser,
  userName,
} from './core'
import type { Ctx } from './core'
import { generateTempPassword, hashPassword, randomToken } from './crypto'
import { nextId } from './store'
import type { Db, UserRow } from './store'

const LOGIN_FAILED = '아이디 또는 비밀번호가 맞지 않습니다.'
const MIN_PASSWORD_LENGTH = 8

/** 저장할 산식을 정리한다. 빈 조건은 "조건 없음"(null)으로 바꾼다. */
export function normalizeFormula(formula: PriceFormula): PriceFormula {
  const manual = formula.mode === 'MANUAL'
  return {
    mode: manual ? 'MANUAL' : 'FORMULA',
    name: String(formula.name ?? '').trim(),
    description: clean(formula.description),
    definitions: manual
      ? []
      : (formula.definitions ?? []).map((item) => ({ name: String(item.name ?? ''), expression: String(item.expression ?? '') })),
    branches: manual
      ? []
      : (formula.branches ?? []).map((item) => ({
          condition: isBlank(item.condition) ? null : String(item.condition),
          expression: String(item.expression ?? ''),
        })),
    clampToRange: manual ? false : formula.clampToRange === true,
    grammarVersion: 1,
  }
}

/** 산식을 다시 검사한다(화면이 검사했더라도). 오류가 있으면 저장하지 않는다. */
export function assertFormulaValid(formula: PriceFormula): void {
  const errors = validatePriceFormula(formula).filter((issue) => issue.level === 'error')
  if (errors.length > 0) {
    fail('VALIDATION', `가격 산식에 오류가 ${errors.length}건 있어 저장할 수 없습니다. ${errors[0].message}`)
  }
}

export function createAuthApi(ctx: Ctx): AuthApi {
  return {
    async login(loginId, password) {
      const typedId = String(loginId ?? '').trim()
      const user = ctx.read().users.find((row) => row.loginId === typedId)
      const usable = user !== undefined && user.isActive && user.authProvider === 'LOCAL' && user.passwordHash !== null
      const matched = usable && (await hashPassword(String(password ?? ''), user.passwordSalt ?? '')) === user.passwordHash
      if (!matched) {
        // 정지된 계정, 없는 아이디, 틀린 비밀번호를 구별해 알려주지 않는다.
        ctx.write((db) => {
          audit(ctx, db, null, 'LOGIN_FAIL', { actorName: typedId.slice(0, 50), entityType: 'users', entityId: user?.id ?? null })
        })
        fail('UNAUTHENTICATED', LOGIN_FAILED)
      }
      return ctx.write((db) => {
        const row = db.users.find((item) => item.id === user.id)
        // 해시를 계산하는 사이에 정지되거나 비밀번호가 바뀌었으면 들이지 않는다.
        if (row === undefined || !row.isActive || row.passwordHash !== user.passwordHash) fail('UNAUTHENTICATED', LOGIN_FAILED)
        row.lastLoginAt = ctx.iso()
        setSession(ctx, row)
        audit(ctx, db, row, 'LOGIN', { entityType: 'users', entityId: row.id })
        return toSessionUser(db, row)
      })
    },

    async logout() {
      const user = currentUser(ctx, ctx.read())
      setSession(ctx, null)
      if (user !== null) {
        ctx.write((db) => {
          audit(ctx, db, user, 'LOGOUT', { entityType: 'users', entityId: user.id })
        })
      }
    },

    async me() {
      const db = ctx.read()
      const user = currentUser(ctx, db)
      return user === null ? null : toSessionUser(db, user)
    },

    async changePassword(currentPassword, newPassword) {
      const me = requireUser(ctx, ctx.read(), { allowMustChange: true })
      if (me.authProvider !== 'LOCAL' || me.passwordHash === null) {
        fail('CONFLICT', '통합인증(SSO) 계정은 여기서 비밀번호를 바꿀 수 없습니다.')
      }
      const next = String(newPassword ?? '')
      if ((await hashPassword(String(currentPassword ?? ''), me.passwordSalt ?? '')) !== me.passwordHash) {
        fail('VALIDATION', '현재 비밀번호가 맞지 않습니다. 다시 입력해 주세요.')
      }
      if (next.length < MIN_PASSWORD_LENGTH) {
        fail('VALIDATION', `새 비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상으로 입력해 주세요.`)
      }
      if (next === currentPassword) fail('VALIDATION', '현재 비밀번호와 다른 비밀번호를 입력해 주세요.')
      const salt = randomToken(8)
      const hash = await hashPassword(next, salt)
      let switched = false
      const save = (db: Db) => {
        const row = requireUser(ctx, db, { allowMustChange: true })
        row.passwordSalt = salt
        row.passwordHash = hash
        row.mustChangePassword = false
        row.updatedAt = ctx.iso()
        // 비밀번호를 바꾼 이 탭은 로그인을 이어 가고, 옛 비밀번호로 연 다른 로그인은 끊긴다.
        // 저장을 알리는 순간 화면이 로그인을 다시 확인하므로 저장하기 전에 바꿔 둔다.
        setSession(ctx, row)
        switched = true
        audit(ctx, db, row, 'PASSWORD_CHANGE', { entityType: 'users', entityId: row.id })
        return toSessionUser(db, row)
      }
      try {
        return ctx.write(save)
      } catch (e) {
        // 저장하지 못했으면 비밀번호도 그대로이므로 이 탭의 로그인을 되돌린다.
        if (switched) setSession(ctx, me)
        throw e
      }
    },
  }
}

function userFields(input: Omit<UserInput, 'loginId' | 'role'>) {
  const fields = {
    name: String(input.name ?? '').trim(),
    affiliation: clean(input.affiliation),
    position: clean(input.position),
    phone: clean(input.phone),
    email: clean(input.email),
  }
  if (fields.name === '') fail('VALIDATION', '성명을 입력해 주세요.')
  // 안내 메일을 이 주소로 보내므로 한 사람의 주소인지 저장할 때 확인한다.
  if (fields.email !== null && !isEmailAddress(fields.email)) {
    fail('VALIDATION', '이메일 주소의 형식이 올바르지 않습니다. 예: name@example.com')
  }
  return fields
}

/** 역할에 맞는 소속 부서. 부서관리자는 필수, 평가위원은 비우면 공용 위원, 전체관리자는 두지 않는다. */
function departmentFor(db: Db, role: Role, departmentId: Id | null | undefined, current: Id | null): Id | null {
  if (role === 'ADMIN') return null
  const id = departmentId ?? null
  if (id === null) {
    if (role === 'DEPT_ADMIN') fail('VALIDATION', '부서관리자는 소속 부서를 선택해 주세요.')
    return null
  }
  const department = db.departments.find((row) => row.id === id)
  if (department === undefined) fail('VALIDATION', '선택한 부서를 찾을 수 없습니다. 부서를 다시 선택해 주세요.')
  // 이미 속해 있던 부서가 사용 중지된 것은 그대로 둘 수 있다.
  if (!department.isActive && id !== current) fail('VALIDATION', `'${department.name}'은(는) 사용하지 않는 부서입니다. 다른 부서를 선택해 주세요.`)
  return id
}

/**
 * 위원을 한 부서 소속으로 바꾸기 전에, 다른 부서의 사업에 배정된 기록이 없는지 본다.
 * 소속이 되면 그 부서의 관리자가 비밀번호를 초기화할 수 있으므로, 남의 사업을 볼 수 있는 계정을 넘겨서는 안 된다.
 * 제외된 배정도 복구할 수 있어 함께 본다. 공용(null)으로 바꾸는 것은 언제나 된다.
 */
function assertMovable(db: Db, user: UserRow, departmentId: Id | null): void {
  if (departmentId === null || departmentId === user.departmentId) return
  const names = db.projectEvaluators
    .filter((row) => row.userId === user.id)
    .flatMap((row) => db.projects.find((item) => item.id === row.projectId) ?? [])
    .filter((project) => !canEvaluateFor({ departmentId }, project.departmentId))
    .map((project) => `${project.name}(${departmentNameOf(db, project.departmentId)})`)
  if (names.length > 0) {
    fail(
      'CONFLICT',
      `${user.name} 위원은 다른 부서의 사업에 배정된 기록이 있어 '${departmentNameOf(db, departmentId)}' 소속으로 바꿀 수 없습니다: ${names.join(', ')}. 관리 부서를 공용으로 두거나, 준비 중인 사업이면 배정을 취소한 뒤 다시 바꾸세요.`,
    )
  }
}

function departmentName(db: Db, name: unknown, selfId: Id | null): string {
  const next = String(name ?? '').trim()
  if (next === '') fail('VALIDATION', '부서 이름을 입력해 주세요.')
  if (db.departments.some((row) => row.id !== selfId && row.name === next)) {
    fail('VALIDATION', `'${next}'은(는) 이미 등록된 부서입니다. 다른 이름을 입력해 주세요.`)
  }
  return next
}

function vendorFields(input: VendorInput) {
  return {
    name: String(input.name ?? '').trim(),
    businessNo: clean(input.businessNo),
    ceoName: clean(input.ceoName),
    contactName: clean(input.contactName),
    contactPhone: clean(input.contactPhone),
    contactEmail: clean(input.contactEmail),
  }
}

interface IssuedPassword {
  tempPassword: string
  salt: string
  hash: string
}

export function createMasterApi(ctx: Ctx): AdminMasterApi {
  /** 임시 비밀번호를 만든다. 계정에 넣는 것은 부르는 쪽이 한다. */
  async function issuePassword(): Promise<IssuedPassword> {
    const tempPassword = generateTempPassword()
    const salt = randomToken(8)
    return { tempPassword, salt, hash: await hashPassword(tempPassword, salt) }
  }

  /** 계정의 비밀번호를 임시 비밀번호로 바꾼다. 다음 로그인 때 바꾸게 하고, 열려 있던 로그인은 끊긴다(currentUser). */
  function replacePassword(db: Db, actor: UserRow, row: UserRow, issued: IssuedPassword): void {
    row.passwordSalt = issued.salt
    row.passwordHash = issued.hash
    row.mustChangePassword = true
    row.updatedAt = ctx.iso()
    audit(ctx, db, actor, 'PASSWORD_RESET', { entityType: 'users', entityId: row.id })
  }

  return {
    async listDepartments() {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return clone(db.departments).sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.id - b.id)
    },

    async createDepartment(input) {
      return ctx.write((db) => {
        const { me } = requireSystemAdmin(ctx, db)
        const name = departmentName(db, input?.name, null)
        const now = ctx.iso()
        const row = { id: nextId(db, 'departments'), name, isActive: true, createdAt: now, updatedAt: now }
        db.departments.push(row)
        audit(ctx, db, me, 'DEPARTMENT_CREATE', { entityType: 'departments', entityId: row.id, after: { name } })
        return clone(row)
      })
    },

    async updateDepartment(id, input) {
      return ctx.write((db) => {
        const { me } = requireSystemAdmin(ctx, db)
        const row = db.departments.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '부서를 찾을 수 없습니다.')
        const before = { name: row.name, isActive: row.isActive }
        row.name = departmentName(db, input?.name, id)
        row.isActive = input?.isActive === true
        row.updatedAt = ctx.iso()
        audit(ctx, db, me, 'DEPARTMENT_UPDATE', {
          entityType: 'departments',
          entityId: row.id,
          before,
          after: { name: row.name, isActive: row.isActive },
        })
        return clone(row)
      })
    },

    async listUsers(filter) {
      const db = ctx.read()
      return requireAdmin(ctx, db)
        .users()
        .filter((row) => filter?.role === undefined || row.role === filter.role)
        .sort((a, b) => a.id - b.id)
        .map((row) => clone(toUser(row)))
    },

    async createUser(input): Promise<IssuedAccount> {
      const { me: actor } = requireAdmin(ctx, ctx.read())
      if (actor.role !== 'ADMIN' && input.role !== 'EVALUATOR') {
        fail('FORBIDDEN', '부서관리자는 평가위원만 등록할 수 있습니다. 관리자 계정은 전체관리자가 등록합니다.')
      }
      const loginId = String(input.loginId ?? '').trim()
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/.test(loginId)) {
        fail('VALIDATION', '아이디는 영문자나 숫자로 시작하고, 영문자·숫자·마침표·밑줄·붙임표만 써서 3~30자로 입력해 주세요.')
      }
      const fields = userFields(input)
      if (input.role !== 'ADMIN' && input.role !== 'DEPT_ADMIN' && input.role !== 'EVALUATOR') fail('VALIDATION', '역할을 선택해 주세요.')
      if (input.role === 'EVALUATOR' && input.evaluatorType !== 'INTERNAL' && input.evaluatorType !== 'EXTERNAL') {
        fail('VALIDATION', '평가위원은 내부·외부 구분을 선택해 주세요.')
      }
      const issued = await issuePassword()
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const own = db.departments.find((row) => row.id === scope.departmentId)
        if (own !== undefined && !own.isActive) {
          fail('VALIDATION', `'${own.name}'은(는) 사용하지 않는 부서여서 새 계정을 등록할 수 없습니다. 전체관리자에게 문의해 주세요.`)
        }
        // 부서관리자가 등록하는 위원은 무엇을 보냈든 자기 부서 위원이 된다.
        const departmentId = departmentFor(db, input.role, scope.departmentId ?? input.departmentId, null)
        if (db.users.some((row) => row.loginId.toLowerCase() === loginId.toLowerCase())) {
          fail('VALIDATION', `'${loginId}'은(는) 이미 쓰고 있는 아이디입니다. 다른 아이디를 입력해 주세요.`)
        }
        const now = ctx.iso()
        const row = {
          id: nextId(db, 'users'),
          loginId,
          ...fields,
          role: input.role,
          evaluatorType: input.role === 'EVALUATOR' ? input.evaluatorType : null,
          departmentId,
          authProvider: 'LOCAL' as const,
          externalId: null,
          mustChangePassword: true,
          isActive: true,
          lastLoginAt: null,
          createdAt: now,
          updatedAt: now,
          passwordHash: issued.hash,
          passwordSalt: issued.salt,
        }
        db.users.push(row)
        audit(ctx, db, scope.me, 'USER_CREATE', { entityType: 'users', entityId: row.id, after: toUser(row) })
        return { user: clone(toUser(row)), tempPassword: issued.tempPassword }
      })
    },

    async updateUser(id, input): Promise<UpdatedUser> {
      const issued = await issuePassword()
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const row = scope.manageableUser(id)
        const fields = userFields(input)
        // 부서관리자는 위원의 소속 부서를 바꿀 수 없다. 다른 부서로 보내거나 공용으로 돌리는 것은 전체관리자가 한다.
        const departmentId = departmentFor(db, row.role, scope.departmentId ?? input.departmentId, row.departmentId)
        if (row.role === 'EVALUATOR' && input.evaluatorType !== 'INTERNAL' && input.evaluatorType !== 'EXTERNAL') {
          fail('VALIDATION', '평가위원은 내부·외부 구분을 선택해 주세요.')
        }
        assertMovable(db, row, departmentId)
        // 이전 부서의 관리자가 아는 비밀번호나 열어 둔 로그인으로 새 부서의 사업을 볼 수 없게 한다.
        const moved = row.role === 'EVALUATOR' && row.departmentId !== departmentId && row.authProvider === 'LOCAL'
        const before = toUser(clone(row))
        Object.assign(row, fields)
        row.evaluatorType = row.role === 'EVALUATOR' ? input.evaluatorType : null
        row.departmentId = departmentId
        row.updatedAt = ctx.iso()
        audit(ctx, db, scope.me, 'USER_UPDATE', { entityType: 'users', entityId: row.id, before, after: toUser(row) })
        if (moved) replacePassword(db, scope.me, row, issued)
        return { user: clone(toUser(row)), tempPassword: moved ? issued.tempPassword : null }
      })
    },

    async resetPassword(id): Promise<IssuedAccount> {
      requireAdmin(ctx, ctx.read()).manageableUser(id)
      const issued = await issuePassword()
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const row = scope.manageableUser(id)
        if (row.authProvider !== 'LOCAL') fail('CONFLICT', '통합인증(SSO) 계정은 비밀번호를 초기화할 수 없습니다.')
        replacePassword(db, scope.me, row, issued)
        return { user: clone(toUser(row)), tempPassword: issued.tempPassword }
      })
    },

    async setUserActive(id, isActive) {
      return ctx.write((db) => {
        const scope = requireAdmin(ctx, db)
        const { me } = scope
        const row = scope.manageableUser(id)
        if (row.id === me.id && !isActive) fail('CONFLICT', '지금 로그인한 본인 계정은 정지할 수 없습니다.')
        if (row.isActive !== isActive) {
          row.isActive = isActive
          row.updatedAt = ctx.iso()
          audit(ctx, db, me, 'USER_UPDATE', {
            entityType: 'users',
            entityId: row.id,
            before: { isActive: !isActive },
            after: { isActive },
          })
        }
        return clone(toUser(row))
      })
    },

    async listVendors() {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return clone(db.vendors).sort((a, b) => a.id - b.id)
    },

    async createVendor(input) {
      return ctx.write((db) => {
        const { me } = requireAdmin(ctx, db)
        const fields = vendorFields(input)
        if (fields.name === '') fail('VALIDATION', '상호를 입력해 주세요.')
        if (fields.businessNo !== null && db.vendors.some((row) => row.businessNo === fields.businessNo)) {
          fail('VALIDATION', `사업자등록번호 ${fields.businessNo}은(는) 이미 등록된 업체의 번호입니다.`)
        }
        const now = ctx.iso()
        const row = { id: nextId(db, 'vendors'), ...fields, createdAt: now, updatedAt: now }
        db.vendors.push(row)
        audit(ctx, db, me, 'VENDOR_CREATE', { entityType: 'vendors', entityId: row.id, after: row })
        return clone(row)
      })
    },

    async updateVendor(id, input) {
      return ctx.write((db) => {
        // 업체 대장은 여러 부서가 함께 쓰므로 고치는 것은 전체관리자만 한다.
        const { me } = requireSystemAdmin(ctx, db)
        const row = db.vendors.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '업체를 찾을 수 없습니다.')
        const fields = vendorFields(input)
        if (fields.name === '') fail('VALIDATION', '상호를 입력해 주세요.')
        if (fields.businessNo !== null && db.vendors.some((item) => item.id !== id && item.businessNo === fields.businessNo)) {
          fail('VALIDATION', `사업자등록번호 ${fields.businessNo}은(는) 이미 등록된 업체의 번호입니다.`)
        }
        const before = clone(row)
        Object.assign(row, fields)
        row.updatedAt = ctx.iso()
        audit(ctx, db, me, 'VENDOR_UPDATE', { entityType: 'vendors', entityId: row.id, before, after: row })
        return clone(row)
      })
    },

    async listPledgeTemplates() {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return clone(db.pledgeTemplates)
        .sort((a, b) => a.pledgeType.localeCompare(b.pledgeType) * -1 || b.version - a.version)
        .map((row) => ({ ...row, createdByName: userName(db, row.createdBy) }))
    },

    async createPledgeTemplateVersion(pledgeType, input) {
      return ctx.write((db) => {
        const { me } = requireSystemAdmin(ctx, db)
        if (pledgeType !== 'SECURITY' && pledgeType !== 'CONFLICT') fail('VALIDATION', '양식의 종류를 선택해 주세요.')
        if (isBlank(input.title)) fail('VALIDATION', '제목을 입력해 주세요.')
        if (isBlank(input.body)) fail('VALIDATION', '문안을 입력해 주세요.')
        const sameType = db.pledgeTemplates.filter((row) => row.pledgeType === pledgeType)
        // 이전 버전은 지우지 않는다. 이미 제출된 서약이 어떤 문안에 동의한 것인지 남겨야 한다.
        for (const row of sameType) row.isActive = false
        const row = {
          id: nextId(db, 'pledgeTemplates'),
          pledgeType,
          version: Math.max(0, ...sameType.map((item) => item.version)) + 1,
          title: input.title.trim(),
          body: input.body.trim(),
          isActive: true,
          createdBy: me.id,
          createdAt: ctx.iso(),
        }
        db.pledgeTemplates.push(row)
        audit(ctx, db, me, 'PLEDGE_TEMPLATE_CREATE', {
          entityType: 'pledge_templates',
          entityId: row.id,
          after: { pledgeType, version: row.version, title: row.title },
        })
        return clone(row)
      })
    },

    async listPriceFormulaTemplates() {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return clone(db.priceFormulaTemplates).sort(
        (a, b) => Number(b.isBuiltin) - Number(a.isBuiltin) || a.id - b.id,
      )
    },

    async savePriceFormulaTemplate(input) {
      return ctx.write((db) => {
        const { me } = requireAdmin(ctx, db)
        const name = String(input.name ?? '').trim()
        if (name === '') fail('VALIDATION', '산식 이름을 입력해 주세요.')
        const formula = normalizeFormula(input.formula)
        assertFormulaValid(formula)
        if (db.priceFormulaTemplates.some((row) => row.id !== input.id && row.name === name)) {
          fail('VALIDATION', `'${name}'은(는) 보관함에 이미 있는 이름입니다. 다른 이름을 입력해 주세요.`)
        }
        const now = ctx.iso()
        if (input.id === undefined) {
          const row = {
            id: nextId(db, 'priceFormulaTemplates'),
            name,
            formula,
            isBuiltin: false,
            createdBy: me.id,
            createdAt: now,
            updatedAt: now,
          }
          db.priceFormulaTemplates.push(row)
          audit(ctx, db, me, 'PRICE_FORMULA_TEMPLATE_SAVE', { entityType: 'price_formula_templates', entityId: row.id, after: row })
          return clone(row)
        }
        const row = db.priceFormulaTemplates.find((item) => item.id === input.id)
        if (row === undefined) fail('NOT_FOUND', '보관함에서 산식을 찾을 수 없습니다.')
        if (row.isBuiltin) fail('CONFLICT', '기본 제공 산식은 고칠 수 없습니다. 복사해서 새 이름으로 저장하세요.')
        if (me.role !== 'ADMIN' && row.createdBy !== me.id) {
          fail('FORBIDDEN', '다른 사람이 만든 산식은 고칠 수 없습니다. 복사해서 새 이름으로 저장하세요.')
        }
        const before = clone(row)
        row.name = name
        row.formula = formula
        row.updatedAt = now
        audit(ctx, db, me, 'PRICE_FORMULA_TEMPLATE_SAVE', { entityType: 'price_formula_templates', entityId: row.id, before, after: row })
        return clone(row)
      })
    },

    async deletePriceFormulaTemplate(id) {
      ctx.write((db) => {
        const { me } = requireAdmin(ctx, db)
        const row = db.priceFormulaTemplates.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '보관함에서 산식을 찾을 수 없습니다.')
        if (row.isBuiltin) fail('CONFLICT', '기본 제공 산식은 지울 수 없습니다.')
        if (me.role !== 'ADMIN' && row.createdBy !== me.id) fail('FORBIDDEN', '다른 사람이 만든 산식은 지울 수 없습니다.')
        db.priceFormulaTemplates = db.priceFormulaTemplates.filter((item) => item.id !== id)
        audit(ctx, db, me, 'PRICE_FORMULA_TEMPLATE_DELETE', { entityType: 'price_formula_templates', entityId: id, before: row })
      })
    },
  }
}
