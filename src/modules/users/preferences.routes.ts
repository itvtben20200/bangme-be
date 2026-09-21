import { Router }      from 'express'
import { authenticate } from '@/middleware/authenticate'
import { prisma }       from '@/lib/prisma'
import { z }            from 'zod'
import { validate }     from '@/middleware/validate'

const router = Router()
router.use(authenticate)

const prefsSchema = z.object({
  privateAccount:      z.boolean().optional(),
  showOnlineStatus:    z.boolean().optional(),
  allowMessages:       z.boolean().optional(),
  allowComments:       z.boolean().optional(),
  ghostMode:           z.boolean().optional(),
  defaultVisibility:   z.enum(['PUBLIC', 'FOLLOWERS', 'SUBSCRIBERS']).optional(),
  notifNewFollowers:   z.boolean().optional(),
  notifLikesComments:  z.boolean().optional(),
  notifMessages:       z.boolean().optional(),
  notifLiveStreams:     z.boolean().optional(),
  notifEmailDigest:    z.boolean().optional(),
  notifSecurityAlerts: z.boolean().optional(),
})

// GET /api/preferences — get own preferences (creates defaults if none exist)
router.get('/', async (req, res, next) => {
  try {
    const prefs = await prisma.userPreferences.upsert({
      where:  { userId: req.user!.sub! },
      create: { userId: req.user!.sub! },
      update: {},
    })
    res.json({ success: true, data: prefs })
  } catch (err) { next(err) }
})

// PATCH /api/preferences — update own preferences
router.patch('/', validate(prefsSchema), async (req, res, next) => {
  try {
    const prefs = await prisma.userPreferences.upsert({
      where:  { userId: req.user!.sub! },
      create: { userId: req.user!.sub!, ...req.body },
      update: req.body,
    })
    res.json({ success: true, data: prefs })
  } catch (err) { next(err) }
})

export default router
