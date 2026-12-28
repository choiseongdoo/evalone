/**
 * 화면 사이의 간단한 알림 통로(같은 탭 안).
 * - 자료 변경: 저장·삭제 같은 동작이 끝나면 알리고, useApiQuery가 듣고 다시 불러온다.
 * - 로그인 만료: API가 UNAUTHENTICATED를 돌려주면 알리고, AuthProvider가 듣고 로그인 화면으로 보낸다.
 * 사용 예: notifyDataChanged()
 */
type Listener = () => void

function createChannel() {
  const listeners = new Set<Listener>()
  return {
    emit() {
      Array.from(listeners).forEach((listener) => listener())
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const dataChanged = createChannel()
const unauthenticated = createChannel()

/** 자료가 바뀌었음을 알린다. 열려 있는 useApiQuery가 모두 다시 불러온다. */
export function notifyDataChanged(): void {
  dataChanged.emit()
}

export function onLocalDataChanged(listener: Listener): () => void {
  return dataChanged.subscribe(listener)
}

/** 로그인이 풀렸음을 알린다. */
export function notifyUnauthenticated(): void {
  unauthenticated.emit()
}

export function onUnauthenticated(listener: Listener): () => void {
  return unauthenticated.subscribe(listener)
}
