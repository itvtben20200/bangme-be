import { pbkdf2Sync, randomBytes } from 'crypto'
import { Router }                  from 'express'
import { z }                       from 'zod'
import { prisma }                  from '@/lib/prisma'
import { validate }                from '@/middleware/validate'

const router = Router()

const prelaunchCreatorSignupSchema = z.object({
  email:      z.string().trim().email().transform((value) => value.toLowerCase()),
  username:   z.string().trim().min(3),
  password:   z.string().min(8),
  firstName:  z.string().trim().min(1),
  lastName:   z.string().trim().min(1),
  street:     z.string().trim().min(1),
  postalCode: z.string().trim().min(1),
  city:       z.string().trim().min(1),
  country:    z.string().trim().min(1),
  source:     z.string().trim().min(1).optional().default('for-creators'),
})

function createPasswordHash(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex')
  return { hash, salt }
}

// POST /api/marketing/prelaunch-creators — public marketing capture, not app registration
router.post('/prelaunch-creators', validate(prelaunchCreatorSignupSchema), async (req, res, next) => {
  try {
    const payload = req.body as z.infer<typeof prelaunchCreatorSignupSchema>
    const { hash, salt } = createPasswordHash(payload.password)

    const signup = await prisma.prelaunchCreatorSignup.upsert({
      where: { email: payload.email },
      create: {
        email:        payload.email,
        username:     payload.username,
        passwordHash: hash,
        passwordSalt: salt,
        firstName:    payload.firstName,
        lastName:     payload.lastName,
        street:       payload.street,
        postalCode:   payload.postalCode,
        city:         payload.city,
        country:      payload.country,
        source:       payload.source,
      },
      update: {
        username:     payload.username,
        passwordHash: hash,
        passwordSalt: salt,
        firstName:    payload.firstName,
        lastName:     payload.lastName,
        street:       payload.street,
        postalCode:   payload.postalCode,
        city:         payload.city,
        country:      payload.country,
        source:       payload.source,
      },
      select: { id: true, email: true, username: true, status: true, createdAt: true, updatedAt: true },
    })

    res.status(201).json({ success: true, data: signup })
  } catch (err) { next(err) }
})

export default router