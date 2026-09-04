<<<<<<< HEAD
# maraki_pay
=======
# Maraki Pay

Ethiopian payment transaction verification API with Express + TypeScript + MySQL.

## Stack

- **Backend:** Node.js, Express, TypeScript
- **Frontend:** EJS templates (server-rendered, no React)
- **Database:** MySQL + Prisma
- **Auth:** JWT + API keys

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Set up environment**
   ```bash
   cp .env.example .env
   ```
   Update `MYSQL_PASSWORD`, `MYSQL_NAME`, and `JWT_SECRET` in `.env`.

3. **Run dev server** (creates DB, syncs schema, and seeds automatically)
   ```bash
   npm run dev
   ```

   Or initialize the database manually:
   ```bash
   npm run db:init
   ```

4. Open http://localhost:3000

## Bingo app integration

This service is compatible with `maraki_bingo` / `receiptVerifyService.js` and the [verifier-api](https://github.com/Vixen878/verifier-api) contract.

In your bingo `.env`:

```env
VERIFY_API_BASE=http://localhost:3000
VERIFY_API_KEY=mp_your_api_key_from_dashboard
```

Supported endpoints (all require `x-api-key` header):

| Endpoint | Description |
|----------|-------------|
| `POST /verify` | Smart auto-detect |
| `POST /verify-cbe` | CBE |
| `POST /verify-telebirr` | Telebirr |
| `POST /verify-dashen` | Dashen |
| `POST /verify-abyssinia` | Bank of Abyssinia |
| `POST /verify-cbebirr` | CBE Birr |
| `POST /verify-mpesa` | M-Pesa |
| `GET /health` | Health check |

Example:

```bash
curl -X POST http://localhost:3000/verify-telebirr \
  -H "x-api-key: mp_your_key" \
  -H "Content-Type: application/json" \
  -d '{"reference":"DF79O7F16B"}'
```

Create an API key from the dashboard at `/api-keys` after logging in.

## Demo Accounts

| Email | Password | Role |
|-------|----------|------|
| admin@maraki.et | admin12345 | Admin |
| demo@maraki.et | demo12345 | User |

## API Example

```bash
curl -X POST http://localhost:3000/api/v1/verify \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"provider":"cbe","reference":"FT123456789"}'
```

## Mock Providers

Providers use **mock adapters** for development. Reference prefixes:

| Provider | Prefix | Example |
|----------|--------|---------|
| CBE | FT | FT123456789 |
| Telebirr | TB | TB987654321 |
| CBE Birr | CB | CB111222333 |
| Dashen | DS | DS444555666 |
| BOA | BA | BA777888999 |
| Awash | AW | AW123123123 |
| M-Pesa | MP | MP456456456 |

## Project Structure

```
src/
├── config/
│   ├── database.ts
│   ├── env.ts
│   └── swagger.ts
├── features/
│   ├── auth/
│   ├── verification/
│   ├── providers/
│   ├── api-keys/
│   └── web/
├── shared/
│   ├── middleware/
│   ├── types/
│   └── utils/
├── routes/
│   └── index.ts
├── app.ts
└── server.ts
```
>>>>>>> origin/master
