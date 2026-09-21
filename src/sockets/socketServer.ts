import { Server as HttpServer }  from 'http'
import { Server as SocketServer } from 'socket.io'
import { createAdapter }          from '@socket.io/redis-adapter'
import Redis                      from 'ioredis'
import { env }                    from '@/config/env'
import { verifyAccessToken }      from '@/lib/jwt'
import pino                       from 'pino'

const logger = pino()

let io: SocketServer | null = null
const onlineUsers = new Set<string>()

export function getIo() {
  return io
}

export function isUserOnline(userId: string) {
  return onlineUsers.has(userId)
}

export function initSocketServer(httpServer: HttpServer) {
  const socketIo = new SocketServer(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
    path: '/socket.io',
  })
  io = socketIo

  // ─── Redis adapter for multi-instance scaling (optional) ─────────────────
  if (env.REDIS_URL) {
    const pubClient = new Redis(env.REDIS_URL)
    const subClient = pubClient.duplicate()
    socketIo.adapter(createAdapter(pubClient, subClient))
    pubClient.on('connect', () => logger.info('Socket.io Redis adapter connected'))
    pubClient.on('error',   (err) => logger.error(err, 'Redis adapter error'))
  } else {
    logger.info('No REDIS_URL — running Socket.io with in-memory adapter (single-instance)')
  }

  // ─── JWT Auth middleware ──────────────────────────────────────────────────
  socketIo.use(async (socket, next) => {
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
  socketIo.on('connection', (socket) => {
    const { sub: userId, role } = socket.data.user
    logger.debug({ userId, role }, 'Socket connected')

    // Track online status
    onlineUsers.add(userId)
    socketIo.emit('user:online', { userId })

    // Join personal room for targeted notifications
    socket.join(`user:${userId}`)

    // ── Chat ─────────────────────────────────────────────────────────────────
    socket.on('chat:join', (conversationId: string) => {
      socket.join(`conv:${conversationId}`)
      logger.debug({ userId, conversationId }, 'Joined chat room')
    })

    socket.on('chat:leave', (conversationId: string) => {
      socket.leave(`conv:${conversationId}`)
      logger.debug({ userId, conversationId }, 'Left chat room')
    })

    socket.on('chat:typing', (conversationId: string) => {
      socket.to(`conv:${conversationId}`).emit('chat:typing', { 
        userId, 
        conversationId,
        timestamp: new Date().toISOString()
      })
    })

    socket.on('chat:stop_typing', (conversationId: string) => {
      socket.to(`conv:${conversationId}`).emit('chat:stop_typing', { userId, conversationId })
    })

    // ── Live stream ───────────────────────────────────────────────────────────
    socket.on('live:tip', (payload: { streamId: string; amount: number; message?: string }) => {
      socketIo.to(`live:${payload.streamId}`).emit('live:tip', {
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

    // ── 1:1 Calls ─────────────────────────────────────────────────────────────
    socket.on('call:invite', (payload: {
      targetUserId:   string
      callerUsername: string
      conversationId: string
      callType:       'audio' | 'video'
      channel:        string
    }) => {
      socketIo.to(`user:${payload.targetUserId}`).emit('call:incoming', {
        callerId:       userId,
        callerUsername: payload.callerUsername,
        conversationId: payload.conversationId,
        callType:       payload.callType,
        channel:        payload.channel,
      })
    })

    socket.on('call:accept', (payload: { callerId: string; conversationId: string }) => {
      socketIo.to(`user:${payload.callerId}`).emit('call:accepted', {
        acceptedBy:     userId,
        conversationId: payload.conversationId,
      })
    })

    socket.on('call:reject', (payload: { callerId: string }) => {
      socketIo.to(`user:${payload.callerId}`).emit('call:rejected', { rejectedBy: userId })
    })

    socket.on('call:end', (payload: { targetUserId: string; conversationId: string }) => {
      socketIo.to(`user:${payload.targetUserId}`).emit('call:ended', {
        endedBy:        userId,
        conversationId: payload.conversationId,
      })
    })

    socket.on('call:busy', (payload: { callerId: string }) => {
      socketIo.to(`user:${payload.callerId}`).emit('call:busy', { userId })
    })

    // ── Disconnect ────────────────────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      onlineUsers.delete(userId)
      socketIo.emit('user:offline', { userId })
      logger.debug({ userId, reason }, 'Socket disconnected')
    })
  })

  return socketIo
}
