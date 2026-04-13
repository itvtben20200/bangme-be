import { Server as HttpServer }  from 'http'
import { Server as SocketServer } from 'socket.io'
import { createAdapter }          from '@socket.io/redis-adapter'
import Redis                      from 'ioredis'
import { env }                    from '@/config/env'
import { verifyAccessToken }      from '@/lib/jwt'
import pino                       from 'pino'

const logger = pino()

export function initSocketServer(httpServer: HttpServer) {
  const io = new SocketServer(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
    path: '/socket.io',
  })

  // ─── Redis adapter for multi-instance scaling (optional) ─────────────────
  if (env.REDIS_URL) {
    const pubClient = new Redis(env.REDIS_URL)
    const subClient = pubClient.duplicate()
    io.adapter(createAdapter(pubClient, subClient))
    pubClient.on('connect', () => logger.info('Socket.io Redis adapter connected'))
    pubClient.on('error',   (err) => logger.error(err, 'Redis adapter error'))
  } else {
    logger.info('No REDIS_URL — running Socket.io with in-memory adapter (single-instance)')
  }

  // ─── JWT Auth middleware ──────────────────────────────────────────────────
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token as string | undefined
      if (!token) throw new Error('No token')
      const payload = await verifyAccessToken(token)
      socket.data.user = payload
      next()
    } catch {
      next(new Error('Authentication failed'))
    }
  })

  // ─── Connection handling ──────────────────────────────────────────────────
  io.on('connection', (socket) => {
    const { sub: userId, role } = socket.data.user
    logger.debug({ userId, role }, 'Socket connected')

    // Join personal room for targeted notifications
    socket.join(`user:${userId}`)

    // ── Chat ─────────────────────────────────────────────────────────────────
    socket.on('chat:join', (conversationId: string) => {
      socket.join(`conv:${conversationId}`)
    })

    socket.on('chat:leave', (conversationId: string) => {
      socket.leave(`conv:${conversationId}`)
    })

    socket.on('chat:message', (payload: { conversationId: string; body: string }) => {
      // Message is persisted by REST endpoint; socket just broadcasts delivery
      io.to(`conv:${payload.conversationId}`).emit('chat:message', {
        senderId: userId,
        ...payload,
        sentAt:   new Date().toISOString(),
      })
    })

    socket.on('chat:typing', (conversationId: string) => {
      socket.to(`conv:${conversationId}`).emit('chat:typing', { userId })
    })

    // ── Live stream ───────────────────────────────────────────────────────────
    socket.on('live:tip', (payload: { streamId: string; amount: number; message?: string }) => {
      io.to(`live:${payload.streamId}`).emit('live:tip', {
        senderId: userId,
        amount:   payload.amount,
        message:  payload.message,
        sentAt:   new Date().toISOString(),
      })
    })

    socket.on('live:join', (streamId: string) => {
      socket.join(`live:${streamId}`)
      socket.to(`live:${streamId}`).emit('live:viewer_joined', { userId })
    })

    socket.on('live:leave', (streamId: string) => {
      socket.leave(`live:${streamId}`)
      socket.to(`live:${streamId}`).emit('live:viewer_left', { userId })
    })

    // ── Disconnect ────────────────────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      logger.debug({ userId, reason }, 'Socket disconnected')
    })
  })

  return io
}
