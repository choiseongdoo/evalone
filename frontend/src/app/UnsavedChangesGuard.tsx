/**
 * 저장하지 않은 변경이 있을 때 다른 화면으로 가면 확인받는다(useUnsavedChanges가 등록한 것을 본다).
 * 확인을 기다리는 사이에 변경이 모두 저장되면 창을 닫고 가려던 곳으로 보낸다.
 * 라우터가 이동을 막을 수 있어야 하므로 router.tsx의 라우터 안에서만 쓴다. 앱에 한 번만 둔다.
 */
import { useLayoutEffect } from 'react'
import { useBlocker, useLocation } from 'react-router'
import {
  DISCARD_ON_LEAVE,
  discardUnsavedChanges,
  hasUnsavedChanges,
  onSavedWhileLeaving,
  restoreUnsavedChanges,
} from '../hooks/useUnsavedChanges'
import { useConfirm, useDismissConfirm } from '../ui/ConfirmDialog'

export function UnsavedChangesGuard() {
  const confirm = useConfirm()
  const dismissConfirm = useDismissConfirm()
  const { pathname } = useLocation()
  // 같은 화면에서 주소 뒤(#, ?)만 바뀌는 것은 입력을 잃지 않으므로 막지 않는다.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (currentLocation.pathname === nextLocation.pathname) return false
    const ask = hasUnsavedChanges()
    if (!ask) restoreUnsavedChanges(nextLocation.pathname)
    return ask
  })

  // 막힌 이동이 다른 이동으로 바뀌면, 그 화면의 변경이 풀리기 전에 정리되도록 그리기 전에 맞춘다.
  useLayoutEffect(() => {
    if (blocker.state !== 'blocked') return
    let current = true
    let answered = false
    const stopWaiting = onSavedWhileLeaving(() => {
      current = false
      answered = true
      dismissConfirm()
      blocker.proceed()
    })
    void confirm(DISCARD_ON_LEAVE).then(({ confirmed }) => {
      answered = true
      if (!current) return
      stopWaiting()
      if (!confirmed) {
        blocker.reset()
        return
      }
      // 다음 화면을 불러오는 동안에는 앞 화면이 남아 있으므로, 한 번 더 묻지 않게 여기서 버린다.
      discardUnsavedChanges(pathname)
      blocker.proceed()
    })
    return () => {
      current = false
      stopWaiting()
      // 막힌 이동이 다른 이동으로 바뀌었으면 물을 것이 없어진 창을 닫는다.
      if (!answered) dismissConfirm()
    }
  }, [blocker, confirm, dismissConfirm, pathname])

  return null
}
