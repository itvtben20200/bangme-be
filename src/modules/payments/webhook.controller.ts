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
