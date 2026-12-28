/**
 * 인쇄용 화면. 출력물만 화면 전체에 띄우고, [인쇄 / PDF로 저장]을 누르면 브라우저 인쇄 창을 연다.
 * 인쇄할 때는 이 화면의 출력물만 찍히고 뒤의 관리자 화면은 찍히지 않는다(masters.css).
 * 사용 예: <PrintOverlay title="평가집계표" onClose={close} onPrint={print}><ReportDocument pages={pages} /></PrintOverlay>
 */
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../../../ui'
import '../masters.css'

export interface PrintOverlayProps {
  /** 문서 이름. 위쪽 막대와 화면낭독기에 읽힌다. */
  title: string
  /** 인쇄하는 동안의 문서 제목. 브라우저가 PDF 파일 이름으로 제안한다. */
  documentTitle?: string
  onClose: () => void
  /** [인쇄 / PDF로 저장]을 눌렀을 때. 출력 기록을 남긴 뒤 window.print()를 부른다. */
  onPrint: () => void
  /** 출력 기록을 남기는 중이면 true */
  printing?: boolean
  children: ReactNode
}

const OPEN_CLASS = 'masters-print-open'

export function PrintOverlay({ title, documentTitle, onClose, onPrint, printing = false, children }: PrintOverlayProps) {
  const printButtonRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    if (!documentTitle) return
    const before = document.title
    document.title = documentTitle
    return () => {
      document.title = before
    }
  }, [documentTitle])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = document.documentElement
    root.classList.add(OPEN_CLASS)
    printButtonRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      root.classList.remove(OPEN_CLASS)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [])

  return createPortal(
    <div className="masters-print" role="dialog" aria-modal="true" aria-label={`인쇄용 화면: ${title}`}>
      <div className="masters-print__bar no-print">
        <div className="masters-print__bar-text">
          <strong>인쇄용 화면 · {title}</strong>
          <span className="text-sm">
            [인쇄 / PDF로 저장]을 누른 뒤, 인쇄 창의 대상(프린터)에서 "PDF로 저장"을 고르면 PDF 파일로 저장됩니다.
          </span>
        </div>
        <div className="row">
          <Button ref={printButtonRef} variant="primary" loading={printing} onClick={onPrint}>
            인쇄 / PDF로 저장
          </Button>
          <Button onClick={onClose}>닫기</Button>
        </div>
      </div>
      <div className="masters-print__scroll">
        <div className="masters-print__paper">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
