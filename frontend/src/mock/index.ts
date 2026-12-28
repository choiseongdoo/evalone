/**
 * 브라우저 안에서 도는 API 구현(프로토타입 전용). src/api/contract.ts의 Api를 구현하며,
 * 3단계의 서버가 할 권한 검사와 업무 규칙 검사를 대신한다.
 *
 * - 자료: localStorage의 한 키(evalone:db:v1). 호출마다 다시 읽어 다른 탭의 변경을 본다.
 * - 로그인 세션: sessionStorage. 탭마다 다른 사용자로 로그인할 수 있다.
 * - 제안서 파일 본문: IndexedDB(없으면 메모리).
 *
 * 브라우저 안의 검사이므로 보안 경계가 아니다. 실제 보안은 3단계의 서버가 맡는다.
 * 화면 코드는 이 폴더를 직접 import하지 않고 src/api를 거친다.
 */
import type { Api } from '../api/contract'
import { createAuthApi, createMasterApi } from './authApi'
import { createCtx } from './core'
import { blobToDataUrl } from './crypto'
import { createEvaluatorApi } from './evaluatorApi'
import { createDefaultFileStore } from './files'
import type { FileStore } from './files'
import { createParticipantApi } from './participantApi'
import { createProjectApi } from './projectApi'
import { createChangeRequestApi, createReportApi, createResultApi } from './resultApi'
import { buildSeed, demoAccounts, demoScenarios } from './seed'
import type { DemoAccount, DemoScenario, DemoScenarioKey } from './seed'
import { DB_KEY, createMemoryStorage, hasDb, replaceDb, subscribeLocalChanges } from './store'
import type { KeyValueStore } from './store'

export { demoAccounts, demoScenarios }
export type { DemoAccount, DemoScenario, DemoScenarioKey }

export interface MockApiOptions {
  /** 전체 자료를 두는 곳. 기본은 localStorage */
  storage?: KeyValueStore
  /** 로그인 세션을 두는 곳. 기본은 sessionStorage */
  sessionStorage?: KeyValueStore
  /** 제안서 파일 본문을 두는 곳. 기본은 IndexedDB */
  fileStore?: FileStore
  /** 현재 시각. 기본은 new Date() */
  now?: () => Date
  /** 호출마다 넣는 지연(ms)의 범위. false면 지연하지 않는다. 기본은 [30, 80] */
  delayMs?: false | [number, number]
  /** 저장소가 비어 있을 때 채울 시나리오. 기본은 IN_PROGRESS */
  initialScenario?: DemoScenarioKey
  /** 파일을 새 창에서 열 수 있는 주소로 바꾼다. 기본은 URL.createObjectURL */
  createObjectUrl?: (blob: Blob) => string
  /** 다른 탭의 변경 알림을 받는다. 기본은 window의 storage 이벤트 */
  subscribeExternalChanges?: (listener: () => void) => () => void
}

// 브라우저 기본 저장소. localStorage를 쓸 수 없는 환경(차단, 테스트)에서는 메모리로 대신한다.
let fallbackLocal: KeyValueStore | null = null
let fallbackSession: KeyValueStore | null = null
let sharedFiles: FileStore | null = null

function browserStorage(kind: 'localStorage' | 'sessionStorage'): KeyValueStore {
  try {
    const storage = (globalThis as { localStorage?: Storage; sessionStorage?: Storage })[kind]
    if (storage !== undefined && storage !== null && typeof storage.getItem === 'function') return storage
  } catch {
    // 접근이 막힌 경우 아래의 메모리 저장소를 쓴다.
  }
  if (kind === 'localStorage') return (fallbackLocal ??= createMemoryStorage())
  return (fallbackSession ??= createMemoryStorage())
}

function defaultFileStore(): FileStore {
  return (sharedFiles ??= createDefaultFileStore())
}

/** 열어 준 주소를 이 시간 뒤에 거둔다(이미 열린 창에는 영향이 없다). */
const OBJECT_URL_LIFETIME_MS = 10 * 60_000

async function defaultToUrl(blob: Blob): Promise<string> {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob)
    setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_LIFETIME_MS)
    return url
  }
  return blobToDataUrl(blob)
}

function subscribeStorageEvent(storage: KeyValueStore, listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => undefined
  const handler = (event: StorageEvent): void => {
    // key가 null이면 저장소 전체가 비워진 것이다.
    if (event.storageArea !== null && event.storageArea !== storage) return
    if (event.key === null || event.key === DB_KEY) listener()
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}

/** 저장소에 시나리오의 샘플 자료를 채운다(이미 있던 자료와 파일은 지운다). */
export async function seedDemoData(
  scenario: DemoScenarioKey,
  target: { storage: KeyValueStore; fileStore: FileStore; now?: () => Date },
): Promise<void> {
  const seed = await buildSeed(scenario, (target.now ?? (() => new Date()))())
  await target.fileStore.clear()
  for (const file of seed.files) await target.fileStore.put(file.key, file.blob)
  replaceDb(target.storage, seed.db)
}

/** 저장된 자료를 지우고 고른 시나리오의 샘플 자료로 다시 채운다. 로그인 세션은 그대로 둔다. */
export async function resetDemoData(scenario: DemoScenarioKey): Promise<void> {
  if (!demoScenarios.some((item) => item.key === scenario)) throw new Error(`알 수 없는 시나리오입니다: ${String(scenario)}`)
  await seedDemoData(scenario, { storage: browserStorage('localStorage'), fileStore: defaultFileStore() })
}

/**
 * API 구현을 만든다. 인자 없이 부르면 브라우저 기본값(localStorage, sessionStorage, IndexedDB, 현재 시각)으로 동작한다.
 * 테스트에서는 메모리 저장소와 고정 시각을 넣고 지연을 끈다.
 */
export function createMockApi(options: MockApiOptions = {}): Api {
  const storage = options.storage ?? browserStorage('localStorage')
  const session = options.sessionStorage ?? browserStorage('sessionStorage')
  // 기본 파일 저장소는 처음 쓸 때 IndexedDB를 연다. 만들 때는 아무것도 열지 않는다.
  const files = options.fileStore ?? defaultFileStore()
  const now = options.now ?? (() => new Date())
  const createObjectUrl = options.createObjectUrl

  const ctx = createCtx({
    storage,
    session,
    files,
    now,
    toUrl: createObjectUrl ? async (blob) => createObjectUrl(blob) : defaultToUrl,
  })

  // 저장소가 비어 있으면 처음 호출 때 샘플 자료를 채운다.
  let seeding: Promise<void> | null = null
  async function ready(): Promise<void> {
    if (hasDb(storage)) return
    seeding ??= seedDemoData(options.initialScenario ?? 'IN_PROGRESS', {
      storage,
      fileStore: files,
      now,
    }).finally(() => {
      seeding = null
    })
    await seeding
  }

  const delayRange = options.delayMs === undefined ? ([30, 80] as [number, number]) : options.delayMs
  async function delay(): Promise<void> {
    if (delayRange === false) return
    const [min, max] = delayRange
    await new Promise((resolve) => setTimeout(resolve, min + Math.random() * Math.max(0, max - min)))
  }

  const implementation = {
    ...createAuthApi(ctx),
    ...createMasterApi(ctx),
    ...createProjectApi(ctx),
    ...createParticipantApi(ctx),
    ...createResultApi(ctx),
    ...createChangeRequestApi(ctx),
    ...createReportApi(ctx),
    ...createEvaluatorApi(ctx),
  }

  // 모든 호출 앞에 "자료 준비"와 지연을 넣는다(서버 왕복의 대역).
  const wrapped: Record<string, unknown> = {}
  for (const [name, method] of Object.entries(implementation)) {
    const call = method as (...args: unknown[]) => Promise<unknown>
    wrapped[name] = async (...args: unknown[]) => {
      await ready()
      await delay()
      return call(...args)
    }
  }

  const api = wrapped as unknown as Omit<Api, 'onDataChanged'>
  return {
    ...api,
    onDataChanged(listener) {
      // 같은 탭의 변경과 다른 탭의 변경(storage 이벤트)을 모두 전한다.
      const offLocal = subscribeLocalChanges(storage, listener)
      const offExternal = options.subscribeExternalChanges
        ? options.subscribeExternalChanges(listener)
        : subscribeStorageEvent(storage, listener)
      return () => {
        offLocal()
        offExternal()
      }
    },
  }
}
