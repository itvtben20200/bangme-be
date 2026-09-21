import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { validate }     from '@/middleware/validate'
import { z }            from 'zod'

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
    const search  = typeof req.query.search  === 'string' ? req.query.search.trim()  : ''
    const gender  = typeof req.query.gender  === 'string' ? req.query.gender.trim()  : ''
    const ageMin  = typeof req.query.ageMin  === 'string' ? parseInt(req.query.ageMin,  10) : NaN
    const ageMax  = typeof req.query.ageMax  === 'string' ? parseInt(req.query.ageMax,  10) : NaN

    const now = new Date()
    const dobBefore = !isNaN(ageMin)
      ? new Date(now.getFullYear() - ageMin, now.getMonth(), now.getDate())
      : undefined
    const dobAfter  = !isNaN(ageMax)
      ? new Date(now.getFullYear() - ageMax - 1, now.getMonth(), now.getDate())
      : undefined

    const creators = await prisma.user.findMany({
      where: {
        role:           'creator',
        isBanned:       false,
        avatarKey:      { not: null },
        creatorProfile: { isNot: null },
        ...(search ? {
          OR: [
            { username:    { contains: search, mode: 'insensitive' } },
            { displayName: { contains: search, mode: 'insensitive' } },
          ],
        } : {}),
        ...(gender ? { gender: { equals: gender, mode: 'insensitive' } } : {}),
        ...(dobBefore || dobAfter ? {
          dateOfBirth: {
            ...(dobAfter  ? { gte: dobAfter  } : {}),
            ...(dobBefore ? { lte: dobBefore } : {}),
          },
        } : {}),
      },
      select: {
        id: true, username: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true, isVerified: true,
        gender: true, dateOfBirth: true,
        creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
        _count: { select: { followers: true, subscribers: true, posts: true } },
      },
      orderBy: { createdAt: 'desc' },
      take:    20,
    })
    res.json({ success: true, data: creators })
  } catch (err) { next(err) }
})

// POST /api/creators/become — submit creator application (pending admin approval)
router.post('/become', authorize('user'), async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const existing = await prisma.creatorApplication.findUnique({ where: { userId } })
    if (existing) {
      if (existing.status === 'PENDING')  return res.status(409).json({ success: false, message: 'Application already submitted.' })
      if (existing.status === 'APPROVED') return res.status(409).json({ success: false, message: 'Already a creator.' })
      // allow re-apply after rejection — update record
      const updated = await prisma.creatorApplication.update({
        where: { userId },
        data:  { status: 'PENDING', adminNote: null, reviewedBy: null, reviewedAt: null, note: req.body.note ?? null },
      })
      return res.json({ success: true, data: updated })
    }
    const application = await prisma.creatorApplication.create({
      data: { userId, note: req.body.note ?? null },
    })
    res.json({ success: true, data: application })
  } catch (err) { next(err) }
})

// GET /api/creators/my-application — check own application status
router.get('/my-application', authorize('user', 'creator'), async (req, res, next) => {
  try {
    const application = await prisma.creatorApplication.findUnique({
      where:  { userId: req.user!.sub! },
      select: { id: true, status: true, adminNote: true, createdAt: true, updatedAt: true },
    })
    res.json({ success: true, data: application })
  } catch (err) { next(err) }
})

// PATCH /api/creators/profile — update own creator profile settings
const updateProfileSchema = z.object({
  monthlySubPrice:       z.number().min(0).max(999).optional(),
  messagePrice:          z.number().min(0).max(999).optional(),
  audioCallPricePerMin:  z.number().min(0).max(999).optional(),
  videoCallPricePerMin:  z.number().min(0).max(999).optional(),
  paypalEmail:           z.string().email().nullable().optional(),
  preferredPayoutMethod: z.enum(['PAYPAL', 'BANK_TRANSFER']).optional(),
})
router.patch('/profile', authorize('creator'), validate(updateProfileSchema), async (req, res, next) => {
  try {
    const data = req.body as z.infer<typeof updateProfileSchema>
    const profile = await prisma.creatorProfile.update({
      where:  { userId: req.user!.sub! },
      data,
      select: {
        userId: true,
        monthlySubPrice: true,
        messagePrice: true,
        audioCallPricePerMin: true,
        videoCallPricePerMin: true,
        paypalEmail: true,
        preferredPayoutMethod: true,
      },
    })
    res.json({ success: true, data: profile })
  } catch (err) { next(err) }
})

export default router
