import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'

const router = Router()
router.use(authenticate)

// GET /api/posts — paginated feed respecting visibility rules
router.get('/', async (req, res, next) => {
  try {
    const userId  = req.user!.sub!
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 20
    const now     = new Date()

    // Resolve which creators this user follows / subscribes to
    const [followedIds, subscribedIds] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } })
        .then(rows => rows.map(r => r.followingId)),
      prisma.subscription.findMany({
        where: { subscriberId: userId, expiresAt: { gt: now } },
        select: { creatorId: true },
      }).then(rows => rows.map(r => r.creatorId)),
    ])

    const posts = await prisma.post.findMany({
      where: {
        OR: [
          { visibility: 'PUBLIC' },
          { visibility: 'FOLLOWERS',   creatorId: { in: followedIds } },
          { visibility: 'SUBSCRIBERS', creatorId: { in: subscribedIds } },
        ],
      },
      include: {
        creator: {
          select: {
            username: true, displayName: true, avatarKey: true, isVerified: true,
            creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip:    (page - 1) * perPage,
      take:    perPage,
    })
    res.json({ success: true, data: posts })
  } catch (err) { next(err) }
})

// POST /api/posts — creator only
router.post('/', authorize('creator', 'admin'), async (req, res, next) => {
  try {
    const { caption, mediaKey, mediaType, isPremium, premiumPrice, visibility } = req.body
    const post = await prisma.post.create({
      data: {
        creatorId: req.user!.sub!,
        caption, mediaKey, mediaType, isPremium, premiumPrice,
        visibility: visibility ?? 'PUBLIC',
      },
    })
    res.status(201).json({ success: true, data: post })
  } catch (err) { next(err) }
})

// DELETE /api/posts/:id
router.delete('/:id', async (req, res, next) => {
  try {
    await prisma.post.deleteMany({ where: { id: req.params.id, creatorId: req.user!.sub! } })
    res.json({ success: true })
  } catch (err) { next(err) }
})

export default router
