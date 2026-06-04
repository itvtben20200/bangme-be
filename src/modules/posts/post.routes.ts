import { Router }      from 'express'
import multer          from 'multer'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { prisma }       from '@/lib/prisma'
import { uploadToS3 }   from '@/lib/s3'
import { getIo }        from '@/sockets/socketServer'

const router = Router()
router.use(authenticate)

// Multer config for post media (images and videos)
const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 50 * 1024 * 1024 }, // 50 MB for videos
  fileFilter: (_req, file, cb) => {
    const allowedTypes = [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
    if (allowedTypes.includes(file.mimetype)) cb(null, true)
    else cb(new Error('Only images (JPEG, PNG, WebP, GIF) and videos (MP4, WebM, MOV) are allowed'))
  },
})

// POST /api/posts/upload-media — upload post media (image or video)
router.post('/upload-media', authorize('creator', 'admin'), upload.single('media'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' })
    }
    const userId = req.user!.sub!
    
    // Determine folder based on media type
    const folder = req.file.mimetype.startsWith('image/') ? 'posts/images' : 'posts/videos'
    
    // Upload to S3 or local storage
    const mediaKey = await uploadToS3(req.file.buffer, req.file.mimetype, folder, userId)
    
    res.json({ 
      success: true, 
      data: { 
        mediaKey,
        mediaType: req.file.mimetype.startsWith('image/') ? 'IMAGE' : 'VIDEO'
      } 
    })
  } catch (err) { 
    next(err) 
  }
})

// GET /api/posts — paginated feed respecting visibility rules
router.get('/', async (req, res, next) => {
  try {
    const userId  = req.user!.sub!
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 20
    const profileUserId = req.query.userId as string | undefined
    const now     = new Date()

    // If profileUserId is provided, get that user's posts
    if (profileUserId) {
      // Determine whether the viewer has access to this creator's gated content
      const isOwnProfile = userId === profileUserId
      const [subscription, follow] = isOwnProfile
        ? [true, true]
        : await Promise.all([
            prisma.subscription.findFirst({
              where: { subscriberId: userId, creatorId: profileUserId, expiresAt: { gt: now } },
            }),
            prisma.follow.findFirst({
              where: { followerId: userId, followingId: profileUserId },
            }),
          ])

      const isSubscribed = isOwnProfile || !!subscription
      const isFollowing  = isSubscribed  || !!follow

      const posts = await prisma.post.findMany({
        where: { creatorId: profileUserId },
        include: {
          creator: {
            select: {
              username: true, displayName: true, avatarKey: true, isVerified: true,
              creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
            },
          },
          likes: {
            where: { userId },
            select: { userId: true },
          },
          _count: {
            select: { likes: true, comments: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip:    (page - 1) * perPage,
        take:    perPage,
      })

      const postsWithStatus = posts.map(post => {
        const isLocked =
          (post.visibility === 'SUBSCRIBERS' && !isSubscribed) ||
          (post.visibility === 'FOLLOWERS'   && !isFollowing)
        return {
          ...post,
          isLiked:       post.likes.length > 0,
          likesCount:    post._count.likes,
          commentsCount: post._count.comments,
          isLocked,
          // Strip real media key so the URL is never exposed to unauthorised viewers
          mediaKey: isLocked ? null : post.mediaKey,
        }
      })

      return res.json({ success: true, data: postsWithStatus, isSubscribed, isFollowing })
    }

    // Resolve which creators this user follows / subscribes to
    const [followedIds, subscribedIds] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } })
        .then(rows => rows.map(r => r.followingId)),
      prisma.subscription.findMany({
        where: { subscriberId: userId, expiresAt: { gt: now } },
        select: { creatorId: true },
      }).then(rows => rows.map(r => r.creatorId)),
    ])

    // Followed-only IDs: show subscriber-only posts as locked teasers
    const subscribedSet  = new Set(subscribedIds)
    const followedOnlyIds = followedIds.filter(id => !subscribedSet.has(id))

    const posts = await prisma.post.findMany({
      where: {
        OR: [
          { visibility: 'PUBLIC' },
          { visibility: 'FOLLOWERS',   creatorId: { in: [...followedIds, ...subscribedIds] } },
          { visibility: 'SUBSCRIBERS', creatorId: { in: subscribedIds } },
          // Show subscriber-only posts to followers as locked teasers
          { visibility: 'SUBSCRIBERS', creatorId: { in: followedOnlyIds } },
        ],
      },
      include: {
        creator: {
          select: {
            username: true, displayName: true, avatarKey: true, isVerified: true,
            creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
          },
        },
        likes: {
          where: { userId },
          select: { userId: true },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip:    (page - 1) * perPage,
      take:    perPage,
    })

    const postsWithLikeStatus = posts.map(post => {
      const isLocked = post.visibility === 'SUBSCRIBERS' && !subscribedSet.has(post.creatorId)
      return {
        ...post,
        isLiked:       post.likes.length > 0,
        likesCount:    post._count.likes,
        commentsCount: post._count.comments,
        isLocked,
        mediaKey: isLocked ? null : post.mediaKey,
      }
    })

    res.json({ success: true, data: postsWithLikeStatus })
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

// GET /api/posts/:id — get a single post
router.get('/:id', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const post = await prisma.post.findUnique({
      where: { id: req.params.id },
      include: {
        creator: {
          select: {
            username: true, displayName: true, avatarKey: true, isVerified: true,
            creatorProfile: { select: { monthlySubPrice: true, isLive: true } },
          },
        },
        likes: {
          where: { userId },
          select: { userId: true },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
    })
    
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found' })
    }
    
    res.json({ 
      success: true, 
      data: {
        ...post,
        isLiked: post.likes.length > 0,
        likesCount: post._count.likes,
        commentsCount: post._count.comments,
      }
    })
  } catch (err) { next(err) }
})

// POST /api/posts/:id/like — like a post
router.post('/:id/like', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const postId = req.params.id
    
    // Check if post exists
    const post = await prisma.post.findUnique({ where: { id: postId } })
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found' })
    }
    
    // Check if already liked to avoid duplicate count increment
    const existing = await prisma.postLike.findUnique({
      where: { userId_postId: { userId, postId } },
    })

    if (!existing) {
      // Create like and increment count atomically
      await prisma.$transaction([
        prisma.postLike.create({ data: { userId, postId } }),
        prisma.post.update({
          where: { id: postId },
          data:  { likesCount: { increment: 1 } },
        }),
      ])

      // Create notification for the post owner (skip self-likes)
      if (post.creatorId !== userId) {
        const notification = await prisma.notification.create({
          data: {
            userId:  post.creatorId,
            actorId: userId,
            type:    'NEW_LIKE',
            body:    'liked your post.',
          },
          include: { actor: { select: { username: true, avatarKey: true } } },
        })

        // Push real-time notification to post owner via socket
        const io = getIo()
        if (io) {
          io.to(`user:${post.creatorId}`).emit('notification:new', notification)
        }
      }
    }

    const updatedPost = await prisma.post.findUnique({
      where: { id: postId },
      include: { _count: { select: { likes: true } } },
    })
    
    res.json({ 
      success: true, 
      data: { 
        isLiked: true, 
        likesCount: updatedPost!._count.likes 
      } 
    })
  } catch (err) { next(err) }
})

// DELETE /api/posts/:id/like — unlike a post
router.delete('/:id/like', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const postId = req.params.id
    
    // Delete the like
    const deleted = await prisma.postLike.deleteMany({
      where: { userId, postId },
    })
    
    if (deleted.count > 0) {
      // Update likes count
      await prisma.post.update({
        where: { id: postId },
        data: { likesCount: { decrement: 1 } },
      })
    }
    
    const updatedPost = await prisma.post.findUnique({
      where: { id: postId },
      include: {
        _count: { select: { likes: true } },
      },
    })
    
    res.json({ 
      success: true, 
      data: { 
        isLiked: false, 
        likesCount: updatedPost?._count.likes ?? 0 
      } 
    })
  } catch (err) { next(err) }
})

// GET /api/posts/:id/likes — get users who liked a post
router.get('/:id/likes', async (req, res, next) => {
  try {
    const postId = req.params.id
    const page = Number(req.query.page) || 1
    const perPage = Number(req.query.perPage) || 20
    
    // Check if post exists
    const post = await prisma.post.findUnique({ where: { id: postId } })
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found' })
    }
    
    // Get users who liked the post with pagination
    const likes = await prisma.postLike.findMany({
      where: { postId },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarKey: true,
            isVerified: true,
            role: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * perPage,
      take: perPage,
    })
    
    // Get total count
    const total = await prisma.postLike.count({ where: { postId } })
    
    res.json({ 
      success: true, 
      data: {
        likes: likes.map(like => ({
          ...like.user,
          likedAt: like.createdAt,
        })),
        total,
        page,
        perPage,
        hasMore: page * perPage < total,
      }
    })
  } catch (err) { next(err) }
})

// GET /api/posts/:id/comments — get comments for a post
router.get('/:id/comments', async (req, res, next) => {
  try {
    const comments = await prisma.comment.findMany({
      where: { postId: req.params.id },
      include: {
        user: {
          select: {
            username: true, displayName: true, avatarKey: true, isVerified: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    res.json({ success: true, data: comments })
  } catch (err) { next(err) }
})

// POST /api/posts/:id/comments — add a comment
router.post('/:id/comments', async (req, res, next) => {
  try {
    const { body } = req.body
    if (!body || body.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Comment body is required' })
    }
    
    const comment = await prisma.comment.create({
      data: {
        postId: req.params.id,
        userId: req.user!.sub!,
        body: body.trim(),
      },
      include: {
        user: {
          select: {
            username: true, displayName: true, avatarKey: true, isVerified: true,
          },
        },
      },
    })
    
    // Update comments count
    await prisma.post.update({
      where: { id: req.params.id },
      data: { commentsCount: { increment: 1 } },
    })
    
    res.status(201).json({ success: true, data: comment })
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
