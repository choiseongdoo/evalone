/**
 * 평가위원 사업 화면(E-02 ~ E-07)이 EvalProjectLayout에서 받는 자료.
 * 사용 예: const { view, projectId, setView, reload } = useEvalProject()
 */
import { useOutletContext } from 'react-router'
import type { MyProjectView } from '../../api'
import type { Id } from '../../domain/types'

export interface EvalProjectContext {
  projectId: Id
  /** 내가 이 사업에서 보는 전부(내 평가만 들어 있다) */
  view: MyProjectView
  /** 저장 API가 돌려준 최신 자료를 바로 반영한다(다시 불러오기를 기다리지 않는다) */
  setView: (view: MyProjectView) => void
  /** 서버에서 다시 불러온다. 끝나면 resolve된다. */
  reload: () => Promise<void>
}

export function useEvalProject(): EvalProjectContext {
  return useOutletContext<EvalProjectContext>()
}
