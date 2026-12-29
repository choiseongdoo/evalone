/**
 * 2단계 완료 기준 시나리오를 실제 브라우저로 돌린다. 실행: npm run e2e
 *
 *   시연 자료를 "준비 완료"로 초기화 → admin1 로그인 → 개시 전 점검 통과 확인 → 평가 개시
 *   → 평가위원 7명이 각자 별도 브라우저 컨텍스트로 로그인해 서약 2종 제출, 업체 3곳의 모든 항목에
 *     등급과 종합의견 입력, 최종제출
 *   → admin1이 진행현황에서 7/7 제출 확인 → 집계·순위에서 종합점수와 순위 확인 → 결과 확정
 *
 * 함께 확인하는 것: 평가위원 화면의 HTML에 입찰가격과 다른 위원의 이름이 없는지, 평가위원이
 * /admin 경로로 가면 막히는지, 제출한 뒤 평가(E-04)에서 수정이 막히는지.
 *
 * 스크립트가 vite 개발 서버를 빈 포트에 직접 띄우고 끝나면 끈다. 실패하면 그때의 화면을
 * e2e/artifacts/ 에 남기고 0이 아닌 코드로 끝난다.
 *
 * 평가위원이 넣는 등급은 시연 자료(src/mock/seed.ts의 SAMPLE_GRADES)와 같은 값이다.
 * 그래서 집계 결과가 손으로 계산한 값(EXPECTED)과 같은지도 본다. 시연 자료의 정량점수,
 * 입찰가격, 가격 산식, 평가기준을 바꾸면 EXPECTED도 함께 고쳐야 한다.
 */
import path from 'node:path'
import {
  ARTIFACTS_DIR,
  confirmDialog,
  ensureArtifactsDir,
  handOff,
  launchBrowser,
  login,
  openContext,
  resetDemoData,
  startDevServer,
} from './lib.mjs'

/** [업체][위원] = 정성 세부항목 8개의 등급(1이 가장 높은 등급). 업체는 평가 순서대로. */
const GRADES = [
  ['12122221', '22222222', '11112111', '22232222', '23223232', '43334334', '21222222'],
  ['22223222', '23222332', '22222222', '33233333', '11212112', '33333333', '22322223'],
  ['33333333', '34334333', '23333332', '44344444', '33343333', '33433343', '22223222'],
]

/**
 * 손으로 계산한 기대값(위원 합계 기준 최고·최저 제외, 소수 둘째 자리 반올림).
 *   업체1: 정성 (65.5+63+62+60.5+64)/5 = 63.00, 정량 9.5,  가격 20×398/470 = 16.94        → 89.44
 *   업체2: 정성 (62+60.5+63+57+61.5)/5 = 60.80, 정량 8,    가격 20×398/432 = 18.43        → 87.23
 *   업체3: 정성 (56+54+57.5+55+54.5)/5 = 55.40, 정량 7.5,  가격 20×398/400 + 2×2/50 = 19.98 → 82.88
 */
const EXPECTED = [
  { rank: 1, total: 89.44 },
  { rank: 2, total: 87.23 },
  { rank: 3, total: 82.88 },
]

const EVALUATORS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ loginId: `eval${n}`, name: `평가위원${n}` }))

// ---------------------------------------------------------------------------
// 진행 기록
// ---------------------------------------------------------------------------

let stepNo = 0
let checkCount = 0
/** 실패했을 때 화면을 남길 대상 */
let currentPage = null
const problems = []

function step(title) {
  stepNo += 1
  console.log(`\n[${stepNo}] ${title}`)
}

function ok(message) {
  checkCount += 1
  console.log(`    확인: ${message}`)
}

function check(condition, message, detail) {
  if (!condition) throw new Error(`확인 실패: ${message}${detail !== undefined ? `\n      ${detail}` : ''}`)
  ok(message)
}

/** 화면 글자에서 숫자를 읽는다. 숫자가 아니면 NaN */
function toNumber(text) {
  const cleaned = text.replace(/,/g, '').trim()
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN
}

// ---------------------------------------------------------------------------
// 평가위원 화면에 나오면 안 되는 것
// ---------------------------------------------------------------------------

/** 평가위원 화면의 HTML에 입찰가격 숫자와 다른 위원의 이름이 없는지 본다. */
async function assertNoLeak(page, screen, me, secrets, { vendorNamesShown = false } = {}) {
  const html = await page.content()
  const digits = html.replace(/,/g, '')
  for (const price of secrets.bidPrices) {
    if (digits.includes(String(price))) {
      throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 입찰가격 ${price}이(가) 들어 있습니다.`)
    }
  }
  for (const other of secrets.evaluatorNames) {
    if (other !== me.name && html.includes(other)) {
      throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 다른 위원의 이름 "${other}"이(가) 들어 있습니다.`)
    }
  }
  for (const name of vendorNamesShown ? [] : secrets.vendorNames) {
    if (html.includes(name)) throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 업체명 "${name}"이(가) 들어 있습니다.`)
  }
  checkCount += 1
}

// ---------------------------------------------------------------------------
// 평가위원 한 명의 흐름
// ---------------------------------------------------------------------------

async function signPledge(page, me, { conflict }) {
  const body = page.locator('.eval-pledge__body')
  await body.waitFor()
  const agree = page.getByRole('checkbox')
  // 문안이 길면 끝까지 내려야 동의할 수 있다.
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByText('문안을 끝까지 읽으셨습니다.').waitFor()
  if (conflict) await page.getByRole('radio', { name: /^해당 없음/ }).check()
  await agree.check()
  const nameInput = page.getByLabel(/^성명/)
  if ((await nameInput.inputValue()) !== me.name) await nameInput.fill(me.name)
  await page.getByRole('button', { name: '동의하고 제출' }).click()
}

async function runEvaluator(browser, baseUrl, storage, index, secrets) {
  const me = EVALUATORS[index]
  const { context, page } = await openContext(browser, { baseUrl, storage, viewport: { width: 1024, height: 900 }, problems })
  currentPage = page
  const seen = []

  await login(page, me.loginId)
  // 사업이 하나뿐이면 목록을 건너뛰고 서약 화면으로 간다.
  await page.waitForURL(/\/eval\/projects\/\d+\/pledge$/)
  const projectId = Number(/\/eval\/projects\/(\d+)\//.exec(page.url())[1])
  check((await page.locator('.app-topbar__user-name').innerText()).includes(me.name), `${me.loginId} 로그인, 서약 화면으로 이동`)

  // 서약 2종
  await page.getByRole('heading', { name: /서약서 1 \/ 2/ }).waitFor()
  await assertNoLeak(page, '서약(보안서약서)', me, secrets)
  await signPledge(page, me, { conflict: false })
  await page.getByRole('heading', { name: /서약서 2 \/ 2/ }).waitFor()
  await assertNoLeak(page, '서약(이해충돌 확인서)', me, secrets, { vendorNamesShown: true })
  const conflictNames = await page.getByRole('list', { name: '이 사업의 참가업체' }).getByRole('listitem').allInnerTexts()
  const sortedNames = [...secrets.vendorNames].sort((a, b) => a.localeCompare(b, 'ko'))
  check(conflictNames.join() === sortedNames.join(), '이해충돌 확인서에는 실제 업체명이 이름순으로 나옴', conflictNames.join())
  await signPledge(page, me, { conflict: true })
  await page.waitForURL(/\/guide$/)
  ok('보안서약서와 이해충돌 확인서 제출, 안내·제안서 화면으로 이동')
  seen.push('서약')

  // 안내·제안서
  await page.getByRole('heading', { name: '평가 방법 안내' }).waitFor()
  await assertNoLeak(page, '안내·제안서', me, secrets)
  check((await page.getByText('가격제안서').count()) === 0, '안내·제안서 화면에 가격제안서가 없음')
  const vendorLists = await page.locator('.eval-proposals').evaluateAll((lists) => lists.map((list) => list.getAttribute('aria-label')))
  check(vendorLists.join(',') === 'A업체 제안서,B업체 제안서,C업체 제안서', '업체명 대신 A업체, B업체, C업체로 나옴', vendorLists.join(','))
  // 공개된 제안서는 새 창으로 열린다.
  const popupPromise = page.waitForEvent('popup')
  await page.getByRole('button', { name: /보기/ }).first().click()
  const popup = await popupPromise
  await popup.waitForURL(/^blob:/)
  await popup.waitForLoadState('load')
  await assertNoLeak(popup, '제안서 새 창', me, secrets)
  await popup.close()
  ok('공개된 제안서가 새 창으로 열림')
  seen.push('안내·제안서')
  await page.getByRole('link', { name: '평가 시작하기' }).click()

  // 업체 3곳 평가
  const vendorIds = []
  let previousTitle = ''
  for (let vendorIndex = 0; vendorIndex < GRADES.length; vendorIndex += 1) {
    // 아직 평가하지 않은 업체의 화면으로 넘어갈 때까지 기다린다.
    await page.waitForURL((url) => {
      const match = /\/vendors\/(\d+)$/.exec(url.pathname)
      return match !== null && !vendorIds.includes(Number(match[1]))
    })
    const pvId = Number(/\/vendors\/(\d+)$/.exec(page.url())[1])
    vendorIds.push(pvId)
    // 주소가 바뀐 뒤에도 앞 업체 화면이 잠깐 남아 있으므로, 화면의 업체 이름이 바뀔 때까지 기다린다.
    const title = page.locator('.eval-vendor-title h2')
    await title.filter({ hasNotText: previousTitle === '' ? /^$/ : previousTitle }).waitFor()
    previousTitle = await title.innerText()
    const items = page.locator('.eval-item')
    await items.first().waitFor()
    const grades = GRADES[vendorIndex][index]
    const itemCount = await items.count()
    if (itemCount !== grades.length) throw new Error(`평가항목이 ${grades.length}개여야 하는데 ${itemCount}개입니다.`)
    for (let itemIndex = 0; itemIndex < itemCount; itemIndex += 1) {
      const item = items.nth(itemIndex)
      await item.getByRole('radio').nth(Number(grades[itemIndex]) - 1).check()
      await item.getByText(/^선택: .+ → [\d.]+점$/).waitFor()
    }
    await page.getByLabel(/종합의견/).fill(`${me.name}의 업체 ${vendorIndex + 1} 종합의견입니다. 제안 내용을 항목별로 검토했습니다.`)
    await page.getByText(new RegExp(`입력 ${itemCount} / ${itemCount} 항목`)).waitFor()
    await assertNoLeak(page, `평가(업체 ${vendorIndex + 1})`, me, secrets)
    const last = vendorIndex === GRADES.length - 1
    await page.getByRole('button', { name: last ? '확인하러 가기' : '다음 업체' }).click()
  }
  ok(`업체 ${vendorIds.length}곳의 모든 항목에 등급과 종합의견 입력`)
  seen.push('평가')

  // 확인·제출
  await page.waitForURL(/\/review$/)
  await page.getByText('빠진 곳이 없습니다.').waitFor()
  await assertNoLeak(page, '확인·제출', me, secrets)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: '최종제출(이후 수정 불가)' }).click()
  await confirmDialog(page, '최종제출', '최종제출')
  await page.waitForURL(/\/done$/)
  await page.getByText('최종제출을 마쳤습니다. 수고하셨습니다.').waitFor()
  await assertNoLeak(page, '완료', me, secrets)
  ok('빠진 곳 없음 확인 후 최종제출, 완료 화면으로 이동')
  seen.push('확인·제출', '완료')

  // 제출한 뒤에는 평가 화면에서 고칠 수 없다.
  await page.goto(`/eval/projects/${projectId}/vendors/${vendorIds[0]}`)
  await page.waitForURL(/\/done$/)
  const editable = await page.locator('main').locator('input:not([disabled]), textarea:not([disabled])').count()
  check(editable === 0, '제출 후 평가(E-04) 주소로 가면 완료 화면으로 돌아오고 입력란이 없음')
  const saveAfterSubmit = await page.evaluate(
    async ([id, pv]) => {
      const { api } = await import('/src/api/index.ts')
      const view = await api.getMyProject(id)
      const leaf = view.criteria.find((row) => row.parentId !== null) ?? view.criteria[0]
      const before = JSON.stringify(view.evaluations)
      let code = 'NO_ERROR'
      try {
        await api.saveScore(id, pv, leaf.id, { gradeLevelId: view.gradeLevels[view.gradeLevels.length - 1].id })
      } catch (error) {
        code = error?.code ?? String(error)
      }
      const after = JSON.stringify((await api.getMyProject(id)).evaluations)
      return { code, unchanged: before === after }
    },
    [projectId, vendorIds[0]],
  )
  check(
    saveAfterSubmit.code === 'CONFLICT' && saveAfterSubmit.unchanged,
    '제출 후 점수 저장 요청은 거부되고(CONFLICT) 저장된 점수가 그대로임',
    JSON.stringify(saveAfterSubmit),
  )

  // 평가위원은 관리자 화면에 들어갈 수 없다.
  for (const target of ['/admin', `/admin/projects/${projectId}/results`]) {
    await page.goto(target)
    await page.waitForURL((url) => !url.pathname.startsWith('/admin'))
    if (!new URL(page.url()).pathname.startsWith('/eval')) throw new Error(`${target}에서 평가위원 화면으로 돌아오지 않았습니다: ${page.url()}`)
  }
  await page.waitForURL(/\/done$/)
  await assertNoLeak(page, '/admin에서 돌아온 화면', me, secrets)
  const adminCalls = await page.evaluate(
    async ([id, priceProposalIds]) => {
      const { api } = await import('/src/api/index.ts')
      const codes = {}
      for (const [name, call] of [
        ['getResults', () => api.getResults(id)],
        ['getBaseScores', () => api.getBaseScores(id)],
        ['getProgress', () => api.getProgress(id)],
        ['listProjectVendors', () => api.listProjectVendors(id)],
        ['getReportData', () => api.getReportData(id)],
        ['listUsers', () => api.listUsers()],
        ['listDepartments', () => api.listDepartments()],
        ['listEvaluatorMails', () => api.listEvaluatorMails(id)],
        ...priceProposalIds.map((proposalId) => [`openProposal(가격제안서 ${proposalId})`, () => api.openProposal(proposalId)]),
      ]) {
        try {
          await call()
          codes[name] = 'NO_ERROR'
        } catch (error) {
          codes[name] = error?.code ?? String(error)
        }
      }
      return codes
    },
    [projectId, secrets.priceProposalIds],
  )
  check(
    Object.values(adminCalls).every((code) => code === 'FORBIDDEN'),
    '/admin 경로는 평가위원 화면으로 되돌려지고, 관리자용 API(집계, 입찰가격, 진행현황, 참가업체, 보고서, 계정, 부서, 안내 메일)와 가격제안서 열기는 거부됨(FORBIDDEN)',
    JSON.stringify(adminCalls),
  )
  ok(`평가위원 화면(${seen.join(', ')})의 HTML에 입찰가격과 다른 위원의 이름이 없음`)

  return handOff(context)
}

// ---------------------------------------------------------------------------
// 전체 시나리오
// ---------------------------------------------------------------------------

async function scenario(browser, baseUrl) {
  // ---- 관리자: 초기화, 점검, 개시
  step('시연 자료를 "준비 완료"로 초기화')
  let { context, page } = await openContext(browser, { baseUrl, problems })
  currentPage = page
  await resetDemoData(page, '준비 완료')
  ok('초기화 완료 알림')

  step('admin1 로그인')
  await login(page, 'admin1')
  await page.waitForURL(/\/admin$/)
  check((await page.locator('.app-topbar__user-name').first().innerText()).includes('전체관리자1'), '관리자 화면(대시보드)으로 이동')

  step('사업의 개시 전 점검 통과 확인')
  await page.getByRole('link', { name: '평가사업', exact: true }).click()
  await page.waitForURL(/\/admin\/projects$/)
  const projectLinks = page.locator('table a[href^="/admin/projects/"]')
  await projectLinks.first().waitFor()
  check((await projectLinks.count()) === 1, '사업 목록에 사업 1건')
  await projectLinks.first().click()
  await page.waitForURL(/\/admin\/projects\/\d+\/info$/)
  const projectId = Number(/\/admin\/projects\/(\d+)\//.exec(page.url())[1])
  const header = page.locator('.app-project__header')
  await header.getByText('준비', { exact: true }).waitFor()
  const openCard = page.locator('section.ui-card').filter({ has: page.getByRole('heading', { name: '평가 개시', exact: true }) })
  const checklist = openCard.locator('.ui-checklist__item')
  await checklist.first().waitFor()
  const checkTotal = await checklist.count()
  const checkFailed = await openCard.locator('.ui-checklist__item--fail').count()
  check(checkTotal >= 7 && checkFailed === 0, `개시 전 점검 ${checkTotal}건 모두 통과`, `통과하지 못한 항목 ${checkFailed}건`)
  await page.getByText(`점검 ${checkTotal}건을 모두 통과했습니다. 평가를 개시할 수 있습니다.`).waitFor()

  // 평가위원 화면에 나오면 안 되는 값: 입찰가격(정량·가격평가 화면에서 읽는다)과 위원 이름(평가위원 탭에서 읽는다)
  await page.getByRole('link', { name: '정량·가격평가', exact: true }).click()
  const bidInputs = page.getByLabel(/ 입찰가격$/)
  await bidInputs.first().waitFor()
  const bidPrices = (await bidInputs.evaluateAll((inputs) => inputs.map((input) => input.value))).map((value) =>
    Number(value.replace(/[^\d]/g, '')),
  )
  check(bidPrices.length === 3 && bidPrices.every((price) => price >= 1_000_000), `입찰가격 3건이 입력되어 있음`, JSON.stringify(bidPrices))
  await page.getByRole('link', { name: '평가위원', exact: true }).click()
  await page.waitForURL(/\/evaluators$/)
  await page.getByText(/^배정 \d+명/).waitFor()
  const assignedRows = page.locator('table tbody tr')
  await assignedRows.first().waitFor()
  const assigned = await assignedRows.evaluateAll((rows) => rows.map((row) => row.cells[0].textContent ?? ''))
  check(
    assigned.length === EVALUATORS.length &&
      EVALUATORS.every((evaluator) => assigned.some((text) => text.includes(evaluator.name) && text.includes(evaluator.loginId))),
    '평가위원 7명이 배정되어 있음',
    JSON.stringify(assigned),
  )
  // 가격제안서 파일의 번호(평가위원이 열 수 없어야 한다)
  const { priceProposalIds, vendorNames } = await page.evaluate(async (id) => {
    const { api } = await import('/src/api/index.ts')
    const vendors = await api.listProjectVendors(id)
    return {
      priceProposalIds: vendors.flatMap((vendor) => vendor.proposals.filter((proposal) => proposal.docType === 'PRICE').map((proposal) => proposal.id)),
      vendorNames: vendors.map((row) => row.vendor.name),
    }
  }, projectId)
  check(vendorNames.length === 3, '업체명 3곳을 읽음(평가위원 화면에 나오면 안 되는 값)', JSON.stringify(vendorNames))
  check(priceProposalIds.length === 3, '업체마다 가격제안서가 1건씩 올라가 있음', JSON.stringify(priceProposalIds))
  const secrets = { bidPrices, priceProposalIds, vendorNames, evaluatorNames: EVALUATORS.map((evaluator) => evaluator.name) }

  step('평가 개시')
  await page.getByRole('link', { name: '기본정보', exact: true }).click()
  await page.getByRole('button', { name: '평가 개시', exact: true }).click()
  await confirmDialog(page, '평가 개시', '평가 개시')
  await header.getByText('평가중', { exact: true }).waitFor()
  ok('사업 상태가 "평가중"으로 바뀜')
  let storage = await handOff(context)

  // ---- 평가위원 7명
  for (let index = 0; index < EVALUATORS.length; index += 1) {
    step(`${EVALUATORS[index].name}(${EVALUATORS[index].loginId}): 별도 컨텍스트로 로그인 → 서약 → 평가 → 최종제출`)
    storage = await runEvaluator(browser, baseUrl, storage, index, secrets)
  }

  // ---- 관리자: 진행현황, 집계, 확정
  step('admin1이 진행현황에서 7/7 제출 확인')
  ;({ context, page } = await openContext(browser, { baseUrl, storage, problems }))
  currentPage = page
  await login(page, 'admin1')
  await page.goto(`/admin/projects/${projectId}/progress`)
  await page.getByText('제출 7 / 7명').waitFor()
  const progressRows = page.locator('table tbody tr')
  check((await progressRows.count()) === 7, '진행현황 표에 위원 7명')
  for (let row = 0; row < 7; row += 1) {
    const text = await progressRows.nth(row).innerText()
    if (!text.includes('완료')) throw new Error(`진행현황 ${row + 1}번째 줄이 제출 완료가 아닙니다: ${text}`)
  }
  ok('제출 7 / 7명, 모든 위원이 제출 완료')

  step('집계·순위에서 종합점수와 순위 확인')
  await page.getByRole('link', { name: '집계·순위', exact: true }).click()
  await page.waitForURL(/\/results$/)
  await page.getByText('미확정 · 7 / 7명 제출').waitFor()
  const rankingRows = page.getByRole('table', { name: '종합점수와 순위' }).locator('tbody tr')
  await rankingRows.first().waitFor()
  check((await rankingRows.count()) === 3, '순위표에 업체 3곳')
  const ranking = []
  for (let row = 0; row < 3; row += 1) {
    const cells = rankingRows.nth(row).locator('th, td')
    ranking.push({
      rank: toNumber(await cells.nth(0).innerText()),
      vendor: (await cells.nth(1).innerText()).trim(),
      tech: toNumber(await cells.nth(2).innerText()),
      price: toNumber(await cells.nth(3).innerText()),
      total: toNumber(await cells.nth(4).innerText()),
    })
  }
  for (const row of ranking) console.log(`    ${row.rank}위 ${row.vendor}: 기술 ${row.tech} + 가격 ${row.price} = 종합 ${row.total}`)
  check(
    ranking.every((row) => [row.tech, row.price, row.total].every((value) => Number.isFinite(value))),
    '기술·가격·종합점수가 모두 숫자',
    JSON.stringify(ranking),
  )
  check(
    ranking.map((row) => row.rank).sort().join(',') === '1,2,3' && new Set(ranking.map((row) => row.vendor)).size === 3,
    '순위 1·2·3이 서로 다른 업체에 있음',
    JSON.stringify(ranking),
  )
  check(
    ranking.every((row) => Math.abs(row.tech + row.price - row.total) < 0.005),
    '업체마다 기술점수 + 가격점수 = 종합점수',
    JSON.stringify(ranking),
  )
  check(
    ranking.every((row, index) => row.rank === EXPECTED[index].rank && row.total === EXPECTED[index].total),
    `종합점수가 손으로 계산한 값(${EXPECTED.map((row) => row.total).join(' / ')})과 같음`,
    JSON.stringify(ranking),
  )

  step('결과 확정')
  const confirmCard = page.locator('section.ui-card').filter({ has: page.getByRole('heading', { name: '결과 확정', exact: true }) })
  check((await confirmCard.locator('.ui-checklist__item--fail').count()) === 0, '확정 전 점검 모두 통과')
  await page.getByRole('button', { name: '결과 확정', exact: true }).click()
  await confirmDialog(page, '결과 확정', '결과 확정')

  step('확정 표시 확인')
  await page.getByText('확정 버전 1', { exact: true }).waitFor()
  await page.locator('.app-project__header').getByText('확정', { exact: true }).waitFor()
  check(await page.getByRole('button', { name: '확정 취소' }).isVisible(), '확정 버전 1, 사업 상태 "확정", [확정 취소] 버튼 표시')
  const confirmedTotals = await page
    .getByRole('table', { name: '종합점수와 순위' })
    .locator('tbody tr')
    .evaluateAll((rows) => rows.map((row) => Number(row.querySelectorAll('th, td')[4].textContent.replace(/,/g, '').trim())))
  check(
    confirmedTotals.join(',') === EXPECTED.map((row) => row.total).join(','),
    '확정 뒤에도 종합점수가 같음',
    JSON.stringify(confirmedTotals),
  )
  await context.close()

  await publishAndReset(browser, baseUrl)
}

/** 평가중인 사업의 게시 중지·시작과 위원 평가 초기화. 관리자와 평가위원이 같은 브라우저의 다른 탭을 쓴다. */
async function publishAndReset(browser, baseUrl) {
  step('게시 중지: 열어 둔 평가위원 화면이 멈추고, 다시 시작하면 이어서 한다')
  const { context, page: admin } = await openContext(browser, { baseUrl, problems })
  currentPage = admin
  await resetDemoData(admin, '평가 진행 중')
  await login(admin, 'admin1')
  await admin.goto('/admin/projects/1/progress')
  await admin.getByText('제출 5 / 7명').waitFor()

  const writer = await context.newPage()
  await login(writer, 'eval6')
  await writer.waitForURL(/\/vendors\/\d+$/)
  await writer.locator('.eval-item').first().waitFor()
  const quantTable = writer.getByRole('table', { name: '정량평가 항목과 점수' })
  check(
    (await quantTable.locator('tbody tr').count()) > 0 && (await quantTable.locator('input, textarea').count()) === 0,
    '평가 화면에 정량평가 항목과 점수가 읽기 전용으로 나옴',
  )
  const checkedBefore = await writer.locator('.eval-item input:checked').count()

  await admin.getByRole('button', { name: '게시 중지', exact: true }).click()
  await confirmDialog(admin, '게시 중지', '게시 중지', '제안서 파일 확인')
  await writer.getByText('담당자가 평가를 잠시 멈췄습니다.').waitFor()
  check((await writer.locator('.eval-item').count()) === 0, '평가위원 화면이 안내로 바뀌고 평가표가 사라짐')
  await admin.locator('.app-project__header').getByText('게시 중지', { exact: true }).waitFor()
  await admin.getByRole('button', { name: '게시 시작', exact: true }).click()
  await confirmDialog(admin, '게시 시작', '게시 시작')
  await writer.locator('.eval-item').first().waitFor()
  check((await writer.locator('.eval-item input:checked').count()) === checkedBefore, '게시를 시작하면 입력한 점수가 그대로 다시 나옴')
  await writer.close()

  step('평가 초기화: 제출한 위원이 처음부터 다시 평가하고, 지운 점수는 기록에 남는다')
  const submitted = await context.newPage()
  await login(submitted, 'eval1')
  await submitted.waitForURL(/\/done$/)
  await submitted.getByText('정량평가(담당 부서 평가)').first().waitFor()
  const totalRow = submitted.locator('.eval-sheet__table').first().locator('tfoot tr').last()
  check((await totalRow.innerText()).replace(/\s+/g, ' ').trim() === '합계 80 75', '제출한 평가표의 합계가 정성 65.5 + 정량 9.5 = 75점', await totalRow.innerText())
  await admin.getByRole('button', { name: '평가위원1 위원의 평가 초기화' }).click()
  await confirmDialog(admin, '평가 초기화', '평가 초기화', '다른 업체의 제안서를 보고 평가함')
  await admin.getByText('제출 4 / 7명').waitFor()
  await submitted.getByText('담당자가 평가를 초기화했습니다.').waitFor()
  await submitted.waitForURL((url) => !url.pathname.endsWith('/done'))
  ok('제출 수가 줄고, 평가위원에게 다시 평가하라는 안내가 나옴')
  const vendorId = await submitted.evaluate(async () => {
    const { api } = await import('/src/api/index.ts')
    return (await api.getMyProject(1)).vendors[0].projectVendorId
  })
  await submitted.goto(`/eval/projects/1/vendors/${vendorId}`)
  await submitted.locator('.eval-item').first().waitFor()
  check((await submitted.locator('.eval-item input:checked').count()) === 0, '초기화한 위원의 평가표가 비어 있음')
  await submitted.close()

  await admin.goto('/admin/projects/1/changes')
  const resets = admin.locator('section.ui-card').filter({ has: admin.getByRole('heading', { name: '평가 초기화 기록', exact: true }) })
  await resets.getByText('다른 업체의 제안서를 보고 평가함').waitFor()
  check((await resets.locator('details').count()) === 3, '초기화 기록에 업체 3곳의 지워진 점수가 남음')
  await context.close()
}

async function main() {
  await ensureArtifactsDir()
  const server = await startDevServer()
  console.log(`개발 서버: ${server.baseUrl}`)
  let browser = null
  let failed = false
  try {
    const launched = await launchBrowser()
    browser = launched.browser
    console.log(`브라우저: ${launched.channel} (headless)`)
    await scenario(browser, server.baseUrl)
    if (problems.length > 0) {
      throw new Error(`화면에서 오류가 났습니다(${problems.length}건):\n  ${problems.join('\n  ')}`)
    }
    console.log(`\n통과: ${stepNo}단계, 확인 ${checkCount}건`)
  } catch (error) {
    failed = true
    console.error(`\n실패([${stepNo}]단계): ${error?.stack ?? error}`)
    if (currentPage !== null && !currentPage.isClosed()) {
      const file = path.join(ARTIFACTS_DIR, `smoke-failure-step${String(stepNo).padStart(2, '0')}.png`)
      try {
        await currentPage.screenshot({ path: file, fullPage: true })
        console.error(`실패한 화면: ${file}\n주소: ${currentPage.url()}`)
      } catch (shotError) {
        console.error(`화면을 저장하지 못했습니다: ${shotError?.message ?? shotError}`)
      }
    }
    if (problems.length > 0) console.error(`화면 오류 기록:\n  ${problems.join('\n  ')}`)
  } finally {
    if (browser !== null) await browser.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
  process.exit(failed ? 1 : 0)
}

await main()
