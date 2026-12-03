import { Children, Fragment, cloneElement, isValidElement, useRef, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Checkbox, Pagination, Table, useToast } from './ui'
import { usePageSelection } from './list-state'

type Element = ReactElement<{ children?: ReactNode; colSpan?: number; className?: string; 'data-picked'?: boolean }>
const elements = (children: ReactNode) => Children.toArray(children).filter(isValidElement) as Element[]

/** A keyed tbody child is one record; a Fragment keeps expandable rows together.
 * CSV exports only the visible summary columns, never hidden/API-only data.
 * Independent URL namespaces allow multiple lists (suppliers + mappings) per page.
 */
export function ListTable({ children, listKey, disabled, rowIds, selectionActions, ...props }: ComponentProps<'table'> & { listKey: string; disabled?: boolean; rowIds?: number[]; selectionActions?: (ids: number[], clear: () => void) => ReactNode }) {
  const [params, setParams] = useSearchParams()
  const root = useRef<HTMLDivElement>(null)
  const toast = useToast()
  const sections = elements(children)
  const head = sections.find(child => child.type === 'thead')
  const body = sections.find(child => child.type === 'tbody')
  const bodyChildren = elements(body?.props.children)
  const emptyRow = bodyChildren.length === 1 && elements(bodyChildren[0].props.children).some(cell => (cell.props.colSpan ?? 0) > 1)
  const records = emptyRow ? [] : bodyChildren
  const sizeValue = Number(params.get(`${listKey}Size`))
  const size = [20, 50, 100].includes(sizeValue) ? sizeValue : 20
  const requested = Number(params.get(`${listKey}Page`))
  const page = Math.min(Number.isSafeInteger(requested) && requested > 0 ? requested : 1, Math.max(1, Math.ceil(records.length / size)))
  const start = (page - 1) * size
  const indices = records.slice(start, start + size).map((_, index) => start + index)
  const idAt = (index: number) => rowIds?.[index] ?? index
  const pick = usePageSelection(`${listKey}:${params}:${rowIds ? '' : records.map(row => row.key).join('|')}`, disabled ? [] : indices.map(idAt))
  const update = (value: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous)
    Object.entries(value).forEach(([key, val]) => next.set(key, val))
    return next
  })
  const prepend = (row: Element, cell: ReactNode, selected?: boolean): Element => {
    if (row.type === Fragment) {
      const rows = elements(row.props.children)
      return cloneElement(row, {}, rows.map((child, index) => index === 0 ? prepend(child, cell, selected) : prepend(child, <td key="pick" />)))
    }
    return cloneElement(row, { 'data-picked': selected }, cell, row.props.children)
  }
  const exportCsv = () => {
    const table = root.current?.querySelector('table')
    if (!table) return
    const cell = (value: string) => `"${(/^[=+@\-\t\r]/.test(value.trimStart()) ? "'" : '') + value.replaceAll('"', '""')}"`
    const rows = [...table.querySelectorAll('thead tr, tbody tr[data-picked="true"]')]
    const text = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
      if (!(node instanceof HTMLElement)) return ''
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || node.hidden) return ''
      if (node instanceof HTMLSelectElement) return [...node.selectedOptions].map(option => option.text).join(', ')
      if (node instanceof HTMLTextAreaElement) return node.value
      if (node instanceof HTMLInputElement) {
        if (['password', 'hidden'].includes(node.type)) return ''
        return ['checkbox', 'radio'].includes(node.type) ? (node.checked ? 'Có' : 'Không') : node.value
      }
      if (node.tagName === 'BR') return '\n'
      return [...node.childNodes].map(text).join(' ')
    }
    const csv = rows.map(row => [...row.querySelectorAll(':scope > th, :scope > td')].slice(1).map(node => cell(text(node).trim())).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url; link.download = `${listKey}.csv`; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast(`Đã xuất ${pick.selected.size} dòng đã chọn`)
  }
  return <div ref={root} role="region" aria-label={props['aria-label'] ?? listKey}>
    <div className="ops-list-toolbar">
      <span>{pick.selected.size ? `Đã chọn ${pick.selected.size} dòng` : `${records.length} dòng`}</span>
      {pick.selected.size > 0 && <>{selectionActions?.([...pick.selected], pick.clear)}<Button size="sm" disabled={disabled} onClick={exportCsv}>Xuất CSV đã chọn ({pick.selected.size})</Button><Button size="sm" variant="ghost" onClick={pick.clear}>Bỏ chọn</Button></>}
    </div>
    <Table {...props}>
      {head && cloneElement(head, {}, elements(head.props.children).map((row, index) => prepend(row, index === 0 ? <th key="pick" className="ops-table-pick"><Checkbox label="Chọn tất cả trên trang" checked={pick.all} mixed={pick.mixed} disabled={disabled} onCheckedChange={pick.toggleAll} /></th> : <th key="pick" />)))}
      <tbody>{emptyRow ? bodyChildren.map(row => cloneElement(row, {}, elements(row.props.children).map(cell => cloneElement(cell, { colSpan: (cell.props.colSpan ?? 1) + 1 })))) : indices.map(index => prepend(records[index], <td key="pick" className="ops-table-pick"><Checkbox label={`Chọn dòng ${index + 1}`} checked={pick.selected.has(idAt(index))} disabled={disabled} onCheckedChange={checked => pick.toggle(idAt(index), checked)} /></td>, pick.selected.has(idAt(index))))}</tbody>
    </Table>
    <Pagination page={page} pageSize={size} total={records.length} disabled={disabled} onPageChange={value => update({ [`${listKey}Page`]: String(value) })} onPageSizeChange={value => update({ [`${listKey}Size`]: String(value), [`${listKey}Page`]: '1' })} />
  </div>
}
