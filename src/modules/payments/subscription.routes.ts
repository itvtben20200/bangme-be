import { Router }       from 'express'
import Stripe            from 'stripe'
import { authenticate }  from '@/middleware/authenticate'
import { prisma }        from '@/lib/prisma'
import { env }           from '@/config/env'
import { AppError }      from '@/middleware/errorHandler'

const router = Router()
const stripe = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })

const FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:3000'

/**
 * POST /api/payments/subscribe/:creatorUsername
 * Creates a Stripe Checkout Session (subscription) for the given creator.
 * Requires the requesting user to be authenticated.
 */
router.post('/subscribe/:creatorUsername', authenticate, async (req, res, next) => {
  try {
    const { creatorUsername } = req.params
    const subscriberId = req.user!.sub!

    // Resolve creator by username
    const creator = await prisma.user.findUnique({
      where:   { username: creatorUsername },
      include: { creatorProfile: true },
    })
    if (!creator || !creator.creatorProfile) {
      throw new AppError(404, 'Creator not found')
    }
    if (creator.id === subscriberId) {
      throw new AppError(400, 'You cannot subscribe to yourself')
    }

    const priceUsd    = creator.creatorProfile.monthlySubPrice
    const amountCents = Math.round(priceUsd * 100)

    // Check for an existing active subscription
    const existing = await prisma.subscription.findFirst({
      where: {
        subscriberId,
        creatorId: creator.id,
        expiresAt: { gt: new Date() },
      },
    })
    if (existing) {
      throw new AppError(409, 'You already have an active subscription to this creator')
    }

    // Dev bypass: skip Stripe when using placeholder key, create subscription directly
    const isDevBypass = env.STRIPE_SECRET_KEY.includes('placeholder')
    if (isDevBypass) {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      await prisma.$transaction([
        prisma.subscription.upsert({
          where:  { subscriberId_creatorId: { subscriberId, creatorId: creator.id } },
          update: { expiresAt, price: priceUsd, paymentMethod: 'dev-bypass' },
          create: { subscriberId, creatorId: creator.id, price: priceUsd, expiresAt, paymentMethod: 'dev-bypass' },
        }),
        prisma.notification.create({
          data: {
            userId:  creator.id,
            actorId: subscriberId,
            type:    'NEW_SUBSCRIBER',
            body:    `Someone subscribed to you (dev bypass)!`,
            refId:   subscriberId,
          },
        }),
      ])
      return res.json({
        success: true,
        data: { checkoutUrl: `${FRONTEND_URL}/subscribe/${creator.username}/success?session_id=dev-bypass` },
      })
    }

    // Create Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      mode:                 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency:     'usd',
            product_data: {
              name:        `BANGME · @${creator.username}`,
              description: `Monthly subscription to ${creator.displayName ?? creator.username}`,
            },
            unit_amount: amountCents,
            recurring:   { interval: 'month' },
          },
          quantity: 1,
        },
      ],
      metadata: {
        subscriberId,
        creatorId:   creator.id,
        priceUsd:    priceUsd.toString(),
      },
      success_url: `${FRONTEND_URL}/subscribe/${creator.username}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `${FRONTEND_URL}/creator/${creator.username}`,
    })

    res.json({ success: true, data: { checkoutUrl: session.url } })
  } catch (err) { next(err) }
})

/**
 * POST /api/payments/subscribe-coins/:creatorUsername
 * Subscribe to a creator using BangCoins (1 BangCoin = $1 USD).
 * Deducts coins from subscriber wallet and credits creator wallet atomically.
 */
router.post('/subscribe-coins/:creatorUsername', authenticate, async (req, res, next) => {
  try {
    const { creatorUsername } = req.params
    const subscriberId = req.user!.sub!

    // Resolve creator
    const creator = await prisma.user.findUnique({
      where:   { username: creatorUsername },
      include: { creatorProfile: true },
    })
    if (!creator || !creator.creatorProfile) {
      throw new AppError(404, 'Creator not found')
    }
    if (creator.id === subscriberId) {
      throw new AppError(400, 'You cannot subscribe to yourself')
    }

    const priceCoins = creator.creatorProfile.monthlySubPrice // 1 BangCoin = $1 USD

    // Check for an existing active subscription
    const existing = await prisma.subscription.findFirst({
      where: {
        subscriberId,
        creatorId: creator.id,
        expiresAt: { gt: new Date() },
      },
    })
    if (existing) {
      throw new AppError(409, 'You already have an active subscription to this creator')
    }

    // Check subscriber wallet balance
    const subscriberWallet = await prisma.wallet.findUnique({ where: { userId: subscriberId } })
    if (!subscriberWallet || subscriberWallet.balance < priceCoins) {
      throw new AppError(402, `Insufficient BangCoins. You need ${priceCoins} coins but have ${subscriberWallet?.balance ?? 0}.`)
    }

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days

    // Atomic transaction: deduct coins, credit creator, upsert subscription, log transactions, notify
    await prisma.$transaction([
      // Deduct from subscriber
      prisma.wallet.update({
        where: { userId: subscriberId },
        data:  { balance: { decrement: priceCoins } },
      }),
      // Credit creator
      prisma.wallet.upsert({
        where:  { userId: creator.id },
        update: { balance: { increment: priceCoins } },
        create: { userId: creator.id, balance: priceCoins },
      }),
      // Upsert subscription (renew if expired)
      prisma.subscription.upsert({
        where:  { subscriberId_creatorId: { subscriberId, creatorId: creator.id } },
        update: { expiresAt, price: priceCoins, paymentMethod: 'coins' },
        create: { subscriberId, creatorId: creator.id, price: priceCoins, expiresAt, paymentMethod: 'coins' },
      }),
      // Record subscriber transaction
      prisma.transaction.create({
        data: {
          userId:           subscriberId,
          relatedUserId:    creator.id,
          type:             'SUBSCRIPTION',
          bangcoinsAmount:  priceCoins,
          usdAmount:        priceCoins,
          platformFeeUsd:   0,
          processingFeeUsd: 0,
          netUsd:           priceCoins,
          status:           'SUCCESS',
          paymentMethod:    'coins',
          note:             `Monthly subscription to @${creator.username}`,
        },
      }),
      // Record creator transaction (earnings)
      prisma.transaction.create({
        data: {
          userId:           creator.id,
          relatedUserId:    subscriberId,
          type:             'SUBSCRIPTION',
          bangcoinsAmount:  priceCoins,
          usdAmount:        priceCoins,
          platformFeeUsd:   0,
          processingFeeUsd: 0,
          netUsd:           priceCoins,
          status:           'SUCCESS',
          paymentMethod:    'coins',
          note:             `Subscription from @${creator.username}`,
        },
      }),
      // Notify creator
      prisma.notification.create({
        data: {
          userId:   creator.id,
          actorId:  subscriberId,
          type:     'NEW_SUBSCRIBER',
          body:     `Someone subscribed to you with BangCoins!`,
          refId:    subscriberId,
        },
      }),
    ])

    res.json({ success: true, data: { expiresAt } })
  } catch (err) { next(err) }
})

/**
 * GET /api/payments/subscription-status/:creatorUsername
 * Returns whether the authenticated user has an active subscription to the creator.
 */
router.get('/subscription-status/:creatorUsername', authenticate, async (req, res, next) => {
  try {
    const { creatorUsername } = req.params
    const subscriberId = req.user!.sub!

    const creator = await prisma.user.findUnique({ where: { username: creatorUsername } })
    if (!creator) throw new AppError(404, 'Creator not found')

    const subscription = await prisma.subscription.findFirst({
      where: {
        subscriberId,
        creatorId: creator.id,
        expiresAt: { gt: new Date() },
      },
      select: { expiresAt: true, paymentMethod: true, price: true },
    })

    res.json({
      success: true,
      data: {
        isSubscribed: !!subscription,
        subscription: subscription ?? null,
      },
    })
  } catch (err) { next(err) }
})

/**
 * DELETE /api/payments/subscription/:creatorUsername
 * Cancels the authenticated user's active subscription to the creator immediately.
 */
router.delete('/subscription/:creatorUsername', authenticate, async (req, res, next) => {
  try {
    const { creatorUsername } = req.params
    const subscriberId = req.user!.sub!

    const creator = await prisma.user.findUnique({ where: { username: creatorUsername } })
    if (!creator) throw new AppError(404, 'Creator not found')

    const deleted = await prisma.subscription.deleteMany({
      where: { subscriberId, creatorId: creator.id },
    })

    if (deleted.count === 0) {
      throw new AppError(404, 'No active subscription found')
    }

    res.json({ success: true, data: { cancelled: true } })
  } catch (err) { next(err) }
})

export default router
