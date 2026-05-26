import { prisma } from '@/lib/prisma'
import Stripe     from 'stripe'
import { env }    from '@/config/env'
import { AppError } from '@/middleware/errorHandler'

const stripe = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })

// ─── 1 BangCoin = $1 USD ─────────────────────────────────────────────────────
const COIN_TO_USD = 1
const PLACEHOLDER_STRIPE_KEY_MARKER = 'placeholder_not_needed_locally'

function shouldBypassStripeTopUp() {
  return env.NODE_ENV !== 'production' && env.STRIPE_SECRET_KEY.includes(PLACEHOLDER_STRIPE_KEY_MARKER)
}

export async function getBalance(userId: string) {
  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId } })
  return { balance: wallet.balance }
}

export async function createTopUpIntent(userId: string, coins: number) {
  if (coins < 10 || coins > 10_000) throw new AppError(400, 'BangCoin amount must be between 10 and 10,000')

  const amountCents = coins * COIN_TO_USD * 100

  if (shouldBypassStripeTopUp()) {
    await prisma.$transaction([
      prisma.wallet.update({
        where: { userId },
        data:  { balance: { increment: coins } },
      }),
      prisma.transaction.create({
        data: {
          userId,
          type:             'TOPUP',
          bangcoinsAmount:  coins,
          usdAmount:        amountCents / 100,
          platformFeeUsd:   0,
          processingFeeUsd: 0,
          netUsd:           amountCents / 100,
          status:           'SUCCESS',
          paymentMethod:    'dev-bypass',
          note:             `Development wallet top-up bypass (${coins} BangCoins)`,
        },
      }),
    ])

    return {
      amount: amountCents,
      bypassedStripe: true,
      creditedCoins: coins,
    }
  }

  const paymentIntent = await stripe.paymentIntents.create({
    amount:      amountCents,
    currency:    'usd',
    metadata:    { userId, coins: coins.toString() },
    description: `BangMe top-up: ${coins} BangCoins`,
  })

  return { clientSecret: paymentIntent.client_secret!, amount: amountCents }
}

export async function requestCashout(userId: string, amountUsd: number) {
  const platformTax       = amountUsd * (env.PLATFORM_TAX_PERCENT / 100)
  const afterTax          = amountUsd - platformTax
  const processingFee     = afterTax * (env.PROCESSING_FEE_PERCENT / 100)
  const netPayout         = afterTax - processingFee
  const bangcoinsRequired = amountUsd / COIN_TO_USD

  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId } })
  if (wallet.balance < bangcoinsRequired) throw new AppError(400, 'Insufficient BangCoins balance')

  const [, payout] = await prisma.$transaction([
    prisma.wallet.update({
      where: { userId },
      data:  { balance: { decrement: bangcoinsRequired } },
    }),
    prisma.payout.create({
      data: {
        creatorId:           userId,
        amountRequestedUsd:  amountUsd,
        platformTaxUsd:      platformTax,
        processingFeeUsd:    processingFee,
        netPayoutUsd:        netPayout,
        status:              'PENDING',
      },
    }),
    prisma.transaction.create({
      data: {
        userId,
        type:             'CASHOUT',
        bangcoinsAmount:  bangcoinsRequired,
        usdAmount:        amountUsd,
        platformFeeUsd:   platformTax,
        processingFeeUsd: processingFee,
        netUsd:           netPayout,
        status:           'SUCCESS',
      },
    }),
  ])

  return payout
}

export async function getTransactions(userId: string, page = 1, perPage = 20) {
  const skip = (page - 1) * perPage
  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where:   { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take:    perPage,
    }),
    prisma.transaction.count({ where: { userId } }),
  ])
  return { items, meta: { page, perPage, total } }
}
