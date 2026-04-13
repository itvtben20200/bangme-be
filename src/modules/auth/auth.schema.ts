import { z } from 'zod'

export const registerSchema = z.object({
  username:    z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Only letters, numbers and underscores'),
  email:       z.string().email(),
  password:    z.string().min(8).max(72),
  displayName: z.string().min(1).max(50).optional(),
  role:        z.enum(['user', 'creator']).default('user'),
  adminSecret: z.string().optional(),
})

export const loginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
})

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput    = z.infer<typeof loginSchema>
