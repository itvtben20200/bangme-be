import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { AppError }     from '@/middleware/errorHandler'

const router = Router()
router.use(authenticate, authorize('admin'))

// GET /api/admin/stats
router.get('/stats', async (req, res, next) => {
  try {
    const [totalUsers, activeCreators, revenue, chargebacks] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'creator' } }),
      prisma.transaction.aggregate({
        where:   { status: 'SUCCESS', createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
        _sum:    { platformFeeUsd: true },
      }),
      prisma.transaction.count({ where: { status: 'REFUNDED' } }),
    ])
    res.json({
      success: true,
      data: {
        totalUsers,
        activeCreators,
        revenue30d:  revenue._sum.platformFeeUsd ?? 0,
        chargebacks,
      },
    })
  } catch (err) { next(err) }
})

// GET /api/admin/users
router.get('/users', async (req, res, next) => {
  try {
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 30
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        select: { id: true, username: true, email: true, role: true, isBanned: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.user.count(),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// PATCH /api/admin/users/:id/ban
router.patch('/users/:id/ban', async (req, res, next) => {
  try {
    const { banned } = req.body
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data:  { isBanned: Boolean(banned) },
      select: { id: true, isBanned: true },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// PATCH /api/admin/users/:id/role
router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const { role } = req.body
    if (!['user', 'creator', 'admin'].includes(role)) throw new AppError(400, 'Invalid role')
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data:  {
        role,
        ...(role === 'creator' ? {
          creatorProfile: { upsert: { create: {}, update: {} } },
        } : {}),
      },
      select: { id: true, role: true },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// GET /api/admin/prelaunch-creators
router.get('/prelaunch-creators', async (req, res, next) => {
  try {
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 50
    const search  = typeof req.query.search === 'string' ? req.query.search.trim() : ''
    const where: any = search
      ? {
          OR: [
            { email: { contains: search, mode: 'insensitive' } },
            { username: { contains: search, mode: 'insensitive' } },
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } },
            { city: { contains: search, mode: 'insensitive' } },
            { country: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}

    const [items, total] = await Promise.all([
      prisma.prelaunchCreatorSignup.findMany({
        where,
        select: {
          id: true, email: true, username: true, firstName: true, lastName: true,
          street: true, postalCode: true, city: true, country: true,
          source: true, status: true, notes: true, createdAt: true, updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.prelaunchCreatorSignup.count({ where }),
    ])

    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// GET /api/admin/payouts
router.get('/payouts', async (req, res, next) => {
  try {
    const page    = Number(req.query.page) || 1
    const perPage = 20
    const [items, total] = await Promise.all([
      prisma.payout.findMany({
        include: { creator: { select: { username: true, avatarKey: true } } },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.payout.count(),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// PATCH /api/admin/payouts/:id — approve/reject
router.patch('/payouts/:id', async (req, res, next) => {
  try {
    const { status } = req.body
    if (!['APPROVED', 'PAID', 'REJECTED'].includes(status)) throw new AppError(400, 'Invalid status')
    const payout = await prisma.payout.update({
      where: { id: req.params.id },
      data:  { status, processedAt: new Date() },
    })
    res.json({ success: true, data: payout })
  } catch (err) { next(err) }
})

// GET /api/admin/reports
router.get('/reports', async (req, res, next) => {
  try {
    const reports = await prisma.report.findMany({
      include: {
        reportedBy: { select: { username: true } },
        targetUser: { select: { username: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    res.json({ success: true, data: reports })
  } catch (err) { next(err) }
})

// PATCH /api/admin/reports/:id — update status
router.patch('/reports/:id', async (req, res, next) => {
  try {
    const { status } = req.body
    if (!['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(status)) {
      throw new AppError(400, 'Invalid status')
    }
    const report = await prisma.report.update({
      where: { id: req.params.id },
      data:  { status },
    })
    res.json({ success: true, data: report })
  } catch (err) { next(err) }
})

// GET /api/admin/posts — all posts for content moderation
router.get('/posts', async (req, res, next) => {
  try {
    const page    = Number(req.query.page) || 1
    const perPage = 20
    const [items, total] = await Promise.all([
      prisma.post.findMany({
        include: { creator: { select: { username: true, avatarKey: true } } },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.post.count(),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// DELETE /api/admin/posts/:id — remove a post
router.delete('/posts/:id', async (req, res, next) => {
  try {
    await prisma.post.delete({ where: { id: req.params.id } })
    res.json({ success: true })
  } catch (err) { next(err) }
})

// GET /api/admin/creators — list all creators with stats
router.get('/creators', async (req, res, next) => {
  try {
    const page    = Number(req.query.page) || 1
    const perPage = 30
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where:   { role: 'creator' },
        select: {
          id: true, username: true, email: true, isBanned: true, createdAt: true,
          avatarKey: true, displayName: true,
          creatorProfile: {
            select: {
              userId: true, isVerified: true, monthlySubPrice: true,
              preferredPayoutMethod: true, paypalEmail: true,
              totalEarningsUsd: true,
            },
          },
          _count: { select: { posts: true, subscribers: true } },
          wallet: { select: { balance: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.user.count({ where: { role: 'creator' } }),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// PATCH /api/admin/creators/:id/verify — toggle verified badge
router.patch('/creators/:id/verify', async (req, res, next) => {
  try {
    const { verified } = req.body
    const cp = await prisma.creatorProfile.update({
      where: { userId: req.params.id },
      data:  { isVerified: Boolean(verified) },
      select: { userId: true, isVerified: true },
    })
    res.json({ success: true, data: cp })
  } catch (err) { next(err) }
})

// ─── Creator Applications ─────────────────────────────────────────────────────

// GET /api/admin/creator-applications
router.get('/creator-applications', async (req, res, next) => {
  try {
    const status  = (req.query.status as string) || 'PENDING'
    const page    = Number(req.query.page) || 1
    const perPage = 30
    const where   = status === 'all' ? {} : { status: status as any }
    const [items, total] = await Promise.all([
      prisma.creatorApplication.findMany({
        where,
        include: {
          user: { select: { id: true, username: true, displayName: true, email: true, avatarKey: true, createdAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip:   (page - 1) * perPage,
        take:   perPage,
      }),
      prisma.creatorApplication.count({ where }),
    ])
    res.json({ success: true, data: items, meta: { page, perPage, total } })
  } catch (err) { next(err) }
})

// PATCH /api/admin/creator-applications/:id/approve
router.patch('/creator-applications/:id/approve', async (req, res, next) => {
  try {
    const application = await prisma.creatorApplication.findUnique({ where: { id: req.params.id } })
    if (!application) throw new AppError(404, 'Application not found')
    await prisma.$transaction([
      prisma.creatorApplication.update({
        where: { id: req.params.id },
        data:  { status: 'APPROVED', reviewedBy: req.user!.sub!, reviewedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: application.userId },
        data:  { role: 'creator', creatorProfile: { create: {} } },
      }),
    ])
    res.json({ success: true })
  } catch (err) { next(err) }
})

// PATCH /api/admin/creator-applications/:id/reject
router.patch('/creator-applications/:id/reject', async (req, res, next) => {
  try {
    const { reason } = req.body
    const updated = await prisma.creatorApplication.update({
      where: { id: req.params.id },
      data:  { status: 'REJECTED', adminNote: reason ?? null, reviewedBy: req.user!.sub!, reviewedAt: new Date() },
    })
    res.json({ success: true, data: updated })
  } catch (err) { next(err) }
})


router.get('/livestreams/top', async (req, res, next) => {
  try {
    const streams = await prisma.liveStream.findMany({
      orderBy: { maxViewers: 'desc' },
      take:    10,
      include: {
        creator: { select: { username: true, avatarKey: true, displayName: true } },
      },
    })
    res.json({ success: true, data: streams })
  } catch (err) { next(err) }
})

// ─── Platform Settings ────────────────────────────────────────────────────────
const ALLOWED_SETTINGS_KEYS = new Set([
  'platformFeePercent',
  'processingFeePercent',
  'minPayoutUsd',
  'maxPostSizeMb',
  'maxAvatarSizeMb',
  'maxBioLength',
  'supportEmail',
  'maintenanceMode',
  'registrationsOpen',
  'creatorApplyOpen',
  'liveEnabled',
  'payoutsEnabled',
])

// GET /api/admin/settings
router.get('/settings', async (req, res, next) => {
  try {
    const settings = await prisma.platformSettings.upsert({
      where:  { id: 'singleton' },
      create: { id: 'singleton' },
      update: {},
    })
    res.json({ success: true, data: settings })
  } catch (err) { next(err) }
})

// PATCH /api/admin/settings
router.patch('/settings', async (req, res, next) => {
  try {
    // Strip any keys that are not whitelisted
    const raw   = req.body as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (ALLOWED_SETTINGS_KEYS.has(k)) patch[k] = v
    }
    if (Object.keys(patch).length === 0) {
      throw new AppError(400, 'No valid settings fields provided')
    }
    const settings = await prisma.platformSettings.upsert({
      where:  { id: 'singleton' },
      create: { id: 'singleton', ...patch },
      update: patch,
    })
    res.json({ success: true, data: settings })
  } catch (err) { next(err) }
})

export default router
