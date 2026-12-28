/**
 * 인증과 계정·업체·서약서 양식·가격 산식 보관함(AuthApi, AdminMasterApi).
 * 로그인 방식은 이 파일에만 있다. UWIN·SSO를 연계할 때는 이 부분만 바꾼다.
 */
import type { AdminMasterApi, AuthApi, IssuedAccount, UserInput, VendorInput } from '../api/contract'
import { validatePriceFormula } from '../domain/priceFormula'
import type { PriceFormula } from '../domain/types'
import {
  audit,
  clean,
  clone,
  currentUser,
  fail,
  isBlank,
  requireAdmin,
  requireUser,
  setSession,
  toSessionUser,
  toUser,
} from './core'
import type { Ctx } from './core'
import { generateTempPassword, hashPassword, randomToken } from './crypto'
import { nextId } from './store'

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
        if (row === undefined || !row.isActive) fail('UNAUTHENTICATED', LOGIN_FAILED)
        row.lastLoginAt = ctx.iso()
        setSession(ctx, row)
        audit(ctx, db, row, 'LOGIN', { entityType: 'users', entityId: row.id })
        return toSessionUser(row)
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
      const user = currentUser(ctx, ctx.read())
      return user === null ? null : toSessionUser(user)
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
      return ctx.write((db) => {
        const row = requireUser(ctx, db, { allowMustChange: true })
        row.passwordSalt = salt
        row.passwordHash = hash
        row.mustChangePassword = false
        row.updatedAt = ctx.iso()
        audit(ctx, db, row, 'PASSWORD_CHANGE', { entityType: 'users', entityId: row.id })
        return toSessionUser(row)
      })
    },
  }
}

function userFields(input: Omit<UserInput, 'loginId' | 'role'>) {
  return {
    name: String(input.name ?? '').trim(),
    affiliation: clean(input.affiliation),
    position: clean(input.position),
    phone: clean(input.phone),
    email: clean(input.email),
  }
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

export function createMasterApi(ctx: Ctx): AdminMasterApi {
  /** 임시 비밀번호를 만들어 계정에 넣는다. 다음 로그인 때 바꾸게 한다. */
  async function issuePassword(): Promise<{ tempPassword: string; salt: string; hash: string }> {
    const tempPassword = generateTempPassword()
    const salt = randomToken(8)
    return { tempPassword, salt, hash: await hashPassword(tempPassword, salt) }
  }

  return {
    async listUsers(filter) {
      const db = ctx.read()
      requireAdmin(ctx, db)
      return db.users
        .filter((row) => filter?.role === undefined || row.role === filter.role)
        .sort((a, b) => a.id - b.id)
        .map((row) => clone(toUser(row)))
    },

    async createUser(input): Promise<IssuedAccount> {
      requireAdmin(ctx, ctx.read())
      const loginId = String(input.loginId ?? '').trim()
      const fields = userFields(input)
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/.test(loginId)) {
        fail('VALIDATION', '아이디는 영문자나 숫자로 시작하고, 영문자·숫자·마침표·밑줄·붙임표만 써서 3~30자로 입력해 주세요.')
      }
      if (fields.name === '') fail('VALIDATION', '성명을 입력해 주세요.')
      if (input.role !== 'ADMIN' && input.role !== 'EVALUATOR') fail('VALIDATION', '역할을 선택해 주세요.')
      if (input.role === 'EVALUATOR' && input.evaluatorType !== 'INTERNAL' && input.evaluatorType !== 'EXTERNAL') {
        fail('VALIDATION', '평가위원은 내부·외부 구분을 선택해 주세요.')
      }
      const issued = await issuePassword()
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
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
        audit(ctx, db, me, 'USER_CREATE', { entityType: 'users', entityId: row.id, after: toUser(row) })
        return { user: clone(toUser(row)), tempPassword: issued.tempPassword }
      })
    },

    async updateUser(id, input) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = db.users.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '계정을 찾을 수 없습니다.')
        const fields = userFields(input)
        if (fields.name === '') fail('VALIDATION', '성명을 입력해 주세요.')
        if (row.role === 'EVALUATOR' && input.evaluatorType !== 'INTERNAL' && input.evaluatorType !== 'EXTERNAL') {
          fail('VALIDATION', '평가위원은 내부·외부 구분을 선택해 주세요.')
        }
        const before = toUser(clone(row))
        Object.assign(row, fields)
        row.evaluatorType = row.role === 'EVALUATOR' ? input.evaluatorType : null
        row.updatedAt = ctx.iso()
        audit(ctx, db, me, 'USER_UPDATE', { entityType: 'users', entityId: row.id, before, after: toUser(row) })
        return clone(toUser(row))
      })
    },

    async resetPassword(id): Promise<IssuedAccount> {
      requireAdmin(ctx, ctx.read())
      const issued = await issuePassword()
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = db.users.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '계정을 찾을 수 없습니다.')
        if (row.authProvider !== 'LOCAL') fail('CONFLICT', '통합인증(SSO) 계정은 비밀번호를 초기화할 수 없습니다.')
        row.passwordSalt = issued.salt
        row.passwordHash = issued.hash
        row.mustChangePassword = true
        row.updatedAt = ctx.iso()
        audit(ctx, db, me, 'PASSWORD_RESET', { entityType: 'users', entityId: row.id })
        return { user: clone(toUser(row)), tempPassword: issued.tempPassword }
      })
    },

    async setUserActive(id, isActive) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
        const row = db.users.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '계정을 찾을 수 없습니다.')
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
        const me = requireAdmin(ctx, db)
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
        const me = requireAdmin(ctx, db)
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
      return clone(db.pledgeTemplates).sort(
        (a, b) => a.pledgeType.localeCompare(b.pledgeType) * -1 || b.version - a.version,
      )
    },

    async createPledgeTemplateVersion(pledgeType, input) {
      return ctx.write((db) => {
        const me = requireAdmin(ctx, db)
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
        const me = requireAdmin(ctx, db)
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
        const me = requireAdmin(ctx, db)
        const row = db.priceFormulaTemplates.find((item) => item.id === id)
        if (row === undefined) fail('NOT_FOUND', '보관함에서 산식을 찾을 수 없습니다.')
        if (row.isBuiltin) fail('CONFLICT', '기본 제공 산식은 지울 수 없습니다.')
        db.priceFormulaTemplates = db.priceFormulaTemplates.filter((item) => item.id !== id)
        audit(ctx, db, me, 'PRICE_FORMULA_TEMPLATE_DELETE', { entityType: 'price_formula_templates', entityId: id, before: row })
      })
    },
  }
}
