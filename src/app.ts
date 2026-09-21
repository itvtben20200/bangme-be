import express, { Application } from 'express'
import cors              from 'cors'
import helmet            from 'helmet'
import cookieParser      from 'cookie-parser'
import { pinoHttp }      from 'pino-http'
import { rateLimit }     from 'express-rate-limit'
import { env }           from '@/config/env'
import path from 'path'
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
import preferencesRoutes   from '@/modules/users/preferences.routes'
import supportRoutes       from '@/modules/support/support.routes'
import callRoutes          from '@/modules/calls/call.routes'
import storyRoutes         from '@/modules/stories/story.routes'
import marketingRoutes     from '@/modules/marketing/marketing.routes'

// ─── Stripe webhook needs raw body — mount BEFORE json() ─────────────────────
const app: Application = express()

console.log('CORS_ORIGIN:', env.CORS_ORIGIN)


// Serve local uploads in development
if (env.NODE_ENV !== 'production' || env.USE_LOCAL_UPLOAD === 'true') {
  const uploadsPath = path.resolve(__dirname, '../uploads');
  app.use('/uploads', express.static(uploadsPath));
}
app.use('/api/webhooks', webhookRoutes)

// ─── Global middleware ───────────────────────────────────────────────────────
app.use(helmet())
app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = env.CORS_ORIGIN.split(',').map(o => o.trim());
    console.log('CORS check:', { incomingOrigin: origin, allowedOrigins });
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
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
app.use('/api/preferences',   preferencesRoutes)
app.use('/api/support',       supportRoutes)
app.use('/api/calls',         callRoutes)
app.use('/api/stories',       storyRoutes)
app.use('/api/marketing',     marketingRoutes)

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', env: env.NODE_ENV })
})

// Keep old path for backward compat
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', env: env.NODE_ENV })
})

// ─── Global error handler ─────────────────────────────────────────────────────
app.use(errorHandler)

export default app
