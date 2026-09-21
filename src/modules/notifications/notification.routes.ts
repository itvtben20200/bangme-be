import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'

const router = Router()
router.use(authenticate)

// GET /api/notifications
router.get('/', async (req, res, next) => {
  try {
    const userId  = req.user!.sub!
    const page    = Number(req.query.page) || 1
    const perPage = 30
    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where:   { userId },
        orderBy: { createdAt: 'desc' },
        include: { actor: { select: { username: true, avatarKey: true } } },
        skip:    (page - 1) * perPage,
        take:    perPage,
      }),
      prisma.notification.count({ where: { userId } }),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// PATCH /api/notifications/:id/read — mark single notification as read
router.patch('/:id/read', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.sub! },
      data:  { isRead: true },
    })
    res.json({ success: true })
  } catch (err) { next(err) }
})

// PATCH /api/notifications/read-all
router.patch('/read-all', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.sub!, isRead: false },
      data:  { isRead: true },
    })
    res.json({ success: true })
  } catch (err) { next(err) }
})

export default router
