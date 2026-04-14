# BangMe Backend — Skills & Context

> **Folder:** `bengme-be/`  
> **Stack:** Node.js 20 · Express 4 · TypeScript 5 · Prisma 5 · PostgreSQL 16 · Redis 7 · Socket.io 4

---

## Project Structure (actual on disk)

```
bengme-be/
├── src/
│   ├── app.ts                    # Express app: middleware + route mounting
│   ├── server.ts                 # HTTP server entry + Socket.io attach
│   ├── config/
│   │   └── env.ts                # Zod-validated env (throws on startup if invalid)
│   ├── lib/
│   │   ├── prisma.ts             # Prisma client singleton
│   │   └── jwt.ts                # signAccessToken / verifyAccessToken helpers
│   ├── middleware/
│   │   ├── authenticate.ts       # JWT Bearer verification → req.user
│   │   ├── authorize.ts          # Role guard: authorize('admin') | authorize('creator','admin')
│   │   ├── validate.ts           # Zod body/param validation middleware
│   │   └── errorHandler.ts       # Global error handler
│   ├── modules/
│   │   ├── auth/                 # register, login, logout, refresh, me, forgot/reset-password
│   │   ├── users/                # GET /users/:username, PATCH /users/me, avatar upload
│   │   ├── creators/             # list, profile, follow/unfollow, subscribe, apply
│   │   ├── posts/                # CRUD, like toggle, comments
│   │   ├── messages/             # conversations, thread, send (−2 coins), mass message, calls
│   │   ├── wallet/               # balance, topup (Stripe), cashout, transaction history
│   │   ├── payments/             # webhook.controller.ts — Stripe webhook handler
│   │   ├── live/                 # start/end stream, Agora token, list active
│   │   ├── notifications/        # get, mark-read, mark-all-read
│   │   └── admin/                # stats, users ban, creators, payouts, reports, settings
│   ├── sockets/
│   │   └── socketServer.ts       # Socket.io init, JWT auth middleware, room joins
│   └── types/
│       └── express.d.ts          # Extends Request with req.user: JwtPayload
├── prisma/
│   └── schema.prisma             # Full DB schema (see Database section below)
├── package.json
└── tsconfig.json
```

---

## Key Config

### tsconfig.json
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "baseUrl": ".",
    "rootDir": "src",
    "outDir": "dist",
    "paths": { "@/*": ["./src/*"] }
  }
}
```

### Path Alias Fix
- **`@/` aliases don't resolve in compiled JS by default.**
- Fix: install `tsc-alias` and change `build` script to `"tsc && tsc-alias"`.
- This was already done. Do NOT revert it.

### Build Scripts
```bash
npm run dev          # tsx watch src/server.ts  (hot reload)
npm run build        # tsc && tsc-alias  (compile + rewrite aliases)
npm start            # node dist/server.js
npm run db:generate  # prisma generate
npm run db:migrate   # prisma migrate deploy (production)
npm run db:migrate:dev  # prisma migrate dev (local — creates migration files)
npm run db:studio    # prisma studio (GUI at http://localhost:5555)
```

### Local PostgreSQL
- Database: `bangme_db` on `localhost:5432`
- User: `postgres` / Password: `postgres`
- Created automatically on first `prisma migrate dev`
- Redis is **optional locally** — comment out `REDIS_URL` in `.env` to use in-memory Socket.io

---

## Environment Variables (from src/config/env.ts)

All validated by Zod at startup. App refuses to start if any is missing/invalid.

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/bangme_db
# REDIS_URL=redis://localhost:6379   ← optional; comment out for local dev
JWT_ACCESS_SECRET=<min 32 chars>
JWT_REFRESH_SECRET=<min 32 chars>
JWT_ACCESS_EXPIRES_IN=1d
JWT_REFRESH_EXPIRES_IN=7d
ADMIN_SECRET=<secret used to create admin accounts via /admin/register>
PORT=4000
NODE_ENV=development
CORS_ORIGIN=http://localhost:3000
STRIPE_SECRET_KEY=sk_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_CONNECT_WEBHOOK_SECRET=whsec_...
AWS_REGION=eu-central-1
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_S3_BUCKET=bangme-media
AWS_CLOUDFRONT_DOMAIN=...
AGORA_APP_ID=...
AGORA_APP_CERTIFICATE=...
RESEND_API_KEY=re_...
EMAIL_FROM=noreply@bangme.com
PLATFORM_TAX_PERCENT=25
CASHOUT_PROCESSING_FEE_PERCENT=2.5
MIN_CASHOUT_AMOUNT=10
```

---

## Database Schema Summary (Prisma)

### Enums
- `Role`: `user` | `creator` | `admin`
- `MediaType`: `IMAGE` | `VIDEO` | `AUDIO`
- `Visibility`: `PUBLIC` | `FOLLOWERS` | `SUBSCRIBERS`
- `TransactionType`: `TOPUP` | `TIP` | `SUBSCRIPTION` | `MESSAGE` | `CALL` | `CONTENT_UNLOCK` | `CASHOUT` | `GHOST_MODE` | `REFUND`
- `TransactionStatus`: `PENDING` | `SUCCESS` | `FAILED` | `REFUNDED`
- `PayoutMethod`: `PAYPAL` | `BANK_TRANSFER` | `CRYPTO`
- `PayoutStatus`: `PENDING` | `APPROVED` | `PROCESSING` | `PAID` | `REJECTED`
- `StreamStatus`: `SCHEDULED` | `LIVE` | `ENDED`
- `CallType`: `AUDIO` | `VIDEO`
- `ReportStatus`: `OPEN` | `INVESTIGATING` | `RESOLVED` | `DISMISSED`
- `NotificationType`: `NEW_FOLLOWER` | `NEW_SUBSCRIBER` | `NEW_TIP` | `NEW_COMMENT` | `NEW_LIKE` | `NEW_MESSAGE` | `PAYOUT_SENT` | `SYSTEM`

### Core Models
| Model | Key Fields |
|-------|-----------|
| `User` | id (cuid), email, username, passwordHash, role (Role), isVerified, isBanned |
| `Wallet` | userId (unique), balance (Float, BangCoins) |
| `CreatorProfile` | userId (PK), monthlySubPrice, messagePrice, audioCallPricePerMin, videoCallPricePerMin |
| `Post` | id, creatorId, caption, mediaKey, mediaType, isPremium, premiumPrice, visibility |
| `PostLike` | @@id([userId, postId]) — composite PK |
| `Comment` | id, postId, userId, body |
| `Conversation` | id, lastMessageAt |
| `ConversationMember` | @@id([conversationId, userId]) |
| `Message` | id, conversationId, senderId, body, bangcoinsCharged |
| `Notification` | id, recipientId, actorId, type (NotificationType), isRead |
| `Subscription` | subscriberId → User, creatorId → User |
| `Follow` | followerId → User, followedId → User |
| `Transaction` | userId, type, amountUSD, bangcoinsAmount, status, stripePaymentIntentId |
| `Payout` | creatorId, amountUSD, status (PayoutStatus), method (PayoutMethod) |
| `LiveStream` | id, creatorId, channelId, status (StreamStatus), agoraToken |
| `Call` | id, participant1Id, participant2Id, type (CallType), bangcoinsCharged |
| `Report` | reportedByUserId, reportedUserId, reason, status (ReportStatus) |

### Known Schema Fix
- `PostLike.user` relation requires `postLikes PostLike[]` back-relation on `User` model — already added.
- After any schema change: run `npx prisma generate`.

---

## API Design

### Base URL: `/api/v1`

### Response Envelope
```typescript
// Success
{ success: true, data: T, meta?: { page, total, perPage } }
// Error
{ success: false, error: { code: string, message: string, details?: any } }
```

### HTTP Status Codes
`200` OK · `201` Created · `204` No content · `400` Validation · `401` Unauthenticated · `403` Forbidden · `404` Not found · `409` Conflict · `422` Business rule · `429` Rate limit · `500` Internal

### Pagination: `?page=1&perPage=20` → `{ data[], meta: { page, perPage, total } }`

---

## Auth & Security

- **Access Token:** 15 min, `Authorization: Bearer <token>`
- **Refresh Token:** 7 days, `httpOnly; Secure; SameSite=Strict` cookie
- Refresh rotates on each use
- Passwords: bcrypt cost factor 12
- `authenticate` middleware → sets `req.user`
- `authorize(...roles)` middleware → 403 if role not in list

### Role Usage
```typescript
router.get('/stats', authenticate, authorize('admin'), handler)
router.post('/post', authenticate, authorize('creator', 'admin'), handler)
```

---

## API Endpoints Reference

### Auth
| Method | Endpoint | Auth |
|--------|----------|------|
| POST | `/auth/register` | No |
| POST | `/auth/login` | No |
| POST | `/auth/logout` | Yes |
| POST | `/auth/refresh` | Cookie |
| GET | `/auth/me` | Yes |
| POST | `/auth/forgot-password` | No |
| POST | `/auth/reset-password` | No |

### Users
| Method | Endpoint |
|--------|----------|
| GET | `/users/:username` |
| PATCH | `/users/me` |
| POST | `/users/me/avatar` |
| DELETE | `/users/me` |

### Creators
| Method | Endpoint |
|--------|----------|
| GET | `/creators` |
| GET | `/creators/:username` |
| POST | `/creators/:username/follow` |
| DELETE | `/creators/:username/follow` |
| POST | `/creators/:username/subscribe` |
| POST | `/creators/apply` |

### Posts
| Method | Endpoint |
|--------|----------|
| GET | `/posts/feed` |
| GET | `/posts/:id` |
| POST | `/posts` (creator) |
| PATCH | `/posts/:id` (creator) |
| DELETE | `/posts/:id` (creator) |
| POST | `/posts/:id/like` |
| GET | `/posts/:id/comments` |
| POST | `/posts/:id/comments` |

### Messages
| Method | Endpoint |
|--------|----------|
| GET | `/messages/conversations` |
| GET | `/messages/conversations/:id` |
| POST | `/messages/conversations/:id` (−2 BangCoins) |
| POST | `/messages/mass` (creator) |
| POST | `/messages/calls/initiate` |

### Wallet
| Method | Endpoint |
|--------|----------|
| GET | `/wallet/balance` |
| POST | `/wallet/topup` |
| POST | `/wallet/cashout` (creator) |
| GET | `/wallet/transactions` |

### Live
| Method | Endpoint |
|--------|----------|
| POST | `/live/start` (creator) |
| GET | `/live/token/:channelId` |
| POST | `/live/end` (creator) |
| GET | `/live/active` |

### Notifications
| Method | Endpoint |
|--------|----------|
| GET | `/notifications` |
| PATCH | `/notifications/:id/read` |
| PATCH | `/notifications/read-all` |

### Admin (role: admin)
| Method | Endpoint |
|--------|----------|
| GET | `/admin/stats` |
| GET / PATCH | `/admin/users`, `/admin/users/:id/ban` |
| GET | `/admin/creators` |
| GET / PATCH | `/admin/payouts`, `/admin/payouts/:id` |
| GET / PATCH | `/admin/reports`, `/admin/reports/:id` |
| GET / PATCH | `/admin/settings` |

---

## WebSocket (Socket.io)

### Socket Auth Middleware
```typescript
io.use(async (socket, next) => {
  const token = socket.handshake.auth.token
  const user = await verifyAccessToken(token)
  socket.data.user = user
  next()
})
```

### Rooms
- `user:<userId>` — personal room (notifications, wallet updates)
- `chat:<conversationId>` — DM threads
- `live:<channelId>` — live stream room

### Key Server → Client Events
| Event | Purpose |
|-------|---------|
| `notification:new` | New notification |
| `wallet:updated` | Balance changed |
| `message:new` | New DM received |
| `live:chat_message` | Live stream chat |
| `live:tip_received` | Tip during live |
| `live:viewer_joined` | Viewer count |

---

## Payment Flow (Stripe)

### Top-Up
1. `POST /wallet/topup` → create `PaymentIntent` → return `{ clientSecret }`
2. Frontend calls `stripe.confirmCardPayment(clientSecret)`
3. `payment_intent.succeeded` webhook → credit BangCoins (1 USD = 1 BangCoin)
4. **Never credit BangCoins until webhook fires.**

### Stripe Webhook (`POST /payments/webhook`)
- Uses `express.raw({ type: 'application/json' })` — must be raw body
- Verifies `stripe-signature` header with `STRIPE_WEBHOOK_SECRET`
- Handles: `payment_intent.succeeded`, `payment_intent.payment_failed`, `transfer.created`

---

## BangCoin Ledger

- All coin operations use `prisma.$transaction()` for atomicity
- Deduction flow: lock wallet → check balance → decrement sender → increment recipient (after 25% platform tax) → create Transaction record
- Platform tax: 25% on all earnings
- Cashout fee: 2.5% on net amount after tax
- Min cashout: $10

---

## File Upload (S3)

- Multer: `memoryStorage()`, 50 MB max, allowed MIME: jpeg, png, webp, mp4, webm
- Files streamed to S3 with UUID-based keys (never original filenames)
- S3 ACL: `private` — served via signed URLs or CloudFront

---

## Live Streaming (Agora)

- Token builder: `agora-access-token` package
- Roles: `PUBLISHER` (creator/host) | `SUBSCRIBER` (viewer)
- Token expiry: 1 hour
- Channel IDs stored in `LiveStream.channelId`

---

## Background Jobs (BullMQ)

| Queue | Job | Trigger |
|-------|-----|---------|
| `payouts` | `process-payout` | Admin approves payout |
| `emails` | `send-email` | Any email event |
| `subscriptions` | `renew-subscriptions` | Cron daily 00:00 UTC |
| `cleanup` | `expire-ghost-mode` | Cron daily |

---

## Error Handling

```typescript
class AppError extends Error {
  constructor(public statusCode: number, public code: string, message: string)
}
```
- `AppError` → structured JSON response
- `ZodError` → 400 `VALIDATION_ERROR`
- Unhandled → 500 `INTERNAL_ERROR` (logged with Pino, PII never logged)

---

## Rate Limits

| Endpoint | Limit |
|----------|-------|
| POST `/auth/login` | 10 req / 15 min / IP |
| POST `/auth/register` | 5 req / hr / IP |
| POST `/wallet/topup` | 20 req / hr / user |
| POST `/wallet/cashout` | 5 req / day / user |
| POST `/messages/**` | 60 req / min / user |
| All other | 200 req / min / user |

---

## Dependencies Summary

| Pkg | Purpose |
|-----|---------|
| express | HTTP framework |
| prisma / @prisma/client | ORM + DB access |
| jose | JWT sign/verify |
| bcryptjs | Password hashing |
| zod | Env + request validation |
| stripe | Payments |
| socket.io | WebSocket server |
| ioredis | Redis client |
| bullmq | Background job queues |
| multer | File upload middleware |
| @aws-sdk/client-s3 | S3 uploads |
| agora-access-token | Agora live tokens |
| resend | Transactional email |
| pino / pino-http | Structured logging |
| helmet | Security headers |
| express-rate-limit | Rate limiting |
| tsc-alias | Resolves @/ path aliases in compiled JS |

---

*Last updated: April 13, 2026*
