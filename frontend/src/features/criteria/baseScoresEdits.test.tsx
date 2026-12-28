/** 정량·가격평가(A-07) 표: 저장 중·저장 직후의 입력, 일부만 저장된 경우, 다른 관리자의 저장과 겹친 경우. */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '../../api/contract'
import { ApiError } from '../../api/contract'
import { ProjectContext } from '../../app/projectContext'
import { emptyPriceFormula } from '../../domain/priceFormula'
import { openBrowser } from '../../mock/testkit'
import BaseScoresTab from '../../pages/admin/project/BaseScoresTab'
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

vi.setConfig({ testTimeout: 30_000 })
afterEach(cleanup)

const PROJECT = 1
const CONFLICT = '고치는 동안 다른 관리자가 이 내용을 저장했습니다'

/** 열 때까지 요청을 붙들어 두는 문. 처음에는 열려 있다. */
function createGate() {
  let waiting = Promise.resolve()
  let release = () => {}
  return {
    pass: () => waiting,
    close() {
      waiting = new Promise((resolve) => {
        release = resolve
      })
    },
    open: () => act(async () => release()),
  }
}

async function open(prepare?: (api: Api) => Promise<unknown>) {
  const browser = await openBrowser('READY')
  const real = await browser.as('admin1')
  await prepare?.(real)
  const saving = createGate()
  const reading = createGate()
  /** 이 업체의 저장은 실패한다 */
  const failing = { vendorId: null as number | null }
  async function gated<T>(projectVendorId: number, call: () => Promise<T>): Promise<T> {
    await saving.pass()
    if (projectVendorId === failing.vendorId) throw new ApiError('CONFLICT', '저장하지 못했습니다(시험).')
    return call()
  }
  const overrides: Partial<Api> = {
    getBaseScores: async (id) => {
      await reading.pass()
      return real.getBaseScores(id)
    },
    saveQuantScore: (id, ...rest) => gated(id, () => real.saveQuantScore(id, ...rest)),
    saveBidPrice: (id, ...rest) => gated(id, () => real.saveBidPrice(id, ...rest)),
    saveManualPriceScore: (id, ...rest) => gated(id, () => real.saveManualPriceScore(id, ...rest)),
  }
  holder.api = { ...real, ...overrides }
  const summary = await real.getProject(PROJECT)
  const { vendors, quantCriteria } = await real.getBaseScores(PROJECT)
  render(
    <UiProviders>
      <MemoryRouter>
        <ProjectContext.Provider value={{ summary, reload: vi.fn() }}>
          <BaseScoresTab />
        </ProjectContext.Provider>
      </MemoryRouter>
    </UiProviders>,
  )
  const names = vendors.map((vendor) => vendor.vendorName)
  await screen.findByLabelText(`${names[0]} 입찰가격`)
  const cell = (vendor: number, what: '점수' | '산정 근거') =>
    screen.getByLabelText(`${names[vendor]} ${quantCriteria[0].name} ${what}`)
  return {
    real,
    other: await browser.as('dept1'),
    user: userEvent.setup(),
    saving,
    reading,
    failing,
    ids: vendors.map((vendor) => vendor.projectVendor.id),
    quantId: quantCriteria[0].id,
    quantName: quantCriteria[0].name,
    names,
    score: (vendor: number) => cell(vendor, '점수'),
    basis: (vendor: number) => cell(vendor, '산정 근거'),
    bid: (vendor: number) => screen.getByLabelText(`${names[vendor]} 입찰가격`),
    savedQuant: async (vendor: number) =>
      (await real.getBaseScores(PROJECT)).vendors[vendor].quantScores.find((row) => row.criterionId === quantCriteria[0].id),
    savedVendor: async (vendor: number) => (await real.getBaseScores(PROJECT)).vendors[vendor].projectVendor,
  }
}

const setManual = (api: Api) => api.savePriceFormula(PROJECT, { ...emptyPriceFormula(), mode: 'MANUAL', name: '직접 입력', description: '별도 산정' })
const saveQuant = () => screen.getByRole('button', { name: '정량점수 저장' })
const savePrice = () => screen.getByRole('button', { name: /^입찰가격.*저장$/ })
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 120)))

type User = ReturnType<typeof userEvent.setup>
async function fill(user: User, input: HTMLElement, text: string) {
  await user.clear(input)
  await user.type(input, text)
}

describe('저장하는 동안 더 고치면', () => {
  it('정량: 더 고친 입력이 남고 저장하지 않은 칸으로 센다', async () => {
    const { user, saving, basis, savedQuant } = await open()
    await fill(user, basis(0), '근거0')
    await fill(user, basis(1), '근거1')
    saving.close()
    await user.click(saveQuant())
    await fill(user, basis(0), '더 고친 근거')
    await saving.open()
    await screen.findByText('정량점수 2건을 저장했습니다.')
    await settle()
    expect(basis(0)).toHaveValue('더 고친 근거')
    expect(basis(1)).toHaveValue('근거1')
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
    expect((await savedQuant(0))?.basis).toBe('근거0')
    await user.click(saveQuant())
    await waitFor(async () => expect((await savedQuant(0))?.basis).toBe('더 고친 근거'))
  })

  it('정량: 저장하는 동안 원래 값으로 되돌려도 그 입력이 남는다', async () => {
    const { user, saving, basis } = await open()
    const original = (basis(0) as HTMLInputElement).value
    await fill(user, basis(0), '새 근거')
    saving.close()
    await user.click(saveQuant())
    await fill(user, basis(0), original)
    await saving.open()
    await settle()
    expect(basis(0)).toHaveValue(original)
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
  })

  it('가격: 더 고친 입찰가격이 남는다', async () => {
    const { user, saving, bid, savedVendor } = await open()
    await fill(user, bid(0), '90000000')
    saving.close()
    await user.click(savePrice())
    await fill(user, bid(0), '95555555')
    await saving.open()
    await settle()
    expect(bid(0)).toHaveValue('95,555,555')
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
    expect((await savedVendor(0)).bidPrice).toBe(90_000_000)
  })
})

describe('저장한 뒤 다시 읽기 전에', () => {
  it('정량: 저장한 값이 그대로 보이고, 이어 치면 그 값에 붙는다', async () => {
    const { user, reading, basis, score, savedQuant } = await open()
    await fill(user, basis(0), ' 새로 저장한 근거 ')
    reading.close()
    await user.click(saveQuant())
    await screen.findByText('정량점수 1건을 저장했습니다.')
    // 저장할 때 다듬은 값이 보인다.
    expect(basis(0)).toHaveValue('새로 저장한 근거')
    expect(screen.queryByText(/저장하지 않은 칸/)).not.toBeInTheDocument()
    await user.type(basis(0), '!')
    expect(basis(0)).toHaveValue('새로 저장한 근거!')
    await reading.open()
    await settle()
    expect(basis(0)).toHaveValue('새로 저장한 근거!')
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
    const before = (score(0) as HTMLInputElement).value
    await user.click(saveQuant())
    await waitFor(async () => expect((await savedQuant(0))?.basis).toBe('새로 저장한 근거!'))
    expect(String((await savedQuant(0))?.score)).toBe(before)
  })

  it('가격: 저장한 입찰가격과 가격점수가 그대로 보인다', async () => {
    const { user, reading, bid, real } = await open()
    await fill(user, bid(0), '300000000')
    reading.close()
    await user.click(savePrice())
    await screen.findByText('입찰가격을 저장했습니다.')
    expect(bid(0)).toHaveValue('300,000,000')
    const { priceScore } = (await real.getBaseScores(PROJECT)).vendors[0]
    expect(bid(0).closest('tr')).toHaveTextContent(`${priceScore?.toFixed(2)}점`)
    expect(screen.queryByText(/저장하지 않은 입찰가격으로/)).not.toBeInTheDocument()
    await reading.open()
    await settle()
    expect(bid(0)).toHaveValue('300,000,000')
  })
})

describe('여러 칸 가운데 일부만 저장되면', () => {
  it('정량: 저장된 칸은 저장한 값을, 실패한 칸은 입력을 보여준다', async () => {
    const { user, reading, failing, basis, ids } = await open()
    failing.vendorId = ids[1]
    await fill(user, basis(0), '저장된 근거')
    await fill(user, basis(1), '남은 근거')
    reading.close()
    await user.click(saveQuant())
    await screen.findByText('저장하지 못했습니다(시험).')
    expect(basis(0)).toHaveValue('저장된 근거')
    expect(basis(1)).toHaveValue('남은 근거')
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
    await reading.open()
    await settle()
    expect(basis(0)).toHaveValue('저장된 근거')
    expect(basis(1)).toHaveValue('남은 근거')
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
  })

  it('가격: 입찰가격만 저장되고 가격점수가 실패해도 입찰가격은 저장한 값을 보여준다', async () => {
    const { user, failing, bid, ids, names, savedVendor } = await open(setManual)
    failing.vendorId = ids[1]
    await fill(user, bid(0), '90000000')
    await fill(user, screen.getByLabelText(`${names[1]} 가격점수`), '12')
    await user.click(savePrice())
    await screen.findByText('저장하지 못했습니다(시험).')
    expect(bid(0)).toHaveValue('90,000,000')
    await settle()
    expect(bid(0)).toHaveValue('90,000,000')
    expect((await savedVendor(0)).bidPrice).toBe(90_000_000)
    expect(screen.getByLabelText(`${names[1]} 가격점수`)).toHaveValue('12')
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
  })
})

describe('고치는 중에 다른 관리자가 저장하면', () => {
  it('정량: 근거만 고쳤으면 점수는 새로 저장된 값을 따라가고, 알린 뒤 저장해도 되돌아가지 않는다', async () => {
    const { user, other, basis, score, ids, names, quantId, quantName, savedQuant } = await open()
    await fill(user, basis(0), '내 근거')
    await other.saveQuantScore(ids[0], quantId, { score: 1, basis: '남의 근거' })
    const notice = (await screen.findByText(CONFLICT)).closest('.ui-notice')
    expect(notice).toHaveTextContent(`${names[0]} ${quantName}`)
    expect(score(0)).toHaveValue('1')
    expect(basis(0)).toHaveValue('내 근거')
    await user.click(saveQuant())
    await waitFor(async () => expect(await savedQuant(0)).toMatchObject({ score: 1, basis: '내 근거' }))
    await waitFor(() => expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument())
  })

  it('정량: 저장된 내용을 불러오면 겹친 칸만 새 값이 되고 다른 칸의 입력은 남는다', async () => {
    const { user, other, basis, score, ids, quantId } = await open()
    await fill(user, score(0), '2')
    await fill(user, basis(1), '내 근거')
    await other.saveQuantScore(ids[0], quantId, { score: 3, basis: '남의 근거' })
    await screen.findByText(CONFLICT)
    expect(score(0)).toHaveValue('2')
    expect(basis(0)).toHaveValue('남의 근거')
    await user.click(screen.getByRole('button', { name: '저장된 내용 불러오기' }))
    expect(score(0)).toHaveValue('3')
    expect(basis(1)).toHaveValue('내 근거')
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
  })

  it('정량: 고치지 않은 칸을 저장했으면 알리지 않고 따라간다', async () => {
    const { user, other, basis, score, ids, quantId } = await open()
    await fill(user, basis(0), '내 근거')
    await other.saveQuantScore(ids[1], quantId, { score: 3, basis: '남의 근거' })
    await waitFor(() => expect(score(1)).toHaveValue('3'))
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
  })

  it('가격: 같은 입찰가격과 가격점수 칸이 바뀌면 알리고, 고치지 않은 쪽은 따라간다', async () => {
    const { user, other, bid, ids, names, savedVendor } = await open(setManual)
    const price = () => screen.getByLabelText(`${names[1]} 가격점수`)
    const priceBasis = () => screen.getByLabelText(`${names[1]} 가격점수 산정 근거`)
    await fill(user, bid(0), '90000000')
    await fill(user, priceBasis(), '내 근거')
    await other.saveBidPrice(ids[0], 80_000_000)
    await other.saveManualPriceScore(ids[1], { score: 7, basis: '남의 근거' })
    await waitFor(() => expect(price()).toHaveValue('7'))
    expect(screen.getAllByText(CONFLICT)).toHaveLength(1)
    const notice = screen.getByText(CONFLICT).closest('.ui-notice')
    expect(notice).toHaveTextContent(`${names[0]} 입찰가격, ${names[1]} 가격점수`)
    expect(bid(0)).toHaveValue('90,000,000')
    expect(priceBasis()).toHaveValue('내 근거')
    await user.click(savePrice())
    await waitFor(async () => expect(await savedVendor(1)).toMatchObject({ manualPriceScore: 7, manualPriceBasis: '내 근거' }))
    expect((await savedVendor(0)).bidPrice).toBe(90_000_000)
  })
})
