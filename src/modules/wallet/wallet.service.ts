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
      include: {
        relatedUser: {
          select: { id: true, username: true, displayName: true, avatarKey: true },
        },
      },
    }),
    prisma.transaction.count({ where: { userId } }),
  ])
  return { items, meta: { page, perPage, total } }
}

// ─── Creator earnings: income broken down by payer ────────────────────────────
export async function getCreatorEarnings(creatorId: string, page = 1, perPage = 20) {
  const skip = (page - 1) * perPage

  const incomeTypes: ('SUBSCRIPTION' | 'MESSAGE' | 'CALL' | 'TIP' | 'CONTENT_UNLOCK')[] = [
    'SUBSCRIPTION', 'MESSAGE', 'CALL', 'TIP', 'CONTENT_UNLOCK',
  ]

  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where:   { userId: creatorId, type: { in: incomeTypes }, status: 'SUCCESS' },
      orderBy: { createdAt: 'desc' },
      skip,
      take:    perPage,
      include: {
        relatedUser: {
          select: { id: true, username: true, displayName: true, avatarKey: true },
        },
      },
    }),
    prisma.transaction.count({
      where: { userId: creatorId, type: { in: incomeTypes }, status: 'SUCCESS' },
    }),
  ])

  // Summary totals per payer
  const summaryRaw = await prisma.transaction.groupBy({
    by:      ['relatedUserId', 'type'],
    where:   { userId: creatorId, type: { in: incomeTypes }, status: 'SUCCESS', relatedUserId: { not: null } },
    _sum:    { bangcoinsAmount: true },
    orderBy: { _sum: { bangcoinsAmount: 'desc' } },
  })

  // Collect unique relatedUserIds for name lookup
  const relatedIds = [...new Set(summaryRaw.map(r => r.relatedUserId).filter(Boolean))] as string[]
  const relatedUsers = await prisma.user.findMany({
    where:  { id: { in: relatedIds } },
    select: { id: true, username: true, displayName: true, avatarKey: true },
  })
  type RelatedUser = typeof relatedUsers[number]
  const userMap = Object.fromEntries(relatedUsers.map(u => [u.id, u]))

  // Build per-payer summary { user, message, subscription, call, tip, total }
  const payerMap: Record<string, { user: RelatedUser; message: number; subscription: number; call: number; tip: number; contentUnlock: number; total: number }> = {}
  for (const row of summaryRaw) {
    if (!row.relatedUserId) continue
    const uid = row.relatedUserId
    const user = userMap[uid]
    if (!user) continue
    let payer = payerMap[uid]
    if (!payer) {
      payer = { user, message: 0, subscription: 0, call: 0, tip: 0, contentUnlock: 0, total: 0 }
      payerMap[uid] = payer
    }
    const coins = row._sum.bangcoinsAmount ?? 0
    if (row.type === 'MESSAGE')       payer.message       += coins
    if (row.type === 'SUBSCRIPTION')  payer.subscription  += coins
    if (row.type === 'CALL')          payer.call           += coins
    if (row.type === 'TIP')           payer.tip            += coins
    if (row.type === 'CONTENT_UNLOCK') payer.contentUnlock += coins
    payer.total += coins
  }
  const payerSummary = Object.values(payerMap).sort((a, b) => b.total - a.total)

  return { items, meta: { page, perPage, total }, payerSummary }
}

// ─── Subscriber spending: costs broken down by creator ────────────────────────
export async function getSubscriberSpending(subscriberId: string, page = 1, perPage = 20) {
  const skip = (page - 1) * perPage

  const spendTypes: ('SUBSCRIPTION' | 'MESSAGE' | 'CALL' | 'TIP' | 'CONTENT_UNLOCK')[] = [
    'SUBSCRIPTION', 'MESSAGE', 'CALL', 'TIP', 'CONTENT_UNLOCK',
  ]

  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where:   { userId: subscriberId, type: { in: spendTypes }, status: 'SUCCESS' },
      orderBy: { createdAt: 'desc' },
      skip,
      take:    perPage,
      include: {
        relatedUser: {
          select: { id: true, username: true, displayName: true, avatarKey: true },
        },
      },
    }),
    prisma.transaction.count({
      where: { userId: subscriberId, type: { in: spendTypes }, status: 'SUCCESS' },
    }),
  ])

  // Summary totals per creator
  const summaryRaw = await prisma.transaction.groupBy({
    by:      ['relatedUserId', 'type'],
    where:   { userId: subscriberId, type: { in: spendTypes }, status: 'SUCCESS', relatedUserId: { not: null } },
    _sum:    { bangcoinsAmount: true },
    orderBy: { _sum: { bangcoinsAmount: 'desc' } },
  })

  const relatedIds = [...new Set(summaryRaw.map(r => r.relatedUserId).filter(Boolean))] as string[]
  const relatedUsers = await prisma.user.findMany({
    where:  { id: { in: relatedIds } },
    select: { id: true, username: true, displayName: true, avatarKey: true },
  })
  type RelatedUser = typeof relatedUsers[number]
  const userMap = Object.fromEntries(relatedUsers.map(u => [u.id, u]))

  const creatorMap: Record<string, { user: RelatedUser; message: number; subscription: number; call: number; tip: number; contentUnlock: number; total: number }> = {}
  for (const row of summaryRaw) {
    if (!row.relatedUserId) continue
    const uid = row.relatedUserId
    const user = userMap[uid]
    if (!user) continue
    let creator = creatorMap[uid]
    if (!creator) {
      creator = { user, message: 0, subscription: 0, call: 0, tip: 0, contentUnlock: 0, total: 0 }
      creatorMap[uid] = creator
    }
    const coins = row._sum.bangcoinsAmount ?? 0
    if (row.type === 'MESSAGE')        creator.message       += coins
    if (row.type === 'SUBSCRIPTION')   creator.subscription  += coins
    if (row.type === 'CALL')           creator.call           += coins
    if (row.type === 'TIP')            creator.tip            += coins
    if (row.type === 'CONTENT_UNLOCK') creator.contentUnlock += coins
    creator.total += coins
  }
  const creatorSummary = Object.values(creatorMap).sort((a, b) => b.total - a.total)

  return { items, meta: { page, perPage, total }, creatorSummary }
}
