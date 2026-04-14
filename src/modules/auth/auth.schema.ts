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
  identifier: z.string().min(1, 'Email or username is required'),
  password:   z.string().min(1),
})

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
})

export const resetPasswordSchema = z.object({
  token:    z.string().min(1),
  password: z.string().min(8).max(72),
})

export const verifyEmailSchema = z.object({
  token: z.string().min(1),
})

export const resendVerificationSchema = z.object({
  email: z.string().email(),
})

export type RegisterInput            = z.infer<typeof registerSchema>
export type LoginInput               = z.infer<typeof loginSchema>
export type ForgotPasswordInput      = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordInput       = z.infer<typeof resetPasswordSchema>
export type VerifyEmailInput         = z.infer<typeof verifyEmailSchema>
export type ResendVerificationInput  = z.infer<typeof resendVerificationSchema>
