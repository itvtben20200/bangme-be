import { Router } from 'express'
import { validate }      from '@/middleware/validate'
import { authenticate }  from '@/middleware/authenticate'
import { registerSchema, loginSchema } from './auth.schema'
import * as ctrl from './auth.controller'

const router = Router()

// POST /api/auth/register
router.post('/register', validate(registerSchema), ctrl.register)

// POST /api/auth/login
router.post('/login', validate(loginSchema), ctrl.login)

// POST /api/auth/logout
router.post('/logout', ctrl.logout)

// POST /api/auth/refresh
router.post('/refresh', ctrl.refresh)

// GET  /api/auth/me
router.get('/me', authenticate, ctrl.me)

export default router
