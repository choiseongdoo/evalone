/**
 * 사용 예(화면 안에서 바꾸는 탭): <Tabs label="문서 종류" value={tab} onChange={setTab} items={[{ key: 'sheet', label: '평가표' }, { key: 'tally', label: '평가집계표' }]} />
 * 사용 예(주소가 바뀌는 탭): <NavTabs label="사업 상세" items={[{ to: 'info', label: '기본정보' }, { to: 'results', label: '집계·순위', disabled: true, disabledReason: '평가 개시 후에 쓸 수 있습니다' }]} />
 */
import { useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { NavLink } from 'react-router'
import { cx } from './cx'

export interface TabItem<K extends string = string> {
  key: K
  label: ReactNode
  disabled?: boolean
}

export interface TabsProps<K extends string = string> {
  /** 탭 묶음의 이름(화면낭독기용) */
  label: string
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  /** 탭 패널의 id를 만들 때 쓰는 앞머리. 패널에 id={`${idPrefix}-panel-${key}`}를 주면 연결된다. */
  idPrefix?: string
  className?: string
}

/** 화면 안에서 내용을 바꾸는 탭. 좌우 화살표, Home, End로 옮겨 다닌다. */
export function Tabs<K extends string = string>({ label, items, value, onChange, idPrefix, className }: TabsProps<K>) {
  const listRef = useRef<HTMLDivElement>(null)

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const enabled = items.filter((item) => !item.disabled)
    const current = enabled.findIndex((item) => item.key === value)
    let next = -1
    if (e.key === 'ArrowRight') next = (current + 1) % enabled.length
    else if (e.key === 'ArrowLeft') next = (current - 1 + enabled.length) % enabled.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = enabled.length - 1
    if (next < 0 || enabled.length === 0) return
    e.preventDefault()
    const target = enabled[next]
    onChange(target.key)
    listRef.current?.querySelector<HTMLElement>(`[data-tab-key="${CSS.escape(target.key)}"]`)?.focus()
  }

  return (
    <div ref={listRef} role="tablist" aria-label={label} className={cx('ui-tabs', className)} onKeyDown={handleKeyDown}>
      {items.map((item) => {
        const selected = item.key === value
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-tab-${item.key}` : undefined}
            aria-selected={selected}
            aria-controls={idPrefix ? `${idPrefix}-panel-${item.key}` : undefined}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            data-tab-key={item.key}
            className="ui-tabs__tab"
            onClick={() => onChange(item.key)}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

export interface NavTabItem {
  /** 이동할 경로(상대 경로 가능) */
  to: string
  label: ReactNode
  /** 잠긴 탭. 숨기지 않고 비활성으로 보여준다. */
  disabled?: boolean
  /** 잠긴 이유. 마우스를 올리거나 화면낭독기로 읽을 때 나온다. */
  disabledReason?: string
  /** 하위 경로까지 포함하지 않고 정확히 같을 때만 선택 표시 */
  end?: boolean
}

export interface NavTabsProps {
  label: string
  items: NavTabItem[]
  className?: string
}

/** 주소가 바뀌는 탭(사업 상세의 탭). 링크 목록이므로 Tab 키로 옮겨 다닌다. */
export function NavTabs({ label, items, className }: NavTabsProps) {
  return (
    <nav aria-label={label} className={cx('ui-tabs', className)}>
      {items.map((item) =>
        item.disabled ? (
          <span
            key={item.to}
            className="ui-tabs__tab ui-tabs__tab--disabled"
            aria-disabled="true"
            title={item.disabledReason}
          >
            {item.label}
            {item.disabledReason && <span className="visually-hidden"> ({item.disabledReason})</span>}
          </span>
        ) : (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => cx('ui-tabs__tab', isActive && 'ui-tabs__tab--active')}
          >
            {item.label}
          </NavLink>
        ),
      )}
    </nav>
  )
}
