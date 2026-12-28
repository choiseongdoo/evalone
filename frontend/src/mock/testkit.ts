/**
 * mock API 테스트용 도구. 메모리 저장소와 고정 시각으로 "브라우저 한 대"를 만들고,
 * 탭마다 다른 사용자로 로그인한 API를 내준다. 화면 코드에서는 쓰지 않는다.
 */
import { ApiError } from '../api/contract'
import type { Api, ApiErrorCode } from '../api/contract'
import { createMemoryFileStore } from './files'
import { createMockApi, seedDemoData } from './index'
import type { DemoScenarioKey } from './index'
import { DEMO_PASSWORD } from './seed'
import { createMemoryStorage, loadDb } from './store'
import type { Db } from './store'

export interface TestBrowser {
  /** 새 탭(로그인하지 않은 상태) */
  tab(): Api
  /** 새 탭을 열고 시연 계정으로 로그인한다. */
  as(loginId: string): Promise<Api>
  /** 저장된 자료를 그대로 읽는다(검증용). */
  db(): Db
  storage: ReturnType<typeof createMemoryStorage>
}

/** 시나리오의 샘플 자료가 들어 있는 브라우저 한 대. 시각은 호출마다 1초씩 흐른다. */
export async function openBrowser(scenario: DemoScenarioKey): Promise<TestBrowser> {
  const storage = createMemoryStorage()
  const fileStore = createMemoryFileStore()
  let clock = Date.parse('2027-01-12T01:00:00.000Z')
  const now = (): Date => {
    clock += 1000
    return new Date(clock)
  }
  await seedDemoData(scenario, { storage, fileStore, now })
  const tab = (): Api =>
    createMockApi({
      storage,
      sessionStorage: createMemoryStorage(),
      fileStore,
      now,
      delayMs: false,
      createObjectUrl: () => 'blob:test',
      subscribeExternalChanges: () => () => undefined,
    })
  return {
    tab,
    async as(loginId) {
      const api = tab()
      await api.login(loginId, DEMO_PASSWORD)
      return api
    },
    db: () => loadDb(storage),
    storage,
  }
}

/** 약속이 ApiError(code)로 실패하는지 확인하고 그 오류를 돌려준다. */
export async function expectApiError(promise: Promise<unknown>, code: ApiErrorCode): Promise<ApiError> {
  let caught: unknown = null
  try {
    await promise
  } catch (error) {
    caught = error
  }
  if (!(caught instanceof ApiError)) {
    throw new Error(`ApiError(${code})가 나야 하는데 ${caught === null ? '성공했습니다' : `다른 오류가 났습니다: ${String(caught)}`}`)
  }
  if (caught.code !== code) {
    throw new Error(`ApiError(${code})가 나야 하는데 ${caught.code}가 났습니다: ${caught.message}`)
  }
  return caught
}
