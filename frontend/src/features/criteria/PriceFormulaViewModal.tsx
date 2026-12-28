/** 가격 산식을 읽기 전용으로 보여주는 창. A-07의 [산식 보기], A-18의 기본 제공 산식 [보기]에 쓴다. */
import type { ReactNode } from 'react'
import type { PriceFormula } from '../../domain/types'
import { Button, Modal } from '../../ui'
import { FormulaStructure, FormulaSummary } from './FormulaSummary'

export interface PriceFormulaViewModalProps {
  open: boolean
  title: string
  formula: PriceFormula | null
  onClose: () => void
  /** 닫기 버튼 왼쪽에 둘 버튼 */
  actions?: ReactNode
}

export function PriceFormulaViewModal({ open, title, formula, onClose, actions }: PriceFormulaViewModalProps) {
  if (!open || formula === null) return null
  return (
    <Modal
      open
      title={title}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {actions}
          <Button onClick={onClose} data-autofocus="">
            닫기
          </Button>
        </>
      }
    >
      <div className="stack">
        <FormulaSummary formula={formula} />
        <FormulaStructure formula={formula} />
      </div>
    </Modal>
  )
}
