/**
 * 업체 등록·수정 창(A-13).
 * 사용 예: <VendorFormModal open editing={null} onClose={close} />
 */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import type { VendorInput } from '../../../api'
import type { Vendor } from '../../../domain/types'
import { useRunAction } from '../../../hooks'
import { Button, Field, Modal, Notice, TextInput } from '../../../ui'
import { blankToNull } from '../formHelpers'

export interface VendorFormModalProps {
  open: boolean
  /** 수정할 업체. null이면 새로 등록한다. */
  editing: Vendor | null
  onClose: () => void
}

export function VendorFormModal({ open, ...rest }: VendorFormModalProps) {
  if (!open) return null
  return <VendorFormBody key={rest.editing?.id ?? 'new'} {...rest} />
}

function VendorFormBody({ editing, onClose }: Omit<VendorFormModalProps, 'open'>) {
  const formId = useId()
  const { run, pending } = useRunAction()
  const [name, setName] = useState(editing?.name ?? '')
  const [businessNo, setBusinessNo] = useState(editing?.businessNo ?? '')
  const [ceoName, setCeoName] = useState(editing?.ceoName ?? '')
  const [contactName, setContactName] = useState(editing?.contactName ?? '')
  const [contactPhone, setContactPhone] = useState(editing?.contactPhone ?? '')
  const [contactEmail, setContactEmail] = useState(editing?.contactEmail ?? '')
  const [nameError, setNameError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setServerError(null)
    if (name.trim() === '') {
      setNameError('상호를 입력해 주세요.')
      return
    }
    setNameError(null)
    const input: VendorInput = {
      name: name.trim(),
      businessNo: blankToNull(businessNo),
      ceoName: blankToNull(ceoName),
      contactName: blankToNull(contactName),
      contactPhone: blankToNull(contactPhone),
      contactEmail: blankToNull(contactEmail),
    }
    const result = await run(() => (editing === null ? api.createVendor(input) : api.updateVendor(editing.id, input)), {
      silentError: true,
      successMessage: editing === null ? '업체를 등록했습니다.' : '저장했습니다.',
    })
    if (!result.ok) {
      setServerError(result.message)
      return
    }
    onClose()
  }

  return (
    <Modal
      open
      title={editing === null ? '업체 등록' : '업체 정보 수정'}
      onClose={onClose}
      disableOverlayClose
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            {editing === null ? '등록' : '저장'}
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={(e) => void submit(e)} noValidate>
        {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
        <div className="form-grid">
          <Field label="상호" required error={nameError} className="form-grid__full">
            <TextInput value={name} onChange={setName} maxLength={100} data-autofocus="" />
          </Field>
          <Field label="사업자등록번호" hint="예: 000-00-00000. 같은 번호의 업체는 한 번만 등록할 수 있습니다.">
            <TextInput value={businessNo} onChange={setBusinessNo} maxLength={20} inputMode="numeric" />
          </Field>
          <Field label="대표자">
            <TextInput value={ceoName} onChange={setCeoName} maxLength={50} />
          </Field>
          <Field label="담당자">
            <TextInput value={contactName} onChange={setContactName} maxLength={50} />
          </Field>
          <Field label="담당자 연락처">
            <TextInput value={contactPhone} onChange={setContactPhone} maxLength={30} inputMode="tel" />
          </Field>
          <Field label="담당자 이메일" className="form-grid__full">
            <TextInput value={contactEmail} onChange={setContactEmail} maxLength={100} type="email" />
          </Field>
        </div>
      </form>
    </Modal>
  )
}
