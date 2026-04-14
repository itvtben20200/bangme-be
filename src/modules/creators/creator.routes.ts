import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'

const router = Router()

// ── PUBLIC: no auth required ─────────────────────────────────────────────────

// GET /api/creators/featured — landing page, no auth
router.get('/featured', async (req, res, next) => {
  try {
    const creators = await prisma.user.findMany({
      where:   { role: 'creator', isBanned: false },
      select: {
        id: true, username: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true, isVerified: true,
        creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
        _count: { select: { subscribers: true, posts: true } },
      },
      orderBy: { createdAt: 'asc' },
      take:    12,
    })
    res.json({ success: true, data: creators })
  } catch (err) { next(err) }
})

// ── AUTHENTICATED routes below ────────────────────────────────────────────────
router.use(authenticate)

// GET /api/creators — featured creators list
router.get('/', async (req, res, next) => {
  try {
    const creators = await prisma.user.findMany({
      where:  { role: 'creator' },
      select: {
        id: true, username: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true, isVerified: true,
        creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
        _count: { select: { followers: true, subscribers: true, posts: true } },
      },
      orderBy: { createdAt: 'desc' },
      take:    20,
    })
    res.json({ success: true, data: creators })
  } catch (err) { next(err) }
})

// POST /api/creators/become — upgrade user to creator
router.post('/become', authorize('user'), async (req, res, next) => {
  try {
    const user = await prisma.user.update({
      where: { id: req.user!.sub! },
      data:  {
        role: 'creator',
        creatorProfile: { create: {} },
      },
      select: { id: true, role: true },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

export default router
