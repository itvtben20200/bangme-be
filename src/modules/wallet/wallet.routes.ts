import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { authorize }    from '@/middleware/authorize'
import { z }            from 'zod'
import { validate }     from '@/middleware/validate'
import * as svc         from './wallet.service'

const router = Router()

router.use(authenticate)

// GET /api/wallet/balance
router.get('/balance', async (req, res, next) => {
  try {
    const data = await svc.getBalance(req.user!.sub!)
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// POST /api/wallet/topup — creates Stripe PaymentIntent
const topupSchema = z.object({ coins: z.number().int().min(10).max(10_000) })
router.post('/topup', validate(topupSchema), async (req, res, next) => {
  try {
    const data = await svc.createTopUpIntent(req.user!.sub!, req.body.coins)
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// POST /api/wallet/cashout — creator only
const cashoutSchema = z.object({ amountUsd: z.number().min(20) })
router.post('/cashout', authorize('creator'), validate(cashoutSchema), async (req, res, next) => {
  try {
    const data = await svc.requestCashout(req.user!.sub!, req.body.amountUsd)
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// GET /api/wallet/transactions
router.get('/transactions', async (req, res, next) => {
  try {
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 20
    const data = await svc.getTransactions(req.user!.sub!, page, perPage)
    res.json({ success: true, ...data })
  } catch (err) { next(err) }
})

// GET /api/wallet/creator-earnings — creator sees who paid them & how much per type
router.get('/creator-earnings', authorize('creator'), async (req, res, next) => {
  try {
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 20
    const data = await svc.getCreatorEarnings(req.user!.sub!, page, perPage)
    res.json({ success: true, ...data })
  } catch (err) { next(err) }
})

// GET /api/wallet/subscriber-spending — user sees how much they spent per creator
router.get('/subscriber-spending', async (req, res, next) => {
  try {
    const page    = Number(req.query.page)    || 1
    const perPage = Number(req.query.perPage) || 20
    const data = await svc.getSubscriberSpending(req.user!.sub!, page, perPage)
    res.json({ success: true, ...data })
  } catch (err) { next(err) }
})

export default router
