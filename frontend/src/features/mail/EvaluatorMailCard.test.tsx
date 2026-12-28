import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '../../api/contract'
import type { DemoScenarioKey } from '../../mock'
import { openBrowser } from '../../mock/testkit'
import { UiProviders } from '../../ui'
import { EvaluatorMailCard } from './EvaluatorMailCard'
import { unsubmittedMailPath } from './mailModel'

const holder = vi.hoisted(() => ({ api: null as unknown }))
// 화면이 부르는 api를 시험마다 새로 만든 mock 브라우저의 것으로 바꾼다.
vi.mock('../../api', async () => {
  const contract = await vi.importActual<typeof import('../../api/contract')>('../../api/contract')
  const api = new Proxy({}, { get: (_, key) => (holder.api as Record<PropertyKey, unknown>)[key] })
  return { ...contract, api, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

afterEach(cleanup)

async function open(scenario: DemoScenarioKey, path = '/admin/projects/1/evaluators'): Promise<Api> {
  const admin = await (await openBrowser(scenario)).as('dept1')
  holder.api = admin
  const summary = await admin.getProject(1)
  const rows = await admin.listProjectEvaluators(1)
  render(
    <UiProviders>
      <MemoryRouter initialEntries={[path]}>
        <EvaluatorMailCard project={summary.project} departmentName={summary.departmentName} rows={rows} />
      </MemoryRouter>
    </UiProviders>,
  )
  return admin
}

describe('EvaluatorMailCard', () => {
  it('준비 상태에서는 개시 후에 쓸 수 있다고만 알리고 경고는 없다', async () => {
    await open('READY')
    expect(await screen.findByText('안내 메일은 평가를 개시한 뒤에 쓸 수 있습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(document.querySelector('.ui-notice')).toBeNull()
  })

  it('평가중이어도 쓰기를 열기 전에는 선택 기능이라는 안내만 있다', async () => {
    await open('IN_PROGRESS')
    expect(screen.getByText(/보내지 않아도 평가를 진행할 수 있습니다/)).toBeInTheDocument()
    expect(document.querySelector('.ui-notice')).toBeNull()
  })

  it('위원을 골라 확인 창을 거치면 위원마다 채운 내용이 기록에 남는다', async () => {
    const user = userEvent.setup()
    const admin = await open('IN_PROGRESS')
    await user.click(screen.getByRole('button', { name: '안내 메일 쓰기' }))

    const send = await screen.findByRole('button', { name: '안내 메일 보내기(0명)' })
    expect(send).toBeDisabled()
    expect(screen.getByText('받는 위원을 1명 이상 골라 주세요.')).toBeInTheDocument()
    // 이메일이 없는 위원은 고를 수 없고 이유가 나온다.
    const noEmail = screen.getByRole('checkbox', { name: /평가위원7/ })
    expect(noEmail).toBeDisabled()
    expect(screen.getByText('이메일이 등록되어 있지 않습니다.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^모두/ }))
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(6)
    await user.click(screen.getByRole('button', { name: /^아직 제출하지 않은 위원/ }))
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: /평가위원1/ }))

    // 미리보기는 고른 위원 가운데서 바꿔 볼 수 있다.
    const preview = screen.getByRole('region', { name: '미리보기' })
    await user.selectOptions(within(preview).getByRole('combobox'), '평가위원6 위원에게 가는 내용')
    expect(preview).toHaveTextContent('평가위원6 위원님, 안녕하세요.')
    expect(preview).toHaveTextContent(`${window.location.origin}/eval/projects/1`)

    expect(screen.getByRole('link', { name: /^평가위원1 메일 프로그램으로 열기/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:eval1@example\.com\?subject=/),
    )
    expect(screen.getByText('시연에서는 실제로 발송되지 않습니다')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '안내 메일 보내기(2명)' }))
    const dialog = screen.getByRole('dialog', { name: '안내 메일 보내기' })
    expect(dialog).toHaveTextContent('실제로 발송되지 않습니다')
    expect(await admin.listEvaluatorMails(1)).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: '기록 남기기' }))

    const table = await screen.findByRole('table', { name: '안내 메일 발송 기록' })
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(3))
    expect(within(table).getAllByText('시연(발송 안 함)')).toHaveLength(2)
    expect(within(table).getAllByText('부서관리자1')).toHaveLength(2)
    await user.click(within(table).getByRole('button', { name: /^평가위원1 .* 본문 보기$/ }))
    expect(screen.getByRole('dialog', { name: '평가위원1 위원 안내 메일 내용' })).toHaveTextContent('로그인 아이디: eval1')
  })

  it('치환 자리는 마지막으로 커서가 있던 입력란에 들어가고, 모르는 이름이면 보낼 수 없다', async () => {
    const user = userEvent.setup()
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    // 진행현황에서 넘어오면 제출하지 않은 위원이 골라져 있다.
    const send = await screen.findByRole('button', { name: '안내 메일 보내기(1명)' })
    expect(screen.getByRole('checkbox', { name: /평가위원6/ })).toBeChecked()

    const subject = screen.getByRole('textbox', { name: /^제목/ })
    await user.clear(subject)
    expect(send).toBeDisabled()
    await user.type(subject, '안내: ')
    await user.click(screen.getByRole('button', { name: '{평가장소}' }))
    expect(subject).toHaveValue('안내: {평가장소}')
    expect(send).toBeEnabled()

    const body = screen.getByRole('textbox', { name: /^본문/ })
    await user.clear(body)
    await user.click(body)
    await user.paste('{입찰가격}을 알려 드립니다.')
    expect(send).toBeDisabled()
    expect(screen.getByRole('list', { name: '보낼 수 없는 이유' })).toHaveTextContent('{입찰가격}')
    expect(screen.queryByRole('link', { name: /메일 프로그램으로 열기/ })).not.toBeInTheDocument()
  })

  it('본문이 길면 짧은 본문을 담은 링크와 본문 복사를 준다', async () => {
    const user = userEvent.setup()
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    const body = await screen.findByRole('textbox', { name: /^본문/ })
    await user.click(body)
    await user.paste('가'.repeat(400))
    const link = screen.getByRole('link', { name: '평가위원6 메일 프로그램으로 열기(짧은 본문)' })
    const opened = new URLSearchParams(link.getAttribute('href')?.split('?')[1]).get('body')
    expect(opened).toContain(`${window.location.origin}/eval/projects/1`)
    expect(opened).not.toContain('가가')
    expect(screen.getByText('본문이 길어 메일 프로그램에 한 번에 넘길 수 없습니다')).toBeInTheDocument()
    expect(screen.getByText(/사업명, 평가 화면 링크, 비밀번호 안내만 담아 엽니다/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '평가위원6 본문 복사' }))
    expect(await navigator.clipboard.readText()).toContain('평가위원6 위원님')
  })

  it('짧은 본문도 넘으면 본문을 뺀 링크를 준다', async () => {
    const user = userEvent.setup()
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    const subject = await screen.findByRole('textbox', { name: /^제목/ })
    await user.click(subject)
    await user.paste('가'.repeat(160))
    const link = screen.getByRole('link', { name: '평가위원6 메일 프로그램으로 열기(본문 제외)' })
    expect(link.getAttribute('href')).not.toContain('body=')
    expect(screen.getByRole('button', { name: '평가위원6 본문 복사' })).toBeInTheDocument()
  })

  it('짝이 맞지 않는 괄호가 남으면 이유를 보여주고 보낼 수 없다', async () => {
    const user = userEvent.setup()
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    const body = await screen.findByRole('textbox', { name: /^본문/ })
    await user.click(body)
    await user.paste('{성명 위원님께')
    expect(screen.getByRole('button', { name: '안내 메일 보내기(1명)' })).toBeDisabled()
    expect(screen.getByRole('list', { name: '보낼 수 없는 이유' })).toHaveTextContent('괄호')
  })

  it('고친 문안이 있으면 [닫기]에서 확인받고, 기록에 남긴 뒤에는 묻지 않는다', async () => {
    const user = userEvent.setup()
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    await screen.findByRole('textbox', { name: /^본문/ })
    // 고치지 않았으면 바로 닫힌다.
    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '안내 메일 쓰기' }))
    await user.click(await screen.findByRole('checkbox', { name: /평가위원1/ }))
    await user.type(screen.getByRole('textbox', { name: /^본문/ }), ' 추가 안내')
    await user.click(screen.getByRole('button', { name: '닫기' }))
    const dialog = screen.getByRole('dialog', { name: '편집 닫기' })
    expect(dialog).toHaveTextContent('저장하지 않은 내용이 사라집니다. 닫을까요?')
    await user.click(within(dialog).getByRole('button', { name: '계속 편집' }))
    expect((screen.getByRole('textbox', { name: /^본문/ }) as HTMLTextAreaElement).value).toContain('추가 안내')

    await user.click(screen.getByRole('button', { name: '안내 메일 보내기(1명)' }))
    await user.click(screen.getByRole('button', { name: '기록 남기기' }))
    await screen.findByRole('table', { name: '안내 메일 발송 기록' })
    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('문안을 고친 채 메일 프로그램으로 열어도 화면을 떠날 때의 확인을 묻지 않는다', async () => {
    const user = userEvent.setup()
    const asks = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    await open('IN_PROGRESS', unsubmittedMailPath(1))
    await user.type(await screen.findByRole('textbox', { name: /^본문/ }), '추가')
    expect(asks()).toBe(true)
    // jsdom은 mailto 주소로 옮기지 못하므로 기본 동작만 막는다.
    const stop = (event: Event) => event.preventDefault()
    window.addEventListener('click', stop)
    await user.click(screen.getByRole('link', { name: /메일 프로그램으로 열기/ }))
    window.removeEventListener('click', stop)
    expect(asks()).toBe(false)
    await waitFor(() => expect(asks()).toBe(true))
  })

  it('확정된 사업에서는 새로 쓸 수 없다', async () => {
    const admin = await (await openBrowser('ALL_SUBMITTED')).as('dept1')
    await admin.confirmResults(1)
    holder.api = admin
    const summary = await admin.getProject(1)
    render(
      <UiProviders>
        <MemoryRouter initialEntries={[unsubmittedMailPath(1)]}>
          <EvaluatorMailCard project={summary.project} departmentName={summary.departmentName} rows={await admin.listProjectEvaluators(1)} />
        </MemoryRouter>
      </UiProviders>,
    )
    expect(await screen.findByText(/지난 기록만 볼 수 있습니다/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
