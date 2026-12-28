/** 평가기준(A-04), 정량평가(A-07), 산식 보관함(A-18)의 화면 동작. 메모리 저장소로 도는 실제 mock API에 붙여 본다. */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api, SessionUser } from '../../api/contract'
import { AuthContext } from '../../app/authContext'
import { ProjectContext } from '../../app/projectContext'
import { emptyPriceFormula } from '../../domain/priceFormula'
import { openBrowser } from '../../mock/testkit'
import PriceFormulasPage from '../../pages/admin/PriceFormulasPage'
import BaseScoresTab from '../../pages/admin/project/BaseScoresTab'
import CriteriaTab from '../../pages/admin/project/CriteriaTab'
import { UiProviders } from '../../ui'

const holder = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('../../api', async () => {
  const contract = await vi.importActual<typeof import('../../api/contract')>('../../api/contract')
  return {
    ...contract,
    get api() {
      return holder.api
    },
  }
})

const PROJECT = 1

async function open(page: 'criteria' | 'base-scores' | 'formulas', api: Api) {
  holder.api = api
  const user = (await api.me()) as SessionUser
  const summary = page === 'formulas' ? null : await api.getProject(PROJECT)
  const Page = { criteria: CriteriaTab, 'base-scores': BaseScoresTab, formulas: PriceFormulasPage }[page]
  render(
    <UiProviders>
      <MemoryRouter>
        <AuthContext.Provider
          value={{ user, loading: false, login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(), refresh: vi.fn() }}
        >
          <ProjectContext.Provider value={summary === null ? null : { summary, reload: vi.fn() }}>
            <Page />
          </ProjectContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    </UiProviders>,
  )
}

/** 제목으로 구역(카드)을 찾는다. */
function card(title: string | RegExp): HTMLElement {
  return screen.getByRole('heading', { name: title }).closest('section') as HTMLElement
}

async function setValue(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, text: string) {
  await user.clear(input)
  if (text !== '') await user.type(input, text)
}

// 실제 mock API에 붙인 화면 테스트라 전체 테스트와 함께 돌면 기본 5초를 넘길 수 있다.
vi.setConfig({ testTimeout: 20_000 })

afterEach(cleanup)

describe('A-04 문항별 입력 방식과 등급 점수', () => {
  it('문항마다 방식을 정하고, 비율로 채운 점수표를 고쳐 저장한다', async () => {
    const user = userEvent.setup()
    const api = await (await openBrowser('READY')).as('admin1')
    await open('criteria', api)
    const method = await screen.findByLabelText('사업 이해도 입력 방식')
    const grades = () => within(card('② 평가등급'))
    expect(method).toHaveValue('GRADE')
    // 사업 단위 입력 방식은 없다.
    expect(within(card('③ 집계 방식')).queryByText('정성평가 입력 방식')).not.toBeInTheDocument()

    await user.selectOptions(method, 'DIRECT')
    expect(grades().getByText('평가항목에 저장하지 않은 변경이 있습니다')).toBeInTheDocument()
    await user.click(grades().getByRole('radio', { name: /^점수로 입력/ }))
    // 저장된 문항 기준이라 아직 표에 있고, 이 상태로는 저장할 수 없다.
    expect(grades().getByLabelText('사업 이해도 수 등급 점수')).toHaveValue('10')
    expect(grades().getByRole('button', { name: '평가등급 저장' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: '평가항목 저장' }))
    await waitFor(() => expect(grades().queryByLabelText('사업 이해도 수 등급 점수')).not.toBeInTheDocument())
    expect(grades().getByRole('radio', { name: /^점수로 입력/ })).toBeChecked()
    expect(grades().getByText(/점수 직접 입력 문항 1개\(사업 이해도\)/)).toBeInTheDocument()

    const second = grades().getByLabelText('추진 전략 우 등급 점수')
    expect(second).toHaveValue('9')
    await setValue(user, second, '10.5')
    expect(grades().getByText('0점 이상 10점 이하로 입력하세요.')).toBeInTheDocument()
    await setValue(user, second, '7')
    expect(grades().getByText('앞 등급(우 7점)보다 높습니다.')).toBeInTheDocument()
    await setValue(user, second, '9.125')
    expect(grades().getByText('소수 둘째 자리까지만 입력하세요.')).toBeInTheDocument()
    expect(grades().getByRole('button', { name: '평가등급 저장' })).toBeDisabled()
    await setValue(user, second, '9.5')
    await user.click(grades().getByRole('button', { name: '평가등급 저장' }))
    await waitFor(async () => expect((await api.getCriteria(PROJECT)).project.gradeInputMode).toBe('SCORE'))

    const saved = await api.getCriteria(PROJECT)
    expect(saved.criteria.find((row) => row.name === '추진 전략')?.gradeScores?.map((row) => row.score)).toEqual([10, 9.5, 8, 7, 6])
    expect(saved.criteria.find((row) => row.name === '사업 이해도')).toMatchObject({ scoringMethod: 'DIRECT', gradeScores: null })
    await waitFor(() => expect(grades().queryByText('저장하지 않은 변경')).not.toBeInTheDocument())
  })

  it('다른 문항의 배점을 저장해도 적던 등급 점수가 남고, 배점을 낮춘 문항은 다시 정하라고 알린다', async () => {
    const user = userEvent.setup()
    const api = await (await openBrowser('READY')).as('admin1')
    const bundle = await api.getCriteria(PROJECT)
    await api.saveGradeLevels(PROJECT, {
      mode: 'SCORE',
      levels: bundle.gradeLevels.map(({ id, label, ratio }) => ({ id, label, ratio })),
      scores: bundle.criteria
        .filter((row) => row.scoringMethod === 'GRADE')
        .map((row) => ({ criterionId: row.id, scores: [1, 0.9, 0.8, 0.7, 0.6].map((rate) => Number(((row.maxScore ?? 0) * rate).toFixed(2))) })),
    })
    await open('criteria', api)
    const grades = () => within(card('② 평가등급'))
    await setValue(user, await screen.findByLabelText('추진 전략 우 등급 점수'), '8.75')

    await setValue(user, screen.getByLabelText('사업 이해도 배점'), '8')
    expect(screen.getByText('저장하면 등급별 점수가 지워지는 문항이 있습니다')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '평가항목 저장' }))
    expect(await grades().findByText('점수 정해야 함')).toBeInTheDocument()
    expect(grades().getByText('등급별 점수를 정해야 하는 문항이 있습니다')).toBeInTheDocument()
    expect(grades().getByLabelText('사업 이해도 수 등급 점수')).toHaveValue('')
    expect(grades().getByLabelText('추진 전략 우 등급 점수')).toHaveValue('8.75')
  })

  it('모두 점수 직접 입력으로 바꾸어 저장하면 평가등급 구역을 접고 이유를 적는다', async () => {
    const user = userEvent.setup()
    const api = await (await openBrowser('READY')).as('admin1')
    await open('criteria', api)
    await user.click(await screen.findByRole('button', { name: '모두 점수 직접 입력' }))
    await user.click(screen.getByRole('button', { name: '평가항목 저장' }))
    expect(await screen.findByText(/저장된 정성 문항 8개의 입력 방식이 모두 "점수 직접 입력"이라/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '평가등급 저장' })).not.toBeInTheDocument()
    expect((await api.checkOpen(PROJECT)).every((item) => item.ok)).toBe(true)
  })

  it('새 정성 문항의 처음 입력 방식은 등급 선택이다', async () => {
    const user = userEvent.setup()
    const api = await (await openBrowser('READY')).as('admin1')
    await open('criteria', api)
    await user.click(await screen.findByRole('button', { name: '모두 점수 직접 입력' }))
    await user.click(screen.getAllByRole('button', { name: '+ 세부항목' })[0])
    expect(screen.getByLabelText(/3번째 세부항목 입력 방식$/)).toHaveValue('GRADE')
    // 정량 문항에는 입력 방식을 고르는 칸이 없다.
    expect(screen.getAllByLabelText(/ 입력 방식$/)).toHaveLength(9)
  })
})

describe('A-07 정량점수 지우기', () => {
  it('점수를 비워 저장하면 저장된 점수와 근거가 지워진다', async () => {
    const user = userEvent.setup()
    const api = await (await openBrowser('READY')).as('admin1')
    const before = await api.getBaseScores(PROJECT)
    const vendor = before.vendors[0]
    const criterion = before.quantCriteria[0]
    expect(vendor.quantScores.some((row) => row.criterionId === criterion.id)).toBe(true)
    await open('base-scores', api)

    await user.clear(await screen.findByLabelText(`${vendor.vendorName} ${criterion.name} 점수`))
    expect(screen.getByText('주의: 저장하면 점수와 산정 근거가 지워집니다.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '정량점수 저장' }))
    await waitFor(async () => {
      const after = (await api.getBaseScores(PROJECT)).vendors[0]
      expect(after.quantScores.some((row) => row.criterionId === criterion.id)).toBe(false)
    })
    expect(await screen.findByText('정량점수 1건을 지웠습니다.')).toBeInTheDocument()

    // 점수가 없는 칸에 근거만 적으면 저장할 수 없다.
    await user.type(screen.getByLabelText(`${vendor.vendorName} ${criterion.name} 산정 근거`), '근거만')
    await waitFor(() => expect(screen.getByText('점수를 입력하세요. 산정 근거만 저장할 수는 없습니다.')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '정량점수 저장' })).toBeDisabled()
  })
})

describe('A-18 부서관리자의 산식 보관함', () => {
  it('본인이 등록한 산식에만 수정·삭제 버튼이 있다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept = await browser.as('dept1')
    const formula = (await admin.listPriceFormulaTemplates())[0].formula ?? emptyPriceFormula()
    await admin.savePriceFormulaTemplate({ name: '전체관리자 산식', formula: { ...formula, name: '전체관리자 산식' } })
    await dept.savePriceFormulaTemplate({ name: '우리 부서 산식', formula: { ...formula, name: '우리 부서 산식' } })

    await open('formulas', dept)
    const mine = await screen.findByRole('heading', { name: /우리 부서 산식/ })
    const section = (heading: HTMLElement) => within(heading.closest('section') as HTMLElement)
    expect(section(mine).getByRole('button', { name: '수정' })).toBeEnabled()
    expect(section(mine).getByRole('button', { name: '삭제' })).toBeEnabled()
    const other = section(screen.getByRole('heading', { name: /전체관리자 산식/ }))
    expect(other.getByRole('button', { name: '복사' })).toBeEnabled()
    expect(other.queryByRole('button', { name: '수정' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '삭제' })).toHaveLength(1)
    cleanup()

    await open('formulas', admin)
    await screen.findByRole('heading', { name: /우리 부서 산식/ })
    expect(screen.getAllByRole('button', { name: '수정' }).filter((button) => !(button as HTMLButtonElement).disabled)).toHaveLength(2)
  })
})
