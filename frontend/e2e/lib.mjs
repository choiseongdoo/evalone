/**
 * e2e 스크립트가 함께 쓰는 도우미: 개발 서버 띄우기, 브라우저 띄우기, 로그인, 저장소 넘겨주기.
 *
 * 프로토타입은 자료를 브라우저의 localStorage(제안서 파일은 IndexedDB)에 둔다. Playwright의
 * 브라우저 컨텍스트는 저장소를 서로 나눠 쓰지 않으므로, 한 사람의 작업이 끝나면 그 컨텍스트의
 * 저장소를 꺼내 다음 사람의 새 컨텍스트에 넣어 준다(handOff). 로그인 세션은 sessionStorage에
 * 있어 넘어가지 않으므로 컨텍스트마다 따로 로그인해야 한다. 3단계에서 서버가 생기면 이 넘겨주기는
 * 필요 없다.
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const FRONTEND_DIR = path.resolve(HERE, '..')
export const ARTIFACTS_DIR = path.join(HERE, 'artifacts')

export const DEMO_PASSWORD = 'demo1234!'
/** 화면에서 기다리는 기본 시간(ms) */
export const TIMEOUT = 15_000

/** 운영체제가 골라 준 빈 포트 */
function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => resolve(typeof address === 'object' && address !== null ? address.port : 0))
    })
  })
}

/**
 * vite 개발 서버를 빈 포트에 띄운다. 돌려주는 close()로 끈다.
 * vite 명령이 아니라 API로 띄우므로 이미 떠 있는 다른 개발 서버와 부딪히지 않는다.
 *
 * 의존성 캐시(node_modules/.vite)는 같은 프로젝트의 개발 서버가 함께 쓴다. 한쪽이 캐시를 다시 만들면
 * 다른 쪽 화면이 모듈을 처음 불러올 때 "504 Outdated Optimize Dep"으로 실패하므로, 캐시를 임시 폴더에
 * 따로 두고 close()에서 지운다.
 */
export async function startDevServer() {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'evalone-e2e-vite-'))
  const port = await findFreePort()
  const server = await createServer({
    root: FRONTEND_DIR,
    cacheDir,
    logLevel: 'error',
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
  })
  await server.listen()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      await server.close()
      await rm(cacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    },
  }
}

/** Chrome으로 띄우고, 없으면 Edge로 띄운다. */
export async function launchBrowser() {
  const errors = []
  for (const channel of ['chrome', 'msedge']) {
    try {
      const browser = await chromium.launch({ channel, headless: true })
      return { browser, channel }
    } catch (error) {
      errors.push(`${channel}: ${String(error?.message ?? error).split('\n')[0]}`)
    }
  }
  throw new Error(`브라우저를 띄우지 못했습니다. Chrome이나 Edge가 설치되어 있어야 합니다.\n${errors.join('\n')}`)
}

export async function ensureArtifactsDir() {
  await mkdir(ARTIFACTS_DIR, { recursive: true })
  return ARTIFACTS_DIR
}

/**
 * 새 브라우저 컨텍스트와 화면 하나를 만든다. storage를 주면 앞 사람이 남긴 자료를 넣고 시작한다.
 * 화면에서 난 오류(pageerror, console.error)는 problems에 모은다.
 */
export async function openContext(browser, { baseUrl, storage, viewport = { width: 1280, height: 900 }, problems }) {
  const context = await browser.newContext({ baseURL: baseUrl, viewport, storageState: storage, locale: 'ko-KR' })
  context.setDefaultTimeout(TIMEOUT)
  context.setDefaultNavigationTimeout(TIMEOUT)
  const page = await context.newPage()
  if (problems) {
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console.error: ${message.text()}`)
    })
  }
  return { context, page }
}

/** 컨텍스트의 저장소(localStorage와 IndexedDB)를 꺼내고 컨텍스트를 닫는다. */
export async function handOff(context) {
  const storage = await context.storageState({ indexedDB: true })
  await context.close()
  return storage
}

/** 로그인 화면에서 아이디와 비밀번호를 입력해 로그인한다. */
export async function login(page, loginId, password = DEMO_PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('아이디').fill(loginId)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
}

/** 로그인 화면의 시연 구역에서 시연 자료를 고른 상황으로 초기화한다. */
export async function resetDemoData(page, scenarioLabel) {
  await page.goto('/login')
  await page.getByRole('radio', { name: new RegExp(`^${scenarioLabel}`) }).check()
  await page.getByRole('button', { name: '고른 상황으로 초기화' }).click()
  await confirmDialog(page, '시연 자료 초기화', '초기화')
  await page.getByText(`시연 자료를 "${scenarioLabel}" 상태로 초기화했습니다.`).waitFor()
}

/** 확인 창에서 (사유가 있으면 적고) 확인 버튼을 누른다. 창이 닫힐 때까지 기다린다. */
export async function confirmDialog(page, title, confirmLabel, reason) {
  const dialog = page.getByRole('dialog', { name: title })
  await dialog.waitFor()
  if (reason !== undefined) await dialog.locator('textarea').fill(reason)
  await dialog.getByRole('button', { name: confirmLabel, exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}

/** 화면 전체가 가로로 넘치는 폭(px). 0이면 넘치지 않는다. */
export function horizontalOverflow(page) {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))
}
