/**
 * 화면이 쓰는 API 진입점. 화면 코드는 여기와 ./contract 만 import한다.
 * 2단계 프로토타입에서는 브라우저 안에서 도는 mock 구현을 쓴다.
 * 3단계에서 이 파일만 HTTP 구현으로 바꾼다.
 */
import { createMockApi, demoAccounts, demoScenarios, resetDemoData } from '../mock'
import type { Api } from './contract'

export const api: Api = createMockApi()

/** 프로토타입 전용: 로그인 화면의 시연용 계정 목록과 시연 자료 초기화. 3단계에서 없앤다. */
export const demo = { accounts: demoAccounts, scenarios: demoScenarios, reset: resetDemoData }

export * from './contract'
