/**
 * 2단계 완료 기준을 "처음부터" 실제 브라우저로 돌린다. 실행: npm run e2e:full
 *
 * e2e/smoke.mjs 는 사업과 평가기준이 미리 들어 있는 "준비 완료" 자료에서 시작한다.
 * 이 스크립트는 전체관리자가 부서와 부서관리자를 등록하는 데서 시작한다.
 *
 *   시연 자료 초기화(계정, 업체 대장, 서약서 양식만 쓴다)
 *   → admin1(전체관리자)이 부서와 부서관리자를 등록 → 그 부서관리자가 임시 비밀번호로 로그인해 비밀번호 변경
 *   → 부서관리자가 자기 부서 평가위원 등록(이 위원은 다른 부서 사업에 배정할 수 없음)
 *   → admin1이 다른 위원의 관리 부서를 옮기면 옛 비밀번호와 열린 로그인을 쓸 수 없는지 확인 → [새 사업 등록],
 *     저장 전 이탈 확인, 평가기준(문항별 입력 방식, "점수로 입력"한 등급 점수, 집계 방식, 가격 산식) 입력
 *   → 참가업체 3곳 추가, 제안서 올리기(기술제안서 공개, 가격제안서 비공개) → 평가위원 7명 배정
 *   → 정량점수와 입찰가격 입력 → 개시 전 점검 통과 확인 → 평가 개시 → 안내 메일 기록(선택 기능)
 *   → 평가위원 7명이 각자 새 탭으로(메일을 받은 위원은 메일의 링크로) 로그인해 서약, 평가, 종합의견, 최종제출
 *     (첫 위원은 의견을 적다가 새로 고쳐도 글이 남는지 본다)
 *   → 부서관리자가 진행현황 7/7, 집계·순위의 점수와 순위 확인 → 결과 확정
 *   → 출력에서 평가집계표와 결과보고서 엑셀을 내려받아 파일 내용 확인
 *   → 다른 부서의 부서관리자에게는 이 사업이 없는 사업과 똑같이 보이는지, 전체관리자에게는 보이는지 확인
 *
 * 화면 조작만으로 진행한다. 다른 부서 위원의 배정만은 화면이 후보에서 빼므로, api를 직접 불러 거부되는지 본다.
 * 화면에서 읽은 점수는 이 파일 안에서 따로 계산한 기대값(BigInt 분수 계산, src/domain 을 쓰지 않는다)과 견준다.
 *
 * 시연 자료와 일부러 다르게 잡은 것
 *   배점: 정성 60(12.5 / 17.5 / 10 / 7.5 / 12.5), 정량 20(8 / 12), 가격 20
 *   입력 방식: 정성 5문항 중 3문항은 등급 선택, 2문항은 점수 직접 입력
 *   평가등급: 탁월, 우수, 보통, 미흡 (4단계). 비율로 등록한 뒤 "점수로 입력"으로 바꿔 문항마다 점수를 고친다.
 *   집계: 항목 기준 최고·최저 제외, 소수 2자리 버림, 협상적격 82.5%
 *   가격 산식: 보관함의 "최저가 비율"
 *
 * 브라우저 컨텍스트는 하나만 쓰고 사람마다 탭을 새로 연다. 로그인 세션은 탭마다 따로(sessionStorage)이고
 * 자료(localStorage, IndexedDB)는 탭끼리 함께 쓰므로, 관리자가 올린 제안서 파일을 평가위원 탭에서 그대로 연다.
 *
 * 실패하면 그때의 화면을 e2e/artifacts/ 에 남기고 0이 아닌 코드로 끝난다.
 */
import path from 'node:path'
import ExcelJS from 'exceljs'
import {
  ARTIFACTS_DIR,
  confirmDialog,
  DEMO_PASSWORD,
  ensureArtifactsDir,
  launchBrowser,
  login,
  openContext,
  resetDemoData,
  startDevServer,
  TIMEOUT,
} from './lib.mjs'

// ---------------------------------------------------------------------------
// 입력 자료 (모두 가상의 값)
// ---------------------------------------------------------------------------

const DEPARTMENT = '연구처 연구지원팀'
const DEPT_ADMIN = { loginId: 'dept3', name: '부서관리자3', newPassword: 'dept3-New-Pass!' }

/** 소속을 옮겨 보는 위원. 사업에는 배정하지 않는다. */
const MOVED_EVALUATOR = { loginId: 'eval9', name: '평가위원9', from: DEPARTMENT, to: '총무처 구매팀', password: 'eval9-Known-Pass!' }

const PROJECT = {
  /** 사업번호는 비워 두고 등록해 자동으로 매겨진 번호를 넣는다. */
  code: '',
  name: '2027학년도 연구행정시스템 구축 사업(전체 흐름 점검용)',
  department: DEPARTMENT,
  description: '완료 기준 시나리오를 처음부터 확인하기 위한 가상의 사업입니다.',
  budgetAmount: 1_045_000_000,
  estimatedPrice: 950_000_000,
  evalAt: '2027-04-21T14:00',
  evalPlace: '본관 3층 소회의실',
}

/**
 * 평가부문과 세부항목. 배점은 글자로 둔다(기대값 계산에서 그대로 십진수로 읽는다).
 * method: 정성 문항의 입력 방식. gradeScores: 등급 선택 문항의 등급별 점수(GRADE_LEVELS 순서)
 */
const CRITERIA = [
  {
    type: 'QUAL',
    typeLabel: '정성',
    name: '가. 제안 이해',
    description: '사업의 목적과 요구사항을 이해하고 있는가',
    children: [
      { name: '요구사항 이해', description: '요구사항을 빠짐없이 파악하였는가', maxScore: '12.5', method: 'GRADE', gradeScores: ['12.5', '11', '8.75', '5.25'] },
      { name: '추진 방안', description: '추진 방안이 구체적이고 실현 가능한가', maxScore: '17.5', method: 'DIRECT' },
    ],
  },
  {
    type: 'QUAL',
    typeLabel: '정성',
    name: '나. 기술 역량',
    description: '제안한 기술이 요구 수준을 충족하는가',
    children: [
      { name: '구조 설계', description: '시스템 구조가 적정한가', maxScore: '10', method: 'GRADE', gradeScores: ['10', '9', '8', '6'] },
      { name: '보안 대책', description: '보안 대책이 충분한가', maxScore: '7.5', method: 'DIRECT' },
      { name: '운영 지원', description: '운영과 교육 지원 계획이 충실한가', maxScore: '12.5', method: 'GRADE', gradeScores: ['12.25', '10.5', '8.25', '4'] },
    ],
  },
  {
    type: 'QUANT',
    typeLabel: '정량',
    name: '다. 수행 실적',
    description: '객관 지표로 산정한다',
    children: [
      { name: '재무 건전성', description: '신용평가등급 배점표로 산정한다', maxScore: '8' },
      { name: '유사 실적', description: '최근 3년 유사 사업 실적으로 산정한다', maxScore: '12' },
    ],
  },
  {
    type: 'PRICE',
    typeLabel: '가격',
    name: '라. 입찰가격',
    description: '입찰가격을 가격 산식으로 환산한다',
    maxScore: '20',
    children: [],
  },
]

const QUAL_ITEMS = CRITERIA.filter((group) => group.type === 'QUAL').flatMap((group) => group.children)
const QUANT_ITEMS = CRITERIA.filter((group) => group.type === 'QUANT').flatMap((group) => group.children)
const GRADE_ITEMS = QUAL_ITEMS.filter((item) => item.method === 'GRADE')
const DIRECT_ITEMS = QUAL_ITEMS.filter((item) => item.method === 'DIRECT')
const METHOD_LABELS = { GRADE: '등급 선택', DIRECT: '점수 직접 입력' }
const PRICE_MAX = '20'
const TOTALS = { qual: '60', quant: '20', price: '20', all: '100', tech: '80' }

/** 평가등급(위에서부터 1, 2, 3, 4번 등급). 비율은 "점수로 입력"으로 바꿀 때 미리 채워지는 값에만 쓰인다. */
const GRADE_LEVELS = [
  { label: '탁월', ratio: '100' },
  { label: '우수', ratio: '87.5' },
  { label: '보통', ratio: '70' },
  { label: '미흡', ratio: '45' },
]

const SETTINGS = {
  trimLabel: '항목 기준',
  decimalPlaces: 2,
  decimalLabel: '소수 2자리',
  roundingLabel: '버림',
  negotiationRate: '82.5',
}

/**
 * 참가업체(평가 순서대로). 업체 대장은 시연 자료의 것을 쓰고, 시연 자료와 다른 순서로 넣는다.
 * grades[위원] = 등급 선택 문항 3개의 등급 번호(1 탁월, 2 우수, 3 보통, 4 미흡)
 * direct[위원] = 점수 직접 입력 문항 2개(추진 방안, 보안 대책)의 점수
 */
const VENDORS = [
  {
    name: '마바소프트',
    bidPrice: 801_234_000,
    quant: ['6.62', '9.5'],
    grades: ['232', '323', '233', '313', '222', '134', '223'],
    direct: [['13.25', '5.1'], ['11.5', '5.85'], ['12.75', '6.25'], ['14.4', '4.95'], ['12.35', '5.5'], ['15.05', '6.05'], ['10.9', '5.33']],
  },
  {
    name: '가나정보기술',
    bidPrice: 925_500_000,
    quant: ['7.25', '11.37'],
    grades: ['112', '221', '123', '212', '131', '213', '122'],
    direct: [['16.1', '6.4'], ['15.35', '7.05'], ['17.5', '6.85'], ['14.85', '5.95'], ['13.75', '7.5'], ['16.65', '6.15'], ['15.2', '6.7']],
  },
  {
    name: '다라시스템즈',
    bidPrice: 867_700_000,
    quant: ['8', '10'],
    grades: ['223', '322', '233', '312', '242', '321', '233'],
    direct: [['13.9', '5.7'], ['14.15', '6.15'], ['12.6', '4.8'], ['11.85', '5.25'], ['13.45', '0'], ['12.2', '6.35'], ['14.65', '5.9']],
  },
]

/**
 * 배정할 평가위원 7명. 6명은 시연 자료의 공용 위원이고(평가위원7은 이메일이 없다),
 * 평가위원8은 새 부서의 부서관리자가 등록하는 자기 부서 위원이다(password는 등록한 뒤에 채운다).
 */
const OWN_EVALUATOR = { loginId: 'eval8', name: '평가위원8', email: 'eval8@example.com', password: null, newPassword: 'eval8-New-Pass!' }
const EVALUATORS = [...[1, 2, 3, 4, 5, 7].map((n) => ({ loginId: `eval${n}`, name: `평가위원${n}`, password: DEMO_PASSWORD })), OWN_EVALUATOR]
const NO_EMAIL = '평가위원7'

/** 위원이 한 문항에 넣는 값: 등급 번호 또는 점수 */
function entryOf(vendor, evaluatorIndex, itemIndex) {
  const item = QUAL_ITEMS[itemIndex]
  if (item.method === 'DIRECT') return { score: vendor.direct[evaluatorIndex][DIRECT_ITEMS.indexOf(item)] }
  const gradeNo = Number(vendor.grades[evaluatorIndex][GRADE_ITEMS.indexOf(item)])
  return { gradeNo, score: item.gradeScores[gradeNo - 1] }
}

// ---------------------------------------------------------------------------
// 기대값: 화면과 무관하게 BigInt 분수로 계산한다 (docs/02-process.md 2.4, docs/05-price-formula.md 5.4, 5.7 가)
// ---------------------------------------------------------------------------

function gcd(a, b) {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) [x, y] = [y, x % y]
  return x
}
function frac(n, d = 1n) {
  if (d === 0n) throw new Error('0으로 나눌 수 없습니다.')
  const sign = d < 0n ? -1n : 1n
  const g = gcd(n, d) || 1n
  return { n: (sign * n) / g, d: (sign * d) / g }
}
/** '12.5' 같은 십진수 글자를 분수로 */
function dec(text) {
  const [intPart, fraction = ''] = String(text).split('.')
  return frac(BigInt(intPart + fraction), 10n ** BigInt(fraction.length))
}
const add = (a, b) => frac(a.n * b.d + b.n * a.d, a.d * b.d)
const mul = (a, b) => frac(a.n * b.n, a.d * b.d)
const div = (a, b) => frac(a.n * b.d, a.d * b.n)
const compare = (a, b) => {
  const diff = a.n * b.d - b.n * a.d
  return diff < 0n ? -1 : diff > 0n ? 1 : 0
}
const sum = (list) => list.reduce(add, frac(0n))

/** 버림으로 자릿수를 맞춘 값을 10^places 배 한 정수로 (음수가 아닌 값만 다룬다) */
function floorUnits(value, places) {
  return (value.n * 10n ** BigInt(places)) / value.d
}
/** 정수(10^places 배)를 자릿수가 고정된 글자로. 예: 8486n, 2 → '84.86' */
function unitsText(units, places) {
  const text = units.toString().padStart(places + 1, '0')
  return places === 0 ? text : `${text.slice(0, -places)}.${text.slice(-places)}`
}
/** 화면의 formatNumber(값, 최대 4자리)와 같은 모양: 넷째 자리까지 반올림하고 뒤의 0을 뗀다. 천 단위 쉼표는 여기 값에는 필요 없다. */
function plainText(value, maxPlaces = 4) {
  const scale = 10n ** BigInt(maxPlaces)
  const units = (value.n * scale * 2n + value.d) / (value.d * 2n)
  const text = unitsText(units, maxPlaces)
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

function computeExpected() {
  const places = SETTINGS.decimalPlaces
  const itemScore = (vendor, evaluatorIndex, itemIndex) => dec(entryOf(vendor, evaluatorIndex, itemIndex).score)
  const minBid = VENDORS.map((vendor) => BigInt(vendor.bidPrice)).reduce((a, b) => (a < b ? a : b))

  const rows = VENDORS.map((vendor) => {
    // 위원별 정성 합계(자릿수 처리 없음)
    const evaluatorTotals = EVALUATORS.map((_, evaluatorIndex) => sum(QUAL_ITEMS.map((__, itemIndex) => itemScore(vendor, evaluatorIndex, itemIndex))))
    // 항목 기준 제외: 항목마다 최고 1개, 최저 1개를 빼고 평균한 뒤 더한다.
    const itemAverages = QUAL_ITEMS.map((_, itemIndex) => {
      const values = EVALUATORS.map((__, evaluatorIndex) => itemScore(vendor, evaluatorIndex, itemIndex)).sort(compare)
      const kept = values.slice(1, -1)
      return div(sum(kept), frac(BigInt(kept.length)))
    })
    const qualUnits = floorUnits(sum(itemAverages), places)
    const quantUnits = floorUnits(sum(vendor.quant.map(dec)), places)
    // 최저가 비율: 배점 × 최저입찰가격 ÷ 입찰가격
    const priceUnits = floorUnits(div(mul(dec(PRICE_MAX), frac(minBid)), frac(BigInt(vendor.bidPrice))), places)
    const techUnits = qualUnits + quantUnits
    return {
      name: vendor.name,
      evaluatorTotals: evaluatorTotals.map((value) => plainText(value)),
      itemAverages: itemAverages.map((value) => plainText(value)),
      qualUnits,
      quantUnits,
      techUnits,
      priceUnits,
      totalUnits: techUnits + priceUnits,
    }
  })

  // 협상적격: 기술점수 ≥ 기술 배점 × 기준 비율
  const threshold = div(mul(dec(TOTALS.tech), dec(SETTINGS.negotiationRate)), frac(100n))
  const scale = 10n ** BigInt(places)
  for (const row of rows) row.eligible = compare(frac(row.techUnits, scale), threshold) >= 0

  // 순위: 종합점수가 높은 순. 이 자료에는 동점이 없어야 한다(있으면 자료를 고친다).
  const totals = rows.map((row) => row.totalUnits)
  if (new Set(totals).size !== totals.length) throw new Error('기대값 자료에 종합점수 동점이 있습니다. 평가 표를 고치세요.')
  for (const row of rows) {
    row.rank = rows.filter((other) => other.totalUnits > row.totalUnits).length + 1
    row.negotiationRank = row.eligible ? rows.filter((other) => other.eligible && other.totalUnits > row.totalUnits).length + 1 : null
  }
  return rows.map((row) => ({
    name: row.name,
    evaluatorTotals: row.evaluatorTotals,
    itemAverages: row.itemAverages,
    qual: unitsText(row.qualUnits, places),
    quant: unitsText(row.quantUnits, places),
    tech: unitsText(row.techUnits, places),
    price: unitsText(row.priceUnits, places),
    total: unitsText(row.totalUnits, places),
    rank: row.rank,
    eligible: row.eligible,
    negotiationRank: row.negotiationRank,
  }))
}

const EXPECTED = computeExpected()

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

function same(actual, expected, message) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`확인 실패: ${message}\n      기대: ${e}\n      실제: ${a}`)
  ok(message)
}

const clean = (text) => text.replace(/\s+/g, ' ').trim()

function watch(page) {
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console.error: ${message.text()}`)
  })
}

/** 알림(토스트)이 뜰 때까지 기다린다. */
async function toast(page, text) {
  await page.locator('.ui-toast', { hasText: text }).first().waitFor()
}

function card(page, title) {
  return page.locator('section.ui-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
}

async function goTab(page, label) {
  await page.getByRole('navigation', { name: '사업 상세 메뉴' }).getByRole('link', { name: label, exact: true }).click()
}

/** 표의 본문을 줄마다 칸 글자 배열로 읽는다. */
async function readRows(table) {
  return table.locator('tbody tr').evaluateAll((rows) =>
    rows.map((row) => Array.from(row.querySelectorAll('th, td')).map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())),
  )
}

/** 지금 화면(주소를 옮기지 않은 로그인 화면)에서 로그인한다. 메일 링크로 들어온 위원이 쓴다. */
async function loginHere(page, loginId, password) {
  await page.waitForURL(/\/login$/)
  await page.getByLabel('아이디').fill(loginId)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
}

/** 첫 로그인에서 임시 비밀번호를 새 비밀번호로 바꾼다. */
async function changeTempPassword(page, tempPassword, newPassword) {
  await page.waitForURL(/\/password$/)
  await page.getByText('비밀번호를 바꿔 주세요.').waitFor()
  await page.getByLabel('현재 비밀번호').fill(tempPassword)
  await page.getByLabel('새 비밀번호', { exact: true }).fill(newPassword)
  await page.getByLabel('새 비밀번호 확인').fill(newPassword)
  await page.getByRole('button', { name: '비밀번호 변경', exact: true }).click()
}

const menu = (page) => page.getByRole('navigation', { name: '관리자 메뉴' })
const menuLink = (page, label) => menu(page).getByRole('link', { name: label, exact: true })
const topbarText = async (page) => clean(await page.locator('.app-topbar__identity').innerText())

/** 계정을 만들거나 비밀번호를 초기화한 직후의 창에서 임시 비밀번호를 읽고 닫는다. */
async function readTempPassword(page, loginId, title = '계정을 만들었습니다') {
  const dialog = page.getByRole('dialog', { name: title })
  await dialog.waitFor()
  if (!(await dialog.innerText()).includes(loginId)) throw new Error(`확인 실패: 임시 비밀번호 창에 아이디 ${loginId}이(가) 없습니다.`)
  const password = (await dialog.getByTestId('temp-password').innerText()).trim()
  await dialog.getByRole('button', { name: '전달했습니다(닫기)' }).click()
  await dialog.waitFor({ state: 'hidden' })
  return password
}

// ---------------------------------------------------------------------------
// 전체관리자: 부서와 부서관리자 / 부서관리자: 자기 부서 평가위원
// ---------------------------------------------------------------------------

async function registerDepartment(page) {
  await menuLink(page, '부서').click()
  await page.waitForURL(/\/admin\/departments$/)
  const table = page.getByRole('table', { name: '부서' })
  await table.waitFor()
  const before = await table.locator('tbody tr').count()
  await page.getByRole('button', { name: '부서 등록', exact: true }).click()
  const form = page.getByRole('dialog', { name: '부서 등록' })
  await form.getByLabel('부서 이름').fill(DEPARTMENT)
  await form.getByRole('button', { name: '등록', exact: true }).click()
  await toast(page, '부서를 등록했습니다.')
  const row = table.locator('tbody tr', { hasText: DEPARTMENT })
  await row.waitFor()
  check((await table.locator('tbody tr').count()) === before + 1, `부서 "${DEPARTMENT}" 등록, 부서 목록이 ${before}곳에서 ${before + 1}곳으로 늘어남`)

  await row.getByRole('button', { name: '부서관리자 등록' }).click()
  const userForm = page.getByRole('dialog', { name: '부서관리자 등록' })
  await userForm.waitFor()
  const selected = await userForm.getByLabel('소속 부서').evaluate((select) => select.options[select.selectedIndex].text)
  check(selected === DEPARTMENT, '부서 줄에서 연 부서관리자 등록 창에 그 부서가 미리 골라져 있음', selected)
  await userForm.getByLabel('아이디').fill(DEPT_ADMIN.loginId)
  await userForm.getByLabel('성명').fill(DEPT_ADMIN.name)
  await userForm.getByRole('button', { name: '등록', exact: true }).click()
  const tempPassword = await readTempPassword(page, DEPT_ADMIN.loginId)
  await row.getByText(DEPT_ADMIN.name).waitFor()
  ok(`부서관리자 ${DEPT_ADMIN.name}(${DEPT_ADMIN.loginId}) 등록, 임시 비밀번호가 한 번 표시되고 부서 표에 이름이 나옴`)
  return tempPassword
}

/** 부서관리자가 자기 부서 위원을 등록한다. 공용 위원은 볼 수 있지만 고칠 수 없다. */
async function registerOwnEvaluator(page) {
  await menuLink(page, '평가위원 관리').click()
  await page.waitForURL(/\/admin\/evaluators$/)
  const table = page.getByRole('table', { name: '평가위원 계정' })
  const common = table.locator('tbody tr', { hasText: '평가위원1' })
  await common.waitFor()
  const buttons = common.getByRole('button')
  const enabled = await buttons.evaluateAll((nodes) => nodes.filter((node) => !node.disabled).length)
  check((await buttons.count()) > 0 && enabled === 0, '공용 평가위원은 보이지만 수정·비밀번호 초기화·정지 버튼이 잠겨 있음')
  await page.getByRole('button', { name: '평가위원 등록', exact: true }).click()
  const form = page.getByRole('dialog', { name: '평가위원 등록' })
  await form.getByLabel('아이디').fill(OWN_EVALUATOR.loginId)
  await form.getByLabel('성명').fill(OWN_EVALUATOR.name)
  await form.getByRole('radio', { name: /^외부/ }).check()
  const pool = form.getByLabel('관리 부서')
  const poolText = await pool.evaluate((select) => select.options[select.selectedIndex].text)
  check((await pool.isDisabled()) && poolText === DEPARTMENT, '부서관리자가 등록하는 위원의 관리 부서는 자기 부서로 고정됨', poolText)
  await form.getByLabel('이메일').fill(OWN_EVALUATOR.email)
  await form.getByRole('button', { name: '등록', exact: true }).click()
  OWN_EVALUATOR.password = await readTempPassword(page, OWN_EVALUATOR.loginId)
  const own = table.locator('tbody tr', { hasText: OWN_EVALUATOR.name })
  await own.waitFor()
  check(await own.getByRole('button', { name: '수정', exact: true }).isEnabled(), `자기 부서 위원 ${OWN_EVALUATOR.name} 등록, 자기 부서 위원은 고칠 수 있음`)
}

/** 위원의 관리 부서를 옮기면 이전 부서의 관리자가 알던 비밀번호와 열어 둔 로그인을 쓸 수 없다. */
async function checkDepartmentMove(context, adminPage) {
  const who = MOVED_EVALUATOR
  await menuLink(adminPage, '평가위원 관리').click()
  await adminPage.getByRole('button', { name: '평가위원 등록', exact: true }).click()
  const form = adminPage.getByRole('dialog', { name: '평가위원 등록' })
  await form.getByLabel('아이디').fill(who.loginId)
  await form.getByLabel('성명').fill(who.name)
  await form.getByRole('radio', { name: /^외부/ }).check()
  await form.getByLabel('관리 부서').selectOption({ label: who.from })
  await form.getByRole('button', { name: '등록', exact: true }).click()
  const first = await readTempPassword(adminPage, who.loginId)

  const oldTab = await context.newPage()
  watch(oldTab)
  await login(oldTab, who.loginId, first)
  await changeTempPassword(oldTab, first, who.password)
  await oldTab.waitForURL(/\/eval$/)

  const row = adminPage.getByRole('table', { name: '평가위원 계정' }).locator('tbody tr', { hasText: who.name })
  await row.getByRole('button', { name: '수정', exact: true }).click()
  const edit = adminPage.getByRole('dialog', { name: '평가위원 정보 수정' })
  const notice = edit.getByText('저장하면 비밀번호도 초기화됩니다')
  check((await notice.count()) === 0, '관리 부서를 바꾸기 전에는 비밀번호 초기화 안내가 없음')
  await edit.getByLabel('관리 부서').selectOption({ label: who.to })
  await notice.waitFor()
  ok('관리 부서를 바꾸면 저장하기 전에 비밀번호도 초기화된다고 알림')
  await adminPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'full-flow-department-move.png') })
  await edit.getByRole('button', { name: '저장', exact: true }).click()
  const second = await readTempPassword(adminPage, who.loginId, '비밀번호를 초기화했습니다')
  check(second !== first && clean(await row.innerText()).includes(who.to), `${who.name}을(를) ${who.to}(으)로 옮김, 새 임시 비밀번호가 한 번 표시됨`)

  await oldTab.waitForURL(/\/login$/)
  ok('옮기기 전에 열어 둔 로그인이 끊겨 로그인 화면으로 감')
  await loginHere(oldTab, who.loginId, who.password)
  await oldTab.getByText('아이디 또는 비밀번호가 맞지 않습니다.').waitFor()
  ok('옛 비밀번호로는 로그인할 수 없음')
  await loginHere(oldTab, who.loginId, second)
  await oldTab.waitForURL(/\/password$/)
  ok('새 임시 비밀번호로 로그인하면 비밀번호부터 바꾸게 함')
  await oldTab.close()
}

/** 부서 소속 위원은 전체관리자도 다른 부서의 사업(시연 사업)에 배정할 수 없다. */
async function checkOtherDepartmentAssign(page) {
  const demoProjectId = 1
  await menuLink(page, '평가위원 관리').click()
  const own = page.getByRole('table', { name: '평가위원 계정' }).locator('tbody tr', { hasText: OWN_EVALUATOR.name })
  await own.waitFor()
  check(clean(await own.innerText()).includes(DEPARTMENT), `전체관리자의 평가위원 목록에 ${DEPARTMENT} 소속 ${OWN_EVALUATOR.name}이(가) 있음`)
  await page.goto(`/admin/projects/${demoProjectId}/evaluators`)
  await page.getByText('배정할 수 있는 평가위원이 없습니다.').waitFor()
  const options = await page.getByLabel('배정할 평가위원').locator('option').allInnerTexts()
  check(!options.some((text) => text.includes(OWN_EVALUATOR.name)), '다른 부서(정보전산원) 사업의 배정 후보에 나오지 않음', options.join(' | '))
  const result = await page.evaluate(
    async ([projectId, loginId]) => {
      const { api } = await import('/src/api/index.ts')
      const user = (await api.listUsers({ role: 'EVALUATOR' })).find((row) => row.loginId === loginId)
      const before = (await api.listProjectEvaluators(projectId)).length
      let error = { code: 'NO_ERROR', message: '' }
      try {
        await api.assignEvaluator(projectId, user.id)
      } catch (e) {
        error = { code: e?.code ?? String(e), message: e?.message ?? '' }
      }
      return { ...error, unchanged: (await api.listProjectEvaluators(projectId)).length === before }
    },
    [demoProjectId, OWN_EVALUATOR.loginId],
  )
  check(
    result.code === 'VALIDATION' && result.message.includes(DEPARTMENT) && result.unchanged,
    '배정을 직접 요청해도 거부되고(VALIDATION) 배정된 위원이 그대로임',
    JSON.stringify(result),
  )
}

// ---------------------------------------------------------------------------
// 저장하지 않은 입력
// ---------------------------------------------------------------------------

/** 새로 고치면서 브라우저의 확인(beforeunload)에 답한다. leave가 false면 이 화면에 남는다. */
async function reloadAndAnswer(page, leave) {
  const asked = page.waitForEvent('dialog')
  await page.evaluate(() => void setTimeout(() => window.location.reload(), 0))
  const dialog = await asked
  if (dialog.type() !== 'beforeunload') throw new Error(`확인 실패: 새로고침 확인이 아닌 창이 떴습니다(${dialog.type()}).`)
  if (!leave) {
    await dialog.dismiss()
    return
  }
  const loaded = page.waitForEvent('load')
  await dialog.accept()
  await loaded
}

/** 확인을 묻지 않고 새로 고쳐지는지 본다. */
async function reloadQuietly(page) {
  let asked = false
  const onDialog = (dialog) => {
    asked = true
    void dialog.accept()
  }
  page.on('dialog', onDialog)
  await page.reload()
  page.off('dialog', onDialog)
  return !asked
}

/** 기본정보를 고치고 저장하지 않은 채 떠나려 하면 묻는지 본다. 저장된 값은 바뀌지 않는다. */
async function checkLeaveGuard(page) {
  const place = page.getByLabel('평가 장소')
  const typed = `${PROJECT.evalPlace} (저장 전)`
  await place.fill(typed)
  await goTab(page, '평가기준')
  const dialog = page.getByRole('dialog', { name: '화면 이동' })
  await dialog.getByText('저장하지 않은 내용이 사라집니다. 이동할까요?').waitFor()
  await dialog.getByRole('button', { name: '계속 편집' }).click()
  await dialog.waitFor({ state: 'hidden' })
  check(/\/info$/.test(page.url()) && (await place.inputValue()) === typed, '저장하지 않고 탭을 옮기려 하면 묻고, [계속 편집]을 누르면 입력이 그대로 남음')
  await reloadAndAnswer(page, false)
  check((await place.inputValue()) === typed, '새로 고치려 해도 브라우저가 묻고, 취소하면 입력이 그대로 남음')
  await goTab(page, '평가기준')
  await confirmDialog(page, '화면 이동', '저장하지 않고 이동')
  await page.waitForURL(/\/criteria$/)
  await card(page, '① 평가항목').waitFor()
  await goTab(page, '기본정보')
  await page.waitForURL(/\/info$/)
  await place.waitFor()
  check((await place.inputValue()) === PROJECT.evalPlace, '[저장하지 않고 이동]을 누르면 옮겨 가고, 저장된 평가 장소는 바뀌지 않음')
  check(await reloadQuietly(page), '저장하지 않은 변경이 없으면 새로 고칠 때 묻지 않음')
  await place.waitFor()
}

/** 종합의견을 쉬지 않고 적다가 새로 고쳐도 적은 글이 남는지 본다. */
async function checkCommentSurvivesReload(page) {
  const box = page.getByLabel(/종합의견/)
  const text = '쉬지 않고 적는 종합의견이 새로 고친 뒤에도 남는지 봅니다.'
  const typing = 200
  await box.click()
  await box.pressSequentially(text, { delay: typing })
  // 마지막 글자를 친 직후라 저장을 기다리는 글이 있다. 경고를 무시하고 나가도 그때까지 저장된 글은 남아야 한다.
  await reloadAndAnswer(page, true)
  await box.waitFor()
  const kept = await box.inputValue()
  // 쉬지 않고 적어도 3초마다 저장하므로 잃는 글은 3초에 친 글자 수를 넘지 않는다.
  check(
    text.startsWith(kept) && text.length - kept.length <= 3000 / typing,
    `의견을 쉬지 않고 적다가 경고를 무시하고 새로 고쳐도 적은 글이 남음(${text.length}자 중 ${kept.length}자)`,
    kept,
  )
  await box.press('Control+End')
  await box.pressSequentially(`${text.slice(kept.length)} 덧붙임`, { delay: 50 })
  await reloadAndAnswer(page, false)
  await page.locator('.eval-bar-info__reason', { hasText: '자동 저장됨' }).waitFor()
  check(await reloadQuietly(page), '저장이 끝나기 전에 새로 고치면 묻고, "자동 저장됨"이 된 뒤에는 묻지 않음')
  await box.waitFor()
  same(await box.inputValue(), `${text} 덧붙임`, '새로 고친 뒤에도 의견이 한 글자도 빠지지 않고 남음')
}

// ---------------------------------------------------------------------------
// 부서관리자: 사업 등록과 평가기준
// ---------------------------------------------------------------------------

async function createProject(page) {
  await menuLink(page, '평가사업').click()
  await page.waitForURL(/\/admin\/projects$/)
  await page.getByText('등록된 사업이 없습니다.').waitFor()
  ok('새 부서의 부서관리자에게는 다른 부서의 사업(시연 자료)이 보이지 않음')
  await page.getByRole('link', { name: '새 사업 등록' }).first().click()
  await page.waitForURL(/\/admin\/projects\/new$/)
  await page.getByRole('heading', { name: '새 사업 등록' }).waitFor()

  // 사업번호는 비워 둔다. 발주부서는 자기 부서로 고정되어 있어 고르지 않는다.
  const department = page.getByLabel('발주부서')
  const departmentText = await department.evaluate((select) => select.options[select.selectedIndex].text)
  check((await department.isDisabled()) && departmentText === DEPARTMENT, '발주부서가 자기 부서로 고정되어 있음', departmentText)
  await page.getByLabel('사업명').fill(PROJECT.name)
  await page.getByLabel('사업 개요').fill(PROJECT.description)
  await page.getByLabel('사업예산').fill(String(PROJECT.budgetAmount))
  await page.getByLabel('추정가격').fill(String(PROJECT.estimatedPrice))
  await page.getByLabel('평가 일시').fill(PROJECT.evalAt)
  await page.getByLabel('평가 장소').fill(PROJECT.evalPlace)
  await page.getByRole('button', { name: '사업 등록', exact: true }).click()
  await toast(page, '사업을 등록했습니다.')
  await page.waitForURL(/\/admin\/projects\/\d+\/info$/)
  // 주소가 바뀐 직후에는 등록 화면의 빈 칸이 아직 남아 있을 수 있다.
  await page.locator('.app-project__header').getByRole('heading', { name: PROJECT.name, exact: true }).waitFor()
  PROJECT.code = await page.getByLabel('사업번호').inputValue()
  // 시연 자료에 20270001이 있어, 2027년에 돌리면 0002가 된다.
  const year = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date())
  check(PROJECT.code === (year === '2027' ? '20270002' : `${year}0001`), '비워 둔 사업번호가 올해의 다음 연번으로 매겨짐', PROJECT.code)
  return Number(/\/admin\/projects\/(\d+)\//.exec(page.url())[1])
}

async function readInfoForm(page) {
  const value = (label) => page.getByLabel(label).inputValue()
  return {
    code: await value('사업번호'),
    name: await value('사업명'),
    department: await page.getByLabel('발주부서').evaluate((select) => select.options[select.selectedIndex].text),
    description: await value('사업 개요'),
    budgetAmount: (await value('사업예산')).replace(/,/g, ''),
    estimatedPrice: (await value('추정가격')).replace(/,/g, ''),
    evalAt: await value('평가 일시'),
    evalPlace: await value('평가 장소'),
  }
}

async function enterCriteria(page) {
  const tree = card(page, '① 평가항목')
  await tree.getByText('평가항목이 없습니다.').waitFor()
  for (const [groupIndex, group] of CRITERIA.entries()) {
    await tree.getByRole('button', { name: '+ 평가부문' }).click()
    await tree.getByLabel(`${groupIndex + 1}번째 평가부문 이름`, { exact: true }).fill(group.name)
    await tree.getByLabel(`${group.name} 유형`, { exact: true }).selectOption({ label: group.typeLabel })
    await tree.getByLabel(`${group.name} 평가 착안사항`, { exact: true }).fill(group.description)
    if (group.children.length === 0) {
      await tree.getByLabel(`${group.name} 배점`, { exact: true }).fill(group.maxScore)
      continue
    }
    const groupBody = tree.locator('table tbody').nth(groupIndex)
    for (const [childIndex, child] of group.children.entries()) {
      await groupBody.getByRole('button', { name: '+ 세부항목' }).click()
      await tree.getByLabel(`${group.name}의 ${childIndex + 1}번째 세부항목 이름`, { exact: true }).fill(child.name)
      await tree.getByLabel(`${child.name} 평가 착안사항`, { exact: true }).fill(child.description)
      await tree.getByLabel(`${child.name} 배점`, { exact: true }).fill(child.maxScore)
      if (child.method) await tree.getByLabel(`${child.name} 입력 방식`, { exact: true }).selectOption({ label: METHOD_LABELS[child.method] })
    }
  }
  return tree
}

/** 평가항목 표에 지금 들어 있는 값을 읽는다(저장한 뒤 다시 불러왔을 때 그대로인지 보려고). */
async function readCriteriaTree(page) {
  const tree = card(page, '① 평가항목')
  await tree.locator('table tbody tr.crit-table__group').first().waitFor()
  return tree.locator('table tbody').evaluateAll((bodies) =>
    bodies.map((body) => {
      const rows = Array.from(body.querySelectorAll('tr')).filter((row) => !row.classList.contains('crit-table__add'))
      const read = (row) => {
        const texts = Array.from(row.querySelectorAll('input.ui-input')).map((input) => input.value)
        const select = row.querySelector('select')
        return { type: select ? select.options[select.selectedIndex].text : null, values: texts }
      }
      const [groupRow, ...childRows] = rows
      const group = read(groupRow)
      return {
        type: group.type,
        name: group.values[0],
        description: group.values[1],
        maxScore: group.values[2] ?? null,
        children: childRows.map((row) => {
          const child = read(row)
          return { name: child.values[0], description: child.values[1], maxScore: child.values[2], method: child.type }
        }),
      }
    }),
  )
}

function expectedCriteriaTree() {
  return CRITERIA.map((group) => ({
    type: group.typeLabel,
    name: group.name,
    description: group.description,
    maxScore: group.children.length === 0 ? group.maxScore : null,
    children: group.children.map((child) => ({
      name: child.name,
      description: child.description,
      maxScore: child.maxScore,
      method: child.method ? METHOD_LABELS[child.method] : null,
    })),
  }))
}

async function readTotals(page) {
  const items = await card(page, '① 평가항목')
    .locator('dl[aria-label="유형별 소계와 합계"] .crit-totals__item')
    .evaluateAll((nodes) => nodes.map((node) => [node.querySelector('dt').textContent.trim(), node.querySelector('dd').textContent.trim()]))
  return Object.fromEntries(items)
}

async function enterGradeLevels(page) {
  const grades = card(page, '② 평가등급')
  await grades.getByText('평가등급이 없습니다.').waitFor()
  for (const [index, grade] of GRADE_LEVELS.entries()) {
    await grades.getByRole('button', { name: '+ 등급' }).click()
    await grades.getByLabel(`${index + 1}번째 등급명`, { exact: true }).fill(grade.label)
    await grades.getByLabel(`${grade.label} 등급 비율`, { exact: true }).fill(grade.ratio)
  }
  return grades
}

const gradeTable = (page) => card(page, '② 평가등급').getByRole('table', { name: /^평가등급/ })
const scoreTable = (page) => card(page, '② 평가등급').getByRole('table', { name: /^문항별 등급 점수/ })

/** 문항 × 등급 표: 문항마다 [이름, 등급별 점수...] */
async function readGradeScores(page) {
  await scoreTable(page).locator('tbody tr input').first().waitFor()
  return scoreTable(page)
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => [row.querySelector('th').lastChild.textContent.trim(), ...Array.from(row.querySelectorAll('input')).map((input) => input.value)]),
    )
}

async function readSettings(page) {
  const settings = card(page, '③ 집계 방식')
  const selected = (label) =>
    settings.getByLabel(label, { exact: true }).evaluate((select) => select.options[select.selectedIndex].text)
  return {
    totalScore: await settings.getByLabel('사업 총점').inputValue(),
    trim: clean(await settings.getByRole('radiogroup', { name: '최고·최저점 제외' }).locator('label:has(input:checked)').innerText()).split(' ')[0] +
      ' ' +
      clean(await settings.getByRole('radiogroup', { name: '최고·최저점 제외' }).locator('label:has(input:checked)').innerText()).split(' ')[1],
    decimalPlaces: await selected('소수점 자릿수'),
    rounding: await selected('소수점 처리 방식'),
    negotiationRate: await settings.getByLabel('협상적격 기준').inputValue(),
  }
}

// ---------------------------------------------------------------------------
// 관리자: 참가업체, 제안서, 평가위원, 정량·가격
// ---------------------------------------------------------------------------

function proposalHtml(vendor, kind) {
  // 위원에게 공개하는 기술제안서에는 업체명을 적지 않는다.
  const heading = kind === 'PRICE' ? `${vendor.name} 가격제안서` : '기술제안서'
  const body =
    kind === 'PRICE'
      ? `<p>입찰가격: 금 ${vendor.bidPrice.toLocaleString('en-US')}원 (${vendor.bidPrice})</p>`
      : `<p>전체 흐름 점검용 기술제안서 본문입니다. 제안사 표시: FULLFLOW-TECH-${VENDORS.indexOf(vendor) + 1}</p>`
  return Buffer.from(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${heading}</title></head><body><h1>${heading}</h1>${body}</body></html>`,
    'utf8',
  )
}

const techFileName = (index) => `fullflow-tech-${index + 1}.html`
const priceFileName = (index) => `fullflow-price-${index + 1}.html`

async function addVendor(page, vendor) {
  const select = page.getByLabel('추가할 업체')
  const option = select.locator('option', { hasText: vendor.name })
  await option.waitFor({ state: 'attached' })
  await select.selectOption(await option.getAttribute('value'))
  await page.getByRole('button', { name: '업체 추가', exact: true }).click()
  await toast(page, '참가업체로 추가했습니다.')
  await page.getByRole('table', { name: '참가업체' }).locator('tbody tr', { hasText: vendor.name }).waitFor()
}

async function uploadProposal(page, vendorIndex, kind) {
  const vendor = VENDORS[vendorIndex]
  const section = card(page, `${vendorIndex + 1}. ${vendor.name}`)
  const fileName = kind === 'PRICE' ? priceFileName(vendorIndex) : techFileName(vendorIndex)
  const typeLabel = kind === 'PRICE' ? '가격제안서' : '제안서'
  await section.getByLabel('문서 종류').selectOption({ label: typeLabel })
  const visible = section.getByRole('checkbox', { name: '평가위원에게 공개' })
  if (kind === 'PRICE') {
    // 가격제안서는 공개할 수 없다: 공개 체크가 꺼진 채로 잠겨 있어야 한다.
    if (!(await visible.isDisabled()) || (await visible.isChecked())) {
      throw new Error(`확인 실패: ${vendor.name} 가격제안서를 올릴 때 "평가위원에게 공개"가 꺼진 채 잠겨 있지 않습니다.`)
    }
  } else if (!(await visible.isChecked())) {
    await visible.check()
  }
  await section.locator('input[type="file"]').setInputFiles({ name: fileName, mimeType: 'text/html', buffer: proposalHtml(vendor, kind) })
  await section.getByRole('button', { name: '올리기', exact: true }).click()
  await toast(page, `${vendor.name}의 ${typeLabel} 파일을 올렸습니다.`)
  await section.locator('tbody tr', { hasText: fileName }).waitFor()
}

/** 다른 부서의 부서관리자에게 이 사업이 없는 사업과 똑같이 보이는지 본다. */
async function checkOtherDepartment(context, projectId) {
  const page = await context.newPage()
  watch(page)
  currentPage = page
  await login(page, 'dept1')
  await page.waitForURL(/\/admin$/)
  await page.getByRole('heading', { name: '대시보드', exact: true }).waitFor()
  await page.getByText('최근 활동').first().waitFor()
  const hidden = [PROJECT.name, PROJECT.code, DEPARTMENT, OWN_EVALUATOR.name]
  const assertHidden = async (screen) => {
    const html = await page.content()
    const found = hidden.filter((text) => html.includes(text))
    if (found.length > 0) throw new Error(`확인 실패: 다른 부서 부서관리자의 ${screen} 화면에 ${found.join(', ')}이(가) 나옵니다.`)
  }
  await assertHidden('대시보드')
  await menuLink(page, '평가사업').click()
  const rows = page.locator('table a[href^="/admin/projects/"]')
  await rows.first().waitFor()
  check((await rows.count()) === 1, '다른 부서(정보전산원)의 부서관리자 사업 목록에는 자기 부서 사업 1건만 있음')
  await assertHidden('사업 목록')
  await menuLink(page, '평가위원 관리').click()
  await page.getByRole('table', { name: '평가위원 계정' }).locator('tbody tr').first().waitFor()
  await assertHidden('평가위원 관리')
  await menuLink(page, '변경요청 승인').click()
  await page.getByRole('heading', { level: 1 }).waitFor()
  await assertHidden('변경요청 승인')
  ok('대시보드, 사업 목록, 평가위원 관리, 변경요청 승인에 새 사업·부서·부서 위원이 나오지 않음')

  const mainTextAt = async (url) => {
    await page.goto(url)
    await page.getByText('사업을 찾을 수 없습니다.').waitFor()
    await assertHidden(url)
    return clean(await page.locator('main').innerText())
  }
  const missing = await mainTextAt('/admin/projects/999999/info')
  for (const tab of ['info', 'criteria', 'vendors', 'evaluators', 'base-scores', 'progress', 'results', 'changes', 'reports']) {
    const text = await mainTextAt(`/admin/projects/${projectId}/${tab}`)
    if (text !== missing) throw new Error(`확인 실패: ${tab} 탭의 안내가 없는 사업과 다릅니다.\n      ${text}\n      ${missing}`)
  }
  ok(`새 사업의 주소 9개(탭 전부)로 직접 가도 없는 사업과 똑같은 안내만 나옴: ${missing}`)
  await page.close()
}

/** 안내 메일(선택): 이메일이 있는 위원 6명에게 기록하고, 메일에 적힌 링크를 돌려준다. */
async function recordMails(page, projectId) {
  await goTab(page, '평가위원')
  await page.waitForURL(/\/evaluators$/)
  const mailCard = card(page, '안내 메일(선택)')
  await mailCard.getByRole('button', { name: '안내 메일 쓰기' }).click()
  await mailCard.getByText('시연에서는 실제로 발송되지 않습니다', { exact: true }).waitFor()
  ok('메일 쓰기 화면에 "시연에서는 실제로 발송되지 않습니다" 안내가 보임')
  const blocked = mailCard.getByRole('checkbox', { name: new RegExp(`^${NO_EMAIL}`) })
  check(await blocked.isDisabled(), `이메일이 없는 ${NO_EMAIL}은(는) 고를 수 없음`)
  const receivers = EVALUATORS.filter((evaluator) => evaluator.name !== NO_EMAIL)
  await mailCard.getByRole('button', { name: `모두 (${receivers.length}명)` }).click()

  // 위원별 메일 프로그램 링크: 받는 사람과 제목은 항상, 본문은 길이 한도 안일 때 채워진다.
  const links = await mailCard.locator('a[href^="mailto:"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))
  same(
    links.map((href) => decodeURIComponent(href.slice('mailto:'.length).split('?')[0])),
    receivers.map((evaluator) => evaluator.email ?? `${evaluator.loginId}@example.com`),
    `위원마다 자기 주소로 가는 메일 프로그램 링크(mailto) ${receivers.length}개`,
  )
  check(
    links.every((href) => new URLSearchParams(href.split('?')[1].replace(/\+/g, '%2B')).get('subject') === `[울산대학교] 제안서 평가 안내 - ${PROJECT.name}`),
    'mailto 링크의 제목에 사업명이 채워져 있음',
  )

  await mailCard.getByRole('button', { name: `안내 메일 보내기(${receivers.length}명)` }).click()
  await confirmDialog(page, '안내 메일 보내기', '기록 남기기')
  await toast(page, `안내 메일 ${receivers.length}건을 기록했습니다.`)
  const records = mailCard.getByRole('table', { name: '안내 메일 발송 기록' })
  await records.waitFor()
  const rows = await readRows(records)
  same(
    rows.map((cells) => [cells[1], cells[3], cells[0].endsWith(DEPT_ADMIN.name)]).sort((a, b) => a[0].localeCompare(b[0])),
    receivers.map((evaluator) => [`${evaluator.name}${evaluator.email ?? `${evaluator.loginId}@example.com`}`, '시연(발송 안 함)', true]),
    `발송 기록 ${receivers.length}건이 "시연(발송 안 함)"으로, 보낸 사람은 부서관리자로 남음`,
  )
  await records.locator('tbody tr', { hasText: OWN_EVALUATOR.name }).getByRole('button', { name: /본문 보기$/ }).click()
  const dialog = page.getByRole('dialog', { name: `${OWN_EVALUATOR.name} 위원 안내 메일 내용` })
  const body = await dialog.locator('.mail-content__body').innerText()
  await dialog.locator('footer, .ui-modal__footer').getByRole('button', { name: '닫기' }).click()
  const link = /https?:\/\/\S+/.exec(body)?.[0] ?? ''
  check(new URL(link).pathname === `/eval/projects/${projectId}`, `메일 본문의 링크: ${link}`)
  check(
    [OWN_EVALUATOR.name, OWN_EVALUATOR.loginId, PROJECT.name, PROJECT.evalPlace, DEPARTMENT].every((text) => body.includes(text)) && !/\{[^}]+\}/.test(body),
    '메일 본문에 성명, 아이디, 사업명, 평가장소, 담당부서가 채워지고 남은 치환 자리가 없음',
    body,
  )
  check(
    !body.includes(OWN_EVALUATOR.password) && VENDORS.every((vendor) => !body.includes(vendor.name) && !body.replace(/,/g, '').includes(String(vendor.bidPrice))),
    '메일 본문에 비밀번호, 업체명, 입찰가격이 없음',
  )
  return link
}

async function assignEvaluator(page, evaluator) {
  const select = page.getByLabel('배정할 평가위원')
  const option = select.locator('option', { hasText: new RegExp(`^${evaluator.name} `) })
  await option.waitFor({ state: 'attached' })
  await select.selectOption(await option.getAttribute('value'))
  await page.getByRole('button', { name: '위원 배정', exact: true }).click()
  await toast(page, `${evaluator.name} 위원을 배정했습니다.`)
}

/** 가격평가 표에서 업체별 [입찰가격, 가격점수 칸 글자]를 읽는다. */
async function readPriceTable(page) {
  const rows = await readRows(page.getByRole('table', { name: '업체별 입찰가격과 가격점수' }))
  const bids = await page.getByLabel(/ 입찰가격$/).evaluateAll((inputs) => inputs.map((input) => input.value.replace(/,/g, '')))
  return rows.map((cells, index) => ({ name: cells[0], bid: bids[index], score: cells[2] }))
}

// ---------------------------------------------------------------------------
// 평가위원 한 명의 흐름 (새 탭)
// ---------------------------------------------------------------------------

/** 평가위원 화면에 업체명 대신 나오는 이름 */
const blindName = (index) => `${'ABC'[index]}업체`

/** 평가위원 화면의 HTML에 입찰가격 숫자, 업체명, 다른 위원의 이름이 없는지 본다. */
async function assertNoLeak(page, screen, me) {
  const html = await page.content()
  const digits = html.replace(/,/g, '')
  for (const vendor of VENDORS) {
    if (digits.includes(String(vendor.bidPrice))) {
      throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 입찰가격 ${vendor.bidPrice}이(가) 들어 있습니다.`)
    }
  }
  for (const other of EVALUATORS) {
    if (other.name !== me.name && html.includes(other.name)) {
      throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 다른 위원의 이름 "${other.name}"이(가) 들어 있습니다.`)
    }
  }
  for (const vendor of VENDORS) {
    if (html.includes(vendor.name)) throw new Error(`확인 실패: ${me.name}의 ${screen} 화면 HTML에 업체명 "${vendor.name}"이(가) 들어 있습니다.`)
  }
  checkCount += 1
}

async function signPledge(page, me, { conflict }) {
  const body = page.locator('.eval-pledge__body')
  await body.waitFor()
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByText('문안을 끝까지 읽으셨습니다.').waitFor()
  if (conflict) await page.getByRole('radio', { name: /^해당 없음/ }).check()
  await page.getByRole('checkbox').check()
  const nameInput = page.getByLabel(/^성명/)
  if ((await nameInput.inputValue()) !== me.name) await nameInput.fill(me.name)
  await page.getByRole('button', { name: '동의하고 제출' }).click()
}

/** 위원 한 명의 평가표 합계: 그 위원의 정성 합계 + 담당 부서가 입력한 정량 점수 */
function withQuant(row, index) {
  return plainText(sum([dec(row.evaluatorTotals[index]), dec(row.quant)]))
}

async function runEvaluator(context, projectId, index, mailLink) {
  const me = EVALUATORS[index]
  const page = await context.newPage()
  await page.setViewportSize({ width: 1024, height: 900 })
  watch(page)
  currentPage = page

  if (me.name === NO_EMAIL) {
    // 안내 메일을 받지 않은 위원도 그대로 평가할 수 있다. 평가중인 사업이 하나뿐이므로 목록을 건너뛰고 서약 화면으로 간다.
    await login(page, me.loginId, me.password)
  } else {
    await page.goto(mailLink)
    await loginHere(page, me.loginId, me.password)
    if (me.newPassword) {
      await changeTempPassword(page, me.password, me.newPassword)
      ok('임시 비밀번호를 바꾼 뒤 메일 링크가 가리키던 사업으로 이어서 감')
    }
  }
  await page.waitForURL(new RegExp(`/eval/projects/${projectId}/pledge$`))
  check((await page.locator('.app-topbar__user-name').innerText()).includes(me.name), `${me.loginId} 로그인(${me.name === NO_EMAIL ? '메일 없이 로그인 화면에서' : '메일 링크로'}), 새로 만든 사업의 서약 화면으로 이동`)
  check(
    clean(await page.locator('.eval-project-header__title').innerText()) === PROJECT.name,
    '평가위원 화면의 사업명이 등록한 사업명과 같음',
  )

  // 서약 2종
  await page.getByRole('heading', { name: /서약서 1 \/ 2/ }).waitFor()
  await assertNoLeak(page, '서약(보안서약서)', me)
  await signPledge(page, me, { conflict: false })
  await page.getByRole('heading', { name: /서약서 2 \/ 2/ }).waitFor()
  same(
    await page.getByRole('list', { name: '이 사업의 참가업체' }).getByRole('listitem').allInnerTexts(),
    VENDORS.map((vendor) => vendor.name).sort((a, b) => a.localeCompare(b, 'ko')),
    '이해충돌 확인서에는 실제 업체명이 평가 순서가 아닌 이름순으로 나옴',
  )
  await signPledge(page, me, { conflict: true })
  await page.waitForURL(/\/guide$/)
  ok('보안서약서와 이해충돌 확인서 제출, 안내·제안서 화면으로 이동')

  // 안내·제안서: 관리자가 정한 기준이 그대로 안내되는지
  await page.getByRole('heading', { name: '평가 방법 안내' }).waitFor()
  await assertNoLeak(page, '안내·제안서', me)
  const guide = clean(await page.locator('.eval-guide-list').innerText())
  check(
    guide.includes(`참가업체 ${VENDORS.length}곳`) && guide.includes(`${QUAL_ITEMS.length}개 항목`) && guide.includes(`합계 ${TOTALS.qual}점`),
    `안내문: 참가업체 ${VENDORS.length}곳, ${QUAL_ITEMS.length}개 항목, 합계 ${TOTALS.qual}점`,
    guide,
  )
  same(
    await page.locator('.eval-grade-list li').evaluateAll((items) => items.map((item) => item.textContent.replace(/\s+/g, ' ').trim())),
    GRADE_LEVELS.map((grade) => grade.label),
    '안내문의 등급이 관리자가 등록한 평가등급과 같음(점수로 입력한 사업이라 비율은 나오지 않음)',
  )
  check(
    guide.includes(`${GRADE_ITEMS.length}개 항목은 등급`) && guide.includes(`${DIRECT_ITEMS.length}개 항목은 0점부터`),
    `안내문: 등급 선택 ${GRADE_ITEMS.length}개 항목, 점수 직접 입력 ${DIRECT_ITEMS.length}개 항목`,
    guide,
  )
  check((await page.getByText('가격제안서').count()) === 0, '안내·제안서 화면에 가격제안서가 없음')
  const html = await page.content()
  check(
    VENDORS.every(
      (_, vendorIndex) =>
        html.includes(`${blindName(vendorIndex)}_제안서.html`) && !html.includes(techFileName(vendorIndex)) && !html.includes(priceFileName(vendorIndex)),
    ),
    '업체마다 공개한 기술제안서만 가린 파일 이름(A업체_제안서.html …)으로 목록에 있음',
  )
  // 관리자가 올린 파일이 새 창으로 열리는지(첫 위원은 3곳 모두, 나머지는 한 곳씩 돌아가며)
  const toOpen = index === 0 ? VENDORS.map((_, vendorIndex) => vendorIndex) : [index % VENDORS.length]
  for (const vendorIndex of toOpen) {
    const vendor = VENDORS[vendorIndex]
    const popupPromise = page.waitForEvent('popup')
    await page.getByRole('list', { name: `${blindName(vendorIndex)} 제안서` }).getByRole('button', { name: /보기/ }).click()
    const popup = await popupPromise
    await popup.waitForURL(/^blob:/)
    await popup.waitForLoadState('load')
    const text = await popup.locator('body').innerText()
    if (!text.includes(`FULLFLOW-TECH-${vendorIndex + 1}`)) {
      throw new Error(`확인 실패: ${vendor.name}의 제안서를 열었는데 올린 파일의 내용이 아닙니다.\n      ${text.slice(0, 200)}`)
    }
    await assertNoLeak(popup, '제안서 새 창', me)
    await popup.close()
  }
  ok(`관리자가 올린 기술제안서가 새 창으로 열리고 내용이 올린 파일과 같음(${toOpen.map((vendorIndex) => VENDORS[vendorIndex].name).join(', ')})`)
  await page.getByRole('link', { name: '평가 시작하기' }).click()

  // 업체 3곳 평가(평가 순서대로 나와야 한다)
  const vendorIds = []
  for (const [vendorIndex, vendor] of VENDORS.entries()) {
    await page.waitForURL((url) => {
      const match = /\/vendors\/(\d+)$/.exec(url.pathname)
      return match !== null && !vendorIds.includes(Number(match[1]))
    })
    vendorIds.push(Number(/\/vendors\/(\d+)$/.exec(page.url())[1]))
    await page.getByRole('heading', { name: `${blindName(vendorIndex)} 평가`, exact: true }).waitFor()
    const items = page.locator('.eval-item')
    await items.first().waitFor()
    if (vendorIndex === 0 && index === 0) {
      // 화면에 나오는 항목과 배점, 등급이 관리자가 등록한 것과 같은지(정량·가격 항목은 나오지 않아야 한다)
      same(
        await items.evaluateAll((nodes) =>
          nodes.map((node) => [
            node.querySelector('.eval-item__name').textContent.trim(),
            node.querySelector('.eval-item__max').textContent.trim(),
          ]),
        ),
        QUAL_ITEMS.map((item) => [item.name, `배점 ${item.maxScore}점`]),
        '평가 화면의 항목과 배점이 관리자가 등록한 정성 항목과 같고 정량·가격 항목은 없음',
      )
      same(
        await items.first().locator('.ui-radio').evaluateAll((labels) => labels.map((label) => label.textContent.replace(/\s+/g, ' ').trim())),
        GRADE_LEVELS.map((grade, gradeIndex) => `${grade.label}${QUAL_ITEMS[0].gradeScores[gradeIndex]}점`),
        '첫 항목의 등급 버튼에 관리자가 문항마다 적은 등급 점수가 나옴',
      )
      same(
        await items.evaluateAll((nodes) => nodes.map((node) => (node.querySelector('[type="radio"]') ? '등급 선택' : '점수 직접 입력'))),
        QUAL_ITEMS.map((item) => METHOD_LABELS[item.method]),
        '문항마다 관리자가 정한 입력 방식(등급 버튼 / 점수 입력란)으로 나옴',
      )
      await checkCommentSurvivesReload(page)
      // 배점을 넘는 점수는 저장되지 않는다.
      const directIndex = QUAL_ITEMS.findIndex((item) => item.method === 'DIRECT')
      await items.nth(directIndex).getByLabel(/^점수/).fill('17.51')
      await items.nth(directIndex).getByText('0점 이상 17.5점 이하로 입력해 주세요. 지금 값은 저장되지 않았습니다.').waitFor()
      ok('직접 입력 문항에 배점(17.5점)을 넘는 점수를 적으면 오류를 보여주고 저장하지 않음')
    }
    const itemCount = await items.count()
    if (itemCount !== QUAL_ITEMS.length) throw new Error(`평가항목이 ${QUAL_ITEMS.length}개여야 하는데 ${itemCount}개입니다.`)
    for (let itemIndex = 0; itemIndex < itemCount; itemIndex += 1) {
      const { gradeNo, score } = entryOf(vendor, index, itemIndex)
      const item = items.nth(itemIndex)
      if (gradeNo === undefined) {
        await item.getByLabel(/^점수/).fill(score)
        continue
      }
      await item.getByRole('radio').nth(gradeNo - 1).check()
      await item.getByText(`선택: ${GRADE_LEVELS[gradeNo - 1].label} → ${score}점`, { exact: true }).waitFor()
    }
    await page.getByLabel(/종합의견/).fill(`${me.name}의 ${blindName(vendorIndex)} 종합의견입니다. 제안 내용을 항목별로 검토했습니다.`)
    // 아래 막대의 합계가 따로 계산한 이 위원의 정성 합계 + 정량 점수와 같아야 한다.
    const expectedTotal = EXPECTED[vendorIndex].evaluatorTotals[index]
    await page.getByText(`입력 ${itemCount} / ${itemCount} 항목 · 합계 ${withQuant(EXPECTED[vendorIndex], index)} / ${TOTALS.tech}점 (정성 ${expectedTotal} + 정량 ${plainText(dec(EXPECTED[vendorIndex].quant))})`).waitFor()
    await assertNoLeak(page, `평가(${vendor.name})`, me)
    const last = vendorIndex === VENDORS.length - 1
    await page.getByRole('button', { name: last ? '확인하러 가기' : '다음 업체' }).click()
  }
  ok(`업체 ${VENDORS.length}곳을 평가 순서대로 평가, 업체마다 아래 막대의 합계(정성 + 정량)가 기대값과 같음(${EXPECTED.map((row) => withQuant(row, index)).join(' / ')})`)

  // 확인·제출
  await page.waitForURL(/\/review$/)
  await page.getByText('빠진 곳이 없습니다.').waitFor()
  const reviewTable = page.getByRole('table', { name: '업체별 내 점수' })
  same(
    await reviewTable.locator('thead th').evaluateAll((cells) => cells.slice(2).map((cell) => cell.textContent.trim())),
    VENDORS.map((_, vendorIndex) => blindName(vendorIndex)),
    '확인 화면의 업체 열이 A업체, B업체, C업체 순서로 나옴',
  )
  same(
    await reviewTable.locator('tfoot td').evaluateAll((cells) => cells.slice(1).map((cell) => cell.textContent.trim())),
    EXPECTED.map((row) => withQuant(row, index)),
    '확인 화면의 업체별 합계(정성 + 정량)가 기대값과 같음',
  )
  await assertNoLeak(page, '확인·제출', me)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: '최종제출(이후 수정 불가)' }).click()
  await confirmDialog(page, '최종제출', '최종제출')
  await page.waitForURL(/\/done$/)
  await page.getByText('최종제출을 마쳤습니다. 수고하셨습니다.').waitFor()
  await assertNoLeak(page, '완료', me)
  ok('빠진 곳 없음 확인 후 최종제출, 완료 화면으로 이동')

  // 제출한 뒤에는 평가 화면에서 고칠 수 없고, 관리자 화면에 들어갈 수 없다.
  await page.goto(`/eval/projects/${projectId}/vendors/${vendorIds[0]}`)
  await page.waitForURL(/\/done$/)
  const editable = await page.locator('main').locator('input:not([disabled]), textarea:not([disabled])').count()
  check(editable === 0, '제출 후 평가 주소로 가면 완료 화면으로 돌아오고 입력란이 없음')
  await page.goto(`/admin/projects/${projectId}/results`)
  await page.waitForURL((url) => url.pathname.startsWith('/eval'))
  await page.waitForURL(/\/done$/)
  await assertNoLeak(page, '/admin에서 돌아온 화면', me)
  ok('평가위원이 관리자 주소로 가면 평가위원 화면으로 되돌려지고, 평가위원 화면 HTML에 입찰가격과 다른 위원 이름이 없음')
  await page.close()
}

// ---------------------------------------------------------------------------
// 엑셀 파일 읽기
// ---------------------------------------------------------------------------

function cellValue(cell) {
  const value = cell.value
  if (value !== null && typeof value === 'object' && 'richText' in value) return value.richText.map((part) => part.text).join('')
  return value
}

/** 시트에서 머리글 칸이 모두 들어 있는 줄을 찾아, 그 아래 줄들을 { 머리글: 값 }으로 돌려준다. */
function readSheetTable(sheet, requiredHeaders) {
  for (let rowNo = 1; rowNo <= sheet.rowCount; rowNo += 1) {
    const headers = []
    sheet.getRow(rowNo).eachCell({ includeEmpty: false }, (cell, col) => {
      headers[col] = String(cellValue(cell) ?? '').trim()
    })
    if (!requiredHeaders.every((header) => headers.some((text) => text !== undefined && (text === header || text.startsWith(`${header} (`))))) continue
    const rows = []
    for (let next = rowNo + 1; next <= sheet.rowCount; next += 1) {
      const first = cellValue(sheet.getRow(next).getCell(1))
      if (first === null || first === undefined || String(first).trim() === '' || String(first).startsWith('※')) break
      const record = {}
      headers.forEach((header, col) => {
        if (header === undefined) return
        const cell = sheet.getRow(next).getCell(col)
        record[header.replace(/ \(.*\)$/, '')] = { value: cellValue(cell), numFmt: cell.numFmt }
      })
      rows.push(record)
    }
    return rows
  }
  return null
}

function allSheetText(workbook) {
  const texts = []
  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) => row.eachCell((cell) => texts.push(String(cellValue(cell) ?? ''))))
  })
  return texts.join('\n')
}

/** 점수 칸: 숫자여야 하고, 사업의 자릿수로 적으면 기대값과 같아야 한다. */
function scoreCellText(cell) {
  if (cell === undefined || typeof cell.value !== 'number') return `숫자 아님(${JSON.stringify(cell?.value)})`
  return cell.value.toFixed(SETTINGS.decimalPlaces)
}

async function downloadExcel(page, kindLabel, fileLabel) {
  await page.getByRole('tab', { name: kindLabel, exact: true }).click()
  await card(page, `미리보기 · 제안서 ${kindLabel === '결과보고서' ? '평가 결과보고서' : kindLabel}`).waitFor()
  const button = page.getByRole('button', { name: '엑셀 내려받기' })
  // 문서 종류를 바꾸면 자료를 불러오는 동안 잠겨 있다가 켜진다.
  await page
    .getByRole('button', { name: '엑셀 내려받기', disabled: false })
    .waitFor()
    .catch(() => {
      throw new Error(`확인 실패: ${kindLabel}의 [엑셀 내려받기]가 눌리지 않습니다.`)
    })
  const downloadPromise = page.waitForEvent('download')
  await button.click()
  const download = await downloadPromise
  await toast(page, '엑셀 파일을 내려받았습니다.')
  const suggested = download.suggestedFilename()
  const file = path.join(ARTIFACTS_DIR, `full-flow-${fileLabel}.xlsx`)
  await download.saveAs(file)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(file)
  return { workbook, suggested, file }
}

// ---------------------------------------------------------------------------
// 전체 시나리오
// ---------------------------------------------------------------------------

async function scenario(browser, baseUrl) {
  console.log('기대값(이 파일 안에서 따로 계산)')
  for (const row of EXPECTED) {
    console.log(
      `    ${row.name}: 정성 ${row.qual} + 정량 ${row.quant} = 기술 ${row.tech}, 가격 ${row.price}, 종합 ${row.total}, ${row.rank}위, ${row.eligible ? '적격' : '부적격'}, 협상순위 ${row.negotiationRank ?? '-'}`,
    )
  }

  // ---- 1. 초기화, 부서와 부서관리자
  step('시연 자료를 초기화하고 admin1(전체관리자) 로그인')
  const { context, page: adminPage } = await openContext(browser, { baseUrl, problems })
  currentPage = adminPage
  await resetDemoData(adminPage, '준비 완료')
  await login(adminPage, 'admin1')
  await adminPage.waitForURL(/\/admin$/)
  check((await topbarText(adminPage)) === '전체관리자1 님 전체관리자', '관리자 화면(대시보드)으로 이동, 위쪽 막대에 이름과 역할 표시', await topbarText(adminPage))

  step('admin1이 부서와 그 부서의 부서관리자를 등록')
  const tempPassword = await registerDepartment(adminPage)

  step('새 부서관리자가 임시 비밀번호로 로그인해 비밀번호를 바꾼다')
  const page = await context.newPage()
  watch(page)
  currentPage = page
  await login(page, DEPT_ADMIN.loginId, tempPassword)
  await changeTempPassword(page, tempPassword, DEPT_ADMIN.newPassword)
  await page.waitForURL(/\/admin$/)
  const identity = `${DEPT_ADMIN.name} 님 부서관리자 · ${DEPARTMENT}`
  check((await topbarText(page)) === identity, `비밀번호를 바꾼 뒤 관리자 화면으로 이동, 위쪽 막대: ${identity}`, await topbarText(page))
  check(
    (await menu(page).getByText('시스템 관리').count()) === 0 && (await menuLink(page, '부서').count()) === 0 && (await menuLink(page, '관리자 계정').count()) === 0,
    '부서관리자의 메뉴에 부서, 관리자 계정, 접속·변경 기록이 없음',
  )
  for (const target of ['/admin/departments', '/admin/accounts', '/admin/audit-logs']) {
    await page.goto(target)
    await page.waitForURL(/\/admin$/)
  }
  ok('부서, 관리자 계정, 접속·변경 기록 주소로 직접 가도 대시보드로 되돌려짐')

  step('부서관리자가 자기 부서 평가위원을 등록')
  await registerOwnEvaluator(page)

  step('부서 소속 위원은 전체관리자도 다른 부서 사업에 배정할 수 없다')
  currentPage = adminPage
  await checkOtherDepartmentAssign(adminPage)

  step('전체관리자가 위원의 관리 부서를 옮기면 옛 비밀번호와 열린 로그인을 쓸 수 없다')
  await checkDepartmentMove(context, adminPage)
  currentPage = page

  // ---- 2. 새 사업 등록
  step('부서관리자가 [새 사업 등록]으로 새 사업을 만든다')
  const projectId = await createProject(page)
  const header = page.locator('.app-project__header')
  await header.getByRole('heading', { name: PROJECT.name, exact: true }).waitFor()
  await header.getByText('준비', { exact: true }).waitFor()
  ok(`사업 ${PROJECT.code} 등록, 사업 상세(기본정보)로 이동, 상태 "준비"`)
  same(
    await readInfoForm(page),
    {
      code: PROJECT.code,
      name: PROJECT.name,
      department: PROJECT.department,
      description: PROJECT.description,
      budgetAmount: String(PROJECT.budgetAmount),
      estimatedPrice: String(PROJECT.estimatedPrice),
      evalAt: PROJECT.evalAt,
      evalPlace: PROJECT.evalPlace,
    },
    '기본정보에 입력한 값이 그대로 저장되어 있음(사업예산, 추정가격, 평가 일시 포함)',
  )
  const openCard = card(page, '평가 개시')
  await openCard.locator('.ui-checklist__item').first().waitFor()
  const failedAtStart = await openCard.locator('.ui-checklist__item--fail').count()
  check(
    failedAtStart > 0 && (await openCard.getByRole('button', { name: '평가 개시', exact: true }).isDisabled()),
    `아무것도 등록하지 않은 사업은 개시 전 점검 ${failedAtStart}건이 걸려 [평가 개시]를 누를 수 없음`,
  )
  same(
    await page
      .getByRole('navigation', { name: '사업 상세 메뉴' })
      .locator('.ui-tabs__tab--disabled')
      .evaluateAll((tabs) => tabs.map((tab) => (tab.firstChild?.textContent ?? '').trim())),
    ['진행현황', '집계·순위', '변경요청·이력', '출력'],
    '준비 상태에서는 진행현황, 집계·순위, 변경요청·이력, 출력 탭이 잠긴 채로 보임',
  )
  await page.goto(`/admin/projects/${projectId}/results`)
  await page.getByText('집계·순위 탭은 아직 쓸 수 없습니다.').waitFor()
  ok('준비 상태에서는 집계·순위 탭이 잠겨 있고 이유를 보여줌')

  step('저장하지 않은 변경이 있으면 떠나기 전에 묻는다')
  await goTab(page, '기본정보')
  await page.waitForURL(/\/info$/)
  await checkLeaveGuard(page)

  // ---- 3. 평가기준
  step('평가기준: 평가부문과 세부항목(정성 5개, 정량 2개, 가격 1개)을 직접 추가')
  await goTab(page, '평가기준')
  await page.waitForURL(/\/criteria$/)
  const tree = await enterCriteria(page)
  same(
    await readTotals(page),
    { '정성 소계': '60점', '정량 소계': '20점', '가격 소계': '20점', '전체 합계': '100점', '사업 총점': '100점' },
    '저장 전 화면의 유형별 소계와 합계: 정성 60 / 정량 20 / 가격 20 / 합계 100',
  )
  same(
    await tree.locator('.crit-table__sum').evaluateAll((nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim())),
    ['30점 (합계)', '30점 (합계)', '20점 (합계)'],
    '부문 배점이 세부항목 합계로 표시됨(소수 배점 12.5 + 17.5 = 30)',
  )
  check((await tree.locator('[role="alert"]').count()) === 0, '평가항목 입력에 오류 표시가 없음')
  await tree.getByRole('button', { name: '평가항목 저장' }).click()
  await toast(page, '평가항목을 저장했습니다.')
  await card(page, '④ 가격 산식').waitFor()
  ok('평가항목 저장, 가격 항목이 생겨 "④ 가격 산식" 구역이 나타남')

  step('평가기준: 평가등급 4단계를 비율로 등록한 뒤 "점수로 입력"으로 바꿔 문항마다 점수를 정한다')
  const grades = await enterGradeLevels(page)
  same(
    await gradeTable(page).locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.cells[3].textContent.trim())),
    GRADE_LEVELS.map((grade) => `10점 × ${grade.ratio}% = ${plainText(div(mul(dec('10'), dec(grade.ratio)), frac(100n)))}점`),
    '비율 방식: 등급마다 예시 환산(배점 10점)이 비율과 맞음',
  )
  await grades.getByRole('radio', { name: /^점수로 입력/ }).check()
  same(
    await readGradeScores(page),
    GRADE_ITEMS.map((item) => [item.name, ...GRADE_LEVELS.map((grade) => plainText(div(mul(dec(item.maxScore), dec(grade.ratio)), frac(100n)), 2))]),
    '점수로 입력으로 바꾸면 등급 선택 문항 × 등급 표가 비율로 계산한 값(소수 둘째 자리 반올림)으로 미리 채워짐',
  )
  check(
    clean(await grades.innerText()).includes(`점수 직접 입력 문항 ${DIRECT_ITEMS.length}개(${DIRECT_ITEMS.map((item) => item.name).join(', ')})`),
    '점수 직접 입력 문항은 표에 없고 표 아래에 이름이 적혀 있음',
  )
  // 앞 등급보다 높은 점수는 저장할 수 없다.
  const wrongCell = grades.getByLabel('구조 설계 보통 등급 점수', { exact: true })
  await wrongCell.fill('9.5')
  await scoreTable(page).getByRole('alert').first().waitFor()
  check(await grades.getByRole('button', { name: '평가등급 저장' }).isDisabled(), '앞 등급(우수 8.75점)보다 높은 점수를 적으면 오류를 보여주고 저장을 막음')
  for (const item of GRADE_ITEMS) {
    for (const [gradeIndex, grade] of GRADE_LEVELS.entries()) {
      await grades.getByLabel(`${item.name} ${grade.label} 등급 점수`, { exact: true }).fill(item.gradeScores[gradeIndex])
    }
  }
  check((await grades.getByRole('alert').count()) === 0, '등급별 점수 12칸을 고친 뒤 오류 표시가 없음')
  await grades.getByRole('button', { name: '평가등급 저장' }).click()
  await toast(page, '평가등급을 저장했습니다.')
  ok('평가등급 저장')

  step('평가기준: 집계 방식(항목 기준 제외, 소수 2자리 버림, 협상적격 82.5%)을 고르고 저장')
  const settings = card(page, '③ 집계 방식')
  await settings.getByRole('radio', { name: new RegExp(`^${SETTINGS.trimLabel}`) }).check()
  await settings.getByLabel('소수점 자릿수', { exact: true }).selectOption({ label: SETTINGS.decimalLabel })
  await settings.getByLabel('소수점 처리 방식', { exact: true }).selectOption({ label: SETTINGS.roundingLabel })
  await settings.getByLabel('협상적격 기준').fill(SETTINGS.negotiationRate)
  const settingsText = clean(await settings.innerText())
  check(settingsText.includes('평균이 61.666666…점이면 61.66점이 됩니다'), '소수점 예시가 고른 설정(2자리 버림)으로 계산됨: 61.666666… → 61.66', settingsText)
  check(
    settingsText.includes('지금 저장된 기술 배점은 80점입니다. 80 × 82.5% = 66점 이상인 업체가 협상적격입니다.'),
    '협상적격 예시가 저장된 기술 배점(80점)과 입력한 기준(82.5%)으로 계산됨: 66점',
    settingsText,
  )
  await settings.getByRole('button', { name: '집계 방식 저장' }).click()
  await toast(page, '집계 방식을 저장했습니다.')
  ok('집계 방식 저장')

  step('평가기준: 가격 산식을 보관함의 "최저가 비율"로 저장')
  const formulaCard = card(page, '④ 가격 산식')
  await formulaCard.getByText('가격 산식이 정해지지 않았습니다').waitFor()
  check(clean(await formulaCard.locator('.ui-card__description').innerText()).startsWith('가격 배점 20점'), '가격 산식 구역에 가격 배점 20점 표시')
  await formulaCard.getByRole('button', { name: '보관함에서 고르기' }).click()
  const picker = page.getByRole('dialog', { name: '보관함에서 산식 고르기' })
  await picker.locator('.crit-picker__item').filter({ has: page.getByRole('heading', { name: /^최저가 비율/ }) }).getByRole('button', { name: '이 산식 불러오기' }).click()
  const editor = page.getByRole('dialog', { name: /^가격 산식 편집/ })
  await editor.waitFor()
  check((await editor.getByRole('button', { name: '산식 저장', exact: true }).isEnabled()), '보관함에서 가져온 산식에 오류가 없어 [산식 저장]을 누를 수 있음')
  await editor.getByRole('button', { name: '산식 저장', exact: true }).click()
  await toast(page, '가격 산식을 저장했습니다.')
  await editor.waitFor({ state: 'hidden' })
  await formulaCard.getByText('산식으로 계산', { exact: true }).waitFor()
  const formulaSummary = clean(await formulaCard.locator('.crit-summary').innerText())
  check(formulaSummary.includes('최저입찰가격') && formulaSummary.includes('입찰가격'), `가격 산식 요약 표시: ${formulaSummary}`)

  step('평가기준을 다시 불러와도 저장한 값이 그대로인지 확인')
  await page.reload()
  same(await readCriteriaTree(page), expectedCriteriaTree(), '평가항목: 부문 4개와 세부항목 7개의 유형, 이름, 착안사항, 배점(소수 포함), 입력 방식이 입력한 순서 그대로')
  same(
    await readTotals(page),
    { '정성 소계': '60점', '정량 소계': '20점', '가격 소계': '20점', '전체 합계': '100점', '사업 총점': '100점' },
    '저장된 유형별 소계와 합계가 사업 총점과 같음',
  )
  check((await card(page, '① 평가항목').getByText('배점 합계가 사업 총점과 다릅니다').count()) === 0, '배점 합계 경고가 없음')
  check(await card(page, '② 평가등급').getByRole('radio', { name: /^점수로 입력/ }).isChecked(), '등급의 점수를 정하는 방법이 "점수로 입력" 그대로')
  same(
    await gradeTable(page).locator('tbody tr input.ui-input').evaluateAll((inputs) => inputs.map((input) => input.value)),
    GRADE_LEVELS.map((grade) => grade.label),
    '평가등급 4단계의 이름과 순서가 그대로',
  )
  same(await readGradeScores(page), GRADE_ITEMS.map((item) => [item.name, ...item.gradeScores]), '문항 × 등급 표의 점수 12칸이 그대로')
  same(
    await readSettings(page),
    { totalScore: '100', trim: SETTINGS.trimLabel, decimalPlaces: SETTINGS.decimalLabel, rounding: SETTINGS.roundingLabel, negotiationRate: SETTINGS.negotiationRate },
    '집계 방식이 그대로(항목 기준 제외, 소수 2자리, 버림, 82.5%)',
  )
  await card(page, '④ 가격 산식').getByText('산식으로 계산', { exact: true }).waitFor()
  check((await page.getByText('저장하지 않은 변경').count()) === 0, '저장하지 않은 변경 표시가 없음')

  // ---- 4. 참가업체, 제안서, 평가위원, 정량·가격
  step('참가업체 3곳 추가, 업체마다 기술제안서(공개)와 가격제안서(비공개) 올리기')
  await goTab(page, '참가업체·제안서')
  await page.waitForURL(/\/vendors$/)
  await page.getByText('참가업체가 없습니다.').waitFor()
  for (const vendor of VENDORS) await addVendor(page, vendor)
  const vendorRows = await readRows(page.getByRole('table', { name: '참가업체' }))
  same(vendorRows.map((cells) => [cells[0].replace(/[▲▼\s]/g, ''), cells[1]]), VENDORS.map((vendor, index) => [String(index + 1), `${vendor.name}평가위원에게는 ${blindName(index)}`]), '참가업체 3곳이 추가한 순서대로 평가 순서 1·2·3이고, 평가위원에게 보일 이름이 함께 나옴')
  for (let vendorIndex = 0; vendorIndex < VENDORS.length; vendorIndex += 1) {
    await uploadProposal(page, vendorIndex, 'PROPOSAL')
    await uploadProposal(page, vendorIndex, 'PRICE')
  }
  for (const [vendorIndex, vendor] of VENDORS.entries()) {
    const section = card(page, `${vendorIndex + 1}. ${vendor.name}`)
    const rows = await readRows(section.getByRole('table', { name: `${vendor.name} 제안서 파일` }))
    same(
      rows.map((cells) => [cells[0], cells[1]]),
      [
        ['제안서', techFileName(vendorIndex)],
        ['가격제안서', priceFileName(vendorIndex)],
      ],
      `${vendor.name}: 제안서 2건(제안서, 가격제안서)`,
    )
    const techBox = section.getByRole('checkbox', { name: new RegExp(`^${techFileName(vendorIndex)}`) })
    const priceBox = section.getByRole('checkbox', { name: new RegExp(`^${priceFileName(vendorIndex)}`) })
    if (!(await techBox.isChecked()) || (await priceBox.isChecked()) || !(await priceBox.isDisabled())) {
      throw new Error(`확인 실패: ${vendor.name}의 제안서는 공개, 가격제안서는 비공개(잠김)여야 합니다.`)
    }
  }
  ok('업체 3곳 모두 기술제안서는 공개, 가격제안서는 비공개이고 공개로 바꿀 수 없게 잠겨 있음')
  same(
    (await readRows(page.getByRole('table', { name: '참가업체' }))).map((cells) => cells[4]),
    VENDORS.map(() => '2건 (공개 1건)'),
    '참가업체 표의 제안서 수: 업체마다 2건 (공개 1건)',
  )
  // 관리자는 가격제안서를 열 수 있다(올린 파일이 그대로 저장되었는지도 함께 본다).
  {
    const popupPromise = page.waitForEvent('popup')
    await card(page, `1. ${VENDORS[0].name}`).getByRole('button', { name: `${priceFileName(0)} 열기` }).click()
    const popup = await popupPromise
    await popup.waitForURL(/^blob:/)
    await popup.waitForLoadState('load')
    const text = await popup.locator('body').innerText()
    await popup.close()
    check(text.includes(String(VENDORS[0].bidPrice)), '관리자가 가격제안서를 열면 올린 파일의 내용이 새 창에 나옴')
  }

  step('평가위원 7명 배정')
  await goTab(page, '평가위원')
  await page.waitForURL(/\/evaluators$/)
  await page.getByText('배정된 평가위원이 없습니다.').waitFor()
  for (const evaluator of EVALUATORS) await assignEvaluator(page, evaluator)
  await page.getByText('배정 7명 · 참여 7명 · 제외 0명 · 서약 완료 0명').waitFor()
  await card(page, '안내 메일(선택)').getByText('안내 메일은 평가를 개시한 뒤에 쓸 수 있습니다.').waitFor()
  const assigned = await page.getByRole('table', { name: '배정된 평가위원' }).locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.cells[0].textContent ?? ''))
  check(
    assigned.length === 7 && EVALUATORS.every((evaluator, index) => assigned[index].includes(evaluator.name) && assigned[index].includes(evaluator.loginId)),
    '평가위원 7명이 배정되어 있음(공용 위원 6명과 자기 부서 위원 1명)',
    JSON.stringify(assigned),
  )
  await header.getByText('평가위원 7명', { exact: true }).waitFor()
  await header.getByText('참가업체 3곳', { exact: true }).waitFor()
  ok('사업 머리말에 참가업체 3곳, 평가위원 7명 표시')

  step('정량점수와 입찰가격 입력')
  await goTab(page, '정량·가격평가')
  await page.waitForURL(/\/base-scores$/)
  const quantCard = card(page, '정량평가')
  await quantCard.getByRole('table').waitFor()
  check(clean(await quantCard.locator('.ui-card__description').innerText()).includes('소수 2자리까지 입력'), '정량점수 입력 안내가 사업의 자릿수(소수 2자리)를 따름')
  for (const vendor of VENDORS) {
    for (const [itemIndex, item] of QUANT_ITEMS.entries()) {
      await quantCard.getByLabel(`${vendor.name} ${item.name} 점수`, { exact: true }).fill(vendor.quant[itemIndex])
      await quantCard.getByLabel(`${vendor.name} ${item.name} 산정 근거`, { exact: true }).fill(`${item.name} 배점표 기준 환산(가상)`)
    }
  }
  check((await quantCard.locator('[role="alert"]').count()) === 0, '정량점수 입력에 오류 표시가 없음(소수 2자리 값 6.62, 11.37 포함)')
  await quantCard.getByRole('button', { name: '정량점수 저장' }).click()
  await toast(page, `정량점수 ${VENDORS.length * QUANT_ITEMS.length}건을 저장했습니다.`)
  ok('정량점수 6건 저장')

  const priceCard = card(page, '가격평가')
  for (const vendor of VENDORS) await priceCard.getByLabel(`${vendor.name} 입찰가격`, { exact: true }).fill(String(vendor.bidPrice))
  await priceCard.getByText('저장하지 않은 입찰가격으로 계산한 미리보기입니다.').waitFor()
  same(
    (await readPriceTable(page)).map((row) => [row.name, row.score]),
    EXPECTED.map((row) => [row.name, `${row.price}점`]),
    `저장 전 미리보기의 가격점수가 기대값과 같음(${EXPECTED.map((row) => row.price).join(' / ')})`,
  )
  check((await priceCard.getByText('천원 단위로 입력하지 않았는지').count()) === 0, '입찰가격이 추정가격의 10%~200% 안이라 단위 경고가 없음')
  await priceCard.getByRole('button', { name: '입찰가격 저장' }).click()
  await toast(page, '입찰가격을 저장했습니다.')

  await page.reload()
  await card(page, '정량평가').getByRole('table').waitFor()
  const quantValues = []
  for (const vendor of VENDORS) {
    const values = []
    for (const item of QUANT_ITEMS) values.push(await page.getByLabel(`${vendor.name} ${item.name} 점수`, { exact: true }).inputValue())
    quantValues.push(values)
  }
  same(quantValues, VENDORS.map((vendor) => vendor.quant), '다시 불러와도 정량점수가 입력한 값 그대로')
  same(
    (await readRows(card(page, '정량평가').getByRole('table'))).map((cells) => cells[cells.length - 1]),
    EXPECTED.map((row) => `${plainText(dec(row.quant))}점`),
    '업체별 정량 합계가 기대값과 같음',
  )
  same(
    await readPriceTable(page),
    EXPECTED.map((row, index) => ({ name: row.name, bid: String(VENDORS[index].bidPrice), score: `${row.price}점` })),
    '다시 불러와도 입찰가격이 그대로이고, 저장된 가격점수가 기대값과 같음',
  )

  // ---- 5. 개시 전 점검과 평가 개시
  step('개시 전 점검 통과 확인 후 평가 개시')
  await goTab(page, '기본정보')
  await page.waitForURL(/\/info$/)
  const checklist = openCard.locator('.ui-checklist__item')
  await checklist.first().waitFor()
  const checkTotal = await checklist.count()
  const failedTexts = await openCard.locator('.ui-checklist__item--fail').allInnerTexts()
  check(checkTotal >= 7 && failedTexts.length === 0, `개시 전 점검 ${checkTotal}건 모두 통과`, failedTexts.join(' | '))
  check(!(await openCard.innerText()).includes('메일'), '개시 전 점검에 안내 메일 항목이 없음(선택 기능)')
  await page.getByText(`점검 ${checkTotal}건을 모두 통과했습니다. 평가를 개시할 수 있습니다.`).waitFor()
  await page.getByRole('button', { name: '평가 개시', exact: true }).click()
  await confirmDialog(page, '평가 개시', '평가 개시')
  await header.getByText('평가중', { exact: true }).waitFor()
  ok('사업 상태가 "평가중"으로 바뀜')
  await goTab(page, '평가기준')
  await page.getByText('평가가 시작되어 평가기준을 바꿀 수 없습니다.').first().waitFor()
  const lockedInputs = await card(page, '① 평가항목').locator('input:not([disabled]), select:not([disabled])').count()
  check(lockedInputs === 0, '개시 후 평가항목 입력란이 모두 잠김')

  step('안내 메일(선택): 이메일이 있는 위원 6명에게 기록하고 본문과 링크 확인')
  const mailLink = await recordMails(page, projectId)

  // 관리자 탭은 진행현황에 그대로 둔다. 평가위원이 다른 탭에서 제출하면 이 탭에 반영되어야 한다.
  await goTab(page, '진행현황')
  await page.waitForURL(/\/progress$/)
  await page.getByText('제출 0 / 7명').waitFor()
  ok('진행현황: 제출 0 / 7명')

  // ---- 6. 평가위원 7명
  for (let index = 0; index < EVALUATORS.length; index += 1) {
    step(`${EVALUATORS[index].name}(${EVALUATORS[index].loginId}): 새 탭으로 로그인 → 서약 → 평가 → 최종제출`)
    await runEvaluator(context, projectId, index, mailLink)
    currentPage = page
    // 관리자 탭을 건드리지 않아도 제출 수가 올라가야 한다(10초마다 갱신, 다른 탭의 변경 반영).
    await page.getByText(`제출 ${index + 1} / 7명`).waitFor({ timeout: TIMEOUT + 10_000 })
    ok(`열어 둔 관리자 탭의 진행현황이 "제출 ${index + 1} / 7명"으로 바뀜`)
  }

  // ---- 7. 진행현황, 집계·순위
  step('부서관리자가 진행현황에서 7/7 제출 확인')
  check((await topbarText(page)) === identity, '평가위원 7명이 다른 탭에서 로그인한 뒤에도 관리자 탭의 로그인이 그대로임')
  const progressTable = page.getByRole('table').first()
  const progressRows = await readRows(progressTable)
  check(
    progressRows.length === 7 && progressRows.every((cells, index) => cells[0].includes(EVALUATORS[index].name) && cells.join(' ').includes('완료')),
    '진행현황 표에 위원 7명, 모두 제출 완료',
    JSON.stringify(progressRows),
  )
  const progressText = clean(await progressTable.innerText())
  check(!/\d+\.\d/.test(progressText.replace(/\d{2}:\d{2}/g, '')), '진행현황 표에 점수(소수)가 없음', progressText)

  step('집계·순위에서 평가집계표, 종합점수, 순위, 협상적격 확인')
  await goTab(page, '집계·순위')
  await page.waitForURL(/\/results$/)
  await page.getByText('미확정 · 7 / 7명 제출').waitFor()
  const tallyCard = card(page, '평가집계표')
  check(
    clean(await tallyCard.locator('.ui-card__description').innerText()) === '집계에 들어간 평가위원 7명 · 최고·최저점 제외: 항목 기준 · 소수점 2자리 버림',
    '평가집계표 설명: 평가위원 7명, 항목 기준 제외, 소수점 2자리 버림',
    clean(await tallyCard.locator('.ui-card__description').innerText()),
  )
  const tallyTable = tallyCard.getByRole('table').first()
  same(
    await tallyTable.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent.replace(/\s+/g, ' ').trim())),
    ['업체', ...EVALUATORS.map((evaluator) => evaluator.name), '정성60점 만점', '정량20점 만점', '기술80점 만점'],
    '평가집계표 머리글: 위원 7명, 정성 60 / 정량 20 / 기술 80점 만점',
  )
  const tally = await readRows(tallyTable)
  same(
    tally.map((cells) => ({ name: cells[0], evaluatorTotals: cells.slice(1, 8), qual: cells[8], quant: cells[9], tech: cells[10] })),
    EXPECTED.map((row) => ({ name: row.name, evaluatorTotals: row.evaluatorTotals, qual: row.qual, quant: row.quant, tech: row.tech })),
    '평가집계표: 업체마다 위원 7명의 정성 합계, 정성·정량·기술점수가 기대값과 같음',
  )
  for (const row of EXPECTED) console.log(`    ${row.name}: 위원 합계 ${row.evaluatorTotals.join(' / ')} → 정성 ${row.qual}, 정량 ${row.quant}, 기술 ${row.tech}`)

  await tallyCard.locator('details.results-details summary').click()
  const averagesTable = tallyCard.getByRole('table', { name: '정성 항목별 위원 평균' })
  await averagesTable.waitFor()
  const averages = await averagesTable.locator('tbody tr').evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('td'))
        .slice(1)
        .map((cell) => (cell.firstChild?.textContent ?? '').trim()),
    ),
  )
  same(
    averages,
    QUAL_ITEMS.map((_, itemIndex) => EXPECTED.map((row) => row.itemAverages[itemIndex])),
    '항목별 평균(항목마다 최고·최저 1개씩 제외)이 기대값과 같음',
  )

  const rankingTable = page.getByRole('table', { name: '종합점수와 순위' })
  const ranking = (await readRows(rankingTable)).map((cells) => ({
    rank: cells[0],
    name: cells[1],
    tech: cells[2],
    price: cells[3],
    total: cells[4],
    eligible: cells[5],
    negotiationRank: cells[6],
  }))
  for (const row of ranking) {
    console.log(`    ${row.rank}위 ${row.name}: 기술 ${row.tech} + 가격 ${row.price} = 종합 ${row.total}, ${row.eligible}, 협상순위 ${row.negotiationRank}`)
  }
  const expectedRanking = [...EXPECTED]
    .sort((a, b) => a.rank - b.rank)
    .map((row) => ({
      rank: String(row.rank),
      name: row.name,
      tech: row.tech,
      price: row.price,
      total: row.total,
      eligible: row.eligible ? '적격' : '부적격',
      negotiationRank: row.negotiationRank === null ? '-' : String(row.negotiationRank),
    }))
  same(ranking, expectedRanking, '종합점수와 순위: 업체마다 순위, 기술, 가격, 종합점수, 협상적격, 협상순위가 기대값과 같음')
  check(
    clean(await card(page, '종합점수와 순위').locator('.ui-card__description').innerText()).startsWith('협상적격 기준: 기술점수가 기술 배점 80점의 82.5%(66점) 이상'),
    '협상적격 기준 안내: 기술 배점 80점의 82.5%(66점) 이상',
    clean(await card(page, '종합점수와 순위').locator('.ui-card__description').innerText()),
  )

  // ---- 8. 결과 확정과 출력
  step('결과 확정')
  const confirmCard = card(page, '결과 확정')
  const confirmFailed = await confirmCard.locator('.ui-checklist__item--fail').allInnerTexts()
  check(confirmFailed.length === 0, '확정 전 점검 모두 통과', confirmFailed.join(' | '))
  await page.getByRole('button', { name: '결과 확정', exact: true }).click()
  await confirmDialog(page, '결과 확정', '결과 확정')
  await page.getByText('확정 버전 1', { exact: true }).waitFor()
  await header.getByText('확정', { exact: true }).waitFor()
  check(await page.getByRole('button', { name: '확정 취소' }).isVisible(), '확정 버전 1, 사업 상태 "확정", [확정 취소] 버튼 표시')
  const confirmedRanking = (await readRows(page.getByRole('table', { name: '종합점수와 순위' }))).map((cells) => ({
    rank: cells[0],
    name: cells[1],
    tech: cells[2],
    price: cells[3],
    total: cells[4],
    eligible: cells[5],
    negotiationRank: cells[6],
  }))
  same(confirmedRanking, expectedRanking, '확정 뒤에도 순위, 점수, 협상적격, 협상순위가 같음')

  step('출력: 평가집계표 엑셀을 내려받아 파일 내용 확인')
  await goTab(page, '출력')
  await page.waitForURL(/\/reports$/)
  const tallyFile = await downloadExcel(page, '평가집계표', 'tally')
  check(new RegExp(`^${PROJECT.code}_평가집계표_\\d{12}\\.xlsx$`).test(tallyFile.suggested), `파일 이름: ${tallyFile.suggested}`)
  const tallySheetRows = readSheetTable(tallyFile.workbook.worksheets[0], ['업체', '정성', '정량', '기술', '가격', '종합', '순위'])
  if (tallySheetRows === null) throw new Error('확인 실패: 평가집계표 엑셀에서 집계표(업체, 정성, 정량, 기술, 가격, 종합, 순위)를 찾지 못했습니다.')
  same(
    tallySheetRows.map((record) => ({
      name: record['업체'].value,
      qual: scoreCellText(record['정성']),
      quant: scoreCellText(record['정량']),
      tech: scoreCellText(record['기술']),
      price: scoreCellText(record['가격']),
      total: scoreCellText(record['종합']),
      rank: String(record['순위'].value),
    })),
    EXPECTED.map((row) => ({ name: row.name, qual: row.qual, quant: row.quant, tech: row.tech, price: row.price, total: row.total, rank: String(row.rank) })),
    '평가집계표 엑셀: 업체마다 정성·정량·기술·가격·종합점수와 순위가 기대값(화면)과 같음',
  )
  same(
    tallySheetRows.map((record) => EVALUATORS.map((evaluator) => plainText(dec(String(record[evaluator.name].value))))),
    EXPECTED.map((row) => row.evaluatorTotals),
    '평가집계표 엑셀: 위원별 정성 합계가 기대값과 같음',
  )
  same(
    tallySheetRows.map((record) => record['종합'].value.toFixed(SETTINGS.decimalPlaces)),
    [...confirmedRanking].sort((a, b) => VENDORS.findIndex((v) => v.name === a.name) - VENDORS.findIndex((v) => v.name === b.name)).map((row) => row.total),
    '평가집계표 엑셀의 종합점수가 집계·순위 화면에서 읽은 값과 같음',
  )
  check(!allSheetText(tallyFile.workbook).includes('미확정'), '확정 후 평가집계표 엑셀에 "미확정" 표시가 없음')

  step('출력: 결과보고서 엑셀을 내려받아 파일 내용 확인')
  const reportFile = await downloadExcel(page, '결과보고서', 'result-report')
  check(new RegExp(`^${PROJECT.code}_결과보고서_\\d{12}\\.xlsx$`).test(reportFile.suggested), `파일 이름: ${reportFile.suggested}`)
  const reportSheet = reportFile.workbook.worksheets[0]
  const reportRanking = readSheetTable(reportSheet, ['순위', '업체', '기술', '가격', '종합', '협상적격', '협상순위'])
  if (reportRanking === null) throw new Error('확인 실패: 결과보고서 엑셀에서 순위표(순위, 업체, 기술, 가격, 종합, 협상적격, 협상순위)를 찾지 못했습니다.')
  same(
    reportRanking.map((record) => ({
      rank: String(record['순위'].value),
      name: record['업체'].value,
      tech: scoreCellText(record['기술']),
      price: scoreCellText(record['가격']),
      total: scoreCellText(record['종합']),
      eligible: record['협상적격'].value,
      negotiationRank: String(record['협상순위'].value),
    })),
    confirmedRanking,
    '결과보고서 엑셀의 순위표가 집계·순위 화면(기대값)과 같음: 순위, 기술, 가격, 종합, 협상적격, 협상순위',
  )
  const reportText = allSheetText(reportFile.workbook)
  check(
    reportText.includes(PROJECT.name) && reportText.includes(PROJECT.code) && EVALUATORS.every((evaluator) => reportText.includes(evaluator.name)),
    '결과보고서 엑셀에 사업명, 사업번호, 평가위원 7명의 이름이 있음',
  )
  check(
    QUAL_ITEMS.concat(QUANT_ITEMS).every((item) => reportText.includes(item.name)) && GRADE_LEVELS.every((grade) => reportText.includes(grade.label)),
    '결과보고서 엑셀에 등록한 평가항목과 평가등급이 있음',
  )
  const criteriaRows = readSheetTable(reportSheet, ['평가부문', '평가항목', '유형', '배점', '입력 방식', ...GRADE_LEVELS.map((grade) => grade.label)])
  if (criteriaRows === null) throw new Error('확인 실패: 결과보고서 엑셀에서 평가항목 표(입력 방식, 등급별 점수)를 찾지 못했습니다.')
  same(
    criteriaRows
      .filter((record) => record['유형'].value === '정성')
      .map((record) => [record['평가항목'].value, record['입력 방식'].value, ...GRADE_LEVELS.map((grade) => String(record[grade.label].value))]),
    QUAL_ITEMS.map((item) => [item.name, METHOD_LABELS[item.method], ...GRADE_LEVELS.map((_, gradeIndex) => item.gradeScores?.[gradeIndex] ?? '-')]),
    '결과보고서 엑셀의 평가항목 표에 문항별 입력 방식과 등급별 점수가 있음(직접 입력 문항은 -)',
  )
  check(reportText.includes(DEPARTMENT), '결과보고서 엑셀에 발주부서가 있음')
  check(!reportText.includes('미확정'), '확정 후 결과보고서 엑셀에 "미확정" 표시가 없음')
  check(VENDORS.every((vendor) => reportText.replace(/,/g, '').includes(String(vendor.bidPrice)) || reportTextHasNumber(reportFile.workbook, vendor.bidPrice)), '결과보고서 엑셀의 가격 계산 과정에 업체별 입찰가격이 있음')

  // ---- 9. 부서 범위
  step('다른 부서의 부서관리자(dept1)에게는 이 사업이 보이지 않는다')
  await checkOtherDepartment(context, projectId)

  step('전체관리자에게는 모든 부서의 사업이 보인다')
  currentPage = adminPage
  await menuLink(adminPage, '평가사업').click()
  const adminRow = adminPage.locator('table tbody tr', { hasText: PROJECT.code })
  await adminRow.waitFor()
  const adminRowText = clean(await adminRow.innerText())
  check(
    adminRowText.includes(DEPARTMENT) && adminRowText.includes('확정') && (await adminPage.locator('table a[href^="/admin/projects/"]').count()) === 2,
    '전체관리자의 사업 목록에 시연 사업과 새 사업 2건, 새 사업의 발주부서와 상태 표시',
    adminRowText,
  )
  await context.close()
}

function reportTextHasNumber(workbook, number) {
  let found = false
  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cellValue(cell) === number) found = true
      }),
    )
  })
  return found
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
      const file = path.join(ARTIFACTS_DIR, `full-flow-failure-step${String(stepNo).padStart(2, '0')}.png`)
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
