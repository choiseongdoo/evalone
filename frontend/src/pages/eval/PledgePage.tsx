/**
 * E-02 서약: 보안서약서와 이해충돌 확인서를 차례로 보여준다.
 * 문안을 끝까지 내려 읽어야 동의할 수 있고, 성명을 입력해 제출한다.
 * 이해충돌 "해당 있음"으로 제출하면 담당자가 확인할 때까지 다음 단계로 넘어가지 않는다.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api'
import type { MyProjectView } from '../../api'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import { LABELS } from '../../domain/types'
import type { PledgeTemplate, PledgeType } from '../../domain/types'
import { useRunAction } from '../../hooks'
import {
  BottomBar,
  Button,
  Card,
  Checkbox,
  Field,
  Notice,
  RadioGroup,
  Textarea,
  TextInput,
  cx,
  formatDateTimeLong,
  useConfirm,
} from '../../ui'

const ORDER: PledgeType[] = ['SECURITY', 'CONFLICT']

/** 문안을 끝까지 내렸다고 볼 여유(px) */
const READ_MARGIN = 12

type ConflictChoice = 'NONE' | 'HAS'

function ConflictHold({ view, reload }: { view: MyProjectView; reload: () => Promise<void> }) {
  const [checking, setChecking] = useState(false)
  const pledge = view.pledges.find((row) => row.pledgeType === 'CONFLICT')
  return (
    <>
      <div className="stack">
        <Notice tone="warning" title="담당자가 확인 중입니다.">
          이해충돌 "해당 있음"으로 제출하셨습니다. 담당자가 내용을 확인한 뒤 안내해 드립니다. 그때까지는 평가를 진행할 수 없습니다.
        </Notice>
        {pledge && (
          <Card title="제출한 내용">
            <div className="stack stack--sm">
              <p>제출 시각: {formatDateTimeLong(pledge.signedAt)}</p>
              <p>이해충돌 해당 여부: 해당 있음</p>
              {pledge.conflictDetail !== null && <p className="eval-request__text">내용: {pledge.conflictDetail}</p>}
            </div>
          </Card>
        )}
        <p>잘못 고르셨다면 구매 담당자에게 알려 주세요. 담당자가 서약을 다시 받도록 처리하면 이 화면에서 다시 작성할 수 있습니다.</p>
      </div>
      <BottomBar info={<span className="eval-bar-info__main">담당자의 확인을 기다리고 있습니다.</span>}>
        <Button
          size="lg"
          loading={checking}
          onClick={() => {
            setChecking(true)
            void reload().finally(() => setChecking(false))
          }}
        >
          처리되었는지 다시 확인
        </Button>
      </BottomBar>
    </>
  )
}

interface PledgeFormProps {
  template: PledgeTemplate
  /** 지금 몇 번째 서약서인지(1부터) */
  index: number
  total: number
  signerName: string
  onSignerNameChange: (name: string) => void
}

function PledgeForm({ template, index, total, signerName, onSignerNameChange }: PledgeFormProps) {
  const { projectId, setView } = useEvalProject()
  const { run, pending } = useRunAction()
  const confirm = useConfirm()
  const bodyRef = useRef<HTMLDivElement>(null)
  const [read, setRead] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [choice, setChoice] = useState<ConflictChoice | null>(null)
  const [detail, setDetail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const isConflict = template.pledgeType === 'CONFLICT'

  function checkRead() {
    const box = bodyRef.current
    if (!box) return
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - READ_MARGIN) setRead(true)
  }
  // 문안이 짧아 내릴 것이 없으면 처음부터 읽은 것으로 본다.
  useLayoutEffect(checkRead, [])

  const todo: string[] = []
  if (!read) todo.push('서약서 문안을 끝까지 내려 읽어 주세요.')
  if (isConflict && choice === null) todo.push('이해충돌 "해당 없음" 또는 "해당 있음"을 골라 주세요.')
  if (isConflict && choice === 'HAS' && detail.trim() === '') todo.push('어떤 관계인지 내용을 적어 주세요.')
  if (read && !agreed) todo.push('동의 칸에 표시해 주세요.')
  if (signerName.trim() === '') todo.push('성명을 입력해 주세요.')
  const ready = todo.length === 0

  async function submit() {
    if (!ready) return
    if (isConflict && choice === 'HAS') {
      const { confirmed } = await confirm({
        title: '이해충돌 "해당 있음"으로 제출',
        message: '"해당 있음"으로 제출하면 담당자가 확인할 때까지 평가를 진행할 수 없습니다.\n이대로 제출하시겠습니까?',
        confirmLabel: '해당 있음으로 제출',
      })
      if (!confirmed) return
    }
    setError(null)
    const result = await run(
      () =>
        api.signPledge(projectId, template.pledgeType, {
          signerName: signerName.trim(),
          ...(isConflict ? { hasConflict: choice === 'HAS', conflictDetail: choice === 'HAS' ? detail.trim() : null } : {}),
        }),
      { silentError: true, successMessage: `${LABELS.pledgeType[template.pledgeType]}를 제출했습니다.` },
    )
    if (result.ok) setView(result.data)
    else setError(result.message)
  }

  return (
    <>
      <div className="stack">
        <div className="eval-intro">
          <h2 className="eval-intro__title">
            서약서 {index} / {total}: {template.title}
          </h2>
          <p>아래 내용을 끝까지 읽고, 동의하시면 성명을 입력해 제출해 주세요.</p>
        </div>

        <div>
          <div
            ref={bodyRef}
            className={cx('eval-pledge__body', read && 'eval-pledge__body--read')}
            tabIndex={0}
            role="region"
            aria-label={`${template.title} 문안`}
            onScroll={checkRead}
          >
            {template.body}
          </div>
          <p className={read ? 'text-success' : 'text-muted'} aria-live="polite">
            {read ? '문안을 끝까지 읽으셨습니다.' : '문안을 끝까지 내려 읽으면 아래에서 동의할 수 있습니다.'}
          </p>
        </div>

        {isConflict && (
          <Card title="이해충돌 해당 여부">
            <div className="stack">
              <RadioGroup<ConflictChoice>
                label="위 확인서의 내용에 해당하는 관계가 있습니까?"
                value={choice}
                onChange={(value) => {
                  setChoice(value)
                  setError(null)
                }}
                direction="column"
                options={[
                  { value: 'NONE', label: '해당 없음', description: '참가업체와 이해관계가 없습니다.' },
                  { value: 'HAS', label: '해당 있음', description: '참가업체와 이해관계가 있습니다.' },
                ]}
              />
              {choice === 'HAS' && (
                <>
                  <Field label="어떤 관계인지 적어 주세요" required>
                    <Textarea value={detail} onChange={setDetail} rows={3} maxLength={500} />
                  </Field>
                  <Notice tone="warning">
                    "해당 있음"으로 제출하면 담당자가 확인할 때까지 평가를 진행할 수 없습니다.
                  </Notice>
                </>
              )}
            </div>
          </Card>
        )}

        <Card title="동의와 성명">
          <div className="stack">
            <Checkbox
              checked={agreed}
              onChange={setAgreed}
              disabled={!read}
              hint={read ? undefined : '문안을 끝까지 내려 읽으면 표시할 수 있습니다.'}
            >
              {isConflict ? '위 내용을 모두 읽었으며, 사실대로 확인합니다.' : '위 내용을 모두 읽었으며, 이를 지킬 것을 서약합니다.'}
            </Checkbox>
            <Field label="성명" required hint="계정에 등록된 성명과 똑같이 입력해 주세요.">
              <TextInput
                value={signerName}
                onChange={(value) => {
                  onSignerNameChange(value)
                  setError(null)
                }}
                autoComplete="off"
                maxLength={50}
              />
            </Field>
          </div>
        </Card>

        {error !== null && (
          <Notice tone="danger" title="제출하지 못했습니다.">
            {error}
          </Notice>
        )}
      </div>

      <BottomBar
        info={
          <div className="eval-bar-info">
            <span className="eval-bar-info__main">
              서약서 {index} / {total}
            </span>
            <span className="eval-bar-info__reason">{ready ? '제출할 수 있습니다.' : todo[0]}</span>
          </div>
        }
      >
        <Button variant="primary" size="lg" disabled={!ready} loading={pending} onClick={() => void submit()}>
          동의하고 제출
        </Button>
      </BottomBar>
    </>
  )
}

export default function PledgePage() {
  const { view, reload } = useEvalProject()
  // 두 서약서에 같은 성명을 쓰므로 한 번 입력한 성명은 다음 서약서에도 남겨 둔다.
  const [signerName, setSignerName] = useState('')

  if (view.step === 'CONFLICT_HOLD') return <ConflictHold view={view} reload={reload} />

  const signed = new Set(view.pledges.map((pledge) => pledge.pledgeType))
  const current = ORDER.find((type) => !signed.has(type))
  // 모두 제출했으면 사업 틀이 다음 단계로 보낸다.
  if (current === undefined) return null

  const template = view.pledgeTemplates.find((row) => row.pledgeType === current)
  if (template === undefined) {
    return (
      <Notice tone="danger" title={`${LABELS.pledgeType[current]} 양식이 등록되어 있지 않습니다.`}>
        서약서를 제출할 수 없습니다. 구매 담당자에게 알려 주세요.
      </Notice>
    )
  }

  return (
    <PledgeForm
      key={template.id}
      template={template}
      index={ORDER.indexOf(current) + 1}
      total={ORDER.length}
      signerName={signerName}
      onSignerNameChange={setSignerName}
    />
  )
}
