/** Keep API financial columns and escaping rather than rebuilding from list rows. */
function records(csv: string): string[] {
  const rows: string[] = []
  let start = 0, quoted = false
  for (let i = 0; i < csv.length; i++) {
    if (csv[i] === '"') {
      if (quoted && csv[i + 1] === '"') i++
      else quoted = !quoted
    } else if (csv[i] === '\n' && !quoted) {
      rows.push(csv.slice(start, i).replace(/\r$/, '')); start = i + 1
    }
  }
  if (quoted) throw new Error('Tệp CSV không hợp lệ. Vui lòng thử lại.')
  if (start < csv.length) rows.push(csv.slice(start).replace(/\r$/, ''))
  return rows.filter(Boolean)
}
function firstCell(row: string): string {
  if (!row.startsWith('"')) return row.split(',')[0]
  let value = ''
  for (let i = 1; i < row.length; i++) {
    if (row[i] === '"') { if (row[i + 1] === '"') { value += '"'; i++ } else break }
    else value += row[i]
  }
  return value
}
export async function exportSelectedOrders(codes: string[], fetchCsv: (code: string) => Promise<string>, progress?: (done: number, total: number) => void) {
  let header = ''
  const selected: string[] = []
  const failed: { code: string; error: unknown }[] = []
  const unique = [...new Set(codes)]
  for (const [i, code] of unique.entries()) {
    try {
      const [nextHeader, ...rows] = records((await fetchCsv(code)).replace(/^\uFEFF/, ''))
      if (!nextHeader || (header && header !== nextHeader)) throw new Error('Tệp CSV đã đổi định dạng. Vui lòng thử lại.')
      const row = rows.find(value => firstCell(value) === code)
      if (!row) throw new Error('Không tìm thấy đơn trong tệp xuất. Vui lòng tải lại danh sách.')
      header = nextHeader
      selected.push(row)
    } catch (error) { failed.push({ code, error }) }
    progress?.(i + 1, unique.length)
  }
  return { csv: selected.length ? `\uFEFF${[header, ...selected].join('\r\n')}\r\n` : '', exported: selected.length, failed }
}
