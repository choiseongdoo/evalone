/**
 * A-04 평가기준 (docs/03-screens.md 3.3).
 * ① 평가항목 ② 평가등급(등급 선택 방식일 때만) ③ 집계 방식 ④ 가격 산식(가격 항목이 있을 때만).
 * 평가중 이후에는 ①~③이 읽기 전용이고, 가격 산식만 사유를 적고 바꿀 수 있다.
 */
import { useState } from 'react'
import { api } from '../../../api'
import type { CriteriaBundle } from '../../../api'
import { useProjectContext } from '../../../app'
import { CopyCriteriaModal } from '../../../features/criteria/CopyCriteriaModal'
import { CriteriaTreeCard } from '../../../features/criteria/CriteriaTreeCard'
import { toSettingsDraft } from '../../../features/criteria/criteriaModel'
import type { SettingsDraft } from '../../../features/criteria/criteriaModel'
import { GradeLevelsCard } from '../../../features/criteria/GradeLevelsCard'
import { PriceFormulaCard } from '../../../features/criteria/PriceFormulaCard'
import { SettingsCard } from '../../../features/criteria/SettingsCard'
import { useDraft } from '../../../features/criteria/useDraft'
import { useApiQuery } from '../../../hooks'
import { Button, Notice, QueryView } from '../../../ui'

export default function CriteriaTab() {
  const { summary } = useProjectContext()
  const projectId = summary.project.id
  const criteria = useApiQuery(() => api.getCriteria(projectId), [projectId])
  return (
    <QueryView query={criteria} loadingLabel="평가기준을 불러오는 중입니다">
      {(bundle) => <CriteriaContent bundle={bundle} />}
    </QueryView>
  )
}

function CriteriaContent({ bundle }: { bundle: CriteriaBundle }) {
  const { project } = bundle
  const locked = project.status !== 'DRAFT'
  const [copyOpen, setCopyOpen] = useState(false)
  // 입력 방식을 바꾸면 저장 전이라도 평가등급 구역이 바로 나타나거나 사라지도록 집계 방식의 편집값을 여기서 든다.
  const settings = useDraft<SettingsDraft>(toSettingsDraft(project))
  const hasPriceCriterion = bundle.criteria.some((row) => row.evalType === 'PRICE')

  return (
    <div className="stack stack--lg">
      {locked ? (
        <Notice tone="warning" title="평가기준 잠금">
          평가가 시작되어 평가기준을 바꿀 수 없습니다.
          {project.status === 'OPEN'
            ? ' 바꿔야 하면 입력된 평가가 하나도 없을 때에 한해 기본정보에서 개시를 취소하세요. 가격 산식만은 사유를 적고 바꿀 수 있습니다.'
            : ' 결과가 확정된 사업입니다.'}
        </Notice>
      ) : (
        <Notice tone="info">
          구역마다 따로 저장합니다. 평가를 개시하면 평가항목, 평가등급, 집계 방식은 바꿀 수 없으니 개시 전에 확인하세요.
        </Notice>
      )}

      <div className="row row--end">
        <Button
          onClick={() => setCopyOpen(true)}
          disabled={locked}
          title={locked ? '평가가 시작되어 평가기준을 복사해 올 수 없습니다.' : undefined}
        >
          다른 사업에서 복사
        </Button>
      </div>

      <CriteriaTreeCard bundle={bundle} locked={locked} />
      {settings.value.scoringMethod === 'GRADE' && <GradeLevelsCard bundle={bundle} locked={locked} />}
      <SettingsCard bundle={bundle} draft={settings} locked={locked} />
      {hasPriceCriterion && <PriceFormulaCard bundle={bundle} />}

      <CopyCriteriaModal open={copyOpen} projectId={project.id} onClose={() => setCopyOpen(false)} />
    </div>
  )
}
