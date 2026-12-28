/** 사용 예: const toast = useToast(); toast.success('저장했습니다.'); toast.error('저장하지 못했습니다. 다시 시도해 주세요.') */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from './cx'

export type ToastTone = 'info' | 'success' | 'error'

export interface ToastApi {
  /** 알림을 띄운다. 오류는 7초, 그 밖은 4초 뒤에 사라진다. */
  show: (message: string, tone?: ToastTone) => void
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
}

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

const ToastContext = createContext<ToastApi | null>(null)

const DURATION_MS: Record<ToastTone, number> = { info: 4000, success: 4000, error: 7000 }
const MAX_TOASTS = 4

/** 알림이 그려지는 자리. 앱의 가장 바깥(UiProviders)에 한 번 둔다. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer !== undefined) clearTimeout(timer)
    timers.current.delete(id)
    setItems((list) => list.filter((item) => item.id !== id))
  }, [])

  const show = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = nextId.current++
      setItems((list) => [...list, { id, message, tone }].slice(-MAX_TOASTS))
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), DURATION_MS[tone]),
      )
    },
    [dismiss],
  )

  useEffect(() => {
    const map = timers.current
    return () => {
      map.forEach((timer) => clearTimeout(timer))
      map.clear()
    }
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message) => show(message, 'success'),
      error: (message) => show(message, 'error'),
      info: (message) => show(message, 'info'),
    }),
    [show],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="ui-toast-region" role="region" aria-label="알림">
          {items.map((item) => (
            <div
              key={item.id}
              className={cx('ui-toast', `ui-toast--${item.tone}`)}
              role={item.tone === 'error' ? 'alert' : 'status'}
            >
              <span className="ui-toast__message">{item.message}</span>
              <button type="button" className="ui-toast__close" aria-label="알림 닫기" onClick={() => dismiss(item.id)}>
                <span aria-hidden="true">×</span>
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const toast = useContext(ToastContext)
  if (!toast) {
    throw new Error('useToast는 <UiProviders>(또는 <ToastProvider>) 안에서만 쓸 수 있습니다.')
  }
  return toast
}
