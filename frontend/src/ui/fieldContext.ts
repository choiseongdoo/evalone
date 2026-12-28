/** Field가 안쪽 입력 컴포넌트에 id와 오류 상태를 넘겨주는 통로. 화면에서 직접 쓸 일은 없다. */
import { createContext, useContext } from 'react'

export interface FieldControl {
  /** 입력 요소의 id (label의 htmlFor와 맞춘다) */
  id: string
  /** label 요소의 id (라디오 묶음처럼 label for를 쓸 수 없는 곳에서 aria-labelledby로 쓴다) */
  labelId: string
  /** 도움말과 오류 문구의 id */
  describedBy: string | undefined
  invalid: boolean
  required: boolean
}

export const FieldContext = createContext<FieldControl | null>(null)

interface ControlOverrides {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling'
  required?: boolean
  invalid?: boolean
}

/** 입력 컴포넌트가 Field에서 받은 값과 직접 받은 props를 합친다. 직접 받은 값이 먼저다. */
export function useControlProps(props: ControlOverrides): {
  id: string | undefined
  'aria-describedby': string | undefined
  'aria-invalid': true | undefined
  'aria-required': true | undefined
} {
  const field = useContext(FieldContext)
  const describedBy = [props['aria-describedby'], field?.describedBy].filter(Boolean).join(' ')
  const invalid =
    props.invalid === true || props['aria-invalid'] === true || props['aria-invalid'] === 'true' || field?.invalid === true
  const required = props.required ?? field?.required ?? false
  return {
    id: props.id ?? field?.id,
    'aria-describedby': describedBy || undefined,
    'aria-invalid': invalid ? true : undefined,
    'aria-required': required ? true : undefined,
  }
}
