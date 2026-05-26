import { Router }                from 'express'
import multer                   from 'multer'
import { authenticate }         from '@/middleware/authenticate'
import { prisma }               from '@/lib/prisma'
import { uploadToS3, deleteFromS3 } from '@/lib/s3'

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
