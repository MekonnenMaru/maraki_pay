# Maraki Pay

Ethiopian payment verification. Express, TypeScript, EJS, and MySQL.

## Run it

```bash
npm install
cp .env.example .env
npm run dev
```

Set `MYSQL_PASSWORD`, `MYSQL_NAME`, and `JWT_SECRET` in `.env`. The dev server creates the database, syncs the schema, and seeds it.

## Two ways to verify

Send `x-api-key` from your server. The written reference is at `/docs`.

**Direct routes** put the bank in the path and return the receipt fields on the root of the JSON.

| Endpoint | Bank |
|----------|------|
| `POST /verify-cbe` | CBE. FT number also needs `accountSuffix` (receiver's account number, or its last 8 digits). |
| `POST /verify-telebirr` | Telebirr. `reference` is the 10-character code. `phoneNumber` is optional. |
| `POST /verify-dashen` | Dashen |
| `POST /verify-abyssinia` | Bank of Abyssinia. Also send `accountSuffix` (last 5 digits). |
| `POST /verify-cbebirr` | CBE Birr. Also send `phoneNumber` in 251 format. |
| `POST /verify-mpesa` | M-Pesa |
| `POST /verify` | Awash, or detect the bank from the reference |
| `GET /health` | Health check. No API key. |

```bash
curl -X POST http://localhost:3000/verify-cbe \
  -H "x-api-key: mp_your_key" \
  -H "Content-Type: application/json" \
  -d '{"reference":"FT1234567890","accountSuffix":"12345678"}'
```

**v1** is one route. Set `provider` to `CBE`, `TELEBIRR`, `DASHEN`, `BOA`, `CBE_BIRR`, `MPESA`, or `AWASH`. The result is under `data`. There is no `/api` alias.

```bash
curl -X POST http://localhost:3000/api/v1/verify \
  -H "x-api-key: mp_your_key" \
  -H "Content-Type: application/json" \
  -d '{"provider":"CBE","reference":"FT1234567890","accountSuffix":"12345678"}'
```

The first check of a reference uses one credit. Checking it again does not. A repeat adds `previouslyVerified`, `firstVerifiedAt`, and `warning`.

Create a key at `/api-keys` after you sign in. The secret is shown once.
