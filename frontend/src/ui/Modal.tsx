/** 사용 예: <Modal open={open} title="평가표" onClose={() => setOpen(false)} size="lg" footer={<Button onClick={() => setOpen(false)}>닫기</Button>}>...</Modal> */
import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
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

/** 열려 있는 창. 맨 뒤가 맨 위의 창이다. 키보드는 맨 위의 창만 받고, 모두 닫혀야 바탕 스크롤 잠금을 푼다. */
const openPanels: HTMLElement[] = []

/** Tab이 창 안에서만 돌게 한다. 초점이 창 밖에 있으면 창 안으로 데려온다. */
function moveFocus(panel: HTMLElement, e: KeyboardEvent) {
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (focusable.length === 0) {
    e.preventDefault()
    panel.focus()
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const active = document.activeElement
  const outside = !panel.contains(active)
  if (e.shiftKey && (outside || active === first || active === panel)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (outside || active === last)) {
    e.preventDefault()
    first.focus()
  }
}

/**
 * 가운데에 뜨는 창. 열리면 초점을 창 안으로 옮기고(data-autofocus가 붙은 요소가 있으면 그곳),
 * Tab은 창 안에서만 돌며, 닫히면 열기 전의 자리로 초점을 돌려준다.
 * Esc와 Tab은 문서 전체에서 받는다. 누른 버튼이 비활성이 되어 초점이 창 밖으로 빠져도 듣게 하려는 것이다.
 */
export function Modal({ open, title, onClose, children, footer, size = 'md', disableOverlayClose = false }: ModalProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const target = panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel
    target.focus()
    openPanels.push(panel)
    document.body.style.overflow = 'hidden'

    function handleKeyDown(e: KeyboardEvent) {
      if (!panel || openPanels.at(-1) !== panel) return
      if (e.key === 'Escape') {
        // 한글을 조합하는 중의 Esc는 조합을 취소하는 키다.
        if (e.isComposing) return
        e.stopImmediatePropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab') moveFocus(panel, e)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      openPanels.splice(openPanels.indexOf(panel), 1)
      if (openPanels.length === 0) document.body.style.overflow = ''
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [open])

  if (!open) return null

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
