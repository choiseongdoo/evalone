/**
 * E-05 확인·제출의 "빠진 곳" 목록. 업체별로 묶고, 줄마다 [입력하러 가기]를 둔다.
 * 사용 예: <MissingList projectId={projectId} groups={groupMissing(view, checks)} />
 */
import { paths } from '../../app'
import type { Id } from '../../domain/types'
import { ButtonLink } from '../../ui'
import { checkTargetPath } from './model'
import type { MissingGroup } from './model'

export interface MissingListProps {
  projectId: Id
  groups: MissingGroup[]
}

export function MissingList({ projectId, groups }: MissingListProps) {
  return (
    <div className="eval-missing">
      {groups.map((group) => (
        <section key={group.projectVendorId} aria-label={`${group.vendorName}의 빠진 곳`}>
          <h3 className="eval-missing__vendor">
            {group.vendorName} · 빠진 곳 {group.items.length}건
          </h3>
          <ul className="eval-missing__list">
            {group.notStarted ? (
              <li className="eval-missing__item">
                <span className="eval-missing__message">
                  {group.vendorName}의 평가를 아직 시작하지 않았습니다. 모든 항목의 점수를 입력해 주세요.
                </span>
                <ButtonLink to={paths.eval.vendor(projectId, group.projectVendorId)}>평가하러 가기</ButtonLink>
              </li>
            ) : (
              group.items.map((item) => {
                const target = checkTargetPath(projectId, item)
                return (
                  <li key={item.key} className="eval-missing__item">
                    <span className="eval-missing__message">{item.message}</span>
                    {target !== null && <ButtonLink to={target}>입력하러 가기</ButtonLink>}
                  </li>
                )
              })
            )}
          </ul>
        </section>
      ))}
    </div>
  )
}
