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

export default router
