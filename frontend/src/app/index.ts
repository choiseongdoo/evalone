/** 화면이 쓰는 앱 틀의 진입점. 사용법은 src/ui/README.md에 있다. */
export { useAuth } from './authContext'
export type { AuthContextValue } from './authContext'
export { homePathFor, paths } from './paths'
export type { EvalStepKey, ProjectTabKey } from './paths'
export { useProjectContext } from './projectContext'
export type { ProjectContextValue } from './projectContext'
export { SYSTEM_FULL_NAME, SYSTEM_NAME } from './systemName'
export { useUiScope } from './useUiScope'
