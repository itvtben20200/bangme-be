import { z } from 'zod'

export const registerSchema = z.object({
  username:    z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Only letters, numbers and underscores'),
  email:       z.string().email(),
  password:    z.string().min(8).max(72),
  displayName: z.string().min(1).max(50).optional(),
  role:        z.enum(['user']).default('user'),
  adminSecret: z.string().optional(),
  dateOfBirth: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format must be YYYY-MM-DD')
    .refine(val => {
      const dob = new Date(val)
      if (isNaN(dob.getTime())) return false
      const today = new Date()
      const age = today.getFullYear() - dob.getFullYear()
        - (today < new Date(today.getFullYear(), dob.getMonth(), dob.getDate()) ? 1 : 0)
      return age >= 18
    }, 'You must be at least 18 years old to register'),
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
