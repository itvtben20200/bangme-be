import { Router } from 'express'
import { prisma }  from '@/lib/prisma'
import { z }       from 'zod'
import { validate } from '@/middleware/validate'
import { authenticate } from '@/middleware/authenticate'

const router = Router()

function generateReportId() {
  return 'RPT-' + Date.now().toString(36).toUpperCase() + '-' +
    Math.random().toString(36).slice(2, 6).toUpperCase()
}

const ticketSchema = z.object({
  issueType:   z.string().min(1),
  priority:    z.string().min(1),
  subject:     z.string().min(5).max(120),
  description: z.string().min(20).max(3000),
  email:       z.string().email(),
})

// POST /api/support/ticket — public; optionally authenticated
router.post('/ticket', validate(ticketSchema), async (req, res, next) => {
  try {
    // Optionally associate with logged-in user
    let userId: string | undefined
    try {
      const authHeader = req.headers.authorization
      if (authHeader?.startsWith('Bearer ')) {
        // Use the authenticate middleware inline by manually calling it
        // Instead, we just peek at the cookie-based user if present
        await new Promise<void>((resolve) => {
          authenticate(req, res as any, () => resolve())
        })
        userId = req.user?.sub ?? undefined
      }
    } catch {}

    const reportId = generateReportId()
    const ticket = await prisma.supportTicket.create({
      data: {
        issueType:   req.body.issueType,
        priority:    req.body.priority,
        subject:     req.body.subject,
        description: req.body.description,
        email:       req.body.email,
        reportId,
        ...(userId ? { userId } : {}),
      },
    })

    res.status(201).json({ success: true, data: { reportId: ticket.reportId } })
  } catch (err) { next(err) }
})

export default router
