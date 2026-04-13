import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'

const router = Router()
router.use(authenticate)

// GET /api/users/me — own full profile
router.get('/me', async (req, res, next) => {
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where:  { id: req.user!.sub! },
      select: {
        id: true, username: true, email: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true, role: true,
        isVerified: true, createdAt: true,
        wallet:        { select: { balance: true } },
        creatorProfile: {
          select: {
            monthlySubPrice: true, messagePrice: true,
            totalEarningsUsd: true, isLive: true,
          },
        },
        _count: { select: { followers: true, follows: true, posts: true, subscribers: true } },
      },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// PATCH /api/users/me — update own profile
router.patch('/me', async (req, res, next) => {
  try {
    const { displayName, bio } = req.body as { displayName?: string; bio?: string }
    const user = await prisma.user.update({
      where: { id: req.user!.sub! },
      data:  {
        ...(displayName !== undefined ? { displayName } : {}),
        ...(bio         !== undefined ? { bio }         : {}),
      },
      select: {
        id: true, username: true, email: true, displayName: true,
        bio: true, avatarKey: true, role: true, isVerified: true,
      },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// GET /api/users/:username — public profile
router.get('/:username', async (req, res, next) => {
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where:  { username: req.params.username },
      select: {
        id: true, username: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true,
        role: true, isVerified: true, createdAt: true,
        creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
        _count: { select: { followers: true, follows: true, posts: true } },
      },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

export default router
