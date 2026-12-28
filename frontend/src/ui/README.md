# 화면 공통 부품 사용법 (src/ui, src/hooks, src/app)

화면 담당이 읽는 문서다. 화면은 아래 세 곳에서 가져다 쓴다.

```ts
import { Button, Card, Field, TextInput, useConfirm, useToast, formatScore } from '../../ui'
import { useApiQuery, useRunAction } from '../../hooks'
import { paths, useAuth, useProjectContext } from '../../app'
import { api } from '../../api'
```

스타일은 `src/styles`의 일반 CSS다(`main.tsx`에서 한 번 불러온다). 색·글자 크기·간격은 `tokens.css`의 CSS 변수(`var(--color-primary)`, `var(--space-4)` 등)를 쓰고 값을 직접 적지 않는다. **어떤 색과 부품을 언제 쓰는지는 저장소 루트의 `DESIGN.md`를 따른다.** 특히 `--color-brand`(UOU Green)와 `--color-brand-yellow`는 글자색으로 쓰지 않는다. 글자와 버튼에는 `--color-primary`를 쓴다.

## 1. 꼭 알아둘 것

- **알림과 확인 창은 Provider가 필요하다.** `useToast`, `useConfirm`, `useRunAction`, `useApiMutation`은 `<UiProviders>` 안에서만 동작한다. 앱은 이미 감싸져 있다. 컴포넌트 테스트에서는 `render(<UiProviders><MemoryRouter>...</MemoryRouter></UiProviders>)`로 감싼다.
- **`src/api`는 불러오는 순간 구현을 만든다.** 테스트에서 화면을 그릴 때는 `vi.mock('../../api', ...)`로 가짜를 넣는다(`src/app/guards.test.tsx` 참고). `ApiError`만 필요하면 `../../api/contract`에서 가져온다.
- **테스트 정리.** vitest 설정에 `globals`가 없어 testing-library가 자동으로 정리하지 않는다. 테스트 파일마다 `afterEach(cleanup)`을 넣는다.
- **vitest는 드라이브 문자가 대문자인 경로에서 실행한다.** 작업 디렉터리가 `c:\...`(소문자)이면 모든 테스트가 "Vitest failed to find the runner"로 실패한다. Bash는 `cd /c/RFPSource/evalone/frontend/src && cd ..` 뒤에, PowerShell은 `Set-Location C:\RFPSource\evalone\frontend` 뒤에 실행한다.
- **입력 컴포넌트의 `onChange`는 이벤트가 아니라 값을 받는다.** `<TextInput value={v} onChange={setV} />`
- **저장·삭제 뒤에 직접 다시 불러올 필요가 없다.** `useRunAction`/`useApiMutation`으로 실행한 동작이 성공하면 열려 있는 `useApiQuery`가 모두 다시 불러온다(사업 상세 머리글의 상태 배지 포함).
- **평가위원 화면의 큰 글씨.** `/eval` 아래에서는 `<html data-scope="eval">`이 되어 글씨 18px, 입력란·버튼 48px로 바뀐다. 크기는 `rem`과 `var(--control-height)`로, 작은 글씨는 `var(--font-size-sm)`(도움말), `var(--font-size-xs)`(배지)로 적으면 자동으로 따라간다. 작은 글씨 토큰과 `size="sm"` 버튼도 이 화면에서는 18px, 48px가 된다. 화면에서 px로 글자 크기를 고정하지 않는다.

## 2. src/ui 컴포넌트

| 이름 | 용도 | 주요 props |
|---|---|---|
| `Button` | 버튼 | `variant`: `primary`·`secondary`(기본)·`danger`·`ghost`, `size`: `sm`·`md`·`lg`, `loading`, `block`. 기본 `type="button"` |
| `ButtonLink` | 버튼 모양 링크(화면 이동) | `to`, `variant`, `size`, `target` |
| `Card` | 구역 상자 | `title`, `description`, `actions`, `footer`, `flush`(여백 없음), `headingLevel` |
| `Field` | 라벨 + 도움말 + 오류 | `label`, `hint`, `error`, `required`, `labelHidden`. 안에 입력 컴포넌트 하나를 두면 id와 오류 상태가 연결된다 |
| `TextInput` | 한 줄 입력 | `value: string`, `onChange(value)`, `mono`, `ref`, 그 밖의 input 속성(`type="password"`, `type="datetime-local"` 등) |
| `NumberInput` | 숫자 입력 | `value: number \| null`, `onChange`, `min`, `max`(벗어나면 오류 표시만), `decimals`(기본 2), `suffix`("점", "%") |
| `MoneyInput` | 금액 입력 | `value: number \| null`, `onChange`. 천 단위 쉼표, "원", 한글 읽기(4억 5,000만 원)를 보여준다 |
| `Select` | 선택 상자 | `value`, `onChange(value)`, `options: { value, label, disabled? }[]`, `placeholder`. 숫자 id는 `String(id)`로 |
| `Textarea` | 여러 줄 입력 | `value`, `onChange`, `rows`, `maxLength`(글자 수 표시), `ref` |
| `Checkbox` | 체크박스 | `checked`, `onChange(checked)`, children(문구), `hint` |
| `RadioGroup` | 하나 고르기 | `value: T \| null`, `onChange`, `options: { value, label, description? }[]`, `label`(Field 안이면 생략), `variant="button"`(등급 선택처럼 크게 누르는 모양), `direction` |
| `Table` | 단순한 표 | `columns: { key, header, render(row), align?, width?, nowrap? }[]`, `rows`, `rowKey`, `caption`, `stickyFirstColumn`, `dense`, `empty`, `onRowClick`, `footer`(`<tr>`들) |
| `TableScroll` | 직접 그린 표의 가로 스크롤 틀. 오른쪽에 가려진 열이 있으면 그림자가 생긴다 | `stickyFirstColumn`, `label`. 안에 `<table className="ui-table">`. 칸 정렬은 `is-right`, `is-center`, `is-nowrap` 클래스 |
| `Badge` | 색 배지 | `tone`: `neutral`·`info`·`success`·`warning`·`danger` |
| `StatusBadge` | 상태 코드 배지 | `kind`: `projectStatus`·`evaluationStatus`(`NOT_STARTED` 포함)·`changeRequestStatus`·`participationStatus`·`pledgeState`·`resultVersionStatus`·`negotiationStatus`·`mailStatus`, `value`. 글자만 필요하면 `statusLabel(kind, value)` |
| `Tabs` | 화면 안에서 바꾸는 탭 | `label`, `items: { key, label, disabled? }[]`, `value`, `onChange` |
| `NavTabs` | 주소가 바뀌는 탭 | `label`, `items: { to, label, disabled?, disabledReason? }[]` |
| `Modal` | 가운데 창 | `open`, `title`, `onClose`, `footer`, `size`: `sm`·`md`·`lg`·`xl`, `disableOverlayClose`. 처음 초점을 줄 요소에 `data-autofocus`. 초점이 어디에 있든 Esc로 닫히고, 겹쳐 열리면 맨 위의 창만 닫힌다 |
| `useConfirm` | 확인 창(Promise) | 아래 3장 |
| `useToast` | 알림 | `toast.success(msg)`, `toast.error(msg)`, `toast.info(msg)` |
| `Notice` | 화면에 남는 안내문 | `tone`: `info`·`success`·`warning`·`danger`·`neutral`, `title`, `actions`. 잠긴 이유, 다음 할 일, 오류. 종류를 나타내는 기호(i, ✓, !, ✕)는 스타일이 붙이므로 문구에 따로 넣지 않는다 |
| `EmptyState` | 자료 없음 | `title`, `description`, `action` |
| `Spinner` | 불러오는 중 | `label`, `block`(가운데 한 줄) |
| `QueryView` | 불러오기 상태 분기 | `query`(useApiQuery 결과), children `(data) => ...`. 불러오는 중·오류(다시 시도 버튼)를 대신 그린다 |
| `PageHeader` | 화면 제목(h1) | `title`, `badge`, `description`, `actions`, `back: { to, label }` |
| `CheckList` | 점검 결과 목록 | `items: CheckItem[]`, `failedOnly`, `onGo(item)`, `goLabel` |
| `Stepper` | 단계 표시줄 | `label`, `steps: { key, label, to?, state? }[]`, `current` |
| `BottomBar` | 아래 고정 막대 | `info`(진행 상황 문구), `tone`: `default`·`warning`·`danger`, children(버튼). 화면 내용의 맨 끝에 둔다 |
| `UiProviders` | 알림·확인 창 Provider | 테스트에서 화면을 감쌀 때 |

`Notice`, `QueryView`, `BottomBar`, `StatusBadge`, `ButtonLink`, `NavTabs`, `TableScroll`, `UiProviders`는 요청 목록에 없던 것으로, 틀을 만들면서 필요해 함께 두었다.

### 형식 함수 (`src/ui/format.ts`, `../../ui`에서 함께 export)

| 함수 | 예 |
|---|---|
| `formatDate(iso)` | `2027-03-15` |
| `formatDateTime(iso)` | `2027-03-15 14:02` |
| `formatTime(iso)` | `14:02` |
| `formatDateTimeLong(iso)` | `2027년 3월 15일(월) 14:00` (평가위원 화면) |
| `isoToKstInput(iso)` / `kstInputToIso(text)` | `datetime-local` 입력값(한국 시간) ↔ UTC ISO |
| `formatNumber(n, 최대소수자리=4)` | `1,234,567.5` |
| `formatScore(n, 자릿수, 대체문구='-')` | `formatScore(79.4, 2)` → `79.40`. 자릿수는 사업의 `decimalPlaces` |
| `formatMoney(n)` | `450,000,000원` |
| `formatMoneyKorean(n)` | `4억 5,000만 원` |
| `formatFileSize(bytes)` | `1.5KB` |

날짜·시각은 브라우저 시간대와 관계없이 한국 시간으로 보여준다. 값이 없으면 둘째(또는 셋째) 인자의 대체 문구(기본 `-`)가 나온다.

### 도우미 클래스 (`src/styles/base.css`)

`stack`(세로 쌓기, `stack--sm`, `stack--lg`), `row`(가로 나열, `row--between`, `row--end`), `grow`, `form-grid`(1024px부터 2열, `form-grid--3`, 칸 전체는 `form-grid__full`), `split`(1280px부터 본문 + 340px 요약 패널), `num`(숫자 오른쪽 정렬), `text-muted`, `text-sm`, `text-danger`, `visually-hidden`, `no-print`(인쇄 때 숨김), `print-only`(인쇄 때만 보임), `print-page-break`(쪽 나눔).

인쇄(`@media print`)에서는 메뉴, 위쪽 막대, 모든 `Button`, 탭, 알림, 아래 고정 막대가 숨고 표에 테두리가 생긴다.

## 3. 확인 창과 알림

```tsx
const confirm = useConfirm()
const { run, pending } = useRunAction()

async function exclude() {
  const { confirmed, reason } = await confirm({
    title: '업체 제외',
    message: 'A업체를 평가에서 제외합니다.\n제외하면 집계에서 빠집니다.',
    tone: 'danger',
    confirmLabel: '제외',
    reason: true, // 사유 필수. { label: '검토 의견', required: false, hint, placeholder }도 된다
  })
  if (!confirmed) return
  await run(() => api.excludeProjectVendor(projectVendorId, reason), { successMessage: '제외했습니다.' })
}
```

- `confirm(options)`는 `{ confirmed, reason }`으로 끝난다. 취소·Esc는 `confirmed: false`.
- 사유가 필수면 비워 둔 채(공백만 포함) 확인되지 않고 입력란 아래에 오류가 나온다. `reason`은 앞뒤 공백을 뗀 값이다.
- 제외, 확정, 확정 취소, 승인, 반려처럼 기록이 남는 동작은 `reason`을 쓴다(docs/03-screens.md 3.1).

## 4. src/hooks

### `useApiQuery(fn, deps, options?)`

```tsx
const progress = useApiQuery(() => api.getProgress(projectId), [projectId], { pollMs: 10000 })
return <QueryView query={progress}>{(view) => <ProgressTable view={view} />}</QueryView>
```

- 결과: `{ data, error, loading, reload }`. `data`는 불러오기 전 `undefined`. 다시 불러오는 동안에는 이전 값을 그대로 둔다.
- `deps`가 바뀌면 화면을 비우고 새로 불러온다.
- `api.onDataChanged`(다른 탭 포함)와 같은 탭의 저장 성공, `pollMs` 간격마다 조용히 다시 불러온다. 같은 탭에서 저장하기 전에 읽기 시작한 응답은 버린다.
- `options`: `pollMs`, `enabled`(false면 불러오지 않음), `watch`(false면 변경 알림 무시).
- `UNAUTHENTICATED` 오류가 나면 로그인 화면으로 보낸다.

### `useUnsavedChanges(dirty)`

```tsx
const unsaved = useUnsavedChanges(form !== saved)
if (!unsaved.release()) navigate(next) // 저장에 성공한 뒤 곧바로 다른 화면으로 옮길 때만
```

- `dirty`인 동안 탭·메뉴·뒤로가기에는 확인 창이, 새로고침·닫기에는 브라우저의 확인이 뜬다. 한 화면에서 여러 번 불러도 확인은 한 번이다.
- 이동 확인이 떠 있는 사이에 저장이 끝나 `dirty`가 모두 풀리면 창을 닫고 가려던 화면으로 옮긴다. `release()`는 이렇게 옮겼으면 `true`를 돌려준다.
- 창이나 구역을 닫는 버튼에서는 `await confirm(DISCARD_ON_CLOSE)`로 같은 문구를 쓴다.
- 확인 창은 `src/app/router.tsx`의 라우터에서만 뜬다. `MemoryRouter`로 감싼 컴포넌트 테스트에서는 뜨지 않는다.

### `useRunAction()`

```tsx
const { run, pending } = useRunAction()
const result = await run(() => api.openProject(projectId), { successMessage: '평가를 개시했습니다.' })
if (!result.ok && result.code === 'CHECK_FAILED') setChecks(result.checks) // <CheckList items={checks} />
```

- 예외를 던지지 않는다. 결과는 `{ ok: true, data }` 또는 `{ ok: false, code, message, checks, error }`.
- 실패하면 `ApiError`의 문장을 오류 알림으로 띄운다. `CHECK_FAILED`면 `checks`에 `CheckItem[]`이 담긴다. `ApiError`가 아니면 `code: 'UNKNOWN'`과 일반 문구.
- `options`: `successMessage`, `silentError`(알림 없이 화면이 직접 표시), `notify: false`(자동 저장처럼 잦은 동작에서 다른 조회를 다시 부르지 않음).

### `useApiMutation(fn, options?)`

한 가지 동작을 묶어 둘 때. `{ mutate(...args), pending, checks, error, reset }`. 옵션은 `useRunAction`과 같다.

```tsx
const submit = useApiMutation(() => api.submit(projectId), { successMessage: '최종제출했습니다.' })
// submit.mutate(), submit.pending, <CheckList items={submit.checks} />
```

### 그 밖

- `notifyDataChanged()` — `useRunAction`을 거치지 않고 자료를 바꿨을 때 열려 있는 조회를 다시 부르게 한다.
- `toActionFailure(e)` — 직접 try/catch할 때 예외를 실패 결과 모양으로 바꾼다.

## 5. src/app

| 이름 | 내용 |
|---|---|
| `useAuth()` | `{ user, loading, login, logout, changePassword, refresh }`. `user`는 `SessionUser \| null` |
| `useProjectContext()` | 사업 상세 탭(A-03 ~ A-11) 전용. `{ summary: ProjectSummary, reload }`. `summary.project`가 사업이다 |
| `paths` | 주소 만들기. `paths.admin.project(id, 'criteria')`, `paths.admin.projects`, `paths.eval.project(id, 'review')`, `paths.eval.vendor(id, pvId)`, `paths.eval.home` 등 |
| `homePathFor(role)` | 역할의 첫 화면(`/admin`, `/eval`) |
| `SYSTEM_NAME`, `SYSTEM_SUBTITLE` | 시스템 이름("심사ONE")과 부제("울산대학교 제안서 평가시스템"). 화면에 이름을 직접 적지 않고 이 값을 쓴다 |

화면 파일은 `default export`만 지키면 된다. 경로와 틀은 `src/app/AppRoutes.tsx`가 정한다.

- **관리자 화면** — `AdminLayout`(위쪽 막대 + 왼쪽 메뉴) 안에 그려진다. 화면 맨 위에 `<PageHeader title="..." />`를 둔다. 1024px 미만에서는 메뉴가 접히고 버튼으로 연다.
- **사업 상세 탭** — `ProjectLayout`이 사업명, 상태 배지, 다음에 할 일, 탭을 그린다. 탭 화면은 그 아래 본문만 그리며 `PageHeader`를 쓰지 않는다. 준비(DRAFT) 상태에서 진행현황·집계·순위·변경요청·이력·출력 탭은 비활성이고, 주소로 직접 들어와도 탭 화면 대신 안내가 나온다(탭 화면이 따로 처리하지 않아도 된다).
- **평가위원 화면** — `EvalLayout`(위쪽 막대만, 본문 폭 최대 960px) 안에 그려진다. `/eval/projects/:id/*`는 `pages/eval/EvalProjectLayout`이 단계 표시줄(`Stepper`)과 `<Outlet />`을 그린다. `/eval/projects/:id`로 단계 없이 들어오면 본문이 비어 있으므로 `EvalProjectLayout`이 `step`에 맞는 주소로 보내야 한다. 가장 중요한 버튼은 화면 끝의 `<BottomBar>`에 둔다.
- **역할 가드** — 미로그인은 `/login`, 다른 화면군에 가면 자기 화면군, 비밀번호를 바꿔야 하는 계정은 `/password`로 보낸다. 화면에서 따로 검사하지 않는다(권한은 API가 다시 검사한다).
- 화면이 그리다 예외를 던지면 틀은 남고 본문 자리에 오류 안내가 나온다.
