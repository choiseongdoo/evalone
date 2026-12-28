/**
 * 디자인 토큰 검사.
 * - 화면에 실제로 함께 쓰는 색 조합이 명도 대비 기준(WCAG 2.1 AA)을 지키는가
 * - 공통 스타일에 토큰 밖의 색이 남아 있지 않은가
 * - 저장소 루트의 DESIGN.md 표가 토큰과 같은 값을 적고 있는가
 */
import { describe, expect, it, vi } from 'vitest'

// vitest는 CSS를 import하면(?raw도) 빈 문자열을 준다. 그래서 파일을 직접 읽는다. 경로는 frontend/ 기준이다.
const { readdirSync, readFileSync } = await vi.importActual<{
  readdirSync(path: string, options: { recursive: true }): string[]
  readFileSync(path: string, encoding: 'utf8'): string
}>('node:fs')
const read = (path: string) => readFileSync(path, 'utf8')

const tokensCss = read('src/styles/tokens.css')
const base = read('src/styles/base.css')
const components = read('src/styles/components.css')
const layout = read('src/styles/layout.css')
const print = read('src/styles/print.css')
const design = read('../DESIGN.md')
/** 화면별 스타일(src/features, src/app 등). 공통 스타일과 같은 규칙을 지킨다. */
const screenStyles = readdirSync('src', { recursive: true })
  .map((path) => path.replace(/\\/g, '/'))
  .filter((path) => path.endsWith('.css') && !path.startsWith('styles/'))
  .map((path) => [path, read(`src/${path}`)] as const)

type Tokens = Record<string, string>

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** 선택자 하나의 선언을 읽는다. */
function declarations(selector: string): Tokens {
  const css = withoutComments(tokensCss)
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`tokens.css에 ${selector} 규칙이 없습니다.`)
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim().replace(/\s+/g, ' ')]),
  )
}

const root = declarations(':root')
const evalScope = { ...root, ...declarations(":root[data-scope='eval']") }

/** var() 참조를 풀어 #rrggbb로 돌려준다. */
function color(name: string): string {
  const value = root[`--color-${name}`]
  if (value === undefined) throw new Error(`--color-${name} 토큰이 없습니다.`)
  const reference = /^var\(--color-([\w-]+)\)$/.exec(value)
  if (reference) return color(reference[1]!)
  if (!/^#[0-9a-f]{6}$/.test(value)) throw new Error(`--color-${name}: ${value}는 #rrggbb가 아닙니다.`)
  return value
}

/** WCAG 2.1의 상대 휘도 */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

const SURFACES = ['bg', 'surface', 'surface-alt', 'surface-sunken']
const on = (backgrounds: string[], ...foregrounds: string[]): [string, string][] =>
  foregrounds.flatMap((fg) => backgrounds.map((bg): [string, string] => [fg, bg]))

/** [글자, 바탕] — 4.5:1 이상 */
const TEXT_PAIRS: [string, string][] = [
  ...on([...SURFACES, 'primary-soft', 'warning-soft', 'danger-soft', 'info-soft', 'success-soft', 'neutral-soft'], 'text', 'text-muted'),
  ...on([...SURFACES, 'primary-soft'], 'primary', 'primary-hover'),
  ...on([...SURFACES, 'success-soft'], 'success'),
  ...on([...SURFACES, 'warning-soft'], 'warning'),
  ...on([...SURFACES, 'danger-soft', 'warning-soft'], 'danger'),
  ...on([...SURFACES, 'info-soft'], 'info'),
  ...on(['surface'], 'text-placeholder'),
  // 버튼, 고른 등급, 점검·안내문의 기호
  ...on(['primary', 'primary-hover', 'danger', 'danger-hover', 'success', 'info', 'brand-gray'], 'text-inverse'),
  ...on(['brand-yellow'], 'text'),
  // 왼쪽 메뉴와 로그인 화면 머리
  ...on(['sidebar-bg', 'sidebar-hover-bg'], 'sidebar-text', 'sidebar-text-muted'),
  ...on(['sidebar-active-bg', 'sidebar-hover-bg'], 'sidebar-active-text'),
  ...on(['sidebar-bg'], 'text-inverse'),
  // 인쇄물
  ...on(['print-paper', 'print-head-bg'], 'print-text', 'print-text-muted'),
]

/** [테두리·표시, 닿는 바탕] — 3:1 이상 */
const GRAPHIC_PAIRS: [string, string][] = [
  ...on(['surface', 'bg'], 'border-strong', 'primary', 'success', 'danger', 'info'),
  ...on([...SURFACES, 'primary-soft', 'warning-soft'], 'focus'),
  ...on(['sidebar-bg', 'sidebar-active-bg'], 'focus-inverse'),
  ...on(['sidebar-active-bg'], 'sidebar-active-mark'),
  ...on(['surface'], 'brand'),
]

describe('명도 대비', () => {
  it('계산식이 기준값과 맞는다', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#00a664', '#ffffff')).toBeCloseTo(3.16, 2)
    expect(contrast('#595757', '#ffffff')).toBeCloseTo(7.18, 2)
  })

  it.each(TEXT_PAIRS)('글자 %s / 바탕 %s 는 4.5:1 이상', (fg, bg) => {
    expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(GRAPHIC_PAIRS)('표시 %s / 바탕 %s 는 3:1 이상', (fg, bg) => {
    expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(3)
  })
})

describe('울산대학교 전용색상', () => {
  it('공식 색상 이미지에서 잰 값을 쓴다', () => {
    expect([color('brand'), color('brand-gray'), color('brand-yellow')]).toEqual(['#00a664', '#595757', '#d3a100'])
  })

  it('공통 스타일은 대비가 모자라는 UOU Green과 UOU Yellow를 글자색으로 쓰지 않는다', () => {
    for (const css of [base, components, layout, print]) {
      expect(withoutComments(css)).not.toMatch(/(?<![\w-])color:\s*var\(--color-brand(-yellow)?\)/)
    }
  })
})

describe('토큰만 쓴다', () => {
  it.each([
    ['base.css', base],
    ['components.css', components],
    ['layout.css', layout],
    ['print.css', print],
  ])('%s에 색을 직접 적지 않는다', (_name, css) => {
    // 파일을 제대로 읽었는지부터 본다. 빈 문자열이면 아래 검사가 늘 통과한다.
    expect(css.length).toBeGreaterThan(500)
    expect(withoutComments(css).match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\([^)]*\)/gi) ?? []).toEqual([])
  })

  it('화면별 스타일에도 색을 직접 적지 않고, 정의된 변수만 쓴다', () => {
    expect(screenStyles.length).toBeGreaterThan(4)
    for (const [path, css] of screenStyles) {
      expect(css.length, path).toBeGreaterThan(100)
      expect(withoutComments(css).match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\([^)]*\)/gi) ?? [], path).toEqual([])
      const used = [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!)
      const own = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)
      expect(used.filter((name) => !(name in root) && !own.includes(name)), path).toEqual([])
    }
  })

  it('공통 스타일이 쓰는 변수는 모두 정의되어 있다', () => {
    const used = [base, components, layout, print].flatMap((css) => [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!))
    expect([...new Set(used)].filter((name) => !(name in root))).toEqual([])
  })
})

describe('평가위원 화면 크기', () => {
  it('버튼과 입력란은 48px 이상, 글씨는 18px 이상이다', () => {
    for (const name of ['--control-height', '--control-height-sm', '--control-height-lg']) {
      expect(parseFloat(evalScope[name]!)).toBeGreaterThanOrEqual(48)
    }
    const basePx = parseFloat(evalScope['--font-size-base']!)
    expect(basePx).toBeGreaterThanOrEqual(18)
    for (const name of ['--font-size-sm', '--font-size-xs', '--font-size-table']) {
      expect(evalScope[name]).toMatch(/rem$/)
      expect(parseFloat(evalScope[name]!) * basePx).toBeGreaterThanOrEqual(18)
    }
  })
})

describe('DESIGN.md', () => {
  /** 표의 줄: | `--이름` | `값` | … (평가위원 값이 다르면 셋째 칸에 적는다) */
  const rows = [...design.matchAll(/^\| `(--[\w-]+)` \| `([^`]+)` \|(?: `([^`]+)` \|)?/gm)]

  it('적힌 값이 토큰과 같다', () => {
    expect(rows.length).toBeGreaterThan(0)
    for (const [, name, value, evalValue] of rows) {
      expect(`${name}: ${value}`).toBe(`${name}: ${root[name!]}`)
      if (evalValue !== undefined) expect(`${name}(평가위원): ${evalValue}`).toBe(`${name}(평가위원): ${evalScope[name!]}`)
    }
  })

  it('색 토큰을 빠짐없이 적는다', () => {
    const documented = new Set(rows.map((row) => row[1]))
    expect(Object.keys(root).filter((name) => name.startsWith('--color-') && !documented.has(name))).toEqual([])
  })

  it('대비 실측표의 수가 계산값과 같다', () => {
    // | `#전경` | `#바탕` | 3.16 | …
    const measured = [...design.matchAll(/^\| `(#[0-9A-Fa-f]{6})` \| `(#[0-9A-Fa-f]{6})` \| ([\d.]+) \|/gm)]
    expect(measured.length).toBeGreaterThan(0)
    for (const [, fg, bg, ratio] of measured) {
      expect(`${fg} ${bg} ${contrast(fg!, bg!).toFixed(2)}`).toBe(`${fg} ${bg} ${ratio}`)
    }
  })
})
