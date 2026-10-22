import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL:                   z.string().url(),
  REDIS_URL:                      z.string().url().optional(),

  JWT_ACCESS_SECRET:              z.string().min(32),
  JWT_REFRESH_SECRET:             z.string().min(32),
  JWT_ACCESS_EXPIRES_IN:          z.string().default('1d'),
  JWT_REFRESH_EXPIRES_IN:         z.string().default('7d'),

  PORT:                           z.coerce.number().default(4000),
  NODE_ENV:                       z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN:                    z.string().default('http://localhost:3000'),

  ADMIN_SECRET:                   z.string().default(''),

  STRIPE_SECRET_KEY:              z.string().startsWith('sk_'),
  STRIPE_WEBHOOK_SECRET:          z.string().startsWith('whsec_'),
  STRIPE_CONNECT_WEBHOOK_SECRET:  z.string().startsWith('whsec_'),

  AWS_REGION:                     z.string().optional().default('us-east-1'),
  AWS_ACCESS_KEY_ID:              z.string().optional().default(''),
  AWS_SECRET_ACCESS_KEY:          z.string().optional().default(''),
  AWS_S3_BUCKET:                  z.string().optional().default(''),
  AWS_CLOUDFRONT_DOMAIN:          z.string().optional().default(''),
  USE_LOCAL_UPLOAD:               z.string().optional().default('false'),

  AGORA_APP_ID:                   z.string().default(''),
  AGORA_APP_CERTIFICATE:          z.string().optional().default(''),

  RESEND_API_KEY:                 z.string().optional().default(''),
  EMAIL_FROM:                     z.string().optional().default('no-reply@localhost'),

  PLATFORM_TAX_PERCENT:           z.coerce.number().default(25),
  PROCESSING_FEE_PERCENT:         z.coerce.number().default(2.5),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌  Invalid environment variables:')
  console.error(parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
export type Env  = typeof env

// CORS_ORIGIN may be a comma-separated list; links (verify-email, reset-password) need one base URL.
export const APP_URL = env.CORS_ORIGIN.split(',')[0].trim()
