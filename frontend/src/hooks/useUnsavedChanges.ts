/**
 * 저장하지 않은 변경을 등록해 두는 훅. 등록된 것이 하나라도 있으면
 * - 다른 화면으로 갈 때(탭, 메뉴, 뒤로가기)는 app/UnsavedChangesGuard가 확인 창을 띄우고,
 * - 새로고침하거나 창을 닫을 때는 브라우저가 확인을 묻는다.
 * 한 화면에 여러 구역이 있어도 확인은 한 번만 뜬다.
 *
 * 사용 예:
 *   const unsaved = useUnsavedChanges(draft.dirty)
 *   if (!unsaved.release()) navigate(next)  // 저장에 성공한 뒤 곧바로 다른 화면으로 옮길 때
 *   await confirm(DISCARD_ON_CLOSE)         // 창이나 구역을 닫는 버튼
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ConfirmOptions } from '../ui/ConfirmDialog'

const DISCARD: ConfirmOptions = { title: '', cancelLabel: '계속 편집', tone: 'danger' }

/** 편집 창이나 구역을 닫을 때의 확인 */
export const DISCARD_ON_CLOSE: ConfirmOptions = {
  ...DISCARD,
  title: '편집 닫기',
  message: '저장하지 않은 내용이 사라집니다. 닫을까요?',
  confirmLabel: '저장하지 않고 닫기',
}

/** 다른 화면으로 옮길 때의 확인 */
export const DISCARD_ON_LEAVE: ConfirmOptions = {
  ...DISCARD,
  title: '화면 이동',
  message: '저장하지 않은 내용이 사라집니다. 이동할까요?',
  confirmLabel: '저장하지 않고 이동',
}

const sources = new Set<object>()

/** 버리기로 한 변경과 그때 있던 화면의 주소. 그 화면이 사라지면 비워진다. */
const discarded = new Set<object>()
let discardedAt: string | null = null

/** 이동 확인이 떠 있는 동안에만 있다. 기다리던 이동을 이어 간다. */
let resumeLeave: (() => void) | null = null

/** 이 시각 전에는 브라우저의 확인을 묻지 않는다. */
let quietUntil = 0

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (Date.now() < quietUntil) return
  event.preventDefault()
}

/**
 * mailto 링크의 onClick에 붙인다. 화면은 그대로 남는데도 Chrome이 화면을 떠날 때와 같은 확인을 묻는 것을 막는다.
 * 링크를 누른 직후에만 듣고, 화면 이동과 그 뒤의 새로고침은 그대로 확인받는다.
 */
export function allowExternalAppLink(): void {
  quietUntil = Date.now() + 500
}

function add(source: object): void {
  if (sources.size === 0) window.addEventListener('beforeunload', onBeforeUnload)
  sources.add(source)
}

function remove(source: object): void {
  discarded.delete(source)
  if (!sources.delete(source) || sources.size > 0) return
  window.removeEventListener('beforeunload', onBeforeUnload)
  // 같은 렌더에서 다른 구역이 이어 등록할 수 있으므로 끝난 뒤에 본다.
  queueMicrotask(resumeIfSaved)
}

function resumeIfSaved(): boolean {
  if (sources.size > 0 || resumeLeave === null) return false
  const resume = resumeLeave
  resumeLeave = null
  resume()
  return true
}

/**
 * 이동 확인을 띄운 동안 등록해 둔다. 변경이 모두 저장되어 물을 것이 없어지면 resume을 한 번 부른다.
 * 사용자가 버리기로 했거나 로그인이 풀려 버린 경우(discardUnsavedChanges)에는 부르지 않는다. 등록을 푸는 함수를 돌려준다.
 */
export function onSavedWhileLeaving(resume: () => void): () => void {
  resumeLeave = resume
  return () => {
    if (resumeLeave === resume) resumeLeave = null
  }
}

export function hasUnsavedChanges(): boolean {
  return sources.size > 0
}

/**
 * 모두 버린다. 이동을 확인받았거나, 로그아웃하거나 로그인이 풀려 화면이 사라질 때 쓴다.
 * at: 떠나는 화면의 주소. 다음 화면을 불러오기 전에 이 주소로 돌아오면 restoreUnsavedChanges로 되살린다.
 */
export function discardUnsavedChanges(at: string | null = null): void {
  discardedAt = at
  resumeLeave = null
  for (const source of [...sources]) {
    remove(source)
    discarded.add(source)
  }
}

/** 버린 화면이 사라지기 전에 그 주소로 돌아왔으면, 입력이 화면에 그대로 있으므로 다시 묻게 한다. */
export function restoreUnsavedChanges(at: string): void {
  if (at !== discardedAt) return
  for (const source of [...discarded]) {
    discarded.delete(source)
    add(source)
  }
}

export interface UnsavedChanges {
  /**
   * 지금의 변경을 더는 묻지 않게 한다. 사용자가 이미 다른 곳으로 가는 중이면 true를 돌려주므로 따로 이동시키지 않는다.
   * (이동 확인이 떠 있었으면 가려던 곳으로 보낸다. 이동을 확인받았거나 화면이 이미 사라졌을 때도 true다.)
   */
  release: () => boolean
}

export function useUnsavedChanges(dirty: boolean): UnsavedChanges {
  const [source] = useState(() => ({}))
  // 화면이 바뀐 것을 본 사용자가 곧바로 눌러도 맞게 판단하도록 그리기 전에 등록한다.
  useLayoutEffect(() => {
    if (!dirty) return
    add(source)
    return () => remove(source)
  }, [dirty, source])
  const gone = useRef(false)
  const shownAt = useRef('')
  useLayoutEffect(() => {
    gone.current = false
    shownAt.current = window.location.pathname
    return () => {
      gone.current = true
    }
  }, [])
  const release = useCallback(() => {
    // 다음 화면을 불러오는 동안에는 주소만 바뀌고 앞 화면이 남아 있으므로 주소도 본다.
    const leaving = gone.current || discarded.has(source) || window.location.pathname !== shownAt.current
    remove(source)
    return resumeIfSaved() || leaving
  }, [source])
  return useMemo(() => ({ release }), [release])
}
