# Threadrop — backend + frontend

Bản tách từ `P-115`, chỉ gồm:

- `api/` — ASP.NET Core 8 (EF Core, PostgreSQL hoặc SQLite)
- `web/` — React + Vite (storefront + trang ops)
- `data/catalog-policy.json` — file api nhúng lúc build

Đã gỡ toàn bộ phần AI agent: chatbot CSKH, sales chat/RAG, MCP server, knowledge base,
AI gateway, Exception Agent dùng LLM, log AgentRun/AiCallLog, trang Hộp thư (Inbox) và chat widget.
Đề xuất xử lý exception vẫn còn nhưng sinh theo luật cố định (`api/Services/ExceptionRules.cs`),
nhân viên duyệt/từ chối như cũ.

## Chạy

```powershell
copy .env.example .env
cd api; dotnet run
```

```powershell
cd web; npm ci; npm run dev
```

Chạy không cần Postgres: đặt `Database__Provider=Sqlite` trong `.env`.
