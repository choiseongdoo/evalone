/**
 * 가격 산식 편집 창. A-04(사업의 산식)와 A-18(보관함)이 같은 편집기를 쓴다.
 *
 * 사업의 산식(target.kind === 'project')
 * - 준비 상태에서는 그대로 저장하고, 평가중에는 저장할 때 변경 사유를 묻는다(docs/05-price-formula.md 5.6).
 * - 방식(산식으로 계산 / 직접 입력)을 바꿀 수 있고, 직접 입력이면 사유를 적어야 한다.
 * - [보관함에 저장]으로 지금 산식을 보관함에 새 산식으로 넣을 수 있다.
 * 보관함의 산식(target.kind === 'library')
 * - templateId가 있으면 그 산식을 고치고, 없으면 새로 등록한다.
 */
import { useMemo, useState } from 'react'
import { api } from '../../api'
import { validatePriceFormula } from '../../domain/priceFormula'
import type { Id, PriceFormula, Project } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Button, Modal, Notice, useConfirm } from '../../ui'
import { issueLocation, toFormulaDraft, toPriceFormula } from './formulaEditorModel'
import type { ExampleSettings, FormulaDraft } from './formulaEditorModel'
import { PriceFormulaEditor } from './PriceFormulaEditor'
import { TemplatePickerModal } from './TemplatePickerModal'

export type EditorTarget =
  | { kind: 'project'; project: Project; /** 가격 항목의 배점 */ maxScore: number }
  | { kind: 'library'; templateId?: Id }

export interface PriceFormulaEditorModalProps {
  open: boolean
  title: string
  /** 편집을 시작할 산식 */
  initial: PriceFormula
  target: EditorTarget
  onClose: () => void
}

/** 보관함에는 사업이 없으므로 예시 계산을 바로 볼 수 있게 예시 값을 채워 둔다. */
const LIBRARY_EXAMPLE: ExampleSettings = {
  maxScore: 20,
  estimatedPrice: 100_000_000,
  budgetAmount: null,
  decimalPlaces: 2,
  roundingMode: 'ROUND',
}

export function PriceFormulaEditorModal(props: PriceFormulaEditorModalProps) {
  if (!props.open) return null
  // 열 때마다 새로 시작하도록 본문을 따로 둔다.
  return <EditorBody {...props} />
}

function EditorBody({ title, initial, target, onClose }: PriceFormulaEditorModalProps) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const [draft, setDraft] = useState<FormulaDraft>(() => toFormulaDraft(initial))
  const [initialSignature] = useState(() => JSON.stringify(toPriceFormula(toFormulaDraft(initial))))
  const [pickerOpen, setPickerOpen] = useState(false)

  const formula = useMemo(() => toPriceFormula(draft), [draft])
  const issues = useMemo(() => validatePriceFormula(formula), [formula])
  const errors = issues.filter((issue) => issue.level === 'error')
  const nameError = draft.mode === 'FORMULA' && draft.name.trim() === '' ? '산식 이름을 입력하세요.' : undefined
  const canSave = errors.length === 0 && nameError === undefined
  const dirty = JSON.stringify(formula) !== initialSignature

  const isProject = target.kind === 'project'
  const projectStatus = target.kind === 'project' ? target.project.status : null

  const exampleDefaults: ExampleSettings =
    target.kind === 'project'
      ? {
          maxScore: target.maxScore,
          estimatedPrice: target.project.estimatedPrice,
          budgetAmount: target.project.budgetAmount,
          decimalPlaces: target.project.decimalPlaces,
          roundingMode: target.project.roundingMode,
        }
      : LIBRARY_EXAMPLE

  async function requestClose() {
    if (pending) return
    if (dirty) {
      const { confirmed } = await confirm({
        title: '편집 닫기',
        message: '저장하지 않은 내용이 사라집니다. 닫을까요?',
        confirmLabel: '저장하지 않고 닫기',
        cancelLabel: '계속 편집',
        tone: 'danger',
      })
      if (!confirmed) return
    }
    onClose()
  }

  async function save() {
    if (!canSave) return
    if (target.kind === 'library') {
      const result = await run(
        () => api.savePriceFormulaTemplate({ id: target.templateId, name: formula.name, formula }),
        { successMessage: target.templateId === undefined ? '보관함에 등록했습니다.' : '보관함의 산식을 고쳤습니다.' },
      )
      if (result.ok) onClose()
      return
    }

    let reason: string | undefined
    if (target.project.status === 'OPEN') {
      const answer = await confirm({
        title: '가격 산식 변경',
        message:
          '평가중에 가격 산식을 바꿉니다.\n변경 전·후 산식, 사유, 변경자, 시각과 업체별 변경 전·후 가격점수가 기록되고 결과보고서에 실립니다. 기록은 지울 수 없습니다.',
        confirmLabel: '변경 저장',
        reason: { label: '변경 사유', placeholder: '예: 구간 2의 가산 계수를 규정에 맞게 고침' },
      })
      if (!answer.confirmed) return
      reason = answer.reason
    }
    const result = await run(() => api.savePriceFormula(target.project.id, formula, reason), {
      successMessage: '가격 산식을 저장했습니다.',
    })
    if (result.ok) onClose()
  }

  async function saveToLibrary() {
    if (!canSave || draft.mode !== 'FORMULA') return
    await run(() => api.savePriceFormulaTemplate({ name: formula.name, formula }), {
      successMessage: `'${formula.name}' 산식을 보관함에 저장했습니다.`,
    })
  }

  async function loadTemplate(loaded: PriceFormula) {
    setPickerOpen(false)
    if (dirty) {
      const { confirmed } = await confirm({
        title: '보관함에서 불러오기',
        message: '지금 편집 중인 산식이 불러온 산식으로 바뀝니다. 계속할까요?',
        confirmLabel: '불러오기',
      })
      if (!confirmed) return
    }
    setDraft((prev) => ({ ...toFormulaDraft(loaded), mode: 'FORMULA', manualReason: prev.manualReason }))
  }

  const saveBlockedReason = canSave ? undefined : '오류를 모두 고쳐야 저장할 수 있습니다.'

  return (
    <>
      <Modal
        open
        title={title}
        size="xl"
        onClose={() => void requestClose()}
        disableOverlayClose
        footer={
          <>
            {isProject && (
              <Button
                onClick={() => void saveToLibrary()}
                disabled={!canSave || draft.mode !== 'FORMULA' || pending}
                title={
                  draft.mode !== 'FORMULA'
                    ? '직접 입력 방식은 보관함에 저장할 수 없습니다.'
                    : (saveBlockedReason ?? '지금 산식을 보관함에 새 산식으로 저장합니다. 사업에는 저장되지 않습니다.')
                }
              >
                보관함에 저장
              </Button>
            )}
            <Button onClick={() => void requestClose()} disabled={pending}>
              취소
            </Button>
            <Button variant="primary" onClick={() => void save()} disabled={!canSave} loading={pending} title={saveBlockedReason}>
              산식 저장
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="row row--between">
            <span className="text-muted text-sm">
              {isProject
                ? '사업에는 산식의 사본이 저장됩니다. 입력할 때마다 검사하고 예시를 다시 계산합니다.'
                : '보관함의 산식을 고쳐도 이미 가져간 사업의 산식은 바뀌지 않습니다.'}
            </span>
            <Button size="sm" onClick={() => setPickerOpen(true)} disabled={draft.mode !== 'FORMULA'}>
              보관함에서 불러오기
            </Button>
          </div>

          {projectStatus === 'OPEN' && (
            <Notice tone="warning" title="평가중인 사업입니다">
              저장할 때 변경 사유를 적어야 합니다. 변경 내용은 기록되어 결과보고서에 실립니다.
            </Notice>
          )}

          <PriceFormulaEditor
            draft={draft}
            onChange={setDraft}
            issues={issues}
            nameError={nameError}
            allowManual={isProject}
            exampleDefaults={exampleDefaults}
            exampleScope={isProject ? 'project' : 'library'}
          />

          {!canSave && (
            <Notice tone="danger" title="오류가 있어 저장할 수 없습니다">
              <ul className="crit-error-list">
                {nameError !== undefined && <li>{nameError}</li>}
                {errors.map((issue, index) => (
                  <li key={index}>
                    {draft.mode === 'FORMULA' ? `${issueLocation(issue)}: ` : ''}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      </Modal>
      <TemplatePickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(template) => void loadTemplate(template.formula)}
      />
    </>
  )
}
