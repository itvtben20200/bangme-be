import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'
import { env }          from '@/config/env'
import { getIo }        from '@/sockets/socketServer'
import { getAgoraUidForUser } from '@/lib/agoraIdentity'
import { RtcTokenBuilder, RtcRole } from 'agora-access-token'

const router = Router()
router.use(authenticate)

// POST /api/calls/token — generate Agora token for a 1:1 call channel
router.post('/token', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const { conversationId } = req.body
    if (!conversationId) {
      return void res.status(400).json({ success: false, message: 'conversationId required' })
    }

    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    })
    if (!member) return void res.status(403).json({ success: false, message: 'Not a member' })

    const channel  = `call-${conversationId}`
    const agoraUid = await getAgoraUidForUser(userId)
    const expireTs = Math.floor(Date.now() / 1000) + 3600

    // If no real certificate is configured, return a null token (Agora "No Security" mode)
    const hasCert = env.AGORA_APP_CERTIFICATE && env.AGORA_APP_CERTIFICATE !== 'REPLACE_ME'
    const token = hasCert
      ? RtcTokenBuilder.buildTokenWithUid(
          env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE!,
          channel, agoraUid, RtcRole.PUBLISHER, expireTs,
        )
      : null

    res.json({ success: true, data: { token, channel, appId: env.AGORA_APP_ID, agoraUid, role: 'publisher', expiresAt: expireTs } })
  } catch (err) { next(err) }
})

// POST /api/calls/end — bill per-minute after a call completes
router.post('/end', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const { conversationId, callType, durationSeconds } = req.body as {
      conversationId:  string
      callType:        'audio' | 'video'
      durationSeconds: number
    }

    const otherMember = await prisma.conversationMember.findFirst({
      where:   { conversationId, userId: { not: userId } },
      include: { user: { include: { creatorProfile: true } } },
    })
    if (!otherMember) {
      return void res.status(400).json({ success: false, message: 'Conversation not found' })
    }

    const isCreator = otherMember.user.role === 'creator' && !!otherMember.user.creatorProfile
    if (!isCreator) return void res.json({ success: true, data: { charged: 0 } })

    const pricePerMin = callType === 'video'
      ? (otherMember.user.creatorProfile!.videoCallPricePerMin ?? 15)
      : (otherMember.user.creatorProfile!.audioCallPricePerMin ?? 8)

    const minutes     = Math.max(1, Math.ceil(durationSeconds / 60))
    const chargeAmount = minutes * pricePerMin
    if (chargeAmount === 0) return void res.json({ success: true, data: { charged: 0 } })

    const wallet = await prisma.wallet.findUnique({ where: { userId } })
    if (!wallet || wallet.balance < chargeAmount) {
      return void res.status(402).json({
        success: false,
        message: 'Insufficient BangCoins',
        required: chargeAmount,
        current:  wallet?.balance ?? 0,
      })
    }

    const recipientId     = otherMember.userId
    const platformFee     = chargeAmount * 0.20
    const creatorEarnings = chargeAmount - platformFee
    const callLabel       = callType === 'video' ? 'Video' : 'Audio'

    await prisma.$transaction([
      prisma.wallet.update({
        where: { userId },
        data:  { balance: { decrement: chargeAmount } },
      }),
      prisma.wallet.upsert({
        where:  { userId: recipientId },
        create: { userId: recipientId, balance: creatorEarnings },
        update: { balance: { increment: creatorEarnings } },
      }),
      prisma.transaction.create({
        data: {
          userId,
          relatedUserId:    recipientId,
          type:             'CALL',
          bangcoinsAmount:  chargeAmount,
          usdAmount:        chargeAmount,
          platformFeeUsd:   0,
          processingFeeUsd: 0,
          netUsd:           -chargeAmount,
          status:           'SUCCESS',
          note:             `${callLabel} call (${minutes}m)`,
        },
      }),
      prisma.transaction.create({
        data: {
          userId:           recipientId,
          relatedUserId:    userId,
          type:             'CALL',
          bangcoinsAmount:  creatorEarnings,
          usdAmount:        creatorEarnings,
          platformFeeUsd:   platformFee,
          processingFeeUsd: 0,
          netUsd:           creatorEarnings,
          status:           'SUCCESS',
          note:             `${callLabel} call earned (${minutes}m)`,
        },
      }),
      prisma.call.create({
        data: {
          participant1Id: userId,
          participant2Id: recipientId,
          type:           callType === 'video' ? 'VIDEO' : 'AUDIO',
          agoraChannelId: `call-${conversationId}`,
          durationSecs:   durationSeconds,
          coinsCharged:   chargeAmount,
          endedAt:        new Date(),
        },
      }),
    ])

    // Notify creator of their earnings via DB notification + socket push
    const callerUser = await prisma.user.findUnique({
      where:  { id: userId },
      select: { username: true },
    })
    const notification = await prisma.notification.create({
      data: {
        userId:  recipientId,
        actorId: userId,
        type:    'SYSTEM',
        body:    `You earned ${creatorEarnings} BangCoins from a ${minutes}m ${callLabel.toLowerCase()} call with @${callerUser?.username ?? 'a user'}.`,
        refId:   conversationId,
      },
    })
    getIo()?.to(`user:${recipientId}`).emit('notification:new', notification)

    res.json({ success: true, data: { charged: chargeAmount, minutes, durationSeconds } })
  } catch (err) { next(err) }
})

export default router
