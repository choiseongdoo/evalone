/** 사용 예: <Modal open={open} title="평가표" onClose={() => setOpen(false)} size="lg" footer={<Button onClick={() => setOpen(false)}>닫기</Button>}>...</Modal> */
import { useEffect, useId, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from './cx'

export interface ModalProps {
  open: boolean
  title: ReactNode
  /** 닫기 버튼, Esc, 바깥 누르기로 닫을 때 */
  onClose: () => void
  children: ReactNode
  /** 아래쪽 버튼 줄 */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** 바깥을 눌러도 닫히지 않게 한다(입력 중인 내용이 있는 창) */
  disableOverlayClose?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** 창이 겹쳐 열려도 바탕 스크롤 잠금이 풀리지 않게 센다. */
let openCount = 0

/**
 * 가운데에 뜨는 창. 열리면 초점을 창 안으로 옮기고(data-autofocus가 붙은 요소가 있으면 그곳),
 * Tab은 창 안에서만 돌며, 닫히면 열기 전의 자리로 초점을 돌려준다.
 */
export function Modal({ open, title, onClose, children, footer, size = 'md', disableOverlayClose = false }: ModalProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const target = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel
    target?.focus()
    openCount += 1
    document.body.style.overflow = 'hidden'
    return () => {
      openCount -= 1
      if (openCount === 0) document.body.style.overflow = ''
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [open])

  if (!open) return null

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const panel = panelRef.current
    if (!panel) return
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (focusable.length === 0) {
      e.preventDefault()
      panel.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="ui-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !disableOverlayClose) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('ui-modal__panel', size !== 'md' && `ui-modal__panel--${size}`)}
        onKeyDown={handleKeyDown}
      >
        <div className="ui-modal__header">
          <h2 id={titleId} className="ui-modal__title">
            {title}
          </h2>
          <button type="button" className="ui-modal__close" aria-label="닫기" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="ui-modal__body">{children}</div>
        {footer !== undefined && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
