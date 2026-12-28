/** 사용 예: <Field label="사업명" required hint="공고문의 사업명과 같게 적습니다" error={errors.name}><TextInput value={name} onChange={setName} /></Field> */
import { useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { FieldContext } from './fieldContext'
import type { FieldControl } from './fieldContext'

export interface FieldProps {
  label: ReactNode
  /** 입력란 아래의 도움말 */
  hint?: ReactNode
  /** 오류 문구. 값이 있으면 입력란이 오류 상태로 표시된다. */
  error?: ReactNode
  /** 필수 표시를 붙인다 */
  required?: boolean
  /** 라벨을 화면에서 숨긴다(표 안의 입력란처럼 자리가 없을 때. 화면낭독기에는 읽힌다) */
  labelHidden?: boolean
  className?: string
  /** 안쪽에 src/ui의 입력 컴포넌트 하나를 둔다. id와 오류 상태가 자동으로 연결된다. */
  children: ReactNode
}

export function Field({ label, hint, error, required = false, labelHidden = false, className, children }: FieldProps) {
  const baseId = useId()
  const hasError = error !== undefined && error !== null && error !== false && error !== ''
  const hasHint = hint !== undefined && hint !== null && hint !== false && hint !== ''
  const hintId = `${baseId}-hint`
  const errorId = `${baseId}-error`

  const control = useMemo<FieldControl>(
    () => ({
      id: `${baseId}-control`,
      labelId: `${baseId}-label`,
      describedBy: [hasHint ? hintId : null, hasError ? errorId : null].filter(Boolean).join(' ') || undefined,
      invalid: hasError,
      required,
    }),
    [baseId, hasHint, hasError, hintId, errorId, required],
  )

  return (
    <div className={cx('ui-field', className)}>
      <label
        id={control.labelId}
        htmlFor={control.id}
        className={cx('ui-field__label', labelHidden && 'visually-hidden')}
      >
        {label}
        {required && <span className="ui-field__required">(필수)</span>}
      </label>
      <FieldContext.Provider value={control}>{children}</FieldContext.Provider>
      {hasHint && (
        <div id={hintId} className="ui-field__hint">
          {hint}
        </div>
      )}
      {hasError && (
        <div id={errorId} className="ui-field__error" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
