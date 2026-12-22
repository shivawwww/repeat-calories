'use client'

import { useEffect, useId, useRef, useState } from 'react'

export interface ComboOption {
  value: string
  hint?: string // small text on the right, e.g. "ingredient" or last rate
}

// Text box with a dropdown: type anything, or pick from the list. The list
// filters as you type; ▾ (or focusing an empty box) shows every option.
export default function Combobox({
  value,
  onChange,
  onPick,
  options,
  placeholder,
  className = '',
  ariaLabel,
  emptyText = 'No matches — keep typing to add a new one',
}: {
  value: string
  onChange: (v: string) => void
  onPick?: (v: string) => void // fired when an option is chosen from the list
  options: ComboOption[]
  placeholder?: string
  className?: string
  ariaLabel?: string
  emptyText?: string
}) {
  const id = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [active, setActive] = useState(0)

  const q = value.trim().toLowerCase()
  const exact = options.some((o) => o.value.toLowerCase() === q)
  const list = (showAll || !q || exact ? options : options.filter((o) => o.value.toLowerCase().includes(q))).slice(0, 80)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  function pick(v: string) {
    onChange(v)
    onPick?.(v)
    setOpen(false)
    setShowAll(false)
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, list.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && open && list[active]) {
      e.preventDefault()
      pick(list[active].value)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={wrap} className="relative">
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setShowAll(false)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        className={`${className} pr-9`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show all"
        onClick={() => {
          setShowAll(true)
          setOpen((o) => !o || !showAll)
          setActive(0)
        }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-ink-soft hover:text-green"
      >
        <svg viewBox="0 0 20 20" className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="currentColor" aria-hidden>
          <path d="M5.2 7.5a.75.75 0 0 1 1.06 0L10 11.2l3.74-3.7a.75.75 0 1 1 1.06 1.06l-4.27 4.24a.75.75 0 0 1-1.06 0L5.2 8.56a.75.75 0 0 1 0-1.06z" />
        </svg>
      </button>
      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-cream-deep bg-white py-1 shadow-lg"
        >
          {list.length === 0 ? (
            <li className="px-3 py-2 text-xs text-ink-soft">{options.length ? emptyText : 'Nothing saved yet — type a new one'}</li>
          ) : (
            list.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={i === active}
                onPointerDown={(e) => {
                  e.preventDefault() // keep focus; pick on press so touch works
                  pick(o.value)
                }}
                onPointerEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${
                  i === active ? 'bg-green-soft text-green-dark' : 'text-ink'
                } ${o.value.toLowerCase() === q ? 'font-semibold' : ''}`}
              >
                <span className="truncate">{o.value}</span>
                {o.hint && <span className="shrink-0 text-[11px] text-ink-soft">{o.hint}</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
