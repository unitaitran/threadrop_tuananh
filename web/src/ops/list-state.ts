import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'

/** URL is the single source of truth, including Back/Forward and reload. */
export function useListUrl() {
  const [params, setParams] = useSearchParams()
  const update = (values: Record<string, string>, resetPage = true) => {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      for (const [key, value] of Object.entries(values)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      if (resetPage) next.delete('page')
      return next
    })
  }
  const size = Number(params.get('pageSize'))
  const pageSize = [20, 50, 100].includes(size) ? size : 20
  const requested = Number(params.get('page'))
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1
  return { params, update, pageSize, page }
}

/** Selection cannot escape its current page/filter scope, even during requests. */
export function usePageSelection(scope: string, ids: number[]) {
  const [state, setState] = useState<{ scope: string; ids: number[] }>({ scope, ids: [] })
  const selected = new Set(state.scope === scope ? state.ids.filter(id => ids.includes(id)) : [])
  const set = (next: number[]) => setState({ scope, ids: next })
  return {
    selected,
    all: ids.length > 0 && selected.size === ids.length,
    mixed: selected.size > 0 && selected.size < ids.length,
    clear: () => set([]),
    toggleAll: (checked: boolean) => set(checked ? ids : []),
    toggle: (id: number, checked: boolean) => set(checked ? [...selected, id] : [...selected].filter(value => value !== id)),
  }
}
