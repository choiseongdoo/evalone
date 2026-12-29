/**
 * 주요 화면을 1280px와 768px 너비로 띄워 e2e/artifacts/shots/ 에 스크린샷을 남긴다.
 * 배치가 깨지거나 겹치거나 넘치는 곳을 눈으로 확인할 때 쓴다. 실행: node e2e/screenshots.mjs
 *
 * 화면 전체가 가로로 넘치는 곳이 있으면 그 폭을 알려주고 0이 아닌 코드로 끝난다
 * (표 안의 가로 스크롤은 넘침으로 치지 않는다).
 */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import {
  ARTIFACTS_DIR,
  confirmDialog,
  horizontalOverflow,
  launchBrowser,
  login,
  openContext,
  resetDemoData,
  startDevServer,
} from './lib.mjs'

const SHOTS_DIR = path.join(ARTIFACTS_DIR, 'shots')
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 768, height: 1024 },
]
const PROJECT = '/admin/projects/1'

const results = []
const problems = []

async function shot(page, width, name, { firstView = false } = {}) {
  // 글꼴과 지연 로딩이 끝나고 화면이 멈출 때까지 잠깐 기다린다.
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(300)
  const overflow = await horizontalOverflow(page)
  const viewport = page.viewportSize()
  // 처음 보이는 화면(고정 막대가 내용을 가리지 않는지 볼 때 쓴다)
  if (firstView) await page.screenshot({ path: path.join(SHOTS_DIR, `${width}-${name}-view.png`) })
  // 전체 화면: 창 높이를 문서 높이로 늘려 찍는다. 그래야 왼쪽 메뉴와 아래 고정 막대가 제자리에 찍힌다.
  const fullHeight = await page.evaluate(() => document.documentElement.scrollHeight)
  if (viewport && fullHeight > viewport.height) {
    await page.setViewportSize({ width: viewport.width, height: fullHeight })
    await page.waitForTimeout(150)
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, `${width}-${name}.png`), fullPage: true })
  if (viewport) await page.setViewportSize(viewport)
  results.push({ width, name, overflow })
  console.log(`  ${width}px ${name}${overflow > 0 ? `  ← 가로 넘침 ${overflow}px` : ''}`)
}

/** 시연 자료를 고른 상황으로 초기화하고 로그인한 화면을 연다. */
async function session(browser, baseUrl, viewport, scenarioLabel, loginId) {
  const { context, page } = await openContext(browser, { baseUrl, viewport, problems })
  await resetDemoData(page, scenarioLabel)
  await login(page, loginId)
  return { context, page }
}

/** 같은 자료에서 다른 사용자로 바꿔 로그인한다. */
async function switchUser(page, loginId) {
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await page.waitForURL(/\/login/)
  await login(page, loginId)
}

/** 로그인과 비밀번호 변경: 두 화면군이 함께 쓴다. */
async function commonShots(browser, baseUrl, viewport) {
  const width = viewport.width
  const { context, page } = await openContext(browser, { baseUrl, viewport, problems })
  await resetDemoData(page, '준비 완료')
  await page.reload()
  await page.getByRole('button', { name: '로그인', exact: true }).waitFor()
  await shot(page, width, 'common-01-login', { firstView: true })
  await login(page, 'dept1')
  await page.getByRole('link', { name: '비밀번호 변경' }).click()
  await page.getByLabel('현재 비밀번호').waitFor()
  await shot(page, width, 'common-02-password')
  await context.close()
}

/** 전체관리자만 쓰는 화면과, 부서관리자가 보는 화면 */
async function departmentShots(browser, baseUrl, viewport) {
  const width = viewport.width
  let { context, page } = await session(browser, baseUrl, viewport, '평가 진행 중', 'admin1')
  await page.goto('/admin/departments')
  await page.getByRole('table', { name: '부서' }).locator('tbody tr').first().waitFor()
  await shot(page, width, 'admin-19-departments')
  await page.getByRole('button', { name: '부서관리자 등록' }).first().click()
  await page.getByRole('dialog', { name: '부서관리자 등록' }).waitFor()
  await shot(page, width, 'admin-19-dept-admin-form')
  await page.goto('/admin/accounts')
  await page.getByRole('table', { name: '관리자 계정' }).locator('tbody tr').first().waitFor()
  await shot(page, width, 'admin-16-accounts')
  if (width < 1000) {
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    await shot(page, width, 'admin-00-menu')
  }
  await context.close()

  ;({ context, page } = await session(browser, baseUrl, viewport, '평가 진행 중', 'dept1'))
  await page.getByText('최근 활동').first().waitFor()
  await shot(page, width, 'dept-01-dashboard')
  await page.goto('/admin/projects')
  await page.locator('table tbody tr').first().waitFor()
  await shot(page, width, 'dept-02-projects')
  await page.goto('/admin/projects/new')
  await page.getByLabel('사업번호').waitFor()
  await shot(page, width, 'dept-02-project-new')
  await page.goto('/admin/evaluators')
  await page.getByRole('table', { name: '평가위원 계정' }).locator('tbody tr').first().waitFor()
  await shot(page, width, 'dept-12-evaluators')

  // 안내 메일(선택): 받는 위원을 고른 쓰기 화면, 그리고 남긴 기록
  await page.goto(`${PROJECT}/evaluators`)
  const mail = page.locator('section.ui-card').filter({ has: page.getByRole('heading', { name: '안내 메일(선택)', exact: true }) })
  await mail.getByRole('button', { name: '안내 메일 쓰기' }).click()
  await mail.getByRole('button', { name: /^모두 \(/ }).click()
  await mail.locator('.mail-content__body').waitFor()
  await shot(page, width, 'dept-06-mail-compose')
  await mail.getByRole('button', { name: /^안내 메일 보내기/ }).click()
  await confirmDialog(page, '안내 메일 보내기', '기록 남기기')
  await mail.getByRole('table', { name: '안내 메일 발송 기록' }).waitFor()
  await mail.getByRole('button', { name: '닫기', exact: true }).click()
  await page.locator('.ui-toast').first().waitFor({ state: 'hidden' })
  await shot(page, width, 'dept-06-mail-records')
  await context.close()
}

async function adminShots(browser, baseUrl, viewport) {
  const width = viewport.width

  // 준비 상태: 평가기준과 가격 산식 편집기, 정량·가격평가
  let { context, page } = await session(browser, baseUrl, viewport, '준비 완료', 'admin1')
  await page.goto(`${PROJECT}/criteria`)
  await page.getByRole('heading', { name: '④ 가격 산식', exact: true }).waitFor()
  await shot(page, width, 'admin-04-criteria')
  // 평가등급을 "점수로 입력"으로 바꾼 화면: 문항 × 등급 표
  const gradeCard = page
    .locator('section.ui-card')
    .filter({ has: page.getByRole('heading', { name: '② 평가등급', exact: true }) })
  await gradeCard.getByRole('radio', { name: /^점수로 입력/ }).check()
  await gradeCard.getByRole('table', { name: /^문항별 등급 점수/ }).waitFor()
  await shot(page, width, 'admin-04-grade-scores')
  await page
    .locator('section.ui-card')
    .filter({ has: page.getByRole('heading', { name: '④ 가격 산식', exact: true }) })
    .getByRole('button', { name: '편집', exact: true })
    .click()
  await page.getByRole('dialog').getByText('예시 계산').first().waitFor()
  await shot(page, width, 'admin-04-price-formula-editor')
  // 창 안쪽은 따로 스크롤되므로 창만 길게 펼쳐 한 장 더 남긴다.
  const panel = page.getByRole('dialog')
  await panel.evaluate((element) => {
    element.style.maxHeight = 'none'
    element.style.overflow = 'visible'
    const body = element.querySelector('.ui-modal__body')
    if (body instanceof HTMLElement) {
      body.style.maxHeight = 'none'
      body.style.overflow = 'visible'
    }
    const overlay = element.parentElement
    if (overlay) {
      overlay.style.position = 'absolute'
      overlay.style.alignItems = 'flex-start'
      overlay.style.height = 'auto'
    }
  })
  await panel.screenshot({ path: path.join(SHOTS_DIR, `${width}-admin-04-price-formula-editor-full.png`) })
  console.log(`  ${width}px admin-04-price-formula-editor-full`)
  await page.reload()
  await page.goto(`${PROJECT}/base-scores`)
  await page.getByLabel(/ 입찰가격$/).first().waitFor()
  await shot(page, width, 'admin-07-base-scores')
  await context.close()

  // 평가 진행 중: 대시보드, 진행현황, 집계·순위(미확정), 출력
  ;({ context, page } = await session(browser, baseUrl, viewport, '평가 진행 중', 'admin1'))
  await page.waitForURL(/\/admin$/)
  await page.getByText('최근 활동').first().waitFor()
  await shot(page, width, 'admin-01-dashboard')
  await page.goto(`${PROJECT}/progress`)
  await page.getByText(/제출 \d+ \/ \d+명/).first().waitFor()
  await shot(page, width, 'admin-08-progress')
  await page.getByRole('button', { name: '평가위원1 위원의 평가 초기화' }).click()
  await confirmDialog(page, '평가 초기화', '평가 초기화', '화면 확인')
  await page.getByText('제출 4 / 7명').waitFor()
  await page.goto(`${PROJECT}/changes`)
  await page.locator('details summary').first().click()
  await shot(page, width, 'admin-10-reset-records')
  await switchUser(page, 'eval1')
  await page.getByText('담당자가 평가를 초기화했습니다.').waitFor()
  await shot(page, width, 'eval-03-after-reset')
  await switchUser(page, 'eval2')
  await page.waitForURL(/\/done$/)
  await page.getByText('정량평가(담당 부서 평가)').first().waitFor()
  await shot(page, width, 'eval-06-done')
  await switchUser(page, 'admin1')
  await page.goto(`${PROJECT}/info`)
  await page.getByRole('button', { name: '게시 중지', exact: true }).click()
  await confirmDialog(page, '게시 중지', '게시 중지', '화면 확인')
  await page.getByRole('button', { name: '게시 시작', exact: true }).waitFor()
  await page.locator('.ui-toast').first().waitFor({ state: 'hidden' })
  await shot(page, width, 'admin-03-publish-stopped')
  await page.goto('/admin/projects')
  await page.locator('table tbody tr').first().waitFor()
  await shot(page, width, 'admin-02-publish-stopped')
  await switchUser(page, 'eval2')
  await page.getByText('담당자가 평가를 잠시 멈췄습니다.').waitFor()
  await shot(page, width, 'eval-suspended')
  await switchUser(page, 'admin1')
  await page.goto(`${PROJECT}/results`)
  await page.getByRole('table', { name: '종합점수와 순위' }).waitFor()
  await shot(page, width, 'admin-09-results-preview')
  await page.goto(`${PROJECT}/reports`)
  await page.getByRole('heading', { name: /^미리보기/ }).waitFor()
  await shot(page, width, 'admin-11-reports')
  await context.close()

  // 전원 제출: 집계·순위(확정 가능)
  ;({ context, page } = await session(browser, baseUrl, viewport, '전원 제출', 'admin1'))
  await page.goto(`${PROJECT}/results`)
  await page.getByText('미확정 · 7 / 7명 제출').waitFor()
  await shot(page, width, 'admin-09-results-all-submitted')
  await context.close()
}

async function evaluatorShots(browser, baseUrl, viewport) {
  const width = viewport.width

  // 평가위원7: 아직 시작하지 않음 → 서약
  let { context, page } = await session(browser, baseUrl, viewport, '평가 진행 중', 'eval7')
  await page.waitForURL(/\/pledge$/)
  await page.locator('.eval-pledge__body').waitFor()
  await shot(page, width, 'eval-02-pledge', { firstView: true })
  await context.close()

  // 평가위원6: 업체 2곳을 입력하는 중 → 내 평가, 평가, 확인·제출
  ;({ context, page } = await session(browser, baseUrl, viewport, '평가 진행 중', 'eval6'))
  await page.waitForURL(/\/vendors\/\d+$/)
  await page.locator('.eval-item').first().waitFor()
  await shot(page, width, 'eval-04-evaluate', { firstView: true })
  await page.goto('/eval/projects/1/review')
  await page.getByRole('table', { name: '업체별 내 점수' }).waitFor()
  await page.getByText(/빠진 곳이 \d+건 있습니다/).waitFor()
  await shot(page, width, 'eval-05-review', { firstView: true })
  await page.getByRole('link', { name: /내 평가 목록/ }).click()
  await page.getByRole('heading', { name: '내 평가', exact: true }).waitFor()
  await page.locator('section.ui-card').first().waitFor()
  await shot(page, width, 'eval-01-my-projects', { firstView: true })
  await context.close()
}

async function main() {
  await mkdir(SHOTS_DIR, { recursive: true })
  const server = await startDevServer()
  let browser = null
  let failed = false
  try {
    const launched = await launchBrowser()
    browser = launched.browser
    console.log(`개발 서버: ${server.baseUrl}, 브라우저: ${launched.channel}`)
    for (const viewport of VIEWPORTS) {
      await commonShots(browser, server.baseUrl, viewport)
      await departmentShots(browser, server.baseUrl, viewport)
      await adminShots(browser, server.baseUrl, viewport)
      await evaluatorShots(browser, server.baseUrl, viewport)
    }
    const overflowing = results.filter((row) => row.overflow > 0)
    console.log(`\n스크린샷 폴더: ${SHOTS_DIR}`)
    if (problems.length > 0) {
      failed = true
      console.error(`화면에서 오류가 났습니다(${problems.length}건):\n  ${problems.join('\n  ')}`)
    }
    if (overflowing.length > 0) {
      failed = true
      console.error(`가로로 넘치는 화면 ${overflowing.length}곳: ${overflowing.map((row) => `${row.width}px ${row.name}(${row.overflow}px)`).join(', ')}`)
    } else {
      console.log(`화면 ${results.length}장 모두 가로 넘침 없음`)
    }
  } catch (error) {
    failed = true
    console.error(`실패: ${error?.stack ?? error}`)
  } finally {
    if (browser !== null) await browser.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
  process.exit(failed ? 1 : 0)
}

await main()
