/**
 * 가격 산식 보관함에서 산식을 고르는 창. A-04의 [보관함에서 고르기]와 편집기의 [보관함에서 불러오기]가 쓴다.
 * 고른 산식은 사본으로 쓰이며, 보관함의 산식을 나중에 고쳐도 이미 가져간 사업은 바뀌지 않는다.
 */
import { api } from '../../api'
import type { PriceFormulaTemplate } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Badge, Button, EmptyState, Modal, QueryView } from '../../ui'
import { FormulaSummary } from './FormulaSummary'
import './criteria.css'

export interface TemplatePickerModalProps {
  open: boolean
  onClose: () => void
  onPick: (template: PriceFormulaTemplate) => void
}

export function TemplatePickerModal({ open, onClose, onPick }: TemplatePickerModalProps) {
  if (!open) return null
  return <TemplatePickerBody onClose={onClose} onPick={onPick} />
}

function TemplatePickerBody({ onClose, onPick }: Omit<TemplatePickerModalProps, 'open'>) {
  const templates = useApiQuery(() => api.listPriceFormulaTemplates(), [])
  return (
    <Modal open title="보관함에서 산식 고르기" size="lg" onClose={onClose} footer={<Button onClick={onClose}>닫기</Button>}>
      <QueryView query={templates} loadingLabel="보관함을 불러오는 중입니다">
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="보관함에 산식이 없습니다." description="가격 산식 보관함에서 산식을 등록하세요." />
          ) : (
            <div className="crit-picker">
              <p className="text-muted">
                고른 산식의 사본을 가져옵니다. 가져온 뒤 숫자와 수식을 고칠 수 있고, 보관함의 산식은 바뀌지 않습니다.
              </p>
              {list.map((template) => (
                <div key={template.id} className="crit-picker__item">
                  <div className="crit-template__head">
                    <h3 className="crit-template__name">
                      {template.name}
                      {template.isBuiltin && <Badge tone="info">기본 제공</Badge>}
                    </h3>
                    <Button variant="primary" size="sm" onClick={() => onPick(template)}>
                      이 산식 불러오기
                    </Button>
                  </div>
                  <FormulaSummary formula={template.formula} />
                </div>
              ))}
            </div>
          )
        }
      </QueryView>
    </Modal>
  )
}
