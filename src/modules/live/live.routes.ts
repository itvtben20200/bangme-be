import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { env }          from '@/config/env'
import { RtcTokenBuilder, RtcRole } from 'agora-access-token'

const router = Router()
router.use(authenticate)

// POST /api/live/start — creator creates a live stream + gets Agora token
router.post('/start', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    const { title } = req.body
    const channelId = `live-${req.user!.sub!}-${Date.now()}`

    const stream = await prisma.liveStream.create({
      data: {
        creatorId:     req.user!.sub!,
        title,
        agoraChannelId: channelId,
        status:        'LIVE',
        startedAt:     new Date(),
      },
    })

    const expireTs    = Math.floor(Date.now() / 1000) + 3600
    const agoraToken  = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      channelId, 0, RtcRole.PUBLISHER, expireTs,
    )

    res.json({ success: true, data: { stream, agoraToken, channelId } })
  } catch (err) { next(err) }
})

// POST /api/live/:streamId/end
router.post('/:streamId/end', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    const stream = await prisma.liveStream.updateMany({
      where: { id: req.params.streamId, creatorId: req.user!.sub! },
      data:  { status: 'ENDED', endedAt: new Date() },
    })
    res.json({ success: true, data: stream })
  } catch (err) { next(err) }
})

// GET /api/live/:streamId/token — viewer token
router.get('/:streamId/token', async (req, res, next) => {
  try {
    const stream = await prisma.liveStream.findUniqueOrThrow({ where: { id: req.params.streamId } })
    const expireTs   = Math.floor(Date.now() / 1000) + 3600
    const agoraToken = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE,
      stream.agoraChannelId, 0, RtcRole.SUBSCRIBER, expireTs,
    )
    res.json({ success: true, data: { agoraToken, channelId: stream.agoraChannelId } })
  } catch (err) { next(err) }
})

export default router
