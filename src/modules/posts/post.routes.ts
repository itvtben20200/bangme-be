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

      // Fetch which premium posts the viewer has already purchased
      const unlockedIds = isOwnProfile ? new Set<string>() : new Set(
        (await prisma.postUnlock.findMany({
          where: { userId, postId: { in: posts.map(p => p.id) } },
          select: { postId: true },
        })).map(u => u.postId)
      )

      const postsWithStatus = posts.map(post => {
        const visibilityLocked =
          (post.visibility === 'SUBSCRIBERS' && !isSubscribed) ||
          (post.visibility === 'FOLLOWERS'   && !isFollowing)
        const premiumLocked = !isOwnProfile && post.isPremium && !unlockedIds.has(post.id)
        const isLocked = visibilityLocked || premiumLocked
        return {
          ...post,
          isLiked:       post.likes.length > 0,
          likesCount:    post._count.likes,
          commentsCount: post._count.comments,
          isLocked,
          mediaKey:    isLocked ? null : post.mediaKey,
          previewKey:  isLocked ? post.mediaKey : null,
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

    // Fetch which premium posts the viewer has already purchased
    const unlockedIds = new Set(
      (await prisma.postUnlock.findMany({
        where: { userId, postId: { in: posts.map(p => p.id) } },
        select: { postId: true },
      })).map(u => u.postId)
    )

    const postsWithLikeStatus = posts.map(post => {
      const isOwnPost = post.creatorId === userId
      const visibilityLocked = post.visibility === 'SUBSCRIBERS' && !subscribedSet.has(post.creatorId)
      const premiumLocked = !isOwnPost && post.isPremium && !unlockedIds.has(post.id)
      const isLocked = visibilityLocked || premiumLocked
      return {
        ...post,
        isLiked:       post.likes.length > 0,
        likesCount:    post._count.likes,
        commentsCount: post._count.comments,
        isLocked,
        mediaKey:   isLocked ? null : post.mediaKey,
        previewKey: isLocked ? post.mediaKey : null,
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
            refId:   postId,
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

// GET /api/posts/:id/comments — get top-level comments with nested replies
router.get('/:id/comments', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const userSelect = { select: { username: true, displayName: true, avatarKey: true, isVerified: true } }
    const comments = await prisma.comment.findMany({
      where: { postId: req.params.id, parentId: null },
      include: {
        user: userSelect,
        likes: { where: { userId }, select: { userId: true } },
        replies: {
          include: {
            user: userSelect,
            likes: { where: { userId }, select: { userId: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    const shaped = comments.map(c => ({
      ...c,
      isLiked: c.likes.length > 0,
      likes: undefined,
      replies: c.replies.map(r => ({ ...r, isLiked: r.likes.length > 0, likes: undefined })),
    }))

    res.json({ success: true, data: shaped })
  } catch (err) { next(err) }
})

// POST /api/posts/:id/comments — add a comment (or reply when parentId is provided)
router.post('/:id/comments', async (req, res, next) => {
  try {
    const { body, parentId } = req.body
    if (!body || body.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Comment body is required' })
    }

    // Validate parentId belongs to the same post
    if (parentId) {
      const parent = await prisma.comment.findFirst({ where: { id: parentId, postId: req.params.id, parentId: null } })
      if (!parent) return res.status(400).json({ success: false, error: 'Invalid parent comment' })
    }

    const userSelect = { select: { username: true, displayName: true, avatarKey: true, isVerified: true } }
    const comment = await prisma.comment.create({
      data: {
        postId: req.params.id,
        userId: req.user!.sub!,
        body: body.trim(),
        ...(parentId ? { parentId } : {}),
      },
      include: {
        user: userSelect,
        replies: { include: { user: userSelect }, orderBy: { createdAt: 'asc' } },
      },
    })
    
    // Only increment the top-level comment count (not replies)
    if (!parentId) {
      await prisma.post.update({
        where: { id: req.params.id },
        data: { commentsCount: { increment: 1 } },
      })
    }

    // Notify post owner (skip self-comments)
    const parentPost = await prisma.post.findUnique({ where: { id: req.params.id }, select: { creatorId: true } })
    if (parentPost && parentPost.creatorId !== req.user!.sub!) {
      const commentNotification = await prisma.notification.create({
        data: {
          userId:  parentPost.creatorId,
          actorId: req.user!.sub!,
          type:    'NEW_COMMENT',
          body:    parentId ? 'replied to a comment on your post.' : 'commented on your post.',
          refId:   req.params.id,
        },
        include: { actor: { select: { username: true, avatarKey: true } } },
      })
      const io = getIo()
      if (io) {
        io.to(`user:${parentPost.creatorId}`).emit('notification:new', commentNotification)
      }
    }

    res.status(201).json({ success: true, data: comment })
  } catch (err) { next(err) }
})

// POST /api/posts/:postId/comments/:commentId/like — like a comment
router.post('/:postId/comments/:commentId/like', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const { commentId } = req.params

    const existing = await prisma.commentLike.findUnique({
      where: { commentId_userId: { commentId, userId } },
    })

    if (!existing) {
      await prisma.$transaction([
        prisma.commentLike.create({ data: { commentId, userId } }),
        prisma.comment.update({ where: { id: commentId }, data: { likesCount: { increment: 1 } } }),
      ])
    }

    const updated = await prisma.comment.findUnique({ where: { id: commentId }, select: { likesCount: true } })
    res.json({ success: true, data: { isLiked: true, likesCount: updated!.likesCount } })
  } catch (err) { next(err) }
})

// DELETE /api/posts/:postId/comments/:commentId/like — unlike a comment
router.delete('/:postId/comments/:commentId/like', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const { commentId } = req.params

    const deleted = await prisma.commentLike.deleteMany({ where: { commentId, userId } })

    if (deleted.count > 0) {
      await prisma.comment.update({ where: { id: commentId }, data: { likesCount: { decrement: 1 } } })
    }

    const updated = await prisma.comment.findUnique({ where: { id: commentId }, select: { likesCount: true } })
    res.json({ success: true, data: { isLiked: false, likesCount: Math.max(0, updated!.likesCount) } })
  } catch (err) { next(err) }
})

// PATCH /api/posts/:id — update own post (caption, visibility, image)
router.patch('/:id', upload.single('media'), async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const post = await prisma.post.findFirst({ where: { id: req.params.id, creatorId: userId } })
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' })

    const { caption, visibility, isPremium, premiumPrice, mediaKey: existingMediaKey } = req.body

    let mediaKey = post.mediaKey
    let mediaType = post.mediaType

    // If a new media file was uploaded, replace it
    if (req.file) {
      const folder = req.file.mimetype.startsWith('image/') ? 'posts/images' : 'posts/videos'
      mediaKey = await uploadToS3(req.file.buffer, req.file.mimetype, folder, userId)
      mediaType = req.file.mimetype.startsWith('image/') ? 'IMAGE' : 'VIDEO'
    } else if (existingMediaKey === '' || existingMediaKey === null) {
      // Caller explicitly cleared the media
      mediaKey = null
      mediaType = null
    }

    const updated = await prisma.post.update({
      where: { id: req.params.id },
      data: {
        ...(caption !== undefined && { caption: caption || null }),
        ...(visibility !== undefined && { visibility }),
        ...(isPremium !== undefined && { isPremium: isPremium === 'true' || isPremium === true }),
        ...(premiumPrice !== undefined && { premiumPrice: premiumPrice ? parseFloat(premiumPrice) : null }),
        mediaKey,
        mediaType,
      },
      include: {
        creator: { select: { username: true, displayName: true, avatarKey: true, isVerified: true } },
      },
    })

    res.json({ success: true, data: updated })
  } catch (err) { next(err) }
})

// DELETE /api/posts/:id
router.delete('/:id', async (req, res, next) => {
  try {
    await prisma.post.deleteMany({ where: { id: req.params.id, creatorId: req.user!.sub! } })
    res.json({ success: true })
  } catch (err) { next(err) }
})

// POST /api/posts/:id/unlock — pay BangCoins to unlock a single premium post
router.post('/:id/unlock', async (req, res, next) => {
  try {
    const userId = req.user!.sub!
    const postId = req.params.id

    const post = await prisma.post.findUniqueOrThrow({
      where:  { id: postId },
      select: { isPremium: true, premiumPrice: true, creatorId: true, mediaKey: true },
    })

    if (!post.isPremium || !post.premiumPrice) {
      res.status(400).json({ success: false, message: 'This post is not a paid post' })
      return
    }
    if (post.creatorId === userId) {
      res.status(400).json({ success: false, message: 'You cannot unlock your own post' })
      return
    }

    // Already unlocked?
    const existing = await prisma.postUnlock.findUnique({
      where: { userId_postId: { userId, postId } },
    })
    if (existing) {
      res.json({ success: true, alreadyUnlocked: true, mediaKey: post.mediaKey })
      return
    }

    const price = post.premiumPrice
    const creatorShare = price * 0.8

    await prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId } })
      if (wallet.balance < price) throw new Error('INSUFFICIENT_BALANCE')

      await tx.wallet.update({ where: { userId },          data: { balance: { decrement: price } } })
      await tx.wallet.update({ where: { userId: post.creatorId }, data: { balance: { increment: creatorShare } } })

      await tx.postUnlock.create({ data: { userId, postId } })

      await tx.transaction.create({
        data: {
          userId, type: 'CONTENT_UNLOCK',
          bangcoinsAmount: -price, usdAmount: 0,
          platformFeeUsd: 0, processingFeeUsd: 0, netUsd: 0,
          status: 'SUCCESS',
          note: `Unlocked post ${postId}`,
        },
      })
      await tx.transaction.create({
        data: {
          userId: post.creatorId, type: 'CONTENT_UNLOCK',
          bangcoinsAmount: creatorShare, usdAmount: 0,
          platformFeeUsd: 0, processingFeeUsd: 0, netUsd: 0,
          status: 'SUCCESS',
          note: `Content unlock revenue for post ${postId}`,
        },
      })
    })

    // Notify creator of the purchase (outside tx so socket emit is safe)
    const creatorWallet = await prisma.wallet.findUnique({ where: { userId: post.creatorId }, select: { balance: true } })
    const newBalance    = creatorWallet?.balance ?? 0

    const unlockNotification = await prisma.notification.create({
      data: {
        userId:  post.creatorId,
        actorId: userId,
        type:    'CONTENT_UNLOCK',
        body:    `paid to view your post (+${creatorShare} BangCoins). Your new balance is ${newBalance} BangCoins 🪙`,
        refId:   postId,
      },
      include: { actor: { select: { username: true, avatarKey: true } } },
    })
    try {
      getIo()?.to(`user:${post.creatorId}`).emit('notification:new', unlockNotification)
    } catch { /* socket not ready */ }

    res.json({ success: true, mediaKey: post.mediaKey })
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_BALANCE') {
      res.status(402).json({ success: false, message: 'Insufficient BangCoins balance' })
      return
    }
    next(err)
  }
})

export default router
