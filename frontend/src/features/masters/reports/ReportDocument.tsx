/**
 * 출력물 모형(DocPage)을 화면에 그린다. A-11의 미리보기와 인쇄용 화면이 함께 쓴다.
 * 사용 예: <ReportDocument pages={pages} />
 */
import { cx } from '../../../ui'
import { cellText, columnAlign, firstColumnSpans } from './docModel'
import type { DocBlock, DocPage, DocTable } from './docModel'
import '../masters.css'

function alignClass(align: 'left' | 'center' | 'right'): string | undefined {
  if (align === 'right') return 'masters-doc__cell--right'
  if (align === 'center') return 'masters-doc__cell--center'
  return undefined
}

function DocTableView({ table }: { table: DocTable }) {
  const spans = firstColumnSpans(table)
  return (
    <div className="masters-doc__table-wrap">
      <table className="masters-doc__table">
        {table.caption && <caption>{table.caption}</caption>}
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th key={index} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.length === 0 && (
            <tr>
              <td colSpan={table.columns.length} className="masters-doc__cell--center">
                {table.emptyText ?? '자료가 없습니다.'}
              </td>
            </tr>
          )}
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className={row.bold ? 'masters-doc__row--bold' : undefined}>
              {table.columns.map((column, index) => {
                if (index === 0 && spans[rowIndex] === 0) return null
                return (
                  <td
                    key={index}
                    rowSpan={index === 0 && spans[rowIndex] > 1 ? spans[rowIndex] : undefined}
                    className={
                      cx(
                        alignClass(columnAlign(column)),
                        column.wide && 'masters-doc__cell--wide',
                        column.nowrap && 'masters-doc__cell--nowrap',
                      ) || undefined
                    }
                  >
                    {cellText(row.cells[index] ?? null)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {table.notes && table.notes.length > 0 && (
        <ul className="masters-doc__notes">
          {table.notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function DocBlockView({ block }: { block: DocBlock }) {
  if (block.type === 'heading') return <h3 className="masters-doc__heading">{block.text}</h3>
  if (block.type === 'paragraph') {
    return (
      <p className={cx('masters-doc__paragraph', block.tone === 'strong' && 'text-bold', block.tone === 'muted' && 'text-muted')}>
        {block.text}
      </p>
    )
  }
  if (block.type === 'list') {
    return (
      <ul className="masters-doc__list">
        {block.items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    )
  }
  if (block.type === 'keyValues') {
    return (
      <table className="masters-doc__table masters-doc__table--kv">
        <tbody>
          {block.items.map((item, index) => (
            <tr key={index}>
              <th scope="row">{item.label}</th>
              <td>{item.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }
  return <DocTableView table={block.table} />
}

export interface ReportDocumentProps {
  pages: DocPage[]
}

/** 출력물. 한 DocPage가 한 건이며, 인쇄하면 건마다 새 쪽에서 시작한다. */
export function ReportDocument({ pages }: ReportDocumentProps) {
  return (
    <div className="masters-doc">
      {pages.map((page, index) => (
        <article key={index} className={cx('masters-doc__page', index > 0 && 'print-page-break')}>
          <header className="masters-doc__header">
            <h2 className="masters-doc__title">{page.title}</h2>
            {page.unconfirmedNote && (
              <p className="masters-doc__unconfirmed">
                <strong className="masters-doc__stamp">미확정</strong>
                <span>{page.unconfirmedNote.replace(/^미확정\s*—\s*/, '')}</span>
              </p>
            )}
          </header>
          {page.blocks.map((block, blockIndex) => (
            <DocBlockView key={blockIndex} block={block} />
          ))}
          {page.footer && <p className="masters-doc__footer">{page.footer}</p>}
        </article>
      ))}
    </div>
  )
}
