/**
 * A-18 가격 산식 보관함 (docs/05-price-formula.md 5.7).
 * 이름을 붙인 가격 산식을 저장해 두고 사업에서 불러 쓴다. 기본 제공 산식은 수정·삭제할 수 없고 복사해서 쓴다.
 * 편집기는 A-04 평가기준과 같은 것을 쓴다.
 * 부서관리자는 본인이 등록한 산식만 수정·삭제한다. 나머지에는 그 버튼을 보이지 않는다(서버도 다시 막는다).
 */
import { useState } from 'react'
import { api } from '../../api'
import { useAuth } from '../../app'
import { emptyPriceFormula } from '../../domain/priceFormula'
import type { Id, PriceFormula, PriceFormulaTemplate } from '../../domain/types'
import '../../features/criteria/criteria.css'
import { FormulaSummary } from '../../features/criteria/FormulaSummary'
import { PriceFormulaEditorModal } from '../../features/criteria/PriceFormulaEditorModal'
import { PriceFormulaViewModal } from '../../features/criteria/PriceFormulaViewModal'
import { useApiQuery, useRunAction } from '../../hooks'
import { Badge, Button, Card, EmptyState, formatDateTime, Notice, PageHeader, QueryView, useConfirm } from '../../ui'

interface EditorState {
  title: string
  initial: PriceFormula
  templateId?: Id
}

const BUILTIN_LOCK_REASON = '기본 제공 산식은 수정·삭제할 수 없습니다. 복사해서 쓰세요.'

export default function PriceFormulasPage() {
  const templates = useApiQuery(() => api.listPriceFormulaTemplates(), [])
  const { user } = useAuth()
  const isSystemAdmin = user?.role === 'ADMIN'
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [viewing, setViewing] = useState<PriceFormulaTemplate | null>(null)

  /** 전체관리자에게는 기본 제공 산식의 버튼도 잠근 채로 보여준다(이유를 알 수 있게). */
  const showsEdit = (template: PriceFormulaTemplate): boolean =>
    isSystemAdmin || (!template.isBuiltin && user !== null && template.createdBy === user.id)

  function register() {
    setEditor({ title: '새 가격 산식 등록', initial: emptyPriceFormula() })
  }
  function copy(template: PriceFormulaTemplate) {
    setEditor({
      title: `'${template.name}' 복사`,
      initial: { ...template.formula, name: `${template.name} 사본` },
    })
  }
  function edit(template: PriceFormulaTemplate) {
    setEditor({ title: '가격 산식 수정', initial: template.formula, templateId: template.id })
  }
  async function remove(template: PriceFormulaTemplate) {
    const { confirmed } = await confirm({
      title: '산식 삭제',
      message: `보관함에서 '${template.name}' 산식을 지웁니다.\n이미 이 산식을 가져간 사업의 산식은 바뀌지 않습니다.`,
      confirmLabel: '삭제',
      tone: 'danger',
    })
    if (!confirmed) return
    await run(() => api.deletePriceFormulaTemplate(template.id), { successMessage: '보관함에서 지웠습니다.' })
  }

  return (
    <div className="stack stack--lg">
      <PageHeader
        title="가격 산식 보관함"
        description="이름을 붙인 가격 산식을 저장해 두고, 사업의 평가기준에서 불러 씁니다. 사업에는 사본이 저장되므로 여기서 고쳐도 이미 가져간 사업은 바뀌지 않습니다."
        actions={
          <Button variant="primary" onClick={register}>
            새 산식 등록
          </Button>
        }
      />

      <Notice tone="warning" title="기본 제공 산식은 기관 규정 확인 후 사용">
        기본 제공 산식은 수정·삭제할 수 없고 복사해서 씁니다. "기준가격 80% 구간"은 국가 계약예규의 계산식 형태를 옮긴 것이므로,
        대학 규정과 같은지 구매 담당이 확인한 뒤에 써야 합니다. 뜻이 틀린 산식은 시스템이 막지 못하니 해석과 예시 계산을 규정과
        대조하세요.
      </Notice>
      {!isSystemAdmin && (
        <Notice tone="info">
          보관함은 모든 부서가 함께 씁니다. 본인이 등록한 산식만 수정·삭제할 수 있고, 다른 산식은 복사해서 쓰세요.
        </Notice>
      )}

      <QueryView query={templates} loadingLabel="보관함을 불러오는 중입니다">
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="보관함에 산식이 없습니다."
              description="자주 쓰는 가격 산식을 등록해 두면 사업마다 다시 만들지 않아도 됩니다."
              action={
                <Button variant="primary" onClick={register}>
                  새 산식 등록
                </Button>
              }
            />
          ) : (
            <div className="stack">
              {list.map((template) => (
                <Card key={template.id}>
                  <div className="crit-template">
                    <div className="crit-template__head">
                      <h2 className="crit-template__name">
                        {template.name}
                        {template.isBuiltin ? (
                          <>
                            <Badge tone="info">기본 제공</Badge>
                            <Badge tone="warning">기관 규정 확인 후 사용</Badge>
                          </>
                        ) : (
                          <>
                            {template.createdBy !== null && template.createdBy === user?.id && <Badge tone="neutral">내가 등록</Badge>}
                            <span className="text-muted text-sm">수정 {formatDateTime(template.updatedAt)}</span>
                          </>
                        )}
                      </h2>
                      <div className="row">
                        <Button size="sm" onClick={() => setViewing(template)}>
                          보기
                        </Button>
                        <Button size="sm" onClick={() => copy(template)}>
                          복사
                        </Button>
                        {showsEdit(template) && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => edit(template)}
                              disabled={template.isBuiltin}
                              title={template.isBuiltin ? BUILTIN_LOCK_REASON : undefined}
                            >
                              수정
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void remove(template)}
                              disabled={template.isBuiltin || pending}
                              title={template.isBuiltin ? BUILTIN_LOCK_REASON : undefined}
                            >
                              삭제
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    <FormulaSummary formula={template.formula} />
                  </div>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>

      {editor !== null && (
        <PriceFormulaEditorModal
          open
          title={editor.title}
          initial={editor.initial}
          target={{ kind: 'library', templateId: editor.templateId }}
          onClose={() => setEditor(null)}
        />
      )}
      <PriceFormulaViewModal
        open={viewing !== null}
        title={`가격 산식 — ${viewing?.name ?? ''}`}
        formula={viewing?.formula ?? null}
        onClose={() => setViewing(null)}
        actions={
          viewing !== null ? (
            <Button
              onClick={() => {
                const template = viewing
                setViewing(null)
                copy(template)
              }}
            >
              복사해서 새 산식 만들기
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}
