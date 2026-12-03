import { useEffect, useMemo, useState, type SetStateAction } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { countdown, dateTimeVN, usd, useNow } from '../lib/format'
import type { Change } from '../lib/types'
import { Checkbox, Confirm, EmptyState as Empty, ErrorState, Skeleton as Loading, Modal, PageHeader, Pagination, Tabs, errText, useToast } from './ui'
import { useListUrl } from './list-state'
import { Check, DECISION_VN, EXCEPTION_TONE, EXCEPTION_VN, Field, SOURCE_VN, Select } from './common'
import { useAuth } from '../lib/auth'

export interface ExceptionListItem {
  id: number
  orderId: number
  orderCode: string
  code: string
  status: string
  dueAt: string
  createdAt: string
  detail: string
  source: string
  summary: string
  proposalCount?: number
  top?: {
    id: number
    title: string
    reason?: string | null
    groupKey: string
    confidence: number
    costDelta?: number
    priceDelta?: number
    isActionable?: boolean
    needsCustomerConsent?: boolean
    eligibleForBulk?: boolean
    bulkReason?: string | null
  } | null
}

export interface ConsentRequestItem {
  id: number
  status: 'Pending' | 'Approved' | 'Declined' | 'Expired' | 'Cancelled'
  token: string
  expiresAt: string
  createdAt: string
  respondedAt?: string | null
  respondedFrom?: string | null
}

export interface ProposalItem {
  id: number
  rank: number
  title: string
  changes: Change[]
  reason: string
  confidence: number
  costDelta: number
  priceDelta: number
  isActionable?: boolean
  needsCustomerConsent: boolean
  customerMessage: string
  decision: 'Pending' | 'AwaitingCustomerConsent' | 'Approved' | 'EditedApproved' | 'Rejected'
  decidedBy?: string | null
  decidedAt?: string | null
  rejectReason?: string | null
  groupKey: string
  eligibleForBulk?: boolean
  bulkReason?: string | null
  consentRequests?: ConsentRequestItem[]
  consentStatus?: 'NotRequired' | 'NotRequested' | 'Pending' | 'Approved' | 'Declined' | 'Expired' | 'Cancelled'
  latestConsent?: ConsentRequestItem | null
}

export interface ExceptionDetail {
  id: number
  code: string
  status: 'Open' | 'Resolved' | 'Dismissed'
  detail: string
  source: string
  customerText?: string | null
  dueAt: string
  createdAt: string
  resolvedAt?: string | null
  order: {
    id: number
    code: string
    name: string
    email: string
    status: string
    supplier?: string | null
    total: number
    editableUntil: string
    address: string
    address1: string
    city: string
    state: string
    zip: string
  }
  line: {
    id: number
    productName: string
    sku: string
    blankName: string
    color: string
    size: string
    qty: number
    unitPrice?: number
  }
  proposals: ProposalItem[]
  history: { at: string; actor: string; action: string }[]
  conversation?: { id: number; botSummary?: string } | null
  sameGroup: number
}

const CHANGE_FIELD_VN: Record<string, string> = {
  supplier: 'Xưởng sản xuất',
  blank: 'Sản phẩm',
  variant: 'Phiên bản sản phẩm',
  address: 'Địa chỉ giao hàng',
  mapping: 'Liên kết SKU xưởng',
  supplierColor: 'Tên màu tại xưởng',
  artwork: 'Tệp thiết kế in',
  none: 'Hướng xử lý',
}

function confidenceMeta(conf: number): { pct: number; tone: 'ok' | 'warn' | 'off'; label: string; hint: string } {
  const pct = Math.round(Math.max(0, Math.min(1, conf)) * 100)
  if (pct >= 80) {
    return { pct, tone: 'ok', label: 'Rất phù hợp', hint: 'Đã đối chiếu tồn kho & chi phí, ưu tiên áp dụng' }
  }
  if (pct >= 55) {
    return { pct, tone: 'warn', label: 'Cần cân nhắc', hint: 'Có thay đổi cần rà soát hoặc chờ khách xác nhận' }
  }
  return { pct, tone: 'off', label: 'Phương án dự phòng', hint: 'Thường cần liên hệ khách hoặc xử lý thủ công' }
}

function formatFieldLabel(c: Change): string {
  const raw = (c.label || '').trim()
  if (c.field === 'variant') {
    if (/màu|color/i.test(raw)) return 'Màu sắc'
    if (/size|cỡ/i.test(raw)) return 'Kích cỡ'
  }
  if (!raw || /^[a-zA-Z_]+$/.test(raw)) {
    return CHANGE_FIELD_VN[c.field] ?? (raw || c.field)
  }
  return raw
}

function formatOpsText(raw: string): string {
  return raw
    .replace(/```/g, '')
    .replace(/`/g, '')
    .replace(/\*\*/g, '')
    .replace(/\s*\(payload ghi[^)]*\)/gi, '')
    .replace(/\baddressValidation\s+(?:là|is)\s+null[^.;]*[.;]?/gi, '')
    .replace(/\b(?:variantId|blankId|supplierId|lineId|mappingId)\s*[:=]?\s*\d+\s*,?\s*/gi, '')
    .replace(/\bBLANK_OUT_OF_STOCK\b/g, 'hết hàng tại xưởng')
    .replace(/\bSIZE_NOT_SUPPORTED\b/g, 'size chưa được hỗ trợ')
    .replace(/\bCOLOR_MISMATCH\b/g, 'chưa khớp tên màu xưởng')
    .replace(/\bSKU_UNMAPPED\b/g, 'chưa liên kết mã xưởng')
    .replace(/\bADDRESS_INVALID\b/g, 'địa chỉ chưa hợp lệ')
    .replace(/\bARTWORK_ISSUE\b/g, 'tệp in cần kiểm tra')
    .replace(/\bCUSTOMER_REQUEST\b/g, 'khách yêu cầu đổi đơn')
    .replace(/\bSUPPLIER_REJECTED\b/g, 'xưởng từ chối đơn')
    .replace(/\bquote_change\s*:/gi, 'Đối chiếu chi phí:')
    .replace(/\bquote_change\b/gi, 'đối chiếu chi phí')
    .replace(/\bcheck_supplier_availability\s+xác nhận\b/gi, 'Kiểm tra tồn kho xưởng cho thấy')
    .replace(/\bcheck_supplier_availability\b/gi, 'kiểm tra tồn kho xưởng')
    .replace(/\bget_product_variants\b/gi, 'kiểm tra danh sách phiên bản')
    .replace(/\bsearch_blanks\b/gi, 'tìm phôi thay thế')
    .replace(/\bvalidate_address\b/gi, 'kiểm tra địa chỉ')
    .replace(/\btrạng thái Exception\b/gi, 'trạng thái cần xử lý')
    .replace(/\bcòn editable đến\s+\d{4}-\d{2}-\d{2}T[\d:.]+Z?\b/gi, 'còn trong thời gian cho phép chỉnh sửa')
    .replace(/\beditable\b/gi, 'còn sửa được')
    .replace(/\bkhông cần thay blank\b/gi, 'không cần đổi sản phẩm')
    .replace(/\bcùng blank\b/gi, 'cùng sản phẩm')
    .replace(/\bnhưng blank là\b/gi, 'nhưng sản phẩm là')
    .replace(/\bmàu đã map\b/gi, 'màu đã liên kết sẵn với xưởng')
    .replace(/\bVariant\s+/g, 'Phiên bản ')
    .replace(/\bcostDelta\b/gi, 'chênh lệch giá vốn')
    .replace(/\bpriceDelta\b/gi, 'chênh lệch giá bán')
    .replace(/\bneedsConsent\b/gi, 'cần khách xác nhận')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([.,;])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function sortByConfidenceDesc(a: ProposalItem, b: ProposalItem): number {
  return b.confidence - a.confidence || a.rank - b.rank || a.id - b.id
}

function deadlineLabel(value: string, now: number) {
  const remaining = new Date(value).getTime() - now
  if (remaining < 0) {
    const overdue = Math.abs(remaining)
    if (overdue < 3_600_000) return `Trễ ${Math.max(1, Math.floor(overdue / 60_000))} phút`
    if (overdue < 86_400_000) return `Trễ ${Math.floor(overdue / 3_600_000)} giờ`
    return `Trễ ${Math.floor(overdue / 86_400_000)} ngày`
  }
  if (remaining < 3_600_000) return `Còn ${Math.max(1, Math.floor(remaining / 60_000))} phút`
  if (remaining < 86_400_000) return `Còn ${Math.floor(remaining / 3_600_000)} giờ`
  return `Còn ${Math.floor(remaining / 86_400_000)} ngày`
}

export default function Exceptions() {
  const [sp, setSp] = useSearchParams()
  const qc = useQueryClient()
  const toast = useToast()
  const now = useNow(1000)
  const view = sp.get('view') ?? 'open'
  const q = useQuery({
    queryKey: ['exceptions', view],
    queryFn: () => api<ExceptionListItem[]>(`/api/admin/exceptions?status=${view}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })

  const url = useListUrl()
  const search = sp.get('q') ?? ''
  const codeFilter = sp.get('code') ?? ''
  const dateFilter = ['', 'today', 'yesterday', '3d', '7d'].includes(sp.get('date') ?? '') ? sp.get('date') ?? '' : ''
  const bulkFilter = ['all', 'bulk_only', 'needs_consent'].includes(sp.get('bulk') ?? '') ? sp.get('bulk')! : 'all'
  const sortMode = ['priority', 'confidence', 'due'].includes(sp.get('sort') ?? '') ? sp.get('sort')! : 'priority'
  const setSearch = (q: string) => url.update({ q, id: '' })
  const setCodeFilter = (code: string) => url.update({ code, id: '' })
  const setDateFilter = (date: string) => url.update({ date, id: '' })
  const setBulkFilter = (bulk: string) => url.update({ bulk, id: '' })
  const setSortMode = (sort: string) => url.update({ sort, id: '' })

  const rawItems = useMemo(() => q.data ?? [], [q.data])
  const minuteNow = Math.floor(now / 60_000) * 60_000

  const items = useMemo(() => {
    const startOfToday = new Date(minuteNow)
    startOfToday.setHours(0, 0, 0, 0)
    const todayMs = startOfToday.getTime()
    const yesterdayMs = todayMs - 86_400_000
    const threeDaysMs = todayMs - 2 * 86_400_000
    const sevenDaysMs = todayMs - 6 * 86_400_000

    return rawItems.filter((item) => {
      if (codeFilter && item.code !== codeFilter) return false
      if (dateFilter) {
        const createdMs = new Date(item.createdAt).getTime()
        if (dateFilter === 'today' && createdMs < todayMs) return false
        if (dateFilter === 'yesterday' && (createdMs < yesterdayMs || createdMs >= todayMs)) return false
        if (dateFilter === '3d' && createdMs < threeDaysMs) return false
        if (dateFilter === '7d' && createdMs < sevenDaysMs) return false
      }
      if (bulkFilter === 'bulk_only' && !item.top?.eligibleForBulk) return false
      if (bulkFilter === 'needs_consent' && !item.top?.needsCustomerConsent) return false
      const query = search.trim().toLocaleLowerCase('vi')
      if (!query) return true
      const searchTarget = `${item.orderCode} ${item.summary} ${item.detail} ${item.top?.title ?? ''} ${EXCEPTION_VN[item.code] ?? item.code}`.toLocaleLowerCase('vi')
      return searchTarget.includes(query)
    })
  }, [rawItems, minuteNow, codeFilter, dateFilter, bulkFilter, search])

  const eligibleCount = useMemo(() => rawItems.filter((i) => i.top?.eligibleForBulk).length, [rawItems])
  const consentCount = useMemo(() => rawItems.filter((i) => i.top?.needsCustomerConsent).length, [rawItems])

  const groups = useMemo(() => {
    const compareConfidence = (a: ExceptionListItem, b: ExceptionListItem) => {
      const ca = a.top?.confidence ?? -1
      const cb = b.top?.confidence ?? -1
      if (cb !== ca) return cb - ca
      const aa = a.top?.isActionable === false ? 0 : 1
      const ab = b.top?.isActionable === false ? 0 : 1
      if (ab !== aa) return ab - aa
      return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
    }
    const compareDue = (a: ExceptionListItem, b: ExceptionListItem) =>
      new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()

    if (view !== 'open') {
      return [['Đã xử lý', items] as [string, ExceptionListItem[]]]
    }
    if (sortMode === 'confidence') {
      return [['Ưu tiên phương án % phù hợp cao nhất', [...items].sort(compareConfidence)] as [string, ExceptionListItem[]]]
    }

    const todayStr = new Date(minuteNow).toDateString()
    const g: [string, ExceptionListItem[]][] = [
      ['Đã trễ hạn', []],
      ['Sắp đến hạn', []],
      ['Đến hạn hôm nay', []],
      ['Còn thời gian', []],
    ]
    for (const it of items) {
      const ms = new Date(it.dueAt).getTime() - minuteNow
      const i = ms <= 0 ? 0 : ms <= 3600_000 ? 1 : new Date(it.dueAt).toDateString() === todayStr ? 2 : 3
      g[i][1].push(it)
    }
    for (const [, list] of g) {
      list.sort(sortMode === 'priority' ? compareConfidence : compareDue)
    }
    return g.filter(([, l]) => l.length)
  }, [items, view, minuteNow, sortMode])

  const orderedItems = useMemo(() => groups.flatMap(([, list]) => list), [groups])
  const requestedId = Number(sp.get('id'))
  const requestedIndex = orderedItems.findIndex(item => item.id === requestedId)
  const initialPage = !sp.has('page') && requestedIndex >= 0 ? Math.floor(requestedIndex / url.pageSize) + 1 : url.page
  const page = Math.min(initialPage, Math.max(1, Math.ceil(orderedItems.length / url.pageSize)))
  const pageItems = orderedItems.slice((page - 1) * url.pageSize, page * url.pageSize)
  const pageIds = new Set(pageItems.map(item => item.id))
  const pageGroups = groups.map(([name, list]) => [name, list.filter(item => pageIds.has(item.id))] as [string, ExceptionListItem[]]).filter(([, list]) => list.length)
  const selId = pageItems.some((item) => item.id === requestedId) ? requestedId : pageItems[0]?.id
  const selectionKey = [view, search, codeFilter, dateFilter, bulkFilter, sortMode, page, url.pageSize].join('|')
  const [selection, setSelection] = useState<{ key: string; ids: number[] }>({ key: selectionKey, ids: [] })
  const sel = selection.key === selectionKey ? selection.ids.filter(id => items.some(item => item.id === id)) : []
  const setSel = (value: SetStateAction<number[]>) => setSelection({ key: selectionKey, ids: typeof value === 'function' ? value(sel) : value })
  const [bulkModal, setBulkModal] = useState<null | 'approve' | 'reject'>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [regenIds, setRegenIds] = useState<number[]>([])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['exceptions'] })
    qc.invalidateQueries({ queryKey: ['exception'] })
    qc.invalidateQueries({ queryKey: ['meta'] })
    qc.invalidateQueries({ queryKey: ['orders'] })
  }

  const startRegenerate = (exceptionId: number, orderCode: string) => {
    if (regenIds.includes(exceptionId)) return
    setRegenIds((prev) => [...prev, exceptionId])
    void api<{ count: number }>(`/api/admin/exceptions/${exceptionId}/regenerate`, {
      method: 'POST',
    })
      .then((r) => {
        toast(`Đã phân tích lại ${orderCode}: ${r.count} phương án`, 'ok')
        qc.invalidateQueries({ queryKey: ['exceptions'] })
        qc.invalidateQueries({ queryKey: ['exception', exceptionId] })
        qc.invalidateQueries({ queryKey: ['meta'] })
      })
      .catch((err) => {
        toast(`${orderCode}: ${errText(err)}`, 'warn')
      })
      .finally(() => {
        setRegenIds((prev) => prev.filter((x) => x !== exceptionId))
      })
  }

  const selItems = items.filter((i) => sel.includes(i.id))
  const selEligible = selItems.filter((i) => i.top?.eligibleForBulk)
  const selIneligible = selItems.filter((i) => !i.top?.eligibleForBulk)

  const setSelected = (id: number) => {
    const n = new URLSearchParams(sp)
    n.set('id', String(id))
    setSp(n, { replace: true })
  }

  return (
    <div className="ex-shell">
      {sel.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Thao tác hàng loạt">
          <div className="row" style={{ gap: 12 }}>
            <span className="cbx on" />
            <div>
              <b style={{ fontWeight: 600 }}>{sel.length} đơn đã chọn</b>
              <span className="muted" style={{ fontSize: 13, marginLeft: 8 }}>
                {selEligible.length} duyệt nhanh{selIneligible.length > 0 ? ` · ${selIneligible.length} cần xử lý riêng` : ''}
              </span>
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={() => setSel([])}>Bỏ chọn</button>
            <button className="btn ghost sm" onClick={() => setBulkModal('reject')}>Từ chối</button>
            <button
              className="btn pri sm"
              onClick={() => setBulkModal('approve')}
              disabled={selEligible.length === 0}
              title={selEligible.length === 0 ? 'Không có đơn nào đủ điều kiện duyệt nhanh' : undefined}
            >
              Duyệt {selEligible.length} phương án
            </button>
          </div>
        </div>
      )}

      <PageHeader title="Cần xử lý" actions={<Tabs label="Trạng thái vấn đề" value={view} onChange={value => { setSel([]); url.update({ view: value, id: '' }) }} items={[{ value: 'open', label: 'Đang mở' }, { value: 'closed', label: 'Đã xử lý' }]} />}>
          {view === 'open' ? (
            <span className={`tag ${items.length > 0 ? 'danger' : 'ok'}`}>
              {items.length > 0 ? `${items.length} đang chờ` : 'Không có vấn đề mở'}
            </span>
          ) : (
            <span className="tag ok">{items.length} đã xử lý</span>
          )}
      </PageHeader>

      {q.isPending ? (
        <div className="page"><Loading rows={8} /></div>
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : rawItems.length === 0 ? (
        <Empty
          title={view === 'open' ? 'Mọi vấn đề đã được xử lý' : 'Chưa có vấn đề đã xử lý'}
        >
          Các vấn đề phát sinh trên đơn hàng sẽ xuất hiện tại đây kèm phương án đề xuất.
        </Empty>
      ) : (
        <div className="ex-two">
          <div className="ex-left-col">
            <div className="ex-left-tools">
              {view === 'open' && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className={`chip ${bulkFilter === 'all' ? 'on' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => setBulkFilter('all')}
                  >
                    Tất cả ({rawItems.length})
                  </button>
                  <button
                    className={`chip ${bulkFilter === 'bulk_only' ? 'on' : ''}`}
                    style={{ height: 32, fontSize: 12.5 }}
                    onClick={() => setBulkFilter('bulk_only')}
                  >
                    <span className="dot" style={{ background: '#0f7a5e', marginRight: 5 }} />
                    Duyệt nhanh ({eligibleCount})
                  </button>
                  {consentCount > 0 && (
                    <button
                      className={`chip ${bulkFilter === 'needs_consent' ? 'on' : ''}`}
                      style={{ height: 32, fontSize: 12.5 }}
                      onClick={() => setBulkFilter('needs_consent')}
                    >
                      <span className="dot" style={{ background: '#f59e0b', marginRight: 5 }} />
                      Chờ khách xác nhận ({consentCount})
                    </button>
                  )}
                </div>
              )}
              <div className="ex-left-filters">
                <label className="search ex-left-search">
                  <input
                    aria-label="Tìm vấn đề"
                    placeholder="Tìm mã đơn, SP…"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setSel([]) }}
                    style={search ? { paddingRight: 28 } : undefined}
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="Xoá từ khoá"
                      onClick={() => { setSearch(''); setSel([]) }}
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: 18,
                        height: 18,
                        borderRadius: 999,
                        display: 'grid',
                        placeItems: 'center',
                        color: 'var(--color-ink3)',
                        fontSize: 13,
                      }}
                    >
                      ×
                    </button>
                  )}
                </label>
                <Select
                  compact
                  aria-label="Loại vấn đề"
                  style={{ width: 145, flex: '0 1 auto' }}
                  value={codeFilter}
                  onChange={(v) => { setCodeFilter(v); setSel([]) }}
                  options={[
                    { value: '', label: 'Mọi vấn đề' },
                    ...Object.entries(EXCEPTION_VN).map(([code, label]) => ({
                      value: code,
                      label,
                      tone: EXCEPTION_TONE[code] ?? 'warn',
                    })),
                  ]}
                />
                <Select
                  compact
                  aria-label="Lọc theo ngày"
                  style={{ width: 122, flex: '0 1 auto' }}
                  value={dateFilter}
                  onChange={(v) => { setDateFilter(v as '' | 'today' | 'yesterday' | '3d' | '7d'); setSel([]) }}
                  options={[
                    { value: '', label: 'Mọi ngày' },
                    { value: 'today', label: 'Hôm nay' },
                    { value: 'yesterday', label: 'Hôm qua' },
                    { value: '3d', label: '3 ngày' },
                    { value: '7d', label: '7 ngày' },
                  ]}
                />
                {view === 'open' && (
                  <Select
                    compact
                    aria-label="Cách sắp xếp"
                    style={{ width: 162, flex: '0 1 auto' }}
                    value={sortMode}
                    onChange={(v) => setSortMode(v as 'priority' | 'confidence' | 'due')}
                    options={[
                      { value: 'priority', label: 'Hạn + % cao trước' },
                      { value: 'confidence', label: '% phù hợp cao nhất' },
                      { value: 'due', label: 'Sắp hết hạn trước' },
                    ]}
                  />
                )}
              </div>
            </div>

            {view === 'open' && <div className="ops-list-toolbar"><Checkbox label="Chọn tất cả vấn đề trên trang" checked={pageItems.length > 0 && pageItems.every(item => sel.includes(item.id))} mixed={pageItems.some(item => sel.includes(item.id)) && !pageItems.every(item => sel.includes(item.id))} onCheckedChange={checked => setSel(checked ? pageItems.map(item => item.id) : [])} /><span>Chọn trang</span></div>}
            <div className="ex-list">
              {items.length === 0 ? (
                <Empty title="Không tìm thấy vấn đề phù hợp">
                  <button
                    type="button"
                    className="link"
                    onClick={() => url.update({ q: '', code: '', date: '', bulk: '', id: '' })}
                  >
                    Xoá bộ lọc
                  </button>
                </Empty>
              ) : pageGroups.map(([g, list]) => {
              const gTone = g === 'Đã trễ hạn' ? 'danger' : g === 'Sắp đến hạn' || g === 'Đến hạn hôm nay' ? 'warn' : 'ok'
              return (
                <div key={g}>
                  <div className="between ex-group-hd">
                    <span className={`ex-group-title ${gTone}`}>
                      <i />{g} <span className="ex-group-cnt">{list.length}</span>
                    </span>
                    {g === groups[0][0] && view === 'open' && (
                      <span className="faint" style={{ fontSize: 11.5 }}>
                        {sortMode === 'confidence' ? 'Đẩy phương án % cao lên đầu' : sortMode === 'priority' ? 'Theo nhóm hạn · % cao trước' : 'Ưu tiên theo hạn chuyển xưởng'}
                      </span>
                    )}
                  </div>
                  {list.map((it) => {
                    const remaining = new Date(it.dueAt).getTime() - now
                    const overdue = remaining <= 0
                    const urgent = remaining > 0 && remaining < 3600_000
                    const dlTone = overdue ? 'danger' : urgent ? 'warn' : 'ok'
                    const codeTone = view === 'open' ? (EXCEPTION_TONE[it.code] ?? 'warn') : ''
                    const top = it.top
                    const topConf = top ? confidenceMeta(top.confidence) : null
                    return (
                      <div
                        key={it.id}
                        className={`ex-it ${it.id === selId ? 'on' : ''}`}
                        onClick={() => setSelected(it.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelected(it.id)
                          }
                        }}
                      >
                        {view === 'open' ? (
                          <div style={{ paddingTop: 2 }}>
                            <Check
                              on={sel.includes(it.id)}
                              onChange={(v) => setSel((s) => (v ? [...s, it.id] : s.filter((x) => x !== it.id)))}
                            />
                          </div>
                        ) : (
                          <span />
                        )}
                        <div className="ex-it-body">
                          <div className="ex-it-top">
                            <div className="ex-it-meta">
                              <span className="mono ex-order-code">{it.orderCode}</span>
                              <span className={`tag ex-code ${codeTone}`}>
                                {EXCEPTION_VN[it.code] ?? it.code}
                              </span>
                            </div>
                            <span className="ex-due">
                              {view === 'open' ? (
                                <span className={`tag ${dlTone}`}>{deadlineLabel(it.dueAt, now)}</span>
                              ) : (
                                <span className="tag ok">Đã xong</span>
                              )}
                            </span>
                          </div>
                          <div className="s">{formatOpsText(it.summary)}</div>
                          {regenIds.includes(it.id) ? (
                            <div className="ex-it-prop">
                              <span className="ex-regen-pill">
                                <span className="spin" style={{ width: 11, height: 11 }} />
                                Đang phân tích lại…
                              </span>
                            </div>
                          ) : top && (
                            <div className="ex-it-prop">
                              {topConf && (
                                <span className={`conf-pill ${topConf.tone}`} title={`Mức độ phù hợp: ${topConf.label}`}>
                                  {topConf.pct}%
                                </span>
                              )}
                              <span className="ex-it-prop-title" title={formatOpsText(top.title)}>
                                <span>{formatOpsText(top.title)}</span>
                              </span>
                              {top.eligibleForBulk ? (
                                <span className="bulk-tag eligible">Duyệt nhanh</span>
                              ) : top.isActionable === false ? (
                                <span className="bulk-tag ineligible">Xử lý tay</span>
                              ) : top.needsCustomerConsent ? (
                                <span className="bulk-tag consent">Chờ khách xác nhận</span>
                              ) : null}
                              {(it.proposalCount ?? 0) > 1 && (
                                <span className="faint" style={{ fontSize: 11 }}>
                                  {it.proposalCount} phương án
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
            </div>
            <Pagination page={page} pageSize={url.pageSize} total={orderedItems.length} onPageChange={value => url.update({ page: String(value), id: '' }, false)} onPageSizeChange={size => url.update({ pageSize: String(size), id: '' })} />
          </div>
          {selId ? (
            <Card
              key={selId}
              id={selId}
              now={now}
              isRegenerating={regenIds.includes(selId)}
              onRegenerate={(orderCode) => startRegenerate(selId, orderCode)}
              onDone={refresh}
              onSelectGroup={(key) => setSel(items.filter((i) => i.top?.groupKey === key).map((i) => i.id))}
            />
          ) : null}
        </div>
      )}

      {bulkModal === 'approve' && (
        <Confirm
          title={`Duyệt hàng loạt ${selEligible.length} phương án?`}
          confirmLabel={`Duyệt & áp dụng (${selEligible.length})`}
          onClose={() => setBulkModal(null)}
          body={
            <div>
              <p style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                Hệ thống sẽ áp dụng phương án tối ưu đã kiểm tra cho <b>{selEligible.length}</b> đơn đủ điều kiện.
                Các phương án này không làm tăng giá bán và không cần chờ khách xác nhận thêm.
              </p>
              {selIneligible.length > 0 && (
                <div
                  style={{
                    margin: '12px 0',
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--color-warn-bg)',
                    border: '1px solid var(--color-warn-border)',
                    fontSize: 12.5,
                  }}
                >
                  <b className="warn">Lưu ý: {selIneligible.length} đơn sẽ được bỏ qua</b> do cần xử lý riêng hoặc chờ khách đồng ý:
                  <div style={{ marginTop: 6, maxHeight: 96, overflowY: 'auto', display: 'grid', gap: 4 }}>
                    {selIneligible.map((i) => (
                      <div key={i.id}>
                        <span className="mono" style={{ fontWeight: 600 }}>{i.orderCode}</span>: {i.top?.bulkReason ?? 'Cần xử lý riêng'}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div
                style={{
                  fontSize: 12.5,
                  marginTop: 10,
                  maxHeight: 130,
                  overflowY: 'auto',
                  background: '#f8faf9',
                  border: '1px solid var(--color-line)',
                  padding: '10px 12px',
                  borderRadius: 8,
                  display: 'grid',
                  gap: 4,
                }}
              >
                {selEligible.map((i) => (
                  <div key={i.id}>
                    <span className="mono" style={{ fontWeight: 600 }}>{i.orderCode}</span> · {i.top?.title ?? 'Phương án đề xuất'}
                  </div>
                ))}
              </div>
            </div>
          }
          onConfirm={async () => {
            const idsToApprove = selEligible.map((x) => x.id)
            if (idsToApprove.length === 0) {
              toast('Không có đơn nào đủ điều kiện duyệt nhanh', 'warn')
              return
            }
            const r = await api<{ exceptionId: number; ok: boolean; error?: string }[]>('/api/admin/exceptions/bulk-approve', {
              body: { ids: idsToApprove },
            })
            const ok = r.filter((x) => x.ok).length
            toast(
              `Đã duyệt thành công ${ok}/${r.length}${ok < r.length ? ` · lỗi: ${r.filter((x) => !x.ok).map((x) => x.error).join('; ')}` : ''}`,
              ok === r.length ? 'ok' : 'warn'
            )
            setSel([])
            refresh()
          }}
        />
      )}

      {bulkModal === 'reject' && (
        <Confirm
          title={`Từ chối đề xuất của ${sel.length} đơn?`}
          confirmLabel="Từ chối tất cả"
          danger
          onClose={() => setBulkModal(null)}
          body="Lý do từ chối sẽ được ghi nhận để cải thiện chất lượng đề xuất. Các đơn này vẫn giữ trạng thái chờ để bạn xử lý theo cách khác."
          onConfirm={async () => {
            if (!rejectReason.trim()) {
              toast('Vui lòng nhập lý do từ chối', 'warn')
              return
            }
            await api('/api/admin/exceptions/bulk-reject', { body: { ids: sel, reason: rejectReason } })
            toast(`Đã từ chối ${sel.length} đề xuất`, 'ok')
            setSel([])
            setRejectReason('')
            refresh()
          }}
        >
          <Field label="Lý do từ chối (bắt buộc)">
            <textarea
              className="inp"
              rows={3}
              placeholder="VD: Không đồng ý đổi màu; Khách muốn giữ mẫu ban đầu..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              autoFocus
            />
          </Field>
        </Confirm>
      )}
    </div>
  )
}

function Card({
  id,
  now,
  isRegenerating,
  onRegenerate,
  onDone,
  onSelectGroup,
}: {
  id: number
  now: number
  isRegenerating: boolean
  onRegenerate: (orderCode: string) => void
  onDone: () => void
  onSelectGroup: (key: string) => void
}) {
  const q = useQuery({
    queryKey: ['exception', id],
    queryFn: () => api<ExceptionDetail>(`/api/admin/exceptions/${id}`),
    refetchInterval: isRegenerating ? 3000 : false,
  })
  const toast = useToast()
  const { user } = useAuth()
  const [selectedPropId, setSelectedPropId] = useState<number | null>(null)
  const [modal, setModal] = useState<null | 'approve' | 'edit' | 'reject' | 'dismiss'>(null)
  const [msg, setMsg] = useState('')
  const [addr, setAddr] = useState({ address1: '', city: '', state: '', zip: '' })
  const [noteText, setNoteText] = useState('')
  const [rejectText, setRejectText] = useState('')
  const [tab, setTab] = useState<'overview' | 'details' | 'comms'>('overview')

  const e = q.data
  const pending = useMemo(
    () =>
      [...(e?.proposals.filter((x) => x.decision === 'Pending' || x.decision === 'AwaitingCustomerConsent') ?? [])].sort(
        sortByConfidenceDesc
      ),
    [e]
  )
  const decided = useMemo(
    () =>
      [...(e?.proposals.filter((x) => x.decision !== 'Pending' && x.decision !== 'AwaitingCustomerConsent') ?? [])].sort(
        sortByConfidenceDesc
      ),
    [e]
  )
  const p = pending.find((x) => x.id === selectedPropId) ?? pending[0] ?? decided[0]
  const pIndex = Math.max(0, pending.findIndex((x) => x.id === p?.id))
  const canAct = (user?.role === 'Admin' || user?.role === 'Fulfill' || user?.role === 'Ops') && e?.status === 'Open'
  const isActionable = p ? (p.isActionable ?? p.changes.some((c) => c.field !== 'none')) : false

  const openEditModal = () => {
    if (!p || !e || !isActionable) return
    setMsg(p.customerMessage || '')
    const a = p.changes.find((c) => c.field === 'address')?.value
    setAddr(a ? JSON.parse(a) : { address1: e.order.address1, city: e.order.city, state: e.order.state, zip: e.order.zip })
    setNoteText('')
    setModal('edit')
  }

  // Phím tắt A / E / R (chỉ áp dụng cho phương án có thể thao tác tự động)
  useEffect(() => {
    if (!canAct || !p) return
    const k = (ev: KeyboardEvent) => {
      if (modal || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '')) return
      if ((ev.key === 'a' || ev.key === 'A') && isActionable) {
        setMsg(p.customerMessage || '')
        setNoteText('')
        setModal('approve')
      }
      if ((ev.key === 'e' || ev.key === 'E') && isActionable) {
        setMsg(p.customerMessage || '')
        const a = p.changes.find((c) => c.field === 'address')?.value
        if (e) {
          setAddr(a ? JSON.parse(a) : { address1: e.order.address1, city: e.order.city, state: e.order.state, zip: e.order.zip })
        }
        setNoteText('')
        setModal('edit')
      }
      if (ev.key === 'r' || ev.key === 'R') {
        setRejectText('')
        setModal('reject')
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [canAct, p, e, modal, isActionable])

  const orderEmailsQ = useQuery({
    queryKey: ['exception-order-emails', e?.order.id],
    queryFn: () =>
      api<{ emails: { to: string; subject: string; body: string; sentAt: string | null; deliveryStatus: string }[] }>(
        `/api/admin/orders/${e!.order.id}`
      ),
    enabled: Boolean(e?.order.id) && tab === 'comms',
  })
  if (q.isPending) {
    return (
      <aside className="ex-card">
        <div className="in"><Loading rows={6} /></div>
      </aside>
    )
  }
  if (q.isError) {
    return (
      <aside className="ex-card">
        <ErrorState error={q.error} retry={() => q.refetch()} />
      </aside>
    )
  }

  const d = e!
  const after = () => {
    setModal(null)
    setSelectedPropId(null)
    q.refetch()
    onDone()
  }

  const approve = async (edited: boolean) => {
    if (!p) return
    try {
      await api(`/api/admin/exceptions/proposals/${p.id}/approve`, {
        body: {
          sendToCustomer: true,
          customerMessage: edited ? msg : (p.customerMessage || ''),
          address: edited && p.changes.some((c) => c.field === 'address') ? addr : null,
          note: noteText.trim() ? noteText.trim() : null,
        },
      })
      toast(`Đã duyệt ${d.order.code} · ${formatOpsText(p.title)}`, 'ok')
      after()
    } catch (err) {
      toast(errText(err), 'warn')
    }
  }

  const requestConsent = async () => {
    if (!p) return
    try {
      await api<{ id: number; token: string; status: string; expiresAt: string }>(
        `/api/admin/exceptions/proposals/${p.id}/request-consent`,
        { method: 'POST' }
      )
      toast('Đã tạo yêu cầu và xếp email vào hàng đợi', 'ok')
      after()
    } catch (err) {
      toast(errText(err), 'warn')
    }
  }

  const copyConsentLink = (token: string) => {
    const url = `${window.location.origin}/track?token=${token}`
    navigator.clipboard.writeText(url)
    toast('Đã sao chép link xác nhận cho khách', 'ok')
  }

  const copyDraftMessage = (text: string) => {
    navigator.clipboard.writeText(text)
    toast('Đã sao chép tin nhắn mẫu', 'ok')
  }

  const mainChanges = p ? p.changes.filter((c) => c.field !== 'none') : []
  const remainingMs = new Date(d.dueAt).getTime() - now
  const dueTone = remainingMs <= 0 ? 'danger' : remainingMs < 3600_000 ? 'warn' : 'ok'
  const detailCodeTone = d.status === 'Open' ? (EXCEPTION_TONE[d.code] ?? 'warn') : ''

  const hasApprovedConsent = p?.consentRequests?.some((c) => c.status === 'Approved')
  const isAwaitingConsent = Boolean(p?.needsCustomerConsent && !hasApprovedConsent)
  const consentStatus = p?.consentStatus ?? (p?.needsCustomerConsent ? 'NotRequested' : 'NotRequired')
  const activeConf = p ? confidenceMeta(p.confidence) : null

  const readinessChecks = p
    ? [
        {
          label: 'Tồn kho xưởng',
          pass: isActionable,
          note: isActionable ? '' : 'Cần xử lý thủ công',
        },
        {
          label: 'Tệp thiết kế & in',
          pass: !(d.code === 'ARTWORK_ISSUE' && !isActionable),
          note: d.code === 'ARTWORK_ISSUE' && !isActionable ? 'Tệp in chưa đạt chuẩn' : '',
        },
        {
          label: 'Địa chỉ giao',
          pass: !(d.code === 'ADDRESS_INVALID' && !isActionable),
          note: d.code === 'ADDRESS_INVALID' && !isActionable ? 'Thiếu hoặc sai địa chỉ' : '',
        },
        {
          label: 'Chi phí & xác nhận',
          pass: p.priceDelta === 0 && (!p.needsCustomerConsent || Boolean(hasApprovedConsent)),
          note:
            p.needsCustomerConsent && !hasApprovedConsent
              ? 'Chờ khách xác nhận'
              : p.priceDelta > 0
                ? `Thu thêm +${usd(p.priceDelta)}`
                : '',
        },
      ]
    : []
  const passedChecks = readinessChecks.filter((c) => c.pass).length

  const problemHeadline = formatOpsText(d.detail || (EXCEPTION_VN[d.code] ?? d.code))
  const cleanCustomerNote = (d.customerText ?? '').replace(/^\[Form\]\s*/i, '').trim()
  const showCustomerNote = Boolean(
    cleanCustomerNote && !problemHeadline.toLowerCase().includes(cleanCustomerNote.toLowerCase()),
  )

  return (
    <aside className="ex-card" aria-label="Chi tiết vấn đề cần xử lý">
      <div className="in">
        {/* Top Meta Bar */}
        <div className="between flex-wrap" style={{ rowGap: 8 }}>
          <div className="row flex-wrap" style={{ gap: 8 }}>
            <Link to={`/ops/orders/${d.order.id}`} className="mono ex-card-code" title="Mở chi tiết đơn hàng">
              {d.order.code}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17 17 7M7 7h10v10" />
              </svg>
            </Link>
            <span className={`tag ${detailCodeTone} ex-code`}>
              {EXCEPTION_VN[d.code] ?? d.code}
            </span>
            {d.status !== 'Open' && (
              <span className="tag ok">{d.status === 'Resolved' ? 'Đã xử lý' : 'Đã đóng'}</span>
            )}
          </div>
          {d.status === 'Open' && (
            <span className={`tag ${dueTone}`}>
              {remainingMs <= 0 ? 'Đã đến hạn' : <>Hạn {countdown(d.dueAt, now)}</>}
            </span>
          )}
        </div>

        {/* Page Switcher Tabs */}
        <div className="ex-tabs" role="tablist" aria-label="Phân trang chi tiết vấn đề">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overview'}
            className={tab === 'overview' ? 'on' : ''}
            onClick={() => setTab('overview')}
          >
            Tổng quan &amp; Duyệt
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'details'}
            className={tab === 'details' ? 'on' : ''}
            onClick={() => setTab('details')}
          >
            Điều kiện &amp; Lịch sử
            {readinessChecks.length > 0 && (
              <span className="ex-tab-cnt">{passedChecks}/{readinessChecks.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'comms'}
            className={tab === 'comms' ? 'on' : ''}
            onClick={() => setTab('comms')}
          >
            Hội thoại &amp; Email
          </button>
        </div>

        {tab === 'overview' && (
          <div className="ex-tab-body" key="overview">
            {/* Clean Problem Headline Card */}
            <div className={`ex-problem-box is-${detailCodeTone || 'ok'}`}>
              <div className="between flex-wrap" style={{ gap: 8, marginBottom: 6 }}>
                <span className="ex-problem-kicker">{EXCEPTION_VN[d.code] ?? 'Cần xử lý'}</span>
                <span className="faint" style={{ fontSize: 12 }}>{SOURCE_VN[d.source] ?? d.source}</span>
              </div>
              <h2 className="ptitle" style={{ marginTop: 0 }}>{problemHeadline}</h2>
              <div className="ex-meta-grid">
                <div className="ex-meta-cell">
                  <span className="ex-meta-lbl">Khách</span>
                  <strong className="ex-meta-val">{d.order.name}</strong>
                </div>
                <div className="ex-meta-cell">
                  <span className="ex-meta-lbl">Sản phẩm</span>
                  <strong className="ex-meta-val">{d.line.productName} ({d.line.color} / {d.line.size} × {d.line.qty})</strong>
                </div>
                <div className="ex-meta-cell">
                  <span className="ex-meta-lbl">Xưởng</span>
                  <strong className="ex-meta-val">{d.order.supplier ?? 'Chưa chỉ định'}</strong>
                </div>
              </div>
              {showCustomerNote && (
                <div className="ex-inline-quote">
                  <span className="lbl" style={{ marginRight: 6 }}>Khách nhắn:</span>
                  <span>“{cleanCustomerNote}”</span>
                </div>
              )}
            </div>

            {/* Transient Analysis Banner */}
            {isRegenerating && (
              <div className="agent-banner running">
                <div className="row" style={{ gap: 10 }}>
                  <span className="spin" style={{ width: 14, height: 14, flex: 'none' }} />
                  <span style={{ fontSize: 13, fontWeight: 500 }}>
                    Đang chạy nền phân tích lại tồn kho &amp; phương án…
                  </span>
                </div>
              </div>
            )}
            {/* Active Proposal Card */}
            {p ? (
              <div className="prop">
                {pending.length > 1 && (
                  <div className="prop-tabs" role="tablist" aria-label="Chọn phương án đề xuất">
                    {pending.map((x, i) => {
                      const cm = confidenceMeta(x.confidence)
                      const isSelected = x.id === p.id
                      return (
                        <button
                          key={x.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          className={`prop-tab ${isSelected ? 'on' : ''}`}
                          onClick={() => setSelectedPropId(x.id)}
                        >
                          <span>#{i + 1} · {formatOpsText(x.title)}</span>
                          <span className="mono" style={{ opacity: 0.8 }}>{cm.pct}%</span>
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="between flex-wrap prop-hd">
                  <div style={{ minWidth: 0 }}>
                    <div className="row flex-wrap" style={{ gap: 6 }}>
                      <span className={`prop-rank-num ${pIndex === 0 && isActionable ? 'is-top' : ''}`}>
                        {pending.length > 0 ? `#${pIndex + 1}${pIndex === 0 && isActionable ? ' · Khuyên dùng' : ''}` : 'Đã lưu'}
                      </span>
                      {p.eligibleForBulk ? (
                        <span className="bulk-tag eligible">Duyệt nhanh</span>
                      ) : !isActionable ? (
                        <span className="bulk-tag ineligible">Thủ công</span>
                      ) : p.needsCustomerConsent ? (
                        <span className="bulk-tag consent">Cần khách xác nhận</span>
                      ) : null}
                    </div>
                    <div className="prop-active-title">{formatOpsText(p.title)}</div>
                  </div>
                  {activeConf && (
                    <div className="row" style={{ gap: 8 }}>
                      <span className="bar-h ox" style={{ width: 56, height: 6 }}>
                        <i style={{ width: `${activeConf.pct}%` }} />
                      </span>
                      <span className={`conf-pill ${activeConf.tone}`}>{activeConf.pct}%</span>
                    </div>
                  )}
                </div>

                <div style={{ padding: '14px 20px 10px' }}>
                  {mainChanges.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {mainChanges.map((c, i) => {
                        const label = formatFieldLabel(c)
                        return (
                          <div key={i} className="diff-container">
                            <div className="diff-card">
                              <div className="lbl faint" style={{ fontSize: 10 }}>HIỆN TẠI · {label}</div>
                              <div className="val old" style={{ color: 'var(--color-ink3)', textDecoration: 'line-through' }}>{c.from || 'Chưa có'}</div>
                            </div>
                            <div className="diff-arrow" aria-hidden="true">→</div>
                            <div className="diff-card">
                              <div className="lbl" style={{ fontSize: 10, color: 'var(--color-ox)' }}>SAU DUYỆT · {label}</div>
                              <div className="val">
                                <span style={{ background: 'var(--color-ox-bg)', color: 'var(--color-ox)', padding: '2px 8px', borderRadius: 6, display: 'inline-block' }}>
                                  {c.to}
                                </span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="manual-hint-box">
                      <div className="row" style={{ gap: 8 }}>
                        <span className="tag warn">Thủ công</span>
                        <span style={{ fontWeight: 600, fontSize: 13.5 }}>{p.changes[0]?.to ?? 'Chờ phản hồi xưởng / khách'}</span>
                      </div>
                    </div>
                  )}

                  {p.reason && (
                    <div className="reasoning-line">
                      <span className="reasoning-chip">AI</span>
                      <span>{formatOpsText(p.reason)}</span>
                    </div>
                  )}
                </div>

                <div className="facts">
                  <div>
                    <div className="lbl">Giá vốn xưởng</div>
                    <div className={`v ${p.costDelta > 0 ? 'warn' : p.costDelta < 0 ? 'ok' : ''}`}>
                      {p.costDelta === 0 ? 'Không đổi' : `${p.costDelta > 0 ? '+' : '−'}${usd(Math.abs(p.costDelta))}`}
                    </div>
                  </div>
                  <div>
                    <div className="lbl">Thu khách</div>
                    <div className={`v ${p.priceDelta > 0 ? 'warn' : 'ok'}`}>
                      {p.priceDelta === 0 ? 'Không đổi' : `${p.priceDelta > 0 ? '+' : '−'}${usd(Math.abs(p.priceDelta))}`}
                    </div>
                  </div>
                  <div>
                    <div className="lbl">Khách xác nhận</div>
                    <div style={{ marginTop: 4 }}>
                      {p.needsCustomerConsent ? (
                        hasApprovedConsent ? (
                          <span className="tag ok ui" style={{ fontWeight: 600 }}>Đã đồng ý</span>
                        ) : (
                          <span className="tag warn ui" style={{ fontWeight: 600 }}>Cần xác nhận</span>
                        )
                      ) : (
                        <span className="tag ok ui">Không cần</span>
                      )}
                    </div>
                  </div>
                </div>

                {p.needsCustomerConsent && (
                  <div style={{ padding: '0 20px 14px' }}>
                    <div className={`consent-card ${hasApprovedConsent ? 'ok' : consentStatus === 'Pending' ? 'warn' : consentStatus === 'Declined' ? 'danger' : 'warn'}`}>
                      <div className="between flex-wrap" style={{ gap: 10 }}>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>
                          {consentStatus === 'Approved' && 'Khách đã đồng ý áp dụng.'}
                          {consentStatus === 'Declined' && 'Khách đã từ chối phương án.'}
                          {consentStatus === 'Pending' && `Đang chờ khách xác nhận (hết hạn ${p.latestConsent?.expiresAt ? dateTimeVN(p.latestConsent.expiresAt) : '…'}).`}
                          {consentStatus === 'NotRequested' && 'Chưa gửi yêu cầu xác nhận cho khách.'}
                          {consentStatus === 'Expired' && 'Yêu cầu xác nhận đã hết hạn.'}
                        </div>
                        {canAct && (
                          <div className="row" style={{ gap: 6 }}>
                            {consentStatus === 'Pending' && p.latestConsent?.token && (
                              <button
                                className="btn ghost sm"
                                style={{ height: 30, fontSize: 12 }}
                                onClick={() => copyConsentLink(p.latestConsent!.token)}
                              >
                                Sao chép link
                              </button>
                            )}
                            {(!hasApprovedConsent || consentStatus === 'Expired' || consentStatus === 'NotRequested') && (
                              <button
                                className="btn pri sm"
                                style={{ height: 30, fontSize: 12 }}
                                onClick={requestConsent}
                              >
                                {consentStatus === 'Pending' ? 'Gửi lại' : 'Gửi xác nhận'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {canAct ? (
                  <div className="act flex-wrap">
                    {isActionable ? (
                      <>
                        <button
                          className="btn pri"
                          onClick={() => { setNoteText(''); setModal('approve') }}
                          disabled={isAwaitingConsent}
                        >
                          {isAwaitingConsent ? 'Chờ khách đồng ý' : 'Duyệt & áp dụng'}
                        </button>
                        <button className="btn" onClick={openEditModal}>
                          Sửa rồi duyệt
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn pri"
                        onClick={() => { setNoteText(''); setModal('dismiss') }}
                      >
                        Đánh dấu đã xử lý
                      </button>
                    )}
                    <button
                      className="btn danger-ghost"
                      onClick={() => {
                        setRejectText('')
                        setModal('reject')
                      }}
                    >
                      Từ chối
                    </button>
                    <button
                      className="btn ghost sm"
                      disabled={isRegenerating}
                      onClick={() => onRegenerate(d.order.code)}
                      title="Phân tích lại chạy nền"
                    >
                      {isRegenerating ? (
                        <><span className="spin" style={{ width: 12, height: 12 }} />Đang phân tích…</>
                      ) : (
                        'Phân tích lại'
                      )}
                    </button>
                    {isActionable && (
                      <span className="faint" style={{ marginLeft: 'auto', fontSize: 12, whiteSpace: 'nowrap' }}>
                        <span className="kbd">A</span> <span className="kbd">E</span> <span className="kbd">R</span>
                      </span>
                    )}
                  </div>
                ) : (
                  d.status === 'Open' && (
                    <div className="act muted" style={{ fontSize: 13 }}>
                      Chỉ nhân viên Vận hành hoặc Quản trị viên mới có quyền duyệt.
                    </div>
                  )
                )}
              </div>
            ) : d.status === 'Open' ? (
              <div className="prop prop-empty" style={{ padding: 20, marginTop: 14 }}>
                <div className="between flex-wrap" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="tag danger">Thủ công</span>
                    <span style={{ fontWeight: 600 }}>Chưa có phương án đề xuất</span>
                  </div>
                  {canAct && (
                    <div className="row" style={{ gap: 8 }}>
                      <button className="btn pri sm" disabled={isRegenerating} onClick={() => onRegenerate(d.order.code)}>
                        {isRegenerating ? <><span className="spin" style={{ width: 12, height: 12 }} />Đang phân tích…</> : 'Phân tích lại'}
                      </button>
                      <button className="btn ghost sm" onClick={() => { setNoteText(''); setModal('dismiss') }}>Đóng vấn đề</button>
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {p && d.sameGroup > 0 && canAct && (
              <div className="ex-group-hint between flex-wrap" style={{ gap: 10 }}>
                <span className="muted" style={{ fontSize: 13 }}>
                  Có <b>{d.sameGroup}</b> đơn khác cùng vấn đề
                </span>
                <button className="link" style={{ fontSize: 13 }} onClick={() => onSelectGroup(p.groupKey)}>
                  Chọn tất cả để duyệt nhóm →
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'details' && (
          <div className="ex-tab-body" key="details">
            <section className="ex-section-card">
              <div className="between" style={{ marginBottom: 12 }}>
                <h3 className="sub-h">Điều kiện áp dụng</h3>
                {readinessChecks.length > 0 && (
                  <span className={`tag ${passedChecks === readinessChecks.length ? 'ok' : 'warn'}`} style={{ height: 22, fontSize: 11 }}>
                    {passedChecks}/{readinessChecks.length} đạt
                  </span>
                )}
              </div>
              <div className="evidence-grid">
                {readinessChecks.map((chk) => (
                  <div key={chk.label} className={`evidence-item ${chk.pass ? 'pass' : 'warn'}`}>
                    <div style={{ fontWeight: 600, color: chk.pass ? 'var(--color-ox)' : '#b45309' }}>
                      {chk.pass ? '✓' : '!'} {chk.label}
                    </div>
                    {chk.note && <div className="faint" style={{ marginTop: 2 }}>{chk.note}</div>}
                  </div>
                ))}
              </div>
            </section>

            <section className="ex-section-card">
              <div className="between" style={{ marginBottom: 12 }}>
                <h3 className="sub-h">Đơn hàng &amp; lịch sử</h3>
                <span className="faint" style={{ fontSize: 12.5 }}>{d.history.length} sự kiện</span>
              </div>
              <dl className="kv" style={{ marginBottom: d.history.length > 0 ? 14 : 0 }}>
                <dt>Mã đơn</dt>
                <dd>
                  <Link className="link" to={`/ops/orders/${d.order.id}`}>{d.order.code}</Link> · {usd(d.order.total)}
                </dd>
                <dt>Xưởng</dt>
                <dd>{d.order.supplier ?? 'Chưa chỉ định'}</dd>
                <dt>Địa chỉ</dt>
                <dd>{d.order.address}</dd>
                <dt>Sản phẩm</dt>
                <dd className="mono">
                  {d.line.sku} · {d.line.productName} × {d.line.qty} {d.line.unitPrice ? `(@ ${usd(d.line.unitPrice)})` : ''}
                </dd>
              </dl>
              {d.history.length > 0 && (
                <div style={{ borderTop: '1px solid var(--color-line)', paddingTop: 6 }}>
                  {d.history.map((h, i) => (
                    <div key={i} className="between" style={{ fontSize: 12.5, padding: '8px 0', borderBottom: '1px solid var(--color-line)', gap: 12 }}>
                      <span>{h.action}</span>
                      <span className="faint mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{h.actor} · {dateTimeVN(h.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {decided.length > 0 && (
              <section className="ex-section-card">
                <div className="between" style={{ marginBottom: 10 }}>
                  <h3 className="sub-h">Quyết định trước đó</h3>
                  <span className="faint" style={{ fontSize: 12.5 }}>{decided.length}</span>
                </div>
                {decided.map((x) => (
                  <div key={x.id} style={{ fontSize: 13, padding: '8px 0', borderBottom: '1px solid var(--color-line)' }}>
                    <span className={`tag ui ${x.decision === 'Rejected' ? 'danger' : 'ok'}`}>
                      {DECISION_VN[x.decision] ?? x.decision}
                    </span>{' '}
                    <b>{formatOpsText(x.title)}</b>
                    <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
                      {x.decidedBy}{x.decidedAt && ` · ${dateTimeVN(x.decidedAt)}`}
                      {x.rejectReason && ` · “${x.rejectReason}”`}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}

        {tab === 'comms' && (
          <div className="ex-tab-body" key="comms">
            <section className="ex-section-card">
              <div className="between" style={{ marginBottom: 12 }}>
                <h3 className="sub-h">Tin nhắn gửi khách qua email</h3>
                {p?.customerMessage && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    style={{ height: 26, fontSize: 11.5 }}
                    onClick={() => copyDraftMessage(p.customerMessage)}
                  >
                    Sao chép mẫu
                  </button>
                )}
              </div>

              {p?.customerMessage && (
                <div className="ex-email-item is-draft">
                  <div className="between ex-email-head" style={{ marginBottom: 6 }}>
                    <span className="tag ok ui">Nội dung sẽ gửi khi duyệt</span>
                    <span className="faint" style={{ fontSize: 12 }}>{d.order.email}</span>
                  </div>
                  <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.55, margin: 0 }}>{p.customerMessage}</p>
                </div>
              )}

              {orderEmailsQ.isPending ? (
                <div style={{ marginTop: 12 }}><Loading rows={2} /></div>
              ) : orderEmailsQ.data && orderEmailsQ.data.emails.length > 0 ? (
                <div className="grid gap-2.5 ex-email-list" style={{ marginTop: p?.customerMessage ? 14 : 0 }}>
                  {orderEmailsQ.data.emails.map((em, idx) => (
                    <div key={idx} className="ex-email-item">
                      <div className="between ex-email-head" style={{ gap: 8, marginBottom: 4 }}>
                        <strong style={{ fontSize: 13 }}>{em.subject}</strong>
                        {em.sentAt ? <span className="faint mono" style={{ fontSize: 11.5 }}>{dateTimeVN(em.sentAt)}</span> : <span className="tag off">{em.deliveryStatus === 'queued' ? 'Đang chờ gửi' : em.deliveryStatus === 'failed' ? 'Gửi thất bại' : 'Chưa gửi'}</span>}
                      </div>
                      <div className="faint" style={{ fontSize: 12, marginBottom: 6 }}>Tới: {em.to}</div>
                      <p className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.5, margin: 0 }}>{em.body}</p>
                    </div>
                  ))}
                </div>
              ) : !p?.customerMessage ? (
                <p className="muted" style={{ fontSize: 13 }}>Chưa có nội dung email cho vấn đề này.</p>
              ) : (
                <p className="faint" style={{ fontSize: 12.5, marginTop: 10 }}>Chưa có email nào được gửi trước đó cho đơn hàng này.</p>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Approve Modal */}
      {modal === 'approve' && p && (
        <Confirm
          title={`Duyệt phương án cho đơn ${d.order.code}`}
          confirmLabel="Duyệt & áp dụng"
          onClose={() => setModal(null)}
          onConfirm={() => approve(false)}
          body={
            <div>
              <p style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                Hệ thống sẽ áp dụng phương án <b>{formatOpsText(p.title)}</b> vào đơn hàng, gửi thông báo cho khách (nếu cần) và chuyển đơn sang trạng thái chờ rà soát gửi xưởng.
              </p>
              {p.needsCustomerConsent && (
                <div
                  style={{
                    margin: '10px 0',
                    padding: 12,
                    borderRadius: 8,
                    background: 'var(--color-warn-bg)',
                    border: '1px solid var(--color-warn-border)',
                    fontSize: 12.5,
                  }}
                >
                  <b className="warn">Lưu ý về xác nhận của khách:</b>
                  <div style={{ marginTop: 2 }}>
                    {hasApprovedConsent
                      ? 'Khách hàng đã xác nhận đồng ý qua cổng tra cứu.'
                      : 'Phương án này yêu cầu khách đồng ý trước khi áp dụng.'}
                  </div>
                </div>
              )}
            </div>
          }
        >
          <Field label="Ghi chú nội bộ (tuỳ chọn)">
            <textarea
              className="inp"
              rows={2}
              placeholder="VD: Đã đối soát với xưởng phụ trách..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
          </Field>
        </Confirm>
      )}

      {/* Edit & Approve Modal */}
      {modal === 'edit' && p && (
        <Modal
          title={`Sửa rồi duyệt · ${d.order.code}`}
          onClose={() => setModal(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setModal(null)}>Huỷ</button>
              <button
                className="btn pri"
                onClick={() => approve(true)}
              >
                Lưu & Duyệt
              </button>
            </>
          }
        >
          <div className="grid gap-3">
            {p.changes.some((c) => c.field === 'address') && (
              <>
                <Field label="Địa chỉ nhận hàng">
                  <input
                    className="inp"
                    value={addr.address1}
                    onChange={(ev) => setAddr({ ...addr, address1: ev.target.value })}
                  />
                </Field>
                <div className="grid gap-3" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
                  <Field label="Thành phố">
                    <input
                      className="inp"
                      value={addr.city}
                      onChange={(ev) => setAddr({ ...addr, city: ev.target.value })}
                    />
                  </Field>
                  <Field label="Bang">
                    <input
                      className="inp"
                      maxLength={2}
                      value={addr.state}
                      onChange={(ev) => setAddr({ ...addr, state: ev.target.value.toUpperCase() })}
                    />
                  </Field>
                  <Field label="Mã ZIP">
                    <input
                      className="inp"
                      value={addr.zip}
                      onChange={(ev) => setAddr({ ...addr, zip: ev.target.value })}
                    />
                  </Field>
                </div>
              </>
            )}
            <Field label="Tin nhắn thông báo cho khách (Tiếng Anh theo storefront)">
              <textarea
                className="inp"
                rows={5}
                value={msg}
                onChange={(ev) => setMsg(ev.target.value)}
              />
            </Field>
            <Field label="Ghi chú nội bộ (tuỳ chọn)">
              <textarea
                className="inp"
                rows={2}
                placeholder="VD: Đã xác nhận lại địa chỉ với khách..."
                value={noteText}
                onChange={(ev) => setNoteText(ev.target.value)}
              />
            </Field>
            <p className="faint" style={{ fontSize: 12 }}>
              Thay đổi áp dụng: {mainChanges.map((c) => `${formatFieldLabel(c)}: ${c.from} → ${c.to}`).join(' · ') || 'Không đổi'}
            </p>
          </div>
        </Modal>
      )}

      {/* Reject Modal */}
      {modal === 'reject' && p && (
        <Confirm
          title="Từ chối phương án này"
          confirmLabel="Từ chối phương án"
          danger
          onClose={() => setModal(null)}
          body="Lý do từ chối sẽ được ghi nhận để cải thiện chất lượng đề xuất. Vấn đề vẫn giữ trạng thái chờ để bạn xử lý theo cách khác."
          onConfirm={async () => {
            if (!rejectText.trim()) {
              toast('Vui lòng nhập lý do từ chối', 'warn')
              return
            }
            try {
              await api(`/api/admin/exceptions/proposals/${p.id}/reject`, {
                body: { reason: rejectText },
              })
              toast('Đã từ chối phương án', 'ok')
              after()
            } catch (err) {
              toast(errText(err), 'warn')
            }
          }}
        >
          <Field label="Lý do từ chối (bắt buộc)">
            <textarea
              className="inp"
              rows={3}
              placeholder="VD: Không thể đổi sang xưởng này do chi phí cao..."
              value={rejectText}
              onChange={(ev) => setRejectText(ev.target.value)}
              autoFocus
            />
          </Field>
        </Confirm>
      )}

      {/* Dismiss Modal */}
      {modal === 'dismiss' && (
        <Confirm
          title="Đóng vấn đề (xử lý thủ công)"
          confirmLabel="Đóng vấn đề"
          onClose={() => setModal(null)}
          body="Đơn hàng sẽ chuyển về trạng thái chờ duyệt gửi xưởng nếu không còn vấn đề nào khác."
          onConfirm={async () => {
            if (!noteText.trim()) {
              toast('Vui lòng nhập ghi chú cách đã xử lý', 'warn')
              return
            }
            try {
              await api(`/api/admin/exceptions/${d.id}/dismiss`, {
                body: { note: noteText },
              })
              toast('Đã đóng vấn đề', 'ok')
              after()
            } catch (err) {
              toast(errText(err), 'warn')
            }
          }}
        >
          <Field label="Bạn đã xử lý thế nào? (bắt buộc)">
            <textarea
              className="inp"
              rows={3}
              placeholder="VD: Đã liên hệ trực tiếp xưởng và xử lý đổi sản phẩm thủ công..."
              value={noteText}
              onChange={(ev) => setNoteText(ev.target.value)}
              autoFocus
            />
          </Field>
        </Confirm>
      )}

    </aside>
  )
}
