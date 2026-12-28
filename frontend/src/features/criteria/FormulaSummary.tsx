/**
 * 가격 산식을 읽기 전용으로 보여주는 부품.
 * - FormulaSummary: 시스템이 만든 요약문(보고서에 실리는 문장과 같다)
 * - FormulaStructure: 보조 값과 구간을 표로, 수식마다 해석(괄호를 모두 친 형태)을 붙여 보여준다
 */
import { describePriceFormula, explainExpression } from '../../domain/priceFormula'
import type { PriceFormula } from '../../domain/types'
import { TableScroll } from '../../ui'
import './criteria.css'

export function FormulaSummary({ formula }: { formula: PriceFormula | null }) {
  const lines = describePriceFormula(formula)
  return (
    <ul className="crit-summary">
      {lines.map((line, index) => (
        <li key={index}>{line}</li>
      ))}
    </ul>
  )
}

function Expression({ text }: { text: string }) {
  const explained = text.trim() === '' ? null : explainExpression(text)
  return (
    <>
      <div className="crit-mono">{text.trim() === '' ? '(비어 있음)' : text}</div>
      {explained !== null && explained !== text.trim() && (
        <div className="crit-explain">
          <span className="crit-explain__label">해석</span>
          {explained}
        </div>
      )}
    </>
  )
}

export function FormulaStructure({ formula }: { formula: PriceFormula }) {
  if (formula.mode === 'MANUAL') return null
  return (
    <div className="stack">
      {formula.definitions.length > 0 && (
        <TableScroll label="보조 값">
          <table className="ui-table ui-table--dense">
            <caption>보조 값</caption>
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">수식</th>
              </tr>
            </thead>
            <tbody>
              {formula.definitions.map((definition, index) => (
                <tr key={index}>
                  <th scope="row" className="is-nowrap">
                    {definition.name}
                  </th>
                  <td>
                    <Expression text={definition.expression} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <TableScroll label="구간">
        <table className="ui-table ui-table--dense">
          <caption>구간 (위에서부터 처음 맞는 구간을 씁니다)</caption>
          <thead>
            <tr>
              <th scope="col">구간</th>
              <th scope="col">조건</th>
              <th scope="col">가격점수 수식</th>
            </tr>
          </thead>
          <tbody>
            {formula.branches.map((branch, index) => (
              <tr key={index}>
                <th scope="row">{index + 1}</th>
                <td>
                  {branch.condition === null || branch.condition.trim() === '' ? (
                    '그 밖의 경우'
                  ) : (
                    <Expression text={branch.condition} />
                  )}
                </td>
                <td>
                  <Expression text={branch.expression} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}
