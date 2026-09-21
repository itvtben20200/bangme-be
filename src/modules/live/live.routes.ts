import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { env }          from '@/config/env'
import { getAgoraUidForUser } from '@/lib/agoraIdentity'
import { RtcTokenBuilder, RtcRole } from 'agora-access-token'
import type { Visibility } from '@prisma/client'

const router = Router()
router.use(authenticate)

/* ── heartbeat tracking (in-memory, single-instance) ─────────────────────── */
// streamId → last heartbeat timestamp ms
const heartbeatMap = new Map<string, number>()
const HEARTBEAT_TIMEOUT_MS = 2 * 60 * 1000 // 2 minutes

// Cleanup cron: every 60s, end any LIVE stream with no heartbeat for 2+ minutes
setInterval(async () => {
  const now = Date.now()
  const staleIds: string[] = []
  for (const [streamId, lastBeat] of heartbeatMap.entries()) {
    if (now - lastBeat > HEARTBEAT_TIMEOUT_MS) staleIds.push(streamId)
  }
  if (staleIds.length === 0) return

  for (const streamId of staleIds) {
    heartbeatMap.delete(streamId)
    try {
      const stream = await prisma.liveStream.findUnique({ where: { id: streamId } })
      if (!stream || stream.status !== 'LIVE') continue
      await prisma.liveStream.update({ where: { id: streamId }, data: { status: 'ENDED', endedAt: new Date() } })
      const stillLive = await prisma.liveStream.count({ where: { creatorId: stream.creatorId, status: 'LIVE' } })
      if (stillLive === 0) {
        await prisma.creatorProfile.update({ where: { userId: stream.creatorId }, data: { isLive: false } }).catch(() => {})
      }
    } catch { /* ignore */ }
  }
}, 60_000)

/* ── helpers ─────────────────────────────────────────────────────────────── */

async function visibleStreamWhere(userId: string) {
  const now = new Date()
  const [followedIds, subscribedIds] = await Promise.all([
    prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } })
      .then(rows => rows.map(r => r.followingId)),
    prisma.subscription.findMany({
      where: { subscriberId: userId, expiresAt: { gt: now } },
      select: { creatorId: true },
    }).then(rows => rows.map(r => r.creatorId)),
  ])
  return {
    status: 'LIVE' as const,
    OR: [
      { visibility: 'PUBLIC'      as Visibility },
      { visibility: 'FOLLOWERS'   as Visibility, creatorId: { in: followedIds } },
      { visibility: 'SUBSCRIBERS' as Visibility, creatorId: { in: subscribedIds } },
    ],
  }
}

/* ── GET /api/live — list active streams the current user can see ─────────── */

router.get('/', async (req, res, next) => {
  try {
    const where   = await visibleStreamWhere(req.user!.sub!)
    const streams = await prisma.liveStream.findMany({
      where,
      include: {
        creator: {
          select: { username: true, displayName: true, avatarKey: true, isVerified: true },
        },
      },
      orderBy: { viewerCount: 'desc' },
    })
    res.json({ success: true, data: streams })
  } catch (err) { next(err) }
})

/* ── POST /api/live/start — creator starts a stream ─────────────────────── */

const VALID_VISIBILITY: Visibility[] = ['PUBLIC', 'FOLLOWERS', 'SUBSCRIBERS']

router.post('/start', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    const { title, visibility = 'PUBLIC' } = req.body

    if (!VALID_VISIBILITY.includes(visibility)) {
      return void res.status(400).json({ success: false, message: `visibility must be one of: ${VALID_VISIBILITY.join(', ')}` })
    }

    const channelId = `live-${req.user!.sub!}-${Date.now()}`

    // End any existing live stream for this creator first
    await prisma.liveStream.updateMany({
      where: { creatorId: req.user!.sub!, status: 'LIVE' },
      data:  { status: 'ENDED', endedAt: new Date() },
    })

    const stream = await prisma.liveStream.create({
      data: {
        creatorId:      req.user!.sub!,
        title,
        visibility:     visibility as Visibility,
        agoraChannelId: channelId,
        status:         'LIVE',
        startedAt:      new Date(),
      },
    })

    // Mark creator as live
    await prisma.creatorProfile.update({
      where: { userId: req.user!.sub! },
      data:  { isLive: true },
    })

    const agoraUid   = await getAgoraUidForUser(req.user!.sub!)
    const expireTs   = Math.floor(Date.now() / 1000) + 3600
    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      channelId, agoraUid, RtcRole.PUBLISHER, expireTs,
    )

    // Register initial heartbeat so cleanup cron knows this stream is alive
    heartbeatMap.set(stream.id, Date.now())

    res.json({ success: true, data: { stream, agoraToken, channelId, agoraUid, role: 'publisher', expiresAt: expireTs } })
  } catch (err) { next(err) }
})

/* ── POST /api/live/:streamId/heartbeat — broadcaster keepalive ──────────── */

router.post('/:streamId/heartbeat', authorize('creator', 'admin'), async (req, res) => {
  const { streamId } = req.params as { streamId: string }
  heartbeatMap.set(streamId, Date.now())
  res.json({ success: true })
})

/* ── POST /api/live/:streamId/end ────────────────────────────────────────── */

router.post('/:streamId/end', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    const { streamId } = req.params as { streamId: string }
    heartbeatMap.delete(streamId)
    await prisma.liveStream.updateMany({
      where: { id: streamId, creatorId: req.user!.sub! },
      data:  { status: 'ENDED', endedAt: new Date() },
    })
    // Clear isLive flag only if no other active streams
    const stillLive = await prisma.liveStream.count({
      where: { creatorId: req.user!.sub!, status: 'LIVE' },
    })
    if (stillLive === 0) {
      await prisma.creatorProfile.update({
        where: { userId: req.user!.sub! },
        data:  { isLive: false },
      })
    }
    res.json({ success: true })
  } catch (err) { next(err) }
})

/* ── GET /api/live/:streamId/token — viewer token (access-gated) ─────────── */

router.get('/:streamId/token', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const now    = new Date()
    const stream = await prisma.liveStream.findUniqueOrThrow({ where: { id: req.params.streamId } })

    if (stream.status !== 'LIVE') {
      return void res.status(410).json({ success: false, message: 'Stream has ended' })
    }

    // Access control based on visibility
    if (stream.visibility === 'SUBSCRIBERS') {
      const sub = await prisma.subscription.findFirst({
        where: { subscriberId: userId, creatorId: stream.creatorId, expiresAt: { gt: now } },
      })
      if (!sub) {
        return void res.status(403).json({
          success: false, message: 'Subscribers only — subscribe to watch this live stream',
        })
      }
    } else if (stream.visibility === 'FOLLOWERS') {
      const follow = await prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: userId, followingId: stream.creatorId } },
      })
      if (!follow) {
        return void res.status(403).json({
          success: false, message: 'Followers only — follow this creator to watch',
        })
      }
    }

    const agoraUid   = await getAgoraUidForUser(userId)
    const expireTs   = Math.floor(Date.now() / 1000) + 3600
    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      stream.agoraChannelId, agoraUid, RtcRole.SUBSCRIBER, expireTs,
    )
    res.json({ success: true, data: { agoraToken, channelId: stream.agoraChannelId, agoraUid, role: 'subscriber', expiresAt: expireTs } })
  } catch (err) { next(err) }
})

/* ── GET /api/live/:streamId — get single stream details ─────────────────── */

router.get('/:streamId', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const stream = await prisma.liveStream.findUnique({
      where: { id: req.params.streamId },
      include: {
        creator: {
          select: { username: true, displayName: true, avatarKey: true, isVerified: true },
        },
      },
    })
    if (!stream) return void res.status(404).json({ success: false, message: 'Stream not found' })

    // Check if viewer has access based on visibility
    let hasAccess = stream.visibility === 'PUBLIC'
    if (!hasAccess) {
      const now = new Date()
      if (stream.visibility === 'SUBSCRIBERS') {
        const sub = await prisma.subscription.findFirst({
          where: { subscriberId: userId, creatorId: stream.creatorId, expiresAt: { gt: now } },
        })
        hasAccess = !!sub || stream.creatorId === userId
      } else if (stream.visibility === 'FOLLOWERS') {
        const follow = await prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: userId, followingId: stream.creatorId } },
        })
        hasAccess = !!follow || stream.creatorId === userId
      }
    }
    // Creator always has access to their own stream
    if (stream.creatorId === userId) hasAccess = true

    res.json({ success: true, data: { ...stream, hasAccess } })
  } catch (err) { next(err) }
})

/* ── POST /api/live/:streamId/join — viewer joins stream ─────────────────── */

router.post('/:streamId/join', async (req, res, next) => {
  try {
    const userId   = req.user!.sub!
    const streamId = req.params.streamId

    const stream = await prisma.liveStream.findUnique({ where: { id: streamId } })
    if (!stream || stream.status !== 'LIVE') {
      return void res.status(410).json({ success: false, message: 'Stream is not active' })
    }

    // Upsert viewer record
    await prisma.liveViewer.upsert({
      where:  { streamId_userId: { streamId, userId } },
      update: { leftAt: null, joinedAt: new Date() },
      create: { streamId, userId },
    })

    // Increment viewer count
    const updated = await prisma.liveStream.update({
      where: { id: streamId },
      data:  {
        viewerCount: { increment: 1 },
        maxViewers:  { increment: 0 }, // updated below
      },
    })

    // Update maxViewers if current is higher
    if (updated.viewerCount > updated.maxViewers) {
      await prisma.liveStream.update({
        where: { id: streamId },
        data:  { maxViewers: updated.viewerCount },
      })
    }

    res.json({ success: true, data: { viewerCount: updated.viewerCount } })
  } catch (err) { next(err) }
})

/* ── POST /api/live/:streamId/leave — viewer leaves stream ───────────────── */

router.post('/:streamId/leave', async (req, res, next) => {
  try {
    const userId   = req.user!.sub!
    const streamId = req.params.streamId

    await prisma.liveViewer.updateMany({
      where: { streamId, userId, leftAt: null },
      data:  { leftAt: new Date() },
    })

    const updated = await prisma.liveStream.update({
      where: { id: streamId },
      data:  { viewerCount: { decrement: 1 } },
    }).catch(() => null) // ignore if stream already gone

    res.json({ success: true, data: { viewerCount: Math.max(0, updated?.viewerCount ?? 0) } })
  } catch (err) { next(err) }
})

export default router

