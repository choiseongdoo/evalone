/**
 * 평가위원 사업 화면(E-02 ~ E-07)이 EvalProjectLayout에서 받는 자료.
 * 사용 예: const { view, projectId, setView, reload, saveLine } = useEvalProject()
 */
import { useOutletContext } from 'react-router'
import type { MyProjectView } from '../../api'
import type { Id } from '../../domain/types'
import type { SaveLine } from './saveLine'

export interface EvalProjectContext {
  projectId: Id
  /** 내가 이 사업에서 보는 전부(내 평가만 들어 있다) */
  view: MyProjectView
  /** 저장 API가 돌려준 최신 자료를 바로 반영한다(다시 불러오기를 기다리지 않는다) */
  setView: (view: MyProjectView) => void
  /** 서버에서 다시 불러온다. 끝나면 resolve된다. */
  reload: () => Promise<void>
  /** 이 사업의 저장 줄. 화면을 오가도 하나를 이어 쓴다. */
  saveLine: SaveLine<MyProjectView>
  /**
   * 단계 표시줄이나 목록 링크로 이 화면을 떠나려 할 때 물어볼 함수를 둔다(없애려면 null).
   * true를 돌려주면 옮겨 가지 않는다.
   */
  setLeaveGuard: (guard: (() => boolean) | null) => void
}

export function useEvalProject(): EvalProjectContext {
  return useOutletContext<EvalProjectContext>()
}
