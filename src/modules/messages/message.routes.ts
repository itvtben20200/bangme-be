import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'
import { getIo, isUserOnline } from '@/sockets/socketServer'

const router = Router()
router.use(authenticate)

// GET /api/messages/conversations
router.get('/conversations', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const members = await prisma.conversationMember.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
            members:  { 
              include: { user: { select: { id: true, username: true, displayName: true, avatarKey: true } } },
              where: { userId: { not: userId } }
            },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: 'desc' } },
    })

    // Transform to simpler format
    const conversations = members.map(m => {
      const otherMember = m.conversation.members[0]
      const lastMsg = m.conversation.messages[0]
      return {
        id: m.conversation.id,
        participant: otherMember?.user,
        lastMessage: lastMsg?.body || null,
        lastMessageAt: m.conversation.lastMessageAt,
        unreadCount: m.unreadCount,
        isOnline: otherMember ? isUserOnline(otherMember.userId) : false,
      }
    })

    res.json({ success: true, data: conversations })
  } catch (err) { next(err) }
})

// GET /api/messages/:conversationId
router.get('/:conversationId', async (req, res, next) => {
  try {
    const { conversationId } = req.params
    const userId = req.user!.sub!
    
    // Verify user is member
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } }
    })
    if (!member) return res.status(403).json({ success: false, message: 'Not a member' })

    const messages = await prisma.message.findMany({
      where:   { conversationId },
      orderBy: { createdAt: 'desc' },
      take:    parseInt(req.query.limit as string) || 50,
    })
    res.json({ success: true, data: messages.reverse() })
  } catch (err) { next(err) }
})

// POST /api/messages/:conversationId
router.post('/:conversationId', async (req, res, next) => {
  try {
    const { conversationId } = req.params
    const userId = req.user!.sub!
    const { body, mediaKey, type = 'TEXT' } = req.body

    // Verify membership
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      include: { user: { select: { username: true } } },
    })
    if (!member) return res.status(403).json({ success: false, message: 'Not a member' })

    // Get creator's message price and recipient info
    const otherMember = await prisma.conversationMember.findFirst({
      where: { conversationId, userId: { not: userId } },
      include: { user: { include: { creatorProfile: true } } }
    })
    
    if (!otherMember) {
      return res.status(400).json({ success: false, message: 'Recipient not found' })
    }
    
    const recipientId = otherMember.userId
    const messagePrice = otherMember.user.creatorProfile?.messagePrice || 2
    
    // Check if recipient is a creator (only charge for messages to creators)
    const isCreator = otherMember.user.role === 'creator' && otherMember.user.creatorProfile !== null
    const chargeAmount = isCreator ? messagePrice : 0

    // If charging, verify sender has enough balance
    if (chargeAmount > 0) {
      const senderWallet = await prisma.wallet.findUnique({ where: { userId } })
      if (!senderWallet || senderWallet.balance < chargeAmount) {
        return res.status(402).json({ 
          success: false, 
          message: 'Insufficient BangCoins balance',
          required: chargeAmount,
          current: senderWallet?.balance || 0,
        })
      }
    }

    // Create message and handle payment in transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create message
      const message = await tx.message.create({
        data: {
          conversationId,
          senderId: userId,
          body,
          mediaKey,
          type,
          bangcoinsCharged: chargeAmount,
        },
      })

      // If charging, process payment
      if (chargeAmount > 0) {
        // Deduct from sender
        await tx.wallet.update({
          where: { userId },
          data: { balance: { decrement: chargeAmount } },
        })

        // Add to creator (80% after 20% platform fee)
        const platformFee = chargeAmount * 0.20
        const creatorEarnings = chargeAmount - platformFee
        
        await tx.wallet.upsert({
          where: { userId: recipientId },
          create: { userId: recipientId, balance: creatorEarnings },
          update: { balance: { increment: creatorEarnings } },
        })

        // Record transaction for sender (debit)
        await tx.transaction.create({
          data: {
            userId,
            type: 'MESSAGE',
            bangcoinsAmount: chargeAmount,
            usdAmount: chargeAmount, // 1 BangCoin = 1 USD
            platformFeeUsd: 0,
            processingFeeUsd: 0,
            netUsd: -chargeAmount, // negative because it's a debit
            status: 'SUCCESS',
            note: `Message to @${otherMember.user.username}`,
          },
        })

        // Record transaction for creator (credit)
        await tx.transaction.create({
          data: {
            userId: recipientId,
            type: 'MESSAGE',
            bangcoinsAmount: creatorEarnings,
            usdAmount: creatorEarnings,
            platformFeeUsd: platformFee,
            processingFeeUsd: 0,
            netUsd: creatorEarnings,
            status: 'SUCCESS',
            note: `Message from @${member.user.username}`,
          },
        })

        // Update creator's total earnings
        await tx.creatorProfile.update({
          where: { userId: recipientId },
          data: { totalEarningsUsd: { increment: creatorEarnings } },
        })
      }

      // Update conversation timestamp and increment unread for other members
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() },
      })
      
      await tx.conversationMember.updateMany({
        where: { conversationId, userId: { not: userId } },
        data: { unreadCount: { increment: 1 } },
      })

      return message
    })

    // Broadcast via socket
    const io = getIo()
    if (io) {
      io.to(`conv:${conversationId}`).emit('chat:message', {
        ...result,
        conversationId,
      })
    }

    res.status(201).json({ success: true, data: result })
  } catch (err) { next(err) }
})

// POST /api/messages/start/:userId - Start a conversation
router.post('/start/:userId', async (req, res, next) => {
  try {
    const currentUserId = req.user!.sub!
    const targetUserId = req.params.userId

    if (currentUserId === targetUserId) {
      return res.status(400).json({ success: false, message: "Can't message yourself" })
    }

    // Check if conversation exists
    const existing = await prisma.conversationMember.findFirst({
      where: { userId: currentUserId },
      include: {
        conversation: {
          include: {
            members: { where: { userId: targetUserId } }
          }
        }
      }
    })

    const existingConv = existing?.conversation.members.length ? existing.conversation : null
    if (existingConv) {
      return res.json({ success: true, data: { id: existingConv.id } })
    }

    // Create new conversation
    const conversation = await prisma.conversation.create({
      data: {
        members: {
          create: [
            { userId: currentUserId },
            { userId: targetUserId },
          ],
        },
      },
    })

    res.status(201).json({ success: true, data: conversation })
  } catch (err) { next(err) }
})

// PUT /api/messages/:conversationId/read - Mark as read
router.put('/:conversationId/read', async (req, res, next) => {
  try {
    const { conversationId } = req.params
    const userId = req.user!.sub!

    await prisma.conversationMember.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { unreadCount: 0 }
    })

    // Broadcast read receipt
    const io = getIo()
    if (io) {
      io.to(`conv:${conversationId}`).emit('chat:read', { userId, conversationId })
    }

    res.json({ success: true })
  } catch (err) { next(err) }
})

export default router
