import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'

const router = Router()
router.use(authenticate)

// GET /api/messages/conversations
router.get('/conversations', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const convs  = await prisma.conversationMember.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
            members:  { include: { user: { select: { id: true, username: true, avatarKey: true } } } },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: 'desc' } },
    })
    res.json({ success: true, data: convs })
  } catch (err) { next(err) }
})

// GET /api/messages/:conversationId
router.get('/:conversationId', async (req, res, next) => {
  try {
    const messages = await prisma.message.findMany({
      where:   { conversationId: req.params.conversationId },
      orderBy: { createdAt: 'desc' },
      take:    50,
    })
    res.json({ success: true, data: messages.reverse() })
  } catch (err) { next(err) }
})

// POST /api/messages/:conversationId
router.post('/:conversationId', async (req, res, next) => {
  try {
    const { body } = req.body
    const message  = await prisma.message.create({
      data: {
        conversationId:  req.params.conversationId,
        senderId:        req.user!.sub!,
        body,
        bangcoinsCharged: 2,
      },
    })
    await prisma.conversation.update({
      where: { id: req.params.conversationId },
      data:  { lastMessageAt: new Date() },
    })
    res.status(201).json({ success: true, data: message })
  } catch (err) { next(err) }
})

export default router
