import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

export type SelectTone = 'ok' | 'warn' | 'danger' | 'info' | 'off'

export interface SelectOption {
  value: string
  label: string
  tone?: SelectTone
  hint?: string
  disabled?: boolean
}

export interface SelectProps {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  id?: string
  className?: string
  style?: CSSProperties
  'aria-label'?: string
  compact?: boolean
  variant?: 'ops' | 'store' | 'rack'
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  id,
  className = '',
  style,
  'aria-label': ariaLabel,
  compact,
  variant = 'ops',
}: SelectProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; maxHeight: number; above: boolean } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const selectedIndex = options.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const updatePos = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const gap = 6
    const maxMenuH = 296
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const estimatedH = Math.min(maxMenuH, options.length * 38 + 14)
    const above = spaceBelow < Math.min(estimatedH, 180) && spaceAbove > spaceBelow
    const maxHeight = Math.max(120, Math.min(maxMenuH, above ? spaceAbove - gap : spaceBelow - gap))
    const minWidth = Math.max(rect.width, 168)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - minWidth - 12))
    const top = above ? Math.max(12, rect.top - gap) : rect.bottom + gap
    setPos({ top, left, minWidth, maxHeight, above })
  }

  useLayoutEffect(() => {
    if (!open) return
    updatePos()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
        return
      }
      if (e.key === 'Tab') {
        setOpen(false)
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const dir = e.key === 'ArrowDown' ? 1 : -1
        setActiveIndex((cur) => {
          let next = cur
          for (let step = 0; step < options.length; step++) {
            next = (next + dir + options.length) % options.length
            if (!options[next]?.disabled) return next
          }
          return cur
        })
      } else if (e.key === 'Home') {
        e.preventDefault()
        const idx = options.findIndex((o) => !o.disabled)
        if (idx >= 0) setActiveIndex(idx)
      } else if (e.key === 'End') {
        e.preventDefault()
        for (let i = options.length - 1; i >= 0; i--) {
          if (!options[i].disabled) { setActiveIndex(i); break }
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        const item = options[activeIndex]
        if (item && !item.disabled) {
          onChange(item.value)
          setOpen(false)
          triggerRef.current?.focus()
        }
      }
    }
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      updatePos()
    }
    const onResize = () => updatePos()
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, options])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const item = menuRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`)
    item?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const openMenu = () => {
    if (disabled) return
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled))
    setOpen(true)
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={`ui-select-trigger is-${variant} ${compact ? 'is-compact' : ''} ${open ? 'is-open' : ''} ${className}`}
        style={style}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            openMenu()
          }
        }}
      >
        <span className="ui-select-value">
          {selected?.tone && <span className={`ui-select-dot ${selected.tone}`} aria-hidden="true" />}
          <span className={`ui-select-text ${!selected ? 'is-placeholder' : ''}`}>
            {selected?.label ?? placeholder ?? (variant === 'store' ? 'Select…' : 'Chọn…')}
          </span>
        </span>
        <svg className="ui-select-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && pos && createPortal(
        <div
          ref={menuRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={`ui-select-menu is-${variant} ${pos.above ? 'is-above' : ''}`}
          style={{
            top: pos.top,
            left: pos.left,
            minWidth: pos.minWidth,
            maxHeight: pos.maxHeight,
          }}
        >
          {options.length === 0 ? (
            <div className="ui-select-empty">{variant === 'store' ? 'No options' : 'Không có lựa chọn'}</div>
          ) : options.map((opt, idx) => {
            const isSel = opt.value === value
            const isAct = idx === activeIndex
            return (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                role="option"
                data-idx={idx}
                disabled={opt.disabled}
                aria-selected={isSel}
                className={`ui-select-opt ${isSel ? 'is-selected' : ''} ${isAct ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  if (opt.disabled) return
                  onChange(opt.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="ui-select-opt-main">
                  {opt.tone && <span className={`ui-select-dot ${opt.tone}`} aria-hidden="true" />}
                  <span className="ui-select-opt-label">
                    <span>{opt.label}</span>
                    {opt.hint && <span className="ui-select-opt-hint">{opt.hint}</span>}
                  </span>
                </span>
                {isSel && (
                  <svg className="ui-select-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
