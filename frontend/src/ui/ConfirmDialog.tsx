/**
 * 사용 예:
 *   const confirm = useConfirm()
 *   const { confirmed, reason } = await confirm({ title: '업체 제외', message: 'A업체를 평가에서 제외합니다.', tone: 'danger', confirmLabel: '제외', reason: true })
 *   if (confirmed) await api.excludeProjectVendor(id, reason)
 */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Button } from './Button'
import { Field } from './Field'
import { Modal } from './Modal'
import { Textarea } from './Textarea'

export interface ConfirmReasonOptions {
  /** 입력란 이름. 기본 "사유" */
  label?: string
  placeholder?: string
  hint?: string
  /** 기본 true. false면 비워 둔 채 확인할 수 있다. */
  required?: boolean
}

export interface ConfirmOptions {
  title: string
  /** 무슨 일이 일어나는지 풀어 쓴 설명. 줄바꿈(\n)이 그대로 보인다. */
  message?: ReactNode
  /** 기본 "확인" */
  confirmLabel?: string
  /** 기본 "취소" */
  cancelLabel?: string
  /** danger: 제외, 확정 취소처럼 되돌리기 어려운 동작. 기본 primary */
  tone?: 'primary' | 'danger'
  /** 사유 입력란을 둔다. true면 필수 입력이다. 기록이 남는 동작(제외, 확정, 승인, 반려 등)에 쓴다. */
  reason?: boolean | ConfirmReasonOptions
}

export interface ConfirmResult {
  /** 확인을 눌렀으면 true. 취소, Esc, 바깥 누르기는 false */
  confirmed: boolean
  /** 입력한 사유(앞뒤 공백 제거). 사유 입력란이 없거나 취소했으면 '' */
  reason: string
}

export interface ConfirmDialogProps {
  open: boolean
  options: ConfirmOptions
  onResult: (result: ConfirmResult) => void
}

/** 확인 창 본체. 보통은 useConfirm을 쓰고, 이 컴포넌트를 직접 쓸 일은 드물다. */
export function ConfirmDialog({ open, options, onResult }: ConfirmDialogProps) {
  if (!open) return null
  return <ConfirmDialogBody options={options} onResult={onResult} />
}

function ConfirmDialogBody({ options, onResult }: Omit<ConfirmDialogProps, 'open'>) {
  const formId = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const reasonRef = useRef<HTMLTextAreaElement>(null)

  const reasonOptions: ConfirmReasonOptions | null =
    options.reason === true ? {} : options.reason ? options.reason : null
  const reasonLabel = reasonOptions?.label ?? '사유'
  const reasonRequired = reasonOptions !== null && reasonOptions.required !== false
  const tone = options.tone ?? 'primary'

  function cancel() {
    onResult({ confirmed: false, reason: '' })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = reason.trim()
    if (reasonRequired && trimmed === '') {
      setError(`${reasonLabel}${objectParticle(reasonLabel)} 입력해 주세요.`)
      reasonRef.current?.focus()
      return
    }
    onResult({ confirmed: true, reason: reasonOptions ? trimmed : '' })
  }

  return (
    <Modal
      open
      size="sm"
      title={options.title}
      onClose={cancel}
      disableOverlayClose={reasonOptions !== null}
      footer={
        <>
          <Button onClick={cancel} data-autofocus={reasonOptions === null && tone === 'danger' ? '' : undefined}>
            {options.cancelLabel ?? '취소'}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={tone === 'danger' ? 'danger' : 'primary'}
            data-autofocus={reasonOptions === null && tone !== 'danger' ? '' : undefined}
          >
            {options.confirmLabel ?? '확인'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate>
        {options.message !== undefined && <div className="ui-confirm__message">{options.message}</div>}
        {reasonOptions && (
          <Field
            className="ui-confirm__reason"
            label={reasonLabel}
            required={reasonRequired}
            hint={reasonOptions.hint}
            error={error}
          >
            <Textarea
              ref={reasonRef}
              data-autofocus=""
              value={reason}
              onChange={(value) => {
                setReason(value)
                if (error) setError(null)
              }}
              rows={3}
              maxLength={500}
              placeholder={reasonOptions.placeholder}
            />
          </Field>
        )}
      </form>
    </Modal>
  )
}

/** 받침이 있으면 '을', 없으면 '를' */
function objectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1)
  if (code < 0xac00 || code > 0xd7a3) return '을(를)'
  return (code - 0xac00) % 28 === 0 ? '를' : '을'
}

type ConfirmFn = (options: ConfirmOptions) => Promise<ConfirmResult>

const ConfirmContext = createContext<ConfirmFn | null>(null)
const DismissContext = createContext<() => void>(() => undefined)

interface PendingConfirm {
  id: number
  options: ConfirmOptions
  resolve: (result: ConfirmResult) => void
}

/** useConfirm이 띄우는 확인 창이 그려지는 자리. 앱의 가장 바깥(UiProviders)에 한 번 둔다. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const pendingRef = useRef<PendingConfirm | null>(null)
  const nextId = useRef(1)

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<ConfirmResult>((resolve) => {
      // 이미 떠 있는 창이 있으면 취소로 끝내고 새 창을 띄운다.
      pendingRef.current?.resolve({ confirmed: false, reason: '' })
      const request: PendingConfirm = { id: nextId.current++, options, resolve }
      pendingRef.current = request
      setPending(request)
    })
  }, [])

  const handleResult = useCallback((result: ConfirmResult) => {
    const request = pendingRef.current
    pendingRef.current = null
    setPending(null)
    request?.resolve(result)
  }, [])

  const dismiss = useCallback(() => handleResult({ confirmed: false, reason: '' }), [handleResult])

  // 화면이 사라질 때 기다리는 쪽이 멈춰 있지 않게 취소로 끝낸다.
  useEffect(() => {
    return () => {
      pendingRef.current?.resolve({ confirmed: false, reason: '' })
      pendingRef.current = null
    }
  }, [])

  const value = useMemo(() => confirm, [confirm])

  return (
    <ConfirmContext.Provider value={value}>
      <DismissContext.Provider value={dismiss}>{children}</DismissContext.Provider>
      {pending && <ConfirmDialog key={pending.id} open options={pending.options} onResult={handleResult} />}
    </ConfirmContext.Provider>
  )
}

/** 확인 창을 띄우고 결과를 Promise로 받는다. */
export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext)
  if (!confirm) {
    throw new Error('useConfirm은 <UiProviders>(또는 <ConfirmProvider>) 안에서만 쓸 수 있습니다.')
  }
  return confirm
}

/** 떠 있는 확인 창을 취소로 닫는 함수. 로그인이 풀려 창을 띄운 화면이 사라질 때 쓴다(app/AuthProvider). */
export function useDismissConfirm(): () => void {
  return useContext(DismissContext)
}
