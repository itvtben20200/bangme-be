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

export default router
