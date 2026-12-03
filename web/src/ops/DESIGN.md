# Ops design system — token & primitive

Nền tảng dùng chung cho mọi trang admin Ops. Trang mới **bắt buộc** dùng primitive
trong `src/ops/ui.tsx` và biến trong `src/ops/tokens.css`; không tự đặt mã màu,
bo góc hay chiều cao control mới.

Hình khối + typography lấy từ web T-Ran AI (`D:/3d_hermes_bot/web/src/styles`).
Bảng màu giữ nguyên teal của Threadrop, nền sáng, logo Threadrop không đổi.

## 1. File

| File | Vai trò |
| --- | --- |
| `src/ops/tokens.css` | Toàn bộ CSS variable (không dùng `@theme`, xem §6), chỉ trong scope `.ops-app` / `.ops-auth-wrap` / `.ops-dialog` / `.ops-toast` / `.ops-portal`. |
| `src/ops/design-system.css` | Class cho primitive mới (`.ops-btn`, `.ops-input`, …) và lớp tương thích cho class cũ (`.btn.pri`, `.inp`, `.tag`, `.tabs`, `table.t`…) để các trang chưa refactor không bị hỏng. |
| `src/ops/ui.tsx` | Component primitive. |
| `src/ops/notifications.tsx` | `OpsNotifications` (provider) + `Toast` + `useToast`. |

`main.tsx` import `tokens.css` rồi `design-system.css` **sau** `index.css` để thắng
cascade. `ui.tsx` / `notifications.tsx` cũng import `design-system.css` để file dùng
độc lập (test, story) vẫn có style.

## 2. Token (trích từ T-Ran, màu Threadrop)

### Chữ
- Font: `--ops-font` = `Inter, 'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif`.
  Biến `--font-sans/--font-disp/--font-mono` được gán lại thành `--ops-font` bên trong
  Ops nên utility `font-*` của Tailwind cũng ra Inter.
- Cỡ: `2xs 11 · xs 12 · sm 13 · base 14 · md 14.5 · lg 16 · xl 19 · 2xl 22 · 3xl 28` (px).
- Đậm: `400 / 500 / 600 / 650`. Line-height `1.5` (thường), `1.35` (tiêu đề), `1.25` (dày).
  `--ops-tracking-tight: -0.02em` cho tiêu đề lớn.
- Số liệu: class `.ops-num` / `.ops-tabular` → `tabular-nums`.

### Bo góc
`xs 4 · sm 6 · 8 · md 8 · lg 14 · pill 999` (px). Control = 8px, card/modal/toast = 14px,
chip nhỏ trong bảng = 6px.

### Spacing (bậc 4px)
`1=4 · 2=8 · 3=12 · 4=16 · 5=20 · 6=24 · 8=32 · 10=40 · 12=48`. Khoảng cách mặc định
giữa các phần tử trong hàng: `--ops-gap: 12px`.

### Shadow
- `sm`: `0 1px 1px rgb(16 40 32/4%), 0 2px 6px rgb(16 40 32/5%)` — nút primary, card.
- `md`: `0 2px 4px rgb(16 40 32/5%), 0 12px 28px rgb(16 40 32/10%)` — dropdown, popover.
- `lg`: `0 30px 60px -12px rgb(50 50 93/25%), 0 18px 36px -18px rgb(0 0 0/30%)` — modal, toast.

### Chiều cao control
- `--ops-control-sm 30px` · `--ops-control 34px` (mặc định) · `--ops-control-lg 38px` (form đăng nhập).
  Khoảng cách giữa 2 control trong hàng: `--ops-control-gap: 8px`.
- `--ops-table-max: calc(100vh - 300px)` — chiều cao tối đa của `.ops-table-wrap` (vùng cuộn bảng).

### Màu (Threadrop teal, nền sáng)
Bề mặt: `--ops-surface #fff` · `--ops-subtle #f6faf8` (hover dòng) · `--ops-inset #eef4f2` (chip).
Chữ: `--ops-ink #182230` · `--ops-muted #475467` · `--ops-faint #667085`.
Đường: `--ops-line #e2e9e6` · `--ops-line-strong #cdd7d3`.
Nhấn: `--ops-accent #0f7a5e` · `--ops-accent-hover #0b614b` · `--ops-accent-soft #e8f8f2` ·
`--ops-mint #3fbf9c` · `--ops-accent-ring rgb(63 191 156/18%)` · `--ops-on-accent #fff`.
Trạng thái (nền nhạt + chữ đậm): `ok/warn/danger/info/off` cùng cặp `-soft`.
Lớp phủ: `--ops-overlay rgb(15 23 42/44%)` + `backdrop-filter: blur(3px)`.
Z: `chrome 40 · panel 60 · modal 100 · menu 140 · toast 150`.

### Khung trang
`--ops-page-max 1680px` · `--ops-page-pad 32px` (1300px → 24, 720px → 16) · `--ops-sidebar-w 240px`.

## 3. Primitive

```tsx
// Button — primary nền đặc, secondary viền mảnh (mặc định), ghost, danger
<Button variant="primary|secondary|ghost|danger" size="sm|md|icon" loading disabled onClick>
// Input — bọc <input>, icon đầu ô, kbd cuối ô, invalid đỏ
<Input icon={<SearchIcon />} kbd="/" invalid />
<SearchInput placeholder="Tìm mã đơn" kbd="/" />   // = Input + kính lúp
<Textarea rows={3} />                              // viền như Input, cao tối thiểu 88px
<SelectInput>…native option…</SelectInput>         // <select> native trong khung control
<Select value onChange options placeholder compact  // dropdown tự vẽ (portal), có tone cho option
        aria-label />

// Badge — chấm tròn đầu nhãn; plain bỏ chấm
<Badge tone="ok|warn|danger|info|off|accent" plain />

// Checkbox — input native, indeterminate thật
<Checkbox checked mixed label="Chọn dòng" onCheckedChange={(v) => …} />

// Tabs — bộ đếm tuỳ chọn, phím ←→/Home/End
<Tabs label="Trạng thái" value={tab} onChange={setTab}
      items={[{ value: 'all', label: 'Tất cả', count: 45 },
              { value: 'nr', label: 'Chờ duyệt', count: 12, tone: 'warn' }]} />

// Table — header sticky, chọn dòng
//   Hợp đồng cuộn: wrapper LUÔN là vùng cuộn có `max-height: var(--ops-table-max,
//   calc(100vh - 300px))` → header dính khi cuộn thật. `maxHeight={number|css}`
//   đổi chiều cao vùng cuộn; `maxHeight="none"` tắt wrapper cuộn để header ăn theo
//   khung cuộn của trang (khi đó trang phải tự lo cuộn ngang).
<Table maxHeight={560}>            // hoặc maxHeight="calc(100vh - 320px)"
  <thead><tr><TablePick header checked mixed onCheckedChange label="Chọn tất cả" />…</tr></thead>
  <tbody><TableRow selected clickable><TablePick checked onCheckedChange label={code} />…</TableRow></tbody>
</Table>
// Ô cần xuống dòng thay vì cắt: <td className="ops-cell-wrap">

// Input — trạng thái invalid/disabled mirror lên wrapper qua `data-state` (CSS vẽ
// khung ở wrapper); `aria-invalid`/`disabled` vẫn nằm trên <input> cho ARIA + native.
<Input placeholder="Email" invalid />       // viền + nền lỗi
<Input placeholder="Email" disabled />      // nền inset, cursor not-allowed

// Pagination — 20/50/100, "1–20 / N", trước/sau; page tính từ 1, total là số dòng
<Pagination page={page} pageSize={size} total={245}
            onPageChange={setPage} onPageSizeChange={setSize} />

// EmptyState / Skeleton / ErrorState
<EmptyState title="Không có đơn nào khớp bộ lọc" action={<Button size="sm">Xoá lọc</Button>}>
  Thử mở rộng khoảng ngày.
</EmptyState>
<Skeleton rows={6} />                       // khung xương dạng bảng
<SkeletonBar shape="text|title|control|card" width={120} />
<ErrorState error={err} retry={refetch} title="Không tải được đơn" />

// Modal — portal ra body, backdrop phủ toàn viewport, Esc + bấm ngoài, focus trap
<Modal title="Duyệt 12 đơn?" description="…" size="sm|md|wide" wide
       tone="default|danger|ok" onClose={close} footer={<Button …>Duyệt</Button>}>…</Modal>
<Confirm title="Xoá đơn?" body="…" danger confirmLabel="Xoá" onConfirm={fn} onClose={close} />

// Toast — một thông báo tại một thời điểm, tự ẩn 4,5s
const toast = useToast();            // OpsNotifications bọc trong Layout
toast('Đã duyệt 3 đơn');             // ok (mặc định)
toast('Thiếu địa chỉ', 'warn');
toast('Xoá thất bại', 'danger');
<Toast message="…" kind="ok|warn|danger" onClose={fn} />     // dựng tay
useToastStack()                      // nhiều toast xếp chồng: { push, dismiss, items, view }

// Page header + khung trang
<PageHeader title="Đơn hàng" description="…" actions={<><Button>Xuất CSV</Button><Button variant="primary">Duyệt nhanh</Button></>} />
<Page>…</Page>                       // max-width 1680, padding 28/32/56, gap 20
```

## 4. Quy ước trình bày

- Mỗi màn **một** hành động primary; còn lại secondary/ghost. Hành động phá huỷ dùng `danger`.
- Sidebar: label nhóm chữ nhỏ 11px `--ops-faint`; item active nền `--ops-accent-soft`,
  chữ + chỉ báo trái 2px màu accent (đã làm trong `design-system.css` qua `.side-nav a.on`).
- Page header: tiêu đề trái, action phải, cùng một hàng, wrap khi hẹp.
- Dùng khoảng trắng và đường kẻ mảnh (`--ops-line`) thay vì viền dày; không thêm icon/banner thừa.
- Tên dài xuống dòng (`ops-cell-wrap`), không cắt cứng trừ khi là mã đơn `white-space: nowrap`.

## 5. Kiểm tra

```bash
cd web
npm run build && npm run lint
# Kiểm primitive trên bản chạy thật với fixture API (không đụng DB):
STORE_ORIGIN=http://localhost:5299 node scripts/ops-primitives-check.mjs
# Regression hành vi của nền design system (table scroll/multi-toast/input state/
# select-in-modal/sidebar hẹp):
STORE_ORIGIN=http://localhost:5299 node scripts/ops-design-regression.mjs
```

`ops-design-regression.mjs` chạy 27 assertion trên bản dev thật bằng fixture API, gồm:
cuộn thật rồi đo vị trí header (cả wrapper tự cuộn, cả `maxHeight="none"`), 2 toast
không đè + dismiss độc lập + mobile 390px, Input invalid/disabled đo trên wrapper,
Select trong Modal đúng 34px/8px như Input, và rail 390px không lộ chữ cắt.

## 6. Tailwind

`tokens.css` cố ý **không** dùng `@theme`: file này được import bằng JS nên không đi
qua pipeline Tailwind của `index.css`, lightningcss sẽ cảnh báo `Unknown at rule:
@theme` lúc build. Toàn bộ token là CSS variable thuần (`var(--ops-*)`), primitive đọc
trực tiếp — không cần utility class sinh từ theme. Nếu sau này cần utility, thêm khối
`@theme` vào trong `src/index.css` (đã có `@import "tailwindcss"`), không thêm ở đây.
