# Threadrop web

Storefront (`/`) và backend vận hành (`/ops`). Hướng dẫn chạy đầy đủ ở [README_THREADROP.md](../README_THREADROP.md).

```bash
npm install
npm run dev     # http://localhost:5180, proxy /api và /uploads sang http://localhost:5080
npm run build
```

- `src/store/`: storefront S0–S4 (tiếng Anh)
- `src/ops/`: backend O1–O4, sản phẩm, xưởng, cài đặt (tiếng Việt)
- `src/index.css`: design token của ops; `wireframe/tr.css` (v5) lấy lại token từ đây và từ `src/store/aesthetic.css`
