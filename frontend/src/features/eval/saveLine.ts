/**
 * 평가 입력을 저장하는 줄. 위원 한 명의 사업 하나에 하나만 둔다.
 * 사용 예: const line = openSaveLine(user.id, projectId)   // EvalProjectLayout. 평가 화면은 useAutoSave로 쓴다.
 *
 * - 바뀐 값(patch)만 보낸다. 같은 key로 아직 저장하지 못한 값이 있으면 합쳐서 한 번에 보낸다.
 * - 쉬지 않고 고쳐도 MAX_WAIT_MS마다 한 번은 보낸다.
 * - 저장은 한 번에 하나씩 차례로 보낸다. 화면을 나갔다 돌아와도 같은 줄을 쓰므로 늦게 보낸 값이 먼저 보낸 값에 덮이지 않는다.
 * - 실패한 저장은 기억해 두었다가 flush() 때 다시 보낸다.
 * - 화면이 가려지거나 닫힐 때 남은 저장을 보내고, 끝나지 않은 저장이 있으면 닫기 전에 브라우저가 묻는다.
 * - 사업 화면을 떠나면 남은 저장을 마저 보내고 줄을 없앤다. 그 사이 로그인한 사람이 바뀌었으면 보내지 않고 버린다.
 *
 * scope는 저장을 나누는 단위(업체)다. 상태와 실패는 scope마다 따로 본다.
 */
import { api } from '../../api'
import type { MyProjectView } from '../../api'
import type { Id } from '../../domain/types'
import { toActionFailure } from '../../hooks'
import { notifyUnauthenticated } from '../../hooks/events'

/** 계속 고치는 동안 저장을 미루는 최대 시간(ms) */
export const MAX_WAIT_MS = 3000

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

export interface AutoSaveState {
  /** saving: 보내는 중이거나 곧 보낼 저장이 있음 */
  status: AutoSaveStatus
  /** 마지막으로 저장에 성공한 시각 */
  savedAt: Date | null
  /** 실패했을 때 사용자에게 보여줄 문장(API가 준 문장 그대로) */
  errorMessage: string | null
}

export type SavePatch = Record<string, unknown>

interface Job<T> {
  scope: string
  key: string
  patch: SavePatch
  send: (patch: SavePatch) => Promise<T>
  /** 이 값을 적은 화면이 알고 있던 평가 초기화 시각(MyProjectView.resetAt) */
  resetAt: string | null
  /** 한 번 실패한 값이 들어 있음. 다시 보내는 동안에도 저장에 성공할 때까지 남는다. */
  retry?: boolean
  /** 사용자가 버리기로 한 값. 이미 보낸 저장이라 거둘 수 없지만, 실패하면 남기지 않는다. */
  abandoned?: boolean
}

interface Waiting<T> extends Job<T> {
  timer: ReturnType<typeof setTimeout>
  /** 처음 미루기 시작한 시각 */
  since: number
}

interface Failed<T> extends Job<T> {
  message: string | null
}

export interface SaveLine<T> {
  /** 사업 화면이 떠 있는 동안 붙여 둔다. 저장이 끝날 때마다 onSaved를 부른다. 돌려주는 함수로 뗀다. */
  attach: (onSaved: (result: T) => void) => () => void
  /** 이 scope의 입력 화면이 떠 있음을 알린다. 돌려주는 함수를 부르면 기다리던 저장을 보내고, 이미 실패한 저장은 버린다. */
  enter: (scope: string) => () => void
  /** 고칠 수 있는 scope를 알린다. 제출한 업체처럼 닫힌 곳의 저장은 받아 주지 않으므로 버린다. */
  setOpen: (isOpen: (scope: string) => boolean) => void
  /**
   * 화면이 읽은 평가 초기화 시각(MyProjectView.resetAt)을 알린다. 그 초기화 전의 화면에서 적은 저장을 모두 버린다.
   * 초기화 전에 적은 값이 다시 저장되지 않게, 읽은 자료를 화면에 반영하기 전에 부른다.
   */
  noteReset: (resetAt: string | null) => void
  /** delayMs 뒤에 patch를 저장한다. 같은 key로 아직 저장하지 못한 patch가 있으면 그 위에 덮어 합친다. */
  schedule: (job: Job<T>, delayMs: number) => void
  /** 아직 보내지 않은 값을 버린다. fields를 주면 그 값만 버리고 나머지는 저장한다. */
  cancel: (scope: string, key: string, fields?: string[]) => void
  /** 이 key에 끝나지 않았거나 실패한 저장이 있으면 그 값을 합친 것. 없으면 null */
  unsaved: (scope: string, key: string) => SavePatch | null
  /** 기다리는 저장을 지금 보낸다. 실패한 저장은 건드리지 않는다. */
  sendWaiting: (scope: string) => void
  /** 기다리는 저장과 실패한 저장을 지금 모두 보내고 줄이 빌 때까지 기다린다. 전부 저장되면 true */
  flush: (scope: string) => Promise<boolean>
  stateOf: (scope: string) => AutoSaveState
  /** 실패한 뒤 아직 저장에 성공하지 못한 값이 있는지. 다시 보내는 중에도 true */
  hasFailed: (scope: string) => boolean
  /** 상태가 바뀔 때마다 달라지는 번호와 구독(useSyncExternalStore용) */
  version: () => number
  subscribe: (listener: () => void) => () => void
}

interface SaveLineOptions {
  /** 지금 로그인한 사람이 이 줄의 주인인지. 사업 화면이 없을 때 보내기 전에 확인한다. */
  isOwner: () => Promise<boolean>
  /** 화면이 붙었을 때와, 화면 없이 할 일을 마쳤을 때 */
  onAttach?: () => void
  onFinish?: () => void
}

export function createSaveLine<T>({ isOwner, onAttach, onFinish }: SaveLineOptions): SaveLine<T> {
  // 저장은 waiting(미루는 중) → queue(차례를 기다림) → sending(보내는 중)을 거치고, 실패하면 failed에 남는다.
  const waiting = new Map<string, Waiting<T>>()
  let queue: Job<T>[] = []
  let sending: Job<T> | null = null
  const failed = new Map<string, Failed<T>>()
  let worker: Promise<void> | null = null

  const savedAt = new Map<string, Date>()
  let isOpen: (scope: string) => boolean = () => true
  const screens = new Set<(result: T) => void>()
  /** scope마다 떠 있는 입력 화면의 수 */
  const forms = new Map<string, number>()

  let versionNo = 0
  const subscribers = new Set<() => void>()

  const idOf = (row: { scope: string; key: string }) => `${row.scope}/${row.key}`
  const hasUnsaved = () => sending !== null || queue.length > 0 || waiting.size > 0 || failed.size > 0

  // 닫히는 순간에 보낸 저장은 끝난다는 보장이 없으므로, 끝나지 않은 저장이 있을 때만 떠나기 전에 묻는다.
  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsaved()) return
    sendAll()
    event.preventDefault()
  }

  function publish() {
    if (screens.size > 0 && hasUnsaved()) window.addEventListener('beforeunload', onBeforeUnload)
    else window.removeEventListener('beforeunload', onBeforeUnload)
    versionNo += 1
    subscribers.forEach((listener) => listener())
  }

  /** 아직 보내지 않은 저장을 고르는 것만 남긴다. */
  function keepOnly(keep: (row: Job<T>) => boolean) {
    for (const [id, entry] of waiting) {
      if (keep(entry)) continue
      clearTimeout(entry.timer)
      waiting.delete(id)
    }
    queue = queue.filter(keep)
    for (const [id, row] of failed) if (!keep(row)) failed.delete(id)
  }

  async function sendOne(job: Job<T>): Promise<void> {
    try {
      if (screens.size === 0 && !(await isOwner())) {
        keepOnly(() => false)
        return
      }
      const result = await job.send(job.patch)
      savedAt.set(job.scope, new Date())
      screens.forEach((onSaved) => onSaved(result))
    } catch (e) {
      const failure = toActionFailure(e)
      if (failure.code === 'UNKNOWN') console.error(e)
      if (failure.code === 'UNAUTHENTICATED') {
        // 로그인이 풀리면 화면도 사라진다. 다음에 로그인한 사람의 것으로 보내지 않게 모두 버린다.
        keepOnly(() => false)
        if (screens.size > 0) notifyUnauthenticated()
        return
      }
      if (!isOpen(job.scope) || job.abandoned) return
      // 그 사이에 같은 항목을 또 고쳤으면 못 보낸 값을 그 저장에 얹는다.
      const later = queue.find((row) => idOf(row) === idOf(job)) ?? waiting.get(idOf(job))
      if (later) {
        later.patch = { ...job.patch, ...later.patch }
        later.retry = true
      }
      // 원인을 알 수 없는 실패는 일반 문구가 겹치지 않게 비워 두고, 화면이 다시 저장하는 방법을 안내한다.
      else failed.set(idOf(job), { ...job, retry: true, message: failure.code === 'UNKNOWN' ? null : failure.message })
    }
  }

  async function work(): Promise<void> {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      sending = job
      publish()
      // 알림은 띄우지 않는다. 결과는 아래 고정 막대에 보여준다.
      await sendOne(job)
      sending = null
      publish()
    }
    worker = null
    if (screens.size === 0) finish()
  }

  /** 화면 없이 할 일을 마쳤다. 알려 줄 화면이 없으므로 끝내 실패한 저장은 남기지 않는다. */
  function finish() {
    keepOnly(() => false)
    publish()
    onFinish?.()
  }

  function enqueue({ scope, key, patch, send, resetAt, retry }: Job<T>) {
    const queued = queue.find((row) => row.scope === scope && row.key === key)
    if (queued) {
      queued.patch = { ...queued.patch, ...patch }
      queued.send = send
      queued.resetAt = resetAt
      queued.retry ||= retry
    } else {
      queue.push({ scope, key, patch, send, resetAt, retry })
    }
    worker ??= work()
  }

  function sendWaiting(scope?: string) {
    for (const [id, row] of waiting) {
      if (scope !== undefined && row.scope !== scope) continue
      clearTimeout(row.timer)
      waiting.delete(id)
      enqueue(row)
    }
  }

  /** 기다리는 저장과 실패한 저장을 모두 줄에 넣는다. scope를 주면 그 scope만 넣는다. */
  function sendAll(scope?: string) {
    for (const [id, row] of [...failed]) {
      if (scope !== undefined && row.scope !== scope) continue
      failed.delete(id)
      enqueue(row)
    }
    sendWaiting(scope)
  }

  // 다른 탭이나 앱으로 옮기거나 창을 닫을 때도 남은 저장을 보낸다.
  const onHide = () => sendAll()
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') sendAll()
  }

  /** 실패한 저장과, 실패해서 다시 보내려던 저장을 버린다. */
  function dropFailed(scope: string) {
    const drop = (row: Job<T>) => row.scope === scope && row.retry === true
    for (const [id, row] of failed) if (drop(row)) failed.delete(id)
    for (const [id, row] of waiting) {
      if (!drop(row)) continue
      clearTimeout(row.timer)
      waiting.delete(id)
    }
    queue = queue.filter((row) => !drop(row))
    if (sending !== null && drop(sending)) sending.abandoned = true
  }

  /** 떠난 화면의 뒷정리. 떼자마자 다시 붙는 경우(개발 모드의 StrictMode)가 있어 한 박자 늦게 한다. */
  function settle() {
    for (const [scope, count] of forms) {
      if (count > 0) continue
      forms.delete(scope)
      // hasFailed면 떠나기 전에 묻는다. 실패를 보고도 떠나는 길은 "저장하지 않고 이동"뿐이므로 다시 보내지 않는다.
      dropFailed(scope)
      sendWaiting(scope)
    }
    if (screens.size === 0) {
      sendAll()
      if (worker === null) finish()
    }
    publish()
  }

  return {
    attach(onSaved) {
      if (screens.size === 0) {
        window.addEventListener('pagehide', onHide)
        document.addEventListener('visibilitychange', onVisibility)
        onAttach?.()
      }
      screens.add(onSaved)
      publish()
      return () => {
        screens.delete(onSaved)
        if (screens.size === 0) {
          window.removeEventListener('pagehide', onHide)
          document.removeEventListener('visibilitychange', onVisibility)
        }
        queueMicrotask(settle)
      }
    },
    enter(scope) {
      forms.set(scope, (forms.get(scope) ?? 0) + 1)
      return () => {
        forms.set(scope, (forms.get(scope) ?? 1) - 1)
        queueMicrotask(settle)
      }
    },
    setOpen(next) {
      isOpen = next
      keepOnly((row) => isOpen(row.scope))
      publish()
    },
    noteReset(resetAt) {
      if (resetAt === null) return
      const isOld = (row: Job<T>) => row.resetAt === null || row.resetAt < resetAt
      keepOnly((row) => !isOld(row))
      if (sending !== null && isOld(sending)) sending.abandoned = true
      publish()
    },
    schedule({ scope, key, patch, send, resetAt }, delayMs) {
      const id = idOf({ scope, key })
      const previous = waiting.get(id)
      if (previous) clearTimeout(previous.timer)
      const since = previous?.since ?? Date.now()
      const retry = failed.has(id) || previous?.retry === true
      const merged = { ...failed.get(id)?.patch, ...previous?.patch, ...patch }
      failed.delete(id)
      const timer = setTimeout(
        () => {
          const entry = waiting.get(id)
          waiting.delete(id)
          if (entry) enqueue(entry)
        },
        Math.max(0, Math.min(delayMs, since + MAX_WAIT_MS - Date.now())),
      )
      waiting.set(id, { scope, key, patch: merged, send, resetAt, retry, timer, since })
      publish()
    },
    cancel(scope, key, fields) {
      const id = idOf({ scope, key })
      let changed = false
      /** 버리고 남은 것이 있으면 true */
      const strip = (row: Job<T>): boolean => {
        const kept = fields === undefined ? [] : Object.entries(row.patch).filter(([name]) => !fields.includes(name))
        if (kept.length === Object.keys(row.patch).length) return true
        changed = true
        row.patch = Object.fromEntries(kept)
        return kept.length > 0
      }
      const entry = waiting.get(id)
      if (entry && !strip(entry)) {
        clearTimeout(entry.timer)
        waiting.delete(id)
      }
      const failure = failed.get(id)
      if (failure && !strip(failure)) failed.delete(id)
      queue = queue.filter((row) => idOf(row) !== id || strip(row))
      if (changed) publish()
    },
    unsaved(scope, key) {
      const id = idOf({ scope, key })
      const rows = [failed.get(id), sending, ...queue, waiting.get(id)].filter((row) => row != null && idOf(row) === id && !row.abandoned)
      return rows.length === 0 ? null : Object.assign({}, ...rows.map((row) => row?.patch))
    },
    sendWaiting,
    async flush(scope) {
      sendAll(scope)
      // 줄이 다 빌 때까지 기다린다(기다리는 동안 새로 들어온 것도 포함).
      while (worker !== null) await worker
      return ![...failed.values()].some((row) => row.scope === scope)
    },
    stateOf(scope) {
      const mine = (row: Job<T>) => row.scope === scope
      const failure = [...failed.values()].filter(mine).at(-1)
      let status: AutoSaveStatus
      if ((sending !== null && mine(sending)) || queue.some(mine)) status = 'saving'
      else if (failure) status = 'failed'
      else if ([...waiting.values()].some(mine)) status = 'saving'
      else status = savedAt.has(scope) ? 'saved' : 'idle'
      return {
        status,
        savedAt: savedAt.get(scope) ?? null,
        errorMessage: status === 'failed' ? (failure?.message ?? null) : null,
      }
    },
    hasFailed(scope) {
      const rows = [...failed.values(), sending, ...queue, ...waiting.values()]
      return rows.some((row) => row !== null && row.scope === scope && row.retry === true && !row.abandoned)
    },
    version: () => versionNo,
    subscribe(listener) {
      subscribers.add(listener)
      return () => {
        subscribers.delete(listener)
      }
    },
  }
}

/** 화면이 붙어 있거나, 화면을 떠난 뒤 아직 저장을 마치지 못한 줄 */
const lines = new Map<string, SaveLine<MyProjectView>>()

/** 이 위원의 이 사업 저장 줄. 앞서 떠난 화면의 저장이 끝나지 않았으면 그 줄을 이어 쓴다. */
export function openSaveLine(userId: Id | null, projectId: Id): SaveLine<MyProjectView> {
  const name = `${userId}:${projectId}`
  const existing = lines.get(name)
  if (existing) return existing
  const line: SaveLine<MyProjectView> = createSaveLine<MyProjectView>({
    isOwner: async () => ((await api.me())?.id ?? null) === userId,
    onAttach: () => lines.set(name, line),
    onFinish: () => {
      if (lines.get(name) === line) lines.delete(name)
    },
  })
  return line
}
