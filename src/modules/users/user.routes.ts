import { Router }                from 'express'
import multer                   from 'multer'
import bcrypt                   from 'bcryptjs'
import { authenticate }         from '@/middleware/authenticate'
import { prisma }               from '@/lib/prisma'
import { uploadToS3, deleteFromS3 } from '@/lib/s3'
import { AppError }             from '@/middleware/errorHandler'

const router = Router()
router.use(authenticate)

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) cb(null, true)
    else cb(new Error('Only JPEG, PNG, and WebP images are allowed'))
  },
})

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
            paypalEmail: true, preferredPayoutMethod: true,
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
    const { displayName, bio, gender, dateOfBirth } = req.body as {
      displayName?: string; bio?: string; gender?: string; dateOfBirth?: string
    }
    const user = await prisma.user.update({
      where: { id: req.user!.sub! },
      data:  {
        ...(displayName   !== undefined ? { displayName }                   : {}),
        ...(bio           !== undefined ? { bio }                           : {}),
        ...(gender        !== undefined ? { gender }                        : {}),
        ...(dateOfBirth   !== undefined ? { dateOfBirth: new Date(dateOfBirth) } : {}),
      },
      select: {
        id: true, username: true, email: true, displayName: true,
        bio: true, avatarKey: true, role: true, isVerified: true,
        gender: true, dateOfBirth: true,
      },
    })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// DELETE /api/users/me — soft-delete own account (GDPR deletion request)
router.delete('/me', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const { password } = req.body as { password?: string }

    const user = await prisma.user.findUniqueOrThrow({
      where:  { id: userId },
      select: { passwordHash: true, avatarKey: true, bannerKey: true },
    })

    if (user.passwordHash) {
      if (!password) {
        res.status(400).json({ success: false, message: 'Password is required to delete your account' })
        return
      }
      const valid = await bcrypt.compare(password, user.passwordHash)
      if (!valid) throw new AppError(401, 'Incorrect password')
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        deletedAt:    new Date(),
        email:        `deleted_${userId}@bangme.deleted`,
        username:     `deleted_user_${userId}`,
        displayName:  'Deleted User',
        passwordHash: null,
        bio:          null,
        avatarKey:    null,
        bannerKey:    null,
      },
    })

    await Promise.all([
      prisma.passwordResetToken.deleteMany({ where: { userId } }),
      prisma.emailVerificationToken.deleteMany({ where: { userId } }),
      user.avatarKey ? deleteFromS3(user.avatarKey, 'avatars', userId).catch(() => {}) : Promise.resolve(),
      user.bannerKey ? deleteFromS3(user.bannerKey, 'banners', userId).catch(() => {}) : Promise.resolve(),
    ])

    const IS_PROD = process.env.NODE_ENV === 'production'
    const clearOpts = { path: '/', secure: IS_PROD, sameSite: (IS_PROD ? 'none' : 'strict') as 'none' | 'strict' }
    res.clearCookie('bangme_refresh', clearOpts)
    res.clearCookie('bangme_access',  clearOpts)

    res.json({ success: true, message: 'Account deleted' })
  } catch (err) { next(err) }
})

// POST /api/users/me/avatar — upload avatar to S3 and persist key
router.post('/me/avatar', upload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: 'No file uploaded' })
      return
    }
    const userId = req.user!.sub!

    // fetch old key so we can delete it after
    const existing = await prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } })

    const key = await uploadToS3(req.file.buffer, req.file.mimetype, 'avatars', userId)

    const user = await prisma.user.update({
      where:  { id: userId },
      data:   { avatarKey: key },
      select: { id: true, avatarKey: true },
    })

    // best-effort: remove old avatar from S3
    if (existing?.avatarKey) deleteFromS3(existing.avatarKey, 'avatars', userId).catch(() => {})

    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// POST /api/users/me/banner — upload banner to S3 and persist key
router.post('/me/banner', upload.single('banner'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, message: 'No file uploaded' })
      return
    }
    const userId = req.user!.sub!

    const existing = await prisma.user.findUnique({ where: { id: userId }, select: { bannerKey: true } })

    const key = await uploadToS3(req.file.buffer, req.file.mimetype, 'banners', userId)

    const user = await prisma.user.update({
      where:  { id: userId },
      data:   { bannerKey: key },
      select: { id: true, bannerKey: true },
    })

    if (existing?.bannerKey) deleteFromS3(existing.bannerKey, 'banners', userId).catch(() => {})

    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

// GET /api/users/me/followers — list users who follow the current user
router.get('/me/followers', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const rows = await prisma.follow.findMany({
      where:   { followingId: userId },
      orderBy: { createdAt: 'desc' },
      select:  {
        createdAt: true,
        follower: {
          select: {
            id: true, username: true, displayName: true,
            avatarKey: true, isVerified: true, role: true,
          },
        },
      },
    })
    res.json({ success: true, data: rows.map(r => ({ ...r.follower, followedAt: r.createdAt })) })
  } catch (err) { next(err) }
})

// GET /api/users/me/following — list users the current user follows
router.get('/me/following', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const rows = await prisma.follow.findMany({
      where:   { followerId: userId },
      orderBy: { createdAt: 'desc' },
      select:  {
        createdAt: true,
        following: {
          select: {
            id: true, username: true, displayName: true,
            avatarKey: true, isVerified: true, role: true,
          },
        },
      },
    })
    res.json({ success: true, data: rows.map(r => ({ ...r.following, followedAt: r.createdAt })) })
  } catch (err) { next(err) }
})

// GET /api/users/me/subscribers — list users subscribed to the current user
router.get('/me/subscribers', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const rows = await prisma.subscription.findMany({
      where:   { creatorId: userId },
      orderBy: { createdAt: 'desc' },
      select:  {
        createdAt: true,
        expiresAt: true,
        price:     true,
        subscriber: {
          select: {
            id: true, username: true, displayName: true,
            avatarKey: true, isVerified: true, role: true,
          },
        },
      },
    })
    res.json({
      success: true,
      data: rows.map(r => ({
        ...r.subscriber,
        subscribedAt: r.createdAt,
        expiresAt:    r.expiresAt,
        price:        r.price,
      })),
    })
  } catch (err) { next(err) }
})

// POST /api/users/:username/follow — follow a user
router.post('/:username/follow', async (req, res, next) => {
  try {
    const followerId  = req.user!.sub!
    const target = await prisma.user.findUniqueOrThrow({
      where:  { username: req.params.username },
      select: { id: true },
    })
    if (followerId === target.id) {
      res.status(400).json({ success: false, message: 'You cannot follow yourself' })
      return
    }
    await prisma.follow.upsert({
      where:  { followerId_followingId: { followerId, followingId: target.id } },
      create: { followerId, followingId: target.id },
      update: {},
    })
    // Fire-and-forget notification
    prisma.notification.create({
      data: {
        userId:  target.id,
        actorId: followerId,
        type:    'NEW_FOLLOWER',
        body:    'started following you.',
        refId:   followerId,
      },
    }).catch(() => {})
    res.json({ success: true, data: { following: true } })
  } catch (err) { next(err) }
})

// DELETE /api/users/:username/follow — unfollow a user
router.delete('/:username/follow', async (req, res, next) => {
  try {
    const followerId = req.user!.sub!
    const target = await prisma.user.findUniqueOrThrow({
      where:  { username: req.params.username },
      select: { id: true },
    })
    await prisma.follow.deleteMany({
      where: { followerId, followingId: target.id },
    })
    res.json({ success: true, data: { following: false } })
  } catch (err) { next(err) }
})

// GET /api/users/:username — public profile
router.get('/:username', async (req, res, next) => {
  try {
    const viewerId = req.user?.sub ?? null
    const user = await prisma.user.findUniqueOrThrow({
      where:  { username: req.params.username },
      select: {
        id: true, username: true, displayName: true,
        avatarKey: true, bannerKey: true, bio: true,
        role: true, isVerified: true, createdAt: true,
        creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
        _count: { select: { followers: true, subscribers: true, posts: true } },
      },
    })
    let isFollowing = false
    if (viewerId && viewerId !== user.id) {
      const follow = await prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
        select: { followerId: true },
      })
      isFollowing = !!follow
    }
    res.json({ success: true, data: { ...user, isFollowing } })
  } catch (err) { next(err) }
})

export default router
