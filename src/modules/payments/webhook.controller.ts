import { Request, Response } from 'express'
import Stripe                 from 'stripe'
import { prisma }             from '@/lib/prisma'
import { env }                from '@/config/env'
import pino                   from 'pino'

const stripe = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })
const logger = pino()

export async function stripeWebhook(req: Request, res: Response) {
  const sig = req.headers['stripe-signature']
  if (!sig) {
    res.status(400).send('Missing stripe-signature')
    return
  }

  let event: Stripe.Event
  try {
    // req.body is raw Buffer when mounted before express.json()
    event = stripe.webhooks.constructEvent(req.body as Buffer, sig, env.STRIPE_WEBHOOK_SECRET)
  } catch (err) {
    logger.warn({ err }, 'Stripe webhook signature verification failed')
    res.status(400).send('Webhook signature verification failed')
    return
  }

  try {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const pi = event.data.object as Stripe.PaymentIntent
        const userId = pi.metadata.userId
        const coins  = parseInt(pi.metadata.coins ?? '0', 10)

        if (!userId || !coins) break

        await prisma.$transaction([
          prisma.wallet.update({
            where: { userId },
            data:  { balance: { increment: coins } },
          }),
          prisma.transaction.create({
            data: {
              userId,
              type:              'TOPUP',
              bangcoinsAmount:   coins,
              usdAmount:         pi.amount / 100,
              platformFeeUsd:    0,
              processingFeeUsd:  0,
              netUsd:            pi.amount / 100,
              status:            'SUCCESS',
              paymentMethod:     pi.payment_method_types[0] ?? null,
              note:              `Stripe PI ${pi.id}`,
            },
          }),
        ])
        logger.info({ userId, coins }, 'Top-up credited')
        break
      }

      case 'payment_intent.payment_failed': {
        const pi = event.data.object as Stripe.PaymentIntent
        logger.warn({ piId: pi.id }, 'PaymentIntent failed')
        break
      }

      // ── Subscription checkout completed ──────────────────────────────
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        if (session.mode !== 'subscription') break

        const { subscriberId, creatorId, priceUsd } = session.metadata ?? {}
        if (!subscriberId || !creatorId || !priceUsd) break

        const now      = new Date()
        const expires  = new Date(now)
        expires.setMonth(expires.getMonth() + 1)

        await prisma.$transaction([
          prisma.subscription.upsert({
            where: {
              subscriberId_creatorId: { subscriberId, creatorId },
            },
            create: {
              subscriberId,
              creatorId,
              price:       parseFloat(priceUsd),
              expiresAt:   expires,
              stripeSubId: session.subscription as string,
            },
            update: {
              expiresAt:   expires,
              stripeSubId: session.subscription as string,
            },
          }),
          prisma.transaction.create({
            data: {
              userId:           subscriberId,
              type:             'SUBSCRIPTION',
              bangcoinsAmount:  0,
              usdAmount:        parseFloat(priceUsd),
              platformFeeUsd:   0,
              processingFeeUsd: 0,
              netUsd:           parseFloat(priceUsd),
              status:           'SUCCESS',
              paymentMethod:    'card',
              note:             `Stripe sub ${session.subscription}`,
            },
          }),
          prisma.notification.create({
            data: {
              userId:  creatorId,
              actorId: subscriberId,
              type:    'NEW_SUBSCRIBER',
              refId:   subscriberId,
            },
          }),
        ])
        logger.info({ subscriberId, creatorId }, 'Subscription activated')
        break
      }

      // ── Subscription renewed (invoice paid) ──────────────────────────
      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice
        if (invoice.billing_reason !== 'subscription_cycle') break

        const sub = await stripe.subscriptions.retrieve(invoice.subscription as string)
        const md  = sub.metadata
        if (!md.subscriberId || !md.creatorId) break

        const expires = new Date()
        expires.setMonth(expires.getMonth() + 1)

        await prisma.subscription.updateMany({
          where:  { stripeSubId: sub.id },
          data:   { expiresAt: expires },
        })
        logger.info({ subId: sub.id }, 'Subscription renewed')
        break
      }

      // ── Subscription cancelled ────────────────────────────────────────
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription
        await prisma.subscription.updateMany({
          where: { stripeSubId: sub.id },
          data:  { expiresAt: new Date() },
        })
        logger.info({ subId: sub.id }, 'Subscription cancelled')
        break
      }

      default:
        logger.debug({ type: event.type }, 'Unhandled Stripe event')
    }
  } catch (err) {
    logger.error({ err, eventId: event.id }, 'Error processing Stripe event')
    res.status(500).send('Internal error')
    return
  }

  res.json({ received: true })
}
