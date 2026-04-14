import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { env }          from '@/config/env'
import { RtcTokenBuilder, RtcRole } from 'agora-access-token'
import type { Visibility } from '@prisma/client'

const router = Router()
router.use(authenticate)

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

    const expireTs   = Math.floor(Date.now() / 1000) + 3600
    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      channelId, 0, RtcRole.PUBLISHER, expireTs,
    )

    res.json({ success: true, data: { stream, agoraToken, channelId } })
  } catch (err) { next(err) }
})

/* ── POST /api/live/:streamId/end ────────────────────────────────────────── */

router.post('/:streamId/end', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    await prisma.liveStream.updateMany({
      where: { id: req.params.streamId, creatorId: req.user!.sub! },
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

    const expireTs   = Math.floor(Date.now() / 1000) + 3600
    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      stream.agoraChannelId, 0, RtcRole.SUBSCRIBER, expireTs,
    )
    res.json({ success: true, data: { agoraToken, channelId: stream.agoraChannelId } })
  } catch (err) { next(err) }
})

export default router

