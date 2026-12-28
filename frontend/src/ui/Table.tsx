/**
 * 사용 예: <Table caption="참가업체" rows={vendors} rowKey={(v) => v.id} stickyFirstColumn columns={[{ key: 'name', header: '업체', render: (v) => v.name }, { key: 'bid', header: '입찰가격', align: 'right', render: (v) => formatMoney(v.bidPrice) }]} />
 * 머리글이 여러 줄인 표는 <TableScroll stickyFirstColumn><table className="ui-table">...</table></TableScroll>로 직접 그린다.
 */
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface TableScrollProps {
  /** 가로로 넘길 때 첫 열을 고정한다 */
  stickyFirstColumn?: boolean
  /** 스크롤 영역의 이름(화면낭독기용). 표의 caption과 같게 준다. */
  label?: string
  className?: string
  children: ReactNode
}

/** 넓은 표를 가로로 스크롤하게 감싸는 틀. 안에 <table className="ui-table">을 둔다. */
export function TableScroll({ stickyFirstColumn = false, label, className, children }: TableScrollProps) {
  return (
    <div
      className={cx('ui-table-scroll', stickyFirstColumn && 'ui-table-scroll--sticky-first', className)}
      role="region"
      aria-label={label ?? '표'}
      tabIndex={0}
    >
      {children}
    </div>
  )
}

export interface TableColumn<T> {
  key: string
  header: ReactNode
  render: (row: T, index: number) => ReactNode
  align?: 'left' | 'center' | 'right'
  /** 열 너비. 예: 120, '20%' */
  width?: number | string
  /** 줄바꿈하지 않는다 */
  nowrap?: boolean
}

export interface TableProps<T> {
  columns: TableColumn<T>[]
  rows: T[]
  rowKey: (row: T, index: number) => string | number
  /** 표의 이름. 화면에는 보이지 않고 화면낭독기에 읽힌다(captionVisible이면 보인다). */
  caption?: string
  captionVisible?: boolean
  stickyFirstColumn?: boolean
  /** 줄 간격을 좁힌다 */
  dense?: boolean
  /** 행이 없을 때 보여줄 내용. 기본 "자료가 없습니다." */
  empty?: ReactNode
  /** 행을 눌렀을 때. 키보드(Enter)로도 동작한다. */
  onRowClick?: (row: T, index: number) => void
  rowClassName?: (row: T, index: number) => string | undefined
  /** 합계 행 등. <tr>들을 넘긴다. */
  footer?: ReactNode
  className?: string
}

function alignClass(align: TableColumn<unknown>['align'], nowrap?: boolean): string | undefined {
  return cx(align === 'center' && 'is-center', align === 'right' && 'is-right', nowrap && 'is-nowrap') || undefined
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  caption,
  captionVisible = false,
  stickyFirstColumn = false,
  dense = false,
  empty = '자료가 없습니다.',
  onRowClick,
  rowClassName,
  footer,
  className,
}: TableProps<T>) {
  return (
    <TableScroll stickyFirstColumn={stickyFirstColumn} label={caption} className={className}>
      <table className={cx('ui-table', dense && 'ui-table--dense')}>
        {caption !== undefined && <caption className={captionVisible ? undefined : 'visually-hidden'}>{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={alignClass(column.align, true)}
                style={column.width !== undefined ? { width: column.width } : undefined}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="ui-table__empty">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((row, index) => (
            <tr
              key={rowKey(row, index)}
              className={cx(onRowClick && 'ui-table__row--clickable', rowClassName?.(row, index)) || undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row, index) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row, index)
                    }
                  : undefined
              }
            >
              {columns.map((column) => (
                <td key={column.key} className={alignClass(column.align, column.nowrap)}>
                  {column.render(row, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer !== undefined && <tfoot>{footer}</tfoot>}
      </table>
    </TableScroll>
  )
}
