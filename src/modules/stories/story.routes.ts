import { Router }      from 'express'
import multer          from 'multer'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'
import { uploadToS3, deleteFromS3 } from '@/lib/s3'

const router = Router()
router.use(authenticate)

const STORY_TTL_HOURS = 24

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime',
    ]
    if (allowed.includes(file.mimetype)) cb(null, true)
    else cb(new Error('Only images and videos are allowed for stories'))
  },
})

// POST /api/stories — upload a new story (expires in 24 h)
router.post('/', upload.single('media'), async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' })
    }

    const isVideo  = req.file.mimetype.startsWith('video/')
    const folder   = isVideo ? 'stories/videos' : 'stories/images'
    const mediaKey = await uploadToS3(req.file.buffer, req.file.mimetype, folder, userId)

    const expiresAt = new Date(Date.now() + STORY_TTL_HOURS * 60 * 60 * 1000)

    const story = await prisma.story.create({
      data: {
        userId,
        mediaKey,
        mediaType: isVideo ? 'VIDEO' : 'IMAGE',
        caption:   (req.body.caption as string | undefined) || null,
        expiresAt,
      },
      include: {
        user: {
          select: { id: true, username: true, displayName: true, avatarKey: true, isVerified: true },
        },
        _count: { select: { views: true } },
      },
    })

    res.status(201).json({ success: true, data: story })
  } catch (err) { next(err) }
})

// GET /api/stories/feed — stories from creators the viewer follows/subscribes to + own stories
router.get('/feed', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const now    = new Date()

    // Collect all user IDs whose stories we should show
    const [follows, subscriptions] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } }),
      prisma.subscription.findMany({
        where:  { subscriberId: userId, expiresAt: { gt: now } },
        select: { creatorId: true },
      }),
    ])

    const followedIds    = follows.map(f => f.followingId)
    const subscribedIds  = subscriptions.map(s => s.creatorId)
    const targetIds      = Array.from(new Set([userId, ...followedIds, ...subscribedIds]))

    const stories = await prisma.story.findMany({
      where: {
        userId:    { in: targetIds },
        expiresAt: { gt: now },
      },
      include: {
        user: {
          select: { id: true, username: true, displayName: true, avatarKey: true, isVerified: true },
        },
        views: {
          where:  { viewerId: userId },
          select: { viewerId: true },
        },
        _count: { select: { views: true } },
      },
      orderBy: { createdAt: 'asc' },
    })

    // Group by user, annotate each story with hasViewed flag
    type StoryWithMeta = typeof stories[number] & { hasViewed: boolean }
    const storiesWithMeta: StoryWithMeta[] = stories.map(s => ({
      ...s,
      hasViewed: s.views.length > 0,
    }))

    // Group into StoryGroup[] ordered: unviewed first, own stories always first
    const grouped: Record<string, { user: StoryWithMeta['user']; stories: StoryWithMeta[] }> = {}
    for (const story of storiesWithMeta) {
      let group = grouped[story.userId]
      if (!group) {
        group = { user: story.user, stories: [] }
        grouped[story.userId] = group
      }
      group.stories.push(story)
    }

    const groups = Object.values(grouped).sort((a, b) => {
      // Own stories first
      if (a.user.id === userId) return -1
      if (b.user.id === userId) return 1
      // Unviewed groups before viewed
      const aAllViewed = a.stories.every(s => s.hasViewed)
      const bAllViewed = b.stories.every(s => s.hasViewed)
      if (!aAllViewed && bAllViewed) return -1
      if (aAllViewed && !bAllViewed) return 1
      return 0
    })

    res.json({ success: true, data: groups })
  } catch (err) { next(err) }
})

// POST /api/stories/:id/view — mark a story as viewed
router.post('/:id/view', async (req, res, next) => {
  try {
    const userId  = req.user!.sub!
    const storyId = req.params.id
    const now     = new Date()

    const story = await prisma.story.findFirst({
      where: { id: storyId, expiresAt: { gt: now } },
    })
    if (!story) {
      return res.status(404).json({ success: false, error: 'Story not found or expired' })
    }

    // Upsert — idempotent
    await prisma.storyView.upsert({
      where:  { storyId_viewerId: { storyId, viewerId: userId } },
      update: {},
      create: { storyId, viewerId: userId },
    })

    res.json({ success: true })
  } catch (err) { next(err) }
})

// DELETE /api/stories/:id — delete own story and its media
router.delete('/:id', async (req, res, next) => {
  try {
    const userId  = req.user!.sub!
    const storyId = req.params.id

    const story = await prisma.story.findFirst({ where: { id: storyId, userId } })
    if (!story) {
      return res.status(404).json({ success: false, error: 'Story not found' })
    }

    await prisma.story.delete({ where: { id: storyId } })

    // Best-effort media cleanup
    try {
      await deleteFromS3(story.mediaKey)
    } catch { /* ignore */ }

    res.json({ success: true })
  } catch (err) { next(err) }
})

// GET /api/stories/my — own stories list (for the creator to manage)
router.get('/my', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const now    = new Date()

    const stories = await prisma.story.findMany({
      where:   { userId, expiresAt: { gt: now } },
      include: { _count: { select: { views: true } } },
      orderBy: { createdAt: 'desc' },
    })

    res.json({ success: true, data: stories })
  } catch (err) { next(err) }
})

export default router
