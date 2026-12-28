/**
 * 안내 메일 쓰기: 받는 위원, 제목과 본문, 치환 자리, 미리보기, 위원별 메일 프로그램 열기, 보내기(기록).
 * 프로토타입은 메일 서버가 없어 보내기를 눌러도 기록만 남는다. 그 사실을 버튼 가까이에 적는다.
 */
import { useId, useMemo, useRef, useState } from 'react'
import { api } from '../../api'
import { MAIL_BODY_MAX_LENGTH, MAIL_SUBJECT_MAX_LENGTH, mailTemplateProblems } from '../../domain/mailRules'
import { DEFAULT_MAIL_BODY, DEFAULT_MAIL_SUBJECT, MAIL_FIELDS } from '../../domain/mailTemplate'
import type { Id, Project } from '../../domain/types'
import { allowExternalAppLink, DISCARD_ON_CLOSE, useRunAction, useUnsavedChanges } from '../../hooks'
import { Button, Checkbox, Field, Notice, Select, Textarea, TextInput, useConfirm, useToast } from '../../ui'
import { insertAt, isLocalOnlyUrl, mailtoWithFallback, renderFor, selectableIds, SHORT_MAIL_BODY } from './mailModel'
import type { MailRecipient, MailTemplate, MailtoBody } from './mailModel'

export interface MailComposerProps {
  project: Project
  departmentName: string
  recipients: MailRecipient[]
  /** 처음에 골라 둘 위원 */
  initialSelected: Id[]
  onClose: () => void
}

const DEFAULT_TEMPLATE: MailTemplate = { subject: DEFAULT_MAIL_SUBJECT, body: DEFAULT_MAIL_BODY }

function sameTemplate(a: MailTemplate, b: MailTemplate): boolean {
  return a.subject === b.subject && a.body === b.body
}

/** 메일 프로그램으로 여는 버튼에 붙이는 말 */
const MAILTO_NOTE: Record<MailtoBody, string> = { FULL: '', SHORT: '(짧은 본문)', NONE: '(본문 제외)' }

export function MailComposer({ project, departmentName, recipients, initialSelected, onClose }: MailComposerProps) {
  const confirm = useConfirm()
  const toast = useToast()
  const { run, pending } = useRunAction()
  const recipientsTitleId = useId()
  const [picked, setPicked] = useState<Id[]>(initialSelected)
  const [subject, setSubject] = useState(DEFAULT_MAIL_SUBJECT)
  const [body, setBody] = useState(DEFAULT_MAIL_BODY)
  /** 마지막으로 기록에 남긴 문안 */
  const [sent, setSent] = useState<MailTemplate>(DEFAULT_TEMPLATE)
  const [previewId, setPreviewId] = useState<Id | null>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  /** 마지막으로 커서가 있던 입력란. 한 번도 누르지 않았으면 본문 끝에 넣는다. */
  const lastField = useRef<'subject' | 'body' | null>(null)

  // 고친 문안은 기록에 남기기 전까지 이 화면에만 있다.
  const dirty = !sameTemplate({ subject, body }, DEFAULT_TEMPLATE) && !sameTemplate({ subject, body }, sent)
  useUnsavedChanges(dirty)

  const appBaseUrl = window.location.origin
  // 고른 뒤에 제외되거나 이메일이 지워진 위원은 빠진다.
  const selected = recipients.filter((row) => row.blockedReason === null && picked.includes(row.projectEvaluatorId))
  const all = selectableIds(recipients)
  const unsubmitted = selectableIds(recipients, true)
  const problems = useMemo(() => mailTemplateProblems({ subject, body }), [subject, body])
  const blockedReasons = [...(selected.length === 0 ? ['받는 위원을 1명 이상 골라 주세요.'] : []), ...problems]

  const messages = selected.map((recipient) => {
    const context = { project, departmentName, appBaseUrl }
    const mail = renderFor({ subject, body }, recipient, context)
    const short = renderFor({ subject, body: SHORT_MAIL_BODY }, recipient, context)
    return { recipient, mail, link: mailtoWithFallback(recipient.email, mail, short.body) }
  })
  const preview = messages.find((row) => row.recipient.projectEvaluatorId === previewId) ?? messages.at(0)
  const anyShortened = messages.some((row) => row.link.body === 'SHORT')
  const anyWithoutBody = messages.some((row) => row.link.body === 'NONE')

  function toggle(id: Id, checked: boolean) {
    setPicked((prev) => (checked ? [...prev.filter((item) => item !== id), id] : prev.filter((item) => item !== id)))
  }

  function insertField(name: string) {
    const target = lastField.current ?? 'body'
    const element = target === 'subject' ? subjectRef.current : bodyRef.current
    const text = target === 'subject' ? subject : body
    const end = text.length
    const untouched = lastField.current === null
    const next = insertAt(
      text,
      `{${name}}`,
      untouched ? end : (element?.selectionStart ?? end),
      untouched ? end : (element?.selectionEnd ?? end),
    )
    if (target === 'subject') setSubject(next.text)
    else setBody(next.text)
    lastField.current = target
    // 바뀐 글이 입력란에 들어간 뒤에 커서를 옮긴다.
    setTimeout(() => {
      element?.focus()
      element?.setSelectionRange(next.caret, next.caret)
    }, 0)
  }

  async function copyBody(name: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${name} 위원에게 보낼 본문을 복사했습니다. 메일 창에 붙여 넣으세요.`)
    } catch {
      toast.error('본문을 복사하지 못했습니다. 미리보기의 본문을 직접 선택해 복사해 주세요.')
    }
  }

  async function close() {
    if (dirty && !(await confirm(DISCARD_ON_CLOSE)).confirmed) return
    onClose()
  }

  async function send() {
    const { confirmed } = await confirm({
      title: '안내 메일 보내기',
      message: [
        `받는 위원 ${selected.length}명: ${selected.map((row) => row.name).join(', ')}`,
        '',
        '시연에서는 실제로 발송되지 않습니다. 위원마다 채운 제목과 본문을 발송 기록에만 남깁니다.',
        '남긴 기록은 고치거나 지울 수 없습니다.',
      ].join('\n'),
      confirmLabel: '기록 남기기',
    })
    if (!confirmed) return
    const result = await run(
      () =>
        api.sendEvaluatorMail(project.id, {
          projectEvaluatorIds: selected.map((row) => row.projectEvaluatorId),
          subject,
          body,
          appBaseUrl,
        }),
      { successMessage: `안내 메일 ${selected.length}건을 기록했습니다. 시연이라 실제로 발송되지는 않았습니다.` },
    )
    if (result.ok) setSent({ subject, body })
  }

  return (
    <div className="stack mail-composer">
      <div role="group" aria-labelledby={recipientsTitleId} className="stack stack--sm">
        <div className="row row--between">
          <h3 id={recipientsTitleId} className="text-bold">
            받는 위원 ({selected.length}명)
          </h3>
          <div className="row">
            <Button size="sm" onClick={() => setPicked(all)} disabled={all.length === 0}>
              모두 ({all.length}명)
            </Button>
            <Button size="sm" onClick={() => setPicked(unsubmitted)} disabled={unsubmitted.length === 0}>
              아직 제출하지 않은 위원 ({unsubmitted.length}명)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked([])} disabled={selected.length === 0}>
              선택 해제
            </Button>
          </div>
        </div>
        <div className="mail-recipients">
          {recipients.map((row) => (
            <Checkbox
              key={row.projectEvaluatorId}
              checked={row.blockedReason === null && picked.includes(row.projectEvaluatorId)}
              onChange={(checked) => toggle(row.projectEvaluatorId, checked)}
              disabled={row.blockedReason !== null}
              hint={row.blockedReason ?? `${row.email} · ${row.unsubmitted ? '제출 전' : '제출 완료'}`}
            >
              {row.name}
            </Checkbox>
          ))}
        </div>
      </div>

      <div className="mail-edit">
        <div className="stack">
          <Field label="제목" required>
            <TextInput
              ref={subjectRef}
              value={subject}
              onChange={setSubject}
              onFocus={() => (lastField.current = 'subject')}
              maxLength={MAIL_SUBJECT_MAX_LENGTH}
            />
          </Field>
          <Field label="본문" required>
            <Textarea
              ref={bodyRef}
              value={body}
              onChange={setBody}
              onFocus={() => (lastField.current = 'body')}
              rows={18}
              maxLength={MAIL_BODY_MAX_LENGTH}
            />
          </Field>
          <div className="stack stack--sm" role="group" aria-label="치환 자리 넣기">
            <p className="text-sm text-muted">
              누르면 커서 자리에 들어가고, 위원마다 알맞은 값으로 바뀝니다. 비밀번호, 업체명, 입찰가격은 메일에 적지 마세요.
            </p>
            <div className="row">
              {MAIL_FIELDS.map((name) => (
                <Button key={name} size="sm" onClick={() => insertField(name)}>
                  {`{${name}}`}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <section className="stack stack--sm" aria-label="미리보기">
          {preview === undefined ? (
            <>
              <h3 className="text-bold">미리보기</h3>
              <p className="text-muted">받는 위원을 고르면 그 위원에게 가는 내용이 나옵니다.</p>
            </>
          ) : (
            <>
              <Field label="미리보기">
                <Select
                  value={String(preview.recipient.projectEvaluatorId)}
                  onChange={(value) => setPreviewId(Number(value))}
                  options={selected.map((row) => ({
                    value: String(row.projectEvaluatorId),
                    label: `${row.name} 위원에게 가는 내용`,
                  }))}
                />
              </Field>
              <MailContent to={preview.recipient.email} subject={preview.mail.subject} body={preview.mail.body} />
            </>
          )}
        </section>
      </div>

      {isLocalOnlyUrl(appBaseUrl) && (
        <p className="text-sm text-muted">
          지금 화면의 주소({appBaseUrl})는 이 PC에서만 열립니다. 메일에 든 링크도 다른 PC에서는 열리지 않습니다.
        </p>
      )}

      {messages.length > 0 && problems.length === 0 && (
        <div className="stack stack--sm">
          <h3 className="text-bold">내 메일 프로그램으로 직접 보내기</h3>
          <p className="text-sm text-muted">
            받는 사람, 제목, 본문을 채워 이 PC의 메일 프로그램을 엽니다. 실제 발송은 메일 프로그램에서 하며, 보냈는지는 이
            시스템에 남지 않습니다.
          </p>
          {(anyShortened || anyWithoutBody) && (
            <Notice tone="warning" title="본문이 길어 메일 프로그램에 한 번에 넘길 수 없습니다">
              {anyShortened && (
                <p>
                  "짧은 본문"으로 표시된 위원은 위의 본문 대신 사업명, 평가 화면 링크, 비밀번호 안내만 담아 엽니다. 위의 본문을
                  그대로 보내려면 [본문 복사]를 누른 뒤 메일 창의 본문을 지우고 붙여 넣으세요.
                </p>
              )}
              {anyWithoutBody && (
                <p>
                  "본문 제외"로 표시된 위원은 받는 사람과 제목만 채워서 엽니다. [본문 복사]를 누른 뒤 메일 창에 붙여 넣거나, 제목을
                  줄여 주세요.
                </p>
              )}
            </Notice>
          )}
          <ul className="mail-links">
            {messages.map(({ recipient, mail, link }) => (
              <li key={recipient.projectEvaluatorId}>
                <span className="mail-links__name">
                  {recipient.name} <span className="text-muted">{recipient.email}</span>
                </span>
                <span className="row">
                  <a
                    className="ui-button ui-button--secondary ui-button--sm"
                    href={link.href}
                    onClick={allowExternalAppLink}
                    aria-label={`${recipient.name} 메일 프로그램으로 열기${MAILTO_NOTE[link.body]}`}
                  >
                    메일 프로그램으로 열기{MAILTO_NOTE[link.body]}
                  </a>
                  {link.body !== 'FULL' && (
                    <Button
                      size="sm"
                      onClick={() => void copyBody(recipient.name, mail.body)}
                      aria-label={`${recipient.name} 본문 복사`}
                    >
                      본문 복사
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Notice tone="warning" title="시연에서는 실제로 발송되지 않습니다">
        [안내 메일 보내기]를 누르면 보낼 내용이 아래 발송 기록에만 남습니다. 지금 실제로 보내려면 위원마다 있는 [메일
        프로그램으로 열기]를 쓰세요.
      </Notice>
      {blockedReasons.length > 0 && (
        <ul className="mail-problems text-sm text-danger" aria-label="보낼 수 없는 이유">
          {blockedReasons.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <div className="row row--end">
        <Button onClick={() => void close()}>닫기</Button>
        <Button variant="primary" onClick={() => void send()} loading={pending} disabled={blockedReasons.length > 0}>
          안내 메일 보내기({selected.length}명)
        </Button>
      </div>
    </div>
  )
}

/** 채워진 메일 한 통. 미리보기와 기록의 본문 보기가 함께 쓴다. */
export function MailContent({ to, subject, body }: { to: string; subject: string; body: string }) {
  return (
    <div className="mail-content">
      <dl className="mail-content__head">
        <dt>받는 사람</dt>
        <dd>{to}</dd>
        <dt>제목</dt>
        <dd>{subject}</dd>
      </dl>
      <div className="mail-content__body">{body}</div>
    </div>
  )
}
