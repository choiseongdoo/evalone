/**
 * A-04 평가기준 (docs/03-screens.md 3.3).
 * ① 평가항목(정성 문항마다 입력 방식) ② 평가등급(등급 선택 문항이 있을 때만 펼친다) ③ 집계 방식 ④ 가격 산식(가격 항목이 있을 때만).
 * 평가중 이후에는 ①~③이 읽기 전용이고, 가격 산식만 사유를 적고 바꿀 수 있다.
 */
import { useState } from 'react'
import { api } from '../../../api'
import type { CriteriaBundle } from '../../../api'
import { useProjectContext } from '../../../app'
import { CopyCriteriaModal } from '../../../features/criteria/CopyCriteriaModal'
import { CriteriaTreeCard } from '../../../features/criteria/CriteriaTreeCard'
import { gradeItemsChanged, toDraftGroups } from '../../../features/criteria/criteriaModel'
import type { DraftGroup } from '../../../features/criteria/criteriaModel'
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
  // 이 화면에서 저장했으면 다시 읽기 전까지 저장 결과를 보여준다. 그래야 다시 읽은 값이 다른 관리자의 저장으로 보이지 않는다.
  const [saved, setSaved] = useState<{ bundle: CriteriaBundle; before: CriteriaBundle | undefined } | null>(null)
  // 다른 사업에서 복사하면 모두 바뀌므로 고치던 내용을 버리고 새로 시작한다.
  const [copyCount, setCopyCount] = useState(0)
  const onSaved = (bundle: CriteriaBundle) => setSaved({ bundle, before: criteria.data })
  return (
    <QueryView query={criteria} loadingLabel="평가기준을 불러오는 중입니다">
      {(loaded) => {
        const savedHere = saved !== null && saved.before === loaded
        return (
          <CriteriaContent
            key={`${projectId}-${copyCount}`}
            bundle={savedHere ? saved.bundle : loaded}
            savedHere={savedHere}
            onSaved={onSaved}
            onCopied={(bundle) => {
              onSaved(bundle)
              setCopyCount((count) => count + 1)
            }}
          />
        )
      }}
    </QueryView>
  )
}

interface CriteriaContentProps {
  bundle: CriteriaBundle
  /** bundle이 이 화면에서 방금 저장한 결과면 true */
  savedHere: boolean
  onSaved: (bundle: CriteriaBundle) => void
  onCopied: (bundle: CriteriaBundle) => void
}

function CriteriaContent({ bundle, savedHere, onSaved, onCopied }: CriteriaContentProps) {
  const { project } = bundle
  const locked = project.status !== 'DRAFT'
  const [copyOpen, setCopyOpen] = useState(false)
  // 평가등급 구역은 저장된 문항을 기준으로 한다. 저장하지 않은 변경이 있으면 알려 주려고 평가항목의 편집값을 여기서 든다.
  const savedGroups = toDraftGroups(bundle.criteria)
  const groups = useDraft<DraftGroup[]>(savedGroups)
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

      <CriteriaTreeCard bundle={bundle} draft={groups} locked={locked} onSaved={onSaved} />
      <GradeLevelsCard
        bundle={bundle}
        locked={locked}
        itemsUnsaved={gradeItemsChanged(savedGroups, groups.value)}
        savedHere={savedHere}
        onSaved={onSaved}
      />
      <SettingsCard bundle={bundle} locked={locked} onSaved={onSaved} />
      {hasPriceCriterion && <PriceFormulaCard bundle={bundle} />}

      <CopyCriteriaModal open={copyOpen} projectId={project.id} onClose={() => setCopyOpen(false)} onCopied={onCopied} />
    </div>
  )
}
