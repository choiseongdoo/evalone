/** 사용 예: const q = useApiQuery(() => api.listVendors(), []); return <QueryView query={q}>{(vendors) => <Table rows={vendors} ... />}</QueryView> */
import type { ReactNode } from 'react'
import { Button } from './Button'
import { Notice } from './Notice'
import { Spinner } from './Spinner'

export interface QueryLike<T> {
  data: T | undefined
  error: Error | null
  loading: boolean
  reload: () => unknown
}

export interface QueryViewProps<T> {
  /** useApiQuery의 결과 */
  query: QueryLike<T>
  /** 불러온 뒤에 그릴 내용 */
  children: (data: T) => ReactNode
  /** 불러오는 동안의 문구 */
  loadingLabel?: string
}

/** 불러오는 중, 오류, 완료를 나눠 그린다. 자료가 이미 있으면 다시 불러오는 동안에도 그대로 보여준다. */
export function QueryView<T>({ query, children, loadingLabel }: QueryViewProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.error) {
    return (
      <Notice
        tone="danger"
        title="자료를 불러오지 못했습니다."
        actions={<Button onClick={() => void query.reload()}>다시 시도</Button>}
      >
        {query.error.message}
      </Notice>
    )
  }
  if (!query.loading) return null
  return <Spinner block label={loadingLabel} />
}
