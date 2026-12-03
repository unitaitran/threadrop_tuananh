import { useId, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { dateTimeVN, dateVN, num, usd } from '../lib/format'
import { EmptyState as Empty, ErrorState, Skeleton as Loading, PageHeader } from './ui'
import { ListTable } from './ListTable'
import { EXCEPTION_TONE, EXCEPTION_VN, Select, STATUS_VN } from './common'
import './reports.css'

interface Dash {
  days: number; closedAt: string; from: string
  kpi: { orders: number; ordersPrev: number; revenue: number; revenuePrev: number; exceptionRate: number; openExceptions: number; aiApproved: number; aiEdited: number; aiRejected: number; aiDecided: number; late: number; lateAfterDays: number; unread: number; needHuman: number }
  statusCounts: { status: string; n: number }[]; exceptionsByType: { code: string; n: number }[]
  lateBySupplier: { supplier: string; inProduction: number; late: number; lateRate: number; avgDays?: number | null; oldest?: { id: number; code: string; days: number } | null }[]
  byDay: { date: string; orders: number; revenue: number }[]
}
const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) / b) * 100))

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const value = Number(params.get('days'))
  const days = [1, 7, 14, 30].includes(value) ? value : 7
  const setDays = (next: number) => setParams(previous => { const p = new URLSearchParams(previous); p.set('days', String(next)); return p })
  const q = useQuery({ queryKey: ['dashboard', days], queryFn: () => api<Dash>(`/api/admin/dashboard?days=${days}`), placeholderData: keepPreviousData, refetchInterval: 60_000 })
  return (
    <div className="reports">
      <PageHeader title="Báo cáo" description={q.data && `Cập nhật ${dateTimeVN(q.data.closedAt)}`} actions={<div className="reports-controls">
          {q.data && <span className="reports-period"><ReportIcon name="calendar" />{dateVN(q.data.from)} – {dateVN(q.data.closedAt)}</span>}
          <Select value={String(days)} onChange={(v) => setDays(Number(v))} aria-label="Khoảng thời gian"
            options={[
              { value: '1', label: 'Hôm nay' },
              { value: '7', label: '7 ngày qua' },
              { value: '14', label: '14 ngày qua' },
              { value: '30', label: '30 ngày qua' },
            ]} />
        </div>} />
      <div className="reports-content" aria-busy={q.isPlaceholderData}>
        {q.isPending ? <Loading rows={8} /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : <Body d={q.data} />}
      </div>
    </div>
  )
}

const STATUS_COLORS: Record<string, string> = {
  Delivered: '#138269', Shipped: '#229eb0', SentToSupplier: '#5d75c9',
  NeedReview: '#d68c25', Paid: '#af6829', Pending: '#8972bd',
  Exception: '#c34c5b', Cancelled: '#7f8a9b', Refunded: '#a5afbd',
}

function Body({ d }: { d: Dash }) {
  const k = d.kpi
  return (
    <>
      <section className="reports-kpis" aria-label="Chỉ số tổng quan">
        <Kpi label="Doanh thu (USD)" value={usd(k.revenue)} icon="revenue" tone="mint" series={d.byDay.map((x) => x.revenue)}>
          <Comparison current={k.revenue} previous={k.revenuePrev} />
        </Kpi>
        <Kpi label="Đơn hàng" value={num(k.orders)} icon="orders" tone="blue" series={d.byDay.map((x) => x.orders)}>
          <Comparison current={k.orders} previous={k.ordersPrev} />
        </Kpi>
        <Kpi label="Đơn từng có vấn đề" value={`${k.exceptionRate}%`} icon="alert" tone={k.exceptionRate >= 5 ? 'rose' : 'mint'}>
          Mục tiêu &lt; 5% · <Link to="/ops/exceptions">{k.openExceptions} đang mở</Link>
        </Kpi>
        <Kpi label="Đề xuất duyệt nguyên bản" value={k.aiDecided ? `${k.aiApproved}%` : '—'} icon="check" tone="purple">
          {k.aiDecided ? `${k.aiEdited}% sửa rồi duyệt · ${k.aiRejected}% từ chối` : 'Chưa có quyết định'}
        </Kpi>
        <Kpi label="Đơn trễ" value={num(k.late)} icon="clock" tone={k.late > 0 ? 'rose' : 'amber'}>
          Quá thời gian sản xuất của xưởng
        </Kpi>
      </section>

      <div className="reports-analysis">
        <TrendChart days={d.byDay} />
        <div className="reports-breakdown">
          <OrderBreakdown counts={d.statusCounts} />
          <IssueBreakdown key={d.from} issues={d.exceptionsByType} days={d.days} />
        </div>
      </div>

      <div className="reports-card reports-operations">
        <section className="reports-details reports-tone-amber">
          <ReportHeading icon="clock" title="Đơn trễ theo xưởng" />
          <div className="reports-table-wrap">
            <ListTable listKey="reportSuppliers" aria-label="Tiến độ theo xưởng"><thead><tr><th>Xưởng</th><th className="num">Đang sản xuất</th><th className="num">Trễ</th><th className="num">Tỉ lệ trễ</th><th className="num">Sản xuất trung bình</th><th>Đơn trễ · số ngày sản xuất</th></tr></thead>
              <tbody>{d.lateBySupplier.length === 0 && <tr><td colSpan={6}><Empty title="Chưa có xưởng">Dữ liệu tiến độ sẽ hiện khi có đơn gửi sản xuất.</Empty></td></tr>}{d.lateBySupplier.map((x) => (
                <tr key={x.supplier}><td style={{ fontWeight: 500 }}>{x.supplier}</td><td className="num">{x.inProduction}</td><td className="num"><span className={`tag ${x.late > 0 ? 'danger' : 'ok'}`}>{x.late}</span></td><td className={`num ${x.lateRate > 10 ? 'danger' : x.lateRate > 0 ? 'warn' : 'ok'}`} style={{ fontWeight: 600 }}>{x.lateRate}%</td>
                  <td className="num">{x.avgDays != null ? `${x.avgDays} ngày` : '—'}</td><td>{x.oldest ? <Link className="link mono danger" to={`/ops/orders/${x.oldest.id}`}>{x.oldest.code} · {x.oldest.days} ngày</Link> : <span className="ok">Đúng hạn</span>}</td></tr>
              ))}</tbody></ListTable>
          </div>
        </section>

      </div>
    </>
  )
}

type ReportIconName = 'calendar' | 'revenue' | 'orders' | 'alert' | 'check' | 'clock' | 'inbox' | 'pie' | 'line' | 'bars'

const ICON_PATH: Record<ReportIconName, string> = {
  calendar: 'M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  revenue: 'M12 3v18m4-14H9.5a2.5 2.5 0 0 0 0 5h5a2.5 2.5 0 0 1 0 5H8',
  orders: 'M5 8h14l1 12H4L5 8Zm4 2V7a3 3 0 0 1 6 0v3',
  alert: 'M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  check: 'm8 12 3 3 5-6m5 3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  inbox: 'M4 5h16v11H9l-5 4V5Zm4 4h8m-8 3h5',
  pie: 'M11 3v10h10A10 10 0 1 1 11 3Zm3 0a7 7 0 0 1 7 7h-7V3Z',
  line: 'M4 4v16h16M7 15l4-5 4 2 4-5',
  bars: 'M4 4v16h16M8 16v-4m4 4V8m4 8V5',
}

function ReportIcon({ name }: { name: ReportIconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_PATH[name]} /></svg>
}

function Comparison({ current, previous }: { current: number; previous: number }) {
  const change = pct(current, previous)
  if (change === null) return 'Kỳ trước chưa có số liệu'
  return <><strong className={change < 0 ? 'reports-decrease' : 'reports-increase'}>{change > 0 ? '+' : ''}{change}%</strong> so với kỳ trước</>
}

function Kpi({ label, value, icon, tone, series, children }: {
  label: string; value: string; icon: ReportIconName; tone: string; series?: number[]; children: ReactNode
}) {
  const max = series ? Math.max(1, ...series) : 1
  const points = series?.map((value, index) => `${2 + index * 68 / Math.max(1, series.length - 1)},${25 - 22 * value / max}`).join(' ')
  return (
    <article className={`reports-card reports-kpi reports-tone-${tone}`}>
      <h2><span className="reports-icon"><ReportIcon name={icon} /></span>{label}</h2>
      <div className="reports-kpi-value">
        <strong>{value}</strong>
        {series && series.length > 1 && <svg className="reports-sparkline" viewBox="0 0 72 28" aria-hidden="true"><polyline points={points} /></svg>}
      </div>
      <p>{children}</p>
    </article>
  )
}

function ReportHeading({ icon, title, children }: { icon: ReportIconName; title: string; children?: ReactNode }) {
  return (
    <div className="reports-card-heading">
      <h2><span className="reports-icon"><ReportIcon name={icon} /></span>{title}</h2>
      {children}
    </div>
  )
}

function TrendChart({ days }: { days: Dash['byDay'] }) {
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue')
  const [chart, setChart] = useState<'line' | 'bars'>('line')
  const [selected, setSelected] = useState<string>()
  const [hovered, setHovered] = useState<string>()
  const gradientId = useId()
  const format = metric === 'revenue' ? usd : num
  const formatTick = (value: number) => metric === 'revenue' ? `$${value.toLocaleString('en-US')}` : num(value)
  const total = days.reduce((sum, day) => sum + day[metric], 0)
  const average = total / Math.max(days.length, 1)
  const peak = days.reduce<(typeof days)[number] | undefined>((top, day) => !top || day[metric] > top[metric] ? day : top, undefined)
  const selectedDay = days.find((day) => day.date === (hovered ?? selected)) ?? peak
  const rawStep = Math.max(1, (peak?.[metric] ?? 0) / 4)
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const roundedStep = ([1, 2, 2.5, 5, 7.5, 10].find((n) => n * magnitude >= rawStep) ?? 10) * magnitude
  const step = metric === 'orders' ? Math.ceil(roundedStep) : roundedStep
  const heightFor = (value: number) => 100 * value / (step * 4)
  const points = days.map((day, i) => [100 * (i + .5) / days.length, 100 - heightFor(day[metric])])
  const line = points.map(([x, y]) => `${x},${y}`).join(' ')
  const area = `${points[0]?.[0]},100 ${line} ${points.at(-1)?.[0]},100`
  const tickInterval = Math.ceil(days.length / 7)
  const title = metric === 'revenue' ? 'Doanh thu' : 'Đơn hàng'
  const seriesKey = `${metric}:${chart}:${days[0]?.date}:${days.length}`

  return (
    <section className="reports-card reports-trend reports-tone-mint" aria-label="Xu hướng theo ngày">
      <ReportHeading icon="line" title="Xu hướng theo ngày">
        <div className="reports-segment" role="group" aria-label="Kiểu biểu đồ">
          <button type="button" aria-pressed={chart === 'line'} onClick={() => setChart('line')}><ReportIcon name="line" />Đường</button>
          <button type="button" aria-pressed={chart === 'bars'} onClick={() => setChart('bars')}><ReportIcon name="bars" />Cột</button>
        </div>
      </ReportHeading>
      <div className="reports-trend-controls">
        <div className="reports-pills" role="group" aria-label="Chỉ số hiển thị">
          <button type="button" aria-pressed={metric === 'revenue'} onClick={() => setMetric('revenue')}>Doanh thu</button>
          <button type="button" aria-pressed={metric === 'orders'} onClick={() => setMetric('orders')}>Đơn hàng</button>
        </div>
        {selectedDay && <div className="reports-chart-readout"><span>{dateVN(selectedDay.date)}</span><strong>{format(selectedDay[metric])}</strong></div>}
      </div>
      {days.length > 0 ? (
        <div className="reports-plot-layout" aria-label={`${title} theo ngày`}>
          <div className="reports-ticks" aria-hidden="true">{[4, 3, 2, 1, 0].map((i) => <span key={i}>{formatTick(i * step)}</span>)}</div>
          <div className="reports-plot" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }} onMouseLeave={() => setHovered(undefined)}>
            <div className="reports-gridlines" aria-hidden="true">{[4, 3, 2, 1, 0].map((i) => <i key={i} />)}</div>
            {chart === 'line' && (
              <svg key={seriesKey} className="reports-chart-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <defs><linearGradient id={gradientId} x2="0" y2="1"><stop stopColor="#169b7c" stopOpacity=".26" /><stop offset="1" stopColor="#169b7c" stopOpacity=".015" /></linearGradient></defs>
                <polygon points={area} fill={`url(#${gradientId})`} />
                <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            {days.map((day, index) => (
              <button key={day.date} type="button" className={`reports-chart-day reports-chart-${chart}${selectedDay?.date === day.date ? ' is-active' : ''}`}
                aria-label={`${dateVN(day.date)} · ${format(day[metric])}`} aria-pressed={selected === day.date}
                onMouseEnter={() => setHovered(day.date)} onFocus={() => setHovered(day.date)} onBlur={() => setHovered(undefined)} onClick={() => setSelected(day.date)}>
                <span key={seriesKey} style={{ '--reports-point': `${heightFor(day[metric])}%`, '--reports-point-index': index } as React.CSSProperties} />
              </button>
            ))}
          </div>
          <div className="reports-dates" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }} aria-hidden="true">
            {days.map((day, index) => (
              <span key={day.date} className={index % (tickInterval * 2) === 0 ? 'reports-date-major' : undefined}>
                {index % tickInterval === 0 ? dateVN(day.date) : ''}
              </span>
            ))}
          </div>
        </div>
      ) : <Empty title="Chưa có dữ liệu theo ngày">Chọn khoảng thời gian khác để xem báo cáo.</Empty>}
      <dl className="reports-chart-summary">
        <div><dt>Tổng trong kỳ</dt><dd>{format(total)}</dd></div>
        <div><dt>Trung bình mỗi ngày</dt><dd>{format(metric === 'orders' ? Math.round(average * 10) / 10 : average)}</dd></div>
        <div><dt>Cao nhất{peak && peak[metric] > 0 ? ` · ${dateVN(peak.date)}` : ''}</dt><dd>{format(peak?.[metric] ?? 0)}</dd></div>
      </dl>
    </section>
  )
}

function OrderBreakdown({ counts }: { counts: Dash['statusCounts'] }) {
  const [hovered, setHovered] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const statuses = [...counts].sort((a, b) => b.n - a.n)
  const total = statuses.reduce((sum, entry) => sum + entry.n, 0)
  const share = (n: number) => total ? 100 * n / total : 0
  const label = (status: string) => status === 'Paid' ? 'Đã thanh toán' : STATUS_VN[status] ?? status
  const percent = (n: number) => `${num(Math.round(share(n) * 10) / 10)}%`
  const active = statuses.find(({ status }) => status === (hovered ?? focused))
  const segments: { status: string; size: number; offset: number }[] = []
  let cursor = 0
  for (const { status, n } of statuses) {
    if (n === 0) continue
    segments.push({ status, size: share(n), offset: share(cursor) })
    cursor += n
  }
  return (
    <section className="reports-card reports-orders reports-tone-blue">
      <ReportHeading icon="pie" title="Đơn theo trạng thái"><small>Tất cả thời gian</small></ReportHeading>
      <div className="reports-order-body">
        <div className="reports-ring" aria-hidden="true">
          <svg viewBox="0 0 100 100" onPointerLeave={() => setHovered(undefined)} onPointerMove={(event) => {
            const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
            const x = 100 * (event.clientX - left) / width - 50
            const y = 100 * (event.clientY - top) / height - 50
            const radius = Math.hypot(x, y)
            const position = ((Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1) * 100
            const slice = radius >= 36 && radius <= 50 ? segments.find(({ offset, size }) => position >= offset && position < offset + size) : undefined
            setHovered(slice?.status)
          }}>
            <circle cx="50" cy="50" r="43" stroke="#e8eff0" />
            <g transform="rotate(-90 50 50)">
              {segments.map(({ status, size, offset }) => (
                <circle key={status} className="reports-ring-slice" cx="50" cy="50" r="43" pathLength="100"
                  stroke={STATUS_COLORS[status] ?? '#7f8a9b'} strokeDasharray={`${size} ${100 - size}`} strokeDashoffset={-offset}
                  opacity={active && active.status !== status ? .28 : 1} />
              ))}
            </g>
          </svg>
          <div className="reports-ring-value">
            <span>{active ? label(active.status) : 'Tổng đơn'}</span>
            <strong>{num(active?.n ?? total)}</strong>
            {active && <small>{percent(active.n)}</small>}
          </div>
        </div>
        <ul className="reports-legend">
          {statuses.map(({ status, n }) => (
            <li key={status}><Link className={n === 0 ? 'is-zero' : undefined} data-highlighted={active?.status === status}
              to={`/ops/orders?status=${encodeURIComponent(status)}`} aria-label={`${label(status)} · ${num(n)} đơn · ${percent(n)}`}
              onPointerEnter={() => setHovered(status)} onPointerLeave={() => setHovered(undefined)}
              onFocus={() => setFocused(status)} onBlur={() => setFocused(undefined)}>
              <i style={{ backgroundColor: STATUS_COLORS[status] }} /><span>{label(status)}</span><strong>{num(n)}</strong>
            </Link></li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function IssueBreakdown({ issues, days }: { issues: Dash['exceptionsByType']; days: number }) {
  const sorted = [...issues].sort((a, b) => b.n - a.n)
  const max = Math.max(1, ...sorted.map((entry) => entry.n))
  return (
    <section className="reports-card reports-issues reports-tone-rose">
      <ReportHeading icon="alert" title="Vấn đề theo loại"><small>{days} ngày</small></ReportHeading>
      <ul className="reports-issue-list">
        {sorted.length === 0 && <Empty title="Không có vấn đề trong kỳ" />}
        {sorted.map(({ code, n }) => (
          <li key={code}>
            <span>{EXCEPTION_VN[code] ?? code}</span>
            <span className="reports-issue-bar" aria-hidden="true"><i className={EXCEPTION_TONE[code] ?? 'warn'} style={{ width: `${100 * n / max}%` }} /></span>
            <strong>{num(n)}</strong>
          </li>
        ))}
      </ul>
    </section>
  )
}
