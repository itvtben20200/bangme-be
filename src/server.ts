import 'dotenv/config'
import http                from 'http'
import { env }             from '@/config/env'
import app                 from '@/app'
import { initSocketServer } from '@/sockets/socketServer'
import { prisma }          from '@/lib/prisma'
import pino                from 'pino'

const logger = pino({ level: env.NODE_ENV === 'production' ? 'info' : 'debug' })

async function main() {
  // Verify DB connection
  await prisma.$connect()
  logger.info('PostgreSQL connected')

  const httpServer = http.createServer(app)

  // Attach Socket.io
  initSocketServer(httpServer)

  httpServer.listen(env.PORT, () => {
    logger.info(`Server running on port ${env.PORT} [${env.NODE_ENV}]`)
  })

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down…`)
    await prisma.$disconnect()
    httpServer.close(() => {
      logger.info('HTTP server closed')
      process.exit(0)
    })
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT',  () => shutdown('SIGINT'))
}

main().catch((err) => {
  console.error('Fatal startup error:', err)
  process.exit(1)
})
