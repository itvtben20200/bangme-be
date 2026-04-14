import express, { Application } from 'express'
import cors              from 'cors'
import helmet            from 'helmet'
import cookieParser      from 'cookie-parser'
import { pinoHttp }      from 'pino-http'
import { rateLimit }     from 'express-rate-limit'
import { env }           from '@/config/env'
import { errorHandler }  from '@/middleware/errorHandler'

// ─── Route modules ───────────────────────────────────────────────────────────
import authRoutes         from '@/modules/auth/auth.routes'
import userRoutes         from '@/modules/users/user.routes'
import creatorRoutes      from '@/modules/creators/creator.routes'
import postRoutes         from '@/modules/posts/post.routes'
import messageRoutes      from '@/modules/messages/message.routes'
import walletRoutes       from '@/modules/wallet/wallet.routes'
import notificationRoutes from '@/modules/notifications/notification.routes'
import liveRoutes         from '@/modules/live/live.routes'
import adminRoutes        from '@/modules/admin/admin.routes'
import webhookRoutes       from '@/modules/payments/webhook.routes'
import subscriptionRoutes  from '@/modules/payments/subscription.routes'

// ─── Stripe webhook needs raw body — mount BEFORE json() ─────────────────────
const app: Application = express()

app.use('/api/webhooks', webhookRoutes)

// ─── Global middleware ───────────────────────────────────────────────────────
app.use(helmet())
app.use(cors({
  origin:      env.CORS_ORIGIN,
  credentials: true,
}))
app.use(express.json({ limit: '10mb' }))
app.use(cookieParser())
app.use(pinoHttp())

// ─── Rate limiting ────────────────────────────────────────────────────────────
if (env.NODE_ENV === 'production') {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max:      200,
    standardHeaders: true,
    legacyHeaders:   false,
  })
  app.use('/api', limiter)
}

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth',          authRoutes)
app.use('/api/users',         userRoutes)
app.use('/api/creators',      creatorRoutes)
app.use('/api/posts',         postRoutes)
app.use('/api/messages',      messageRoutes)
app.use('/api/wallet',        walletRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/live',          liveRoutes)
app.use('/api/admin',         adminRoutes)
app.use('/api/payments',      subscriptionRoutes)

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', env: env.NODE_ENV })
})

// ─── Global error handler ─────────────────────────────────────────────────────
app.use(errorHandler)

export default app
