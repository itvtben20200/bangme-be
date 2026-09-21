import bcrypt                          from 'bcryptjs'
import crypto                          from 'crypto'
import { Resend }                      from 'resend'
import { prisma }                      from '@/lib/prisma'
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '@/lib/jwt'
import { AppError }                    from '@/middleware/errorHandler'
import { env }                         from '@/config/env'
import type { RegisterInput, LoginInput, ForgotPasswordInput, ResetPasswordInput } from './auth.schema'

const resend = new Resend(env.RESEND_API_KEY)

// In production (cross-domain Vercel ↔ Render), cookies must be sameSite:'none'+secure:true.
// In development (same-origin localhost), use 'strict' so cookies work without HTTPS.
const IS_PROD = process.env.NODE_ENV === 'production'

const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure:   IS_PROD,
  sameSite: (IS_PROD ? 'none' : 'strict') as 'none' | 'strict',
  maxAge:   7 * 24 * 60 * 60 * 1000, // 7 days
  path:     '/',
}

const ACCESS_COOKIE_OPTS = {
  httpOnly: true,
  secure:   IS_PROD,
  sameSite: (IS_PROD ? 'none' : 'strict') as 'none' | 'strict',
  maxAge:   24 * 60 * 60 * 1000, // 1 day
  path:     '/',
}

export async function registerUser(data: RegisterInput) {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: data.email }, { username: data.username }] },
  })
  if (existing) {
    throw new AppError(409, existing.email === data.email ? 'Email already registered' : 'Username taken')
  }

  // Determine final role
  let finalRole: 'user' | 'admin' = data.role ?? 'user'
  if (data.adminSecret) {
    if (!env.ADMIN_SECRET || env.ADMIN_SECRET === '' || data.adminSecret !== env.ADMIN_SECRET) {
      throw new AppError(403, 'Invalid admin secret')
    }
    finalRole = 'admin'
  }

  const passwordHash = await bcrypt.hash(data.password, 12)

  const user = await prisma.user.create({
    data: {
      email:        data.email,
      username:     data.username,
      displayName:  data.displayName ?? data.username,
      passwordHash,
      role:         finalRole,
      dateOfBirth:  new Date(data.dateOfBirth),
      wallet:       { create: { balance: 0 } },
    },
    select: { id: true, email: true, username: true },
  })

  const devVerifyUrl = await sendVerificationEmail(user.id, user.email, user.username)

  return { message: 'Registration successful. Please check your email to verify your account.', devVerifyUrl }
}

export async function loginUser(data: LoginInput) {
  const isEmail = data.identifier.includes('@')
  const user = await prisma.user.findFirst({
    where:  isEmail ? { email: data.identifier } : { username: data.identifier },
    select: {
      id: true, username: true, email: true, displayName: true,
      role: true, avatarKey: true, isVerified: true,
      passwordHash: true, isBanned: true,
    },
  })
  if (!user || !user.passwordHash) throw new AppError(401, 'Invalid credentials')

  const valid = await bcrypt.compare(data.password, user.passwordHash)
  if (!valid) throw new AppError(401, 'Invalid credentials')

  if (user.isBanned) throw new AppError(403, 'Account suspended')
  if (!user.isVerified) {
    let devVerifyUrl: string | undefined
    if (env.NODE_ENV !== 'production') {
      // Re-issue a fresh verification link and print it to the console for dev convenience
      await prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } })
      devVerifyUrl = await sendVerificationEmail(user.id, user.email, user.username)
    }
    throw Object.assign(new AppError(403, 'Please verify your email before logging in'), { devVerifyUrl })
  }

  await prisma.user.update({
    where: { id: user.id },
    data:  { lastSeenAt: new Date() },
  })

  const { passwordHash: _, isBanned: __, isVerified: ___, ...safeUser } = user
  return issueTokens({ ...safeUser, isVerified: true })
}

export async function refreshAccessToken(refreshToken: string) {
  const payload = await verifyRefreshToken(refreshToken).catch(() => {
    throw new AppError(401, 'Invalid or expired refresh token')
  })

  const user = await prisma.user.findUnique({
    where:  { id: payload.sub! },
    select: { id: true, role: true, isBanned: true },
  })
  if (!user || user.isBanned) throw new AppError(401, 'User not found or banned')

  const accessToken = await signAccessToken({ sub: user.id, role: user.role })
  return { accessToken, accessCookieOpts: ACCESS_COOKIE_OPTS }
}

export async function getMe(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where:  { id: userId },
    select: {
      id: true, username: true, email: true, displayName: true,
      avatarKey: true, bannerKey: true, bio: true, role: true,
      isVerified: true, createdAt: true,
    },
  })
}

export async function forgotPassword(data: ForgotPasswordInput) {
  const user = await prisma.user.findUnique({
    where:  { email: data.email },
    select: { id: true, email: true, username: true },
  })
  // Always respond with success to prevent email enumeration
  if (!user) return

  // Delete any existing tokens for this user
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } })

  // Generate a secure random token
  const rawToken  = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000) // 1 hour

  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  })

  const resetUrl = `${env.CORS_ORIGIN}/reset-password?token=${rawToken}`

  if (env.NODE_ENV !== 'production') {
    console.log(`\n✉️  [DEV] Password reset for ${user.email}\n   ➜ ${resetUrl}\n`)
    return
  }

  await resend.emails.send({
    from:    env.EMAIL_FROM,
    to:      user.email,
    subject: 'Reset your BangMe password',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px">
        <h2 style="color:#ff4757">Reset your password</h2>
        <p>Hi <strong>${user.username}</strong>,</p>
        <p>We received a request to reset your password. Click the button below to choose a new one:</p>
        <a href="${resetUrl}" style="display:inline-block;background:#ff4757;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold;margin:16px 0">Reset Password</a>
        <p style="color:#888;font-size:13px">This link expires in 1 hour. If you did not request a password reset, you can safely ignore this email.</p>
      </div>
    `,
  })
}

export async function resetPassword(data: ResetPasswordInput) {
  const tokenHash = crypto.createHash('sha256').update(data.token).digest('hex')

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  })

  if (!record || record.expiresAt < new Date()) {
    throw new AppError(400, 'Reset token is invalid or has expired')
  }

  const passwordHash = await bcrypt.hash(data.password, 12)

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data:  { passwordHash },
    }),
    prisma.passwordResetToken.delete({ where: { tokenHash } }),
  ])
}

export async function verifyEmail(token: string) {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')

  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, username: true, email: true, displayName: true, role: true, avatarKey: true, isBanned: true } } },
  })

  if (!record || record.expiresAt < new Date()) {
    throw new AppError(400, 'Verification link is invalid or has expired')
  }

  if (record.user.isBanned) throw new AppError(403, 'Account suspended')

  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { isVerified: true } }),
    prisma.emailVerificationToken.delete({ where: { tokenHash } }),
  ])

  const safeUser = { ...record.user, isVerified: true }
  const { isBanned: _, ...userForTokens } = safeUser
  return issueTokens(userForTokens)
}

export async function resendVerification(email: string) {
  const user = await prisma.user.findUnique({
    where:  { email },
    select: { id: true, email: true, username: true, isVerified: true },
  })
  // Always respond with success to prevent enumeration
  if (!user || user.isVerified) return

  await prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } })
  const devVerifyUrl = await sendVerificationEmail(user.id, user.email, user.username)
  return { devVerifyUrl }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────
async function sendVerificationEmail(userId: string, email: string, username: string): Promise<string | undefined> {
  const rawToken  = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours

  await prisma.emailVerificationToken.create({
    data: { userId, tokenHash, expiresAt },
  })

  const verifyUrl = `${env.CORS_ORIGIN}/verify-email?token=${rawToken}`

  if (env.NODE_ENV !== 'production') {
    console.log(`\n✉️  [DEV] Email verification for ${email}\n   ➜ ${verifyUrl}\n`)
    return verifyUrl
  }

  await resend.emails.send({
    from:    env.EMAIL_FROM,
    to:      email,
    subject: 'Verify your BangMe email',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px">
        <h2 style="color:#ff4757">Verify your email</h2>
        <p>Hi <strong>${username}</strong>,</p>
        <p>Thanks for signing up! Click the button below to verify your email address and activate your account:</p>
        <a href="${verifyUrl}" style="display:inline-block;background:#ff4757;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold;margin:16px 0">Verify Email</a>
        <p style="color:#888;font-size:13px">This link expires in 24 hours. If you did not create a BangMe account, you can safely ignore this email.</p>
      </div>
    `,
  })
}

async function issueTokens(user: {
  id: string; role: string; username: string;
  email: string; displayName: string | null;
  avatarKey?: string | null; isVerified?: boolean;
}) {
  const payload = { sub: user.id, role: user.role as 'user' | 'creator' | 'admin' }
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(payload),
    signRefreshToken(payload),
  ])
  return {
    accessToken,
    refreshToken,
    user: {
      id:          user.id,
      username:    user.username,
      email:       user.email,
      displayName: user.displayName,
      role:        user.role,
      avatarKey:   user.avatarKey ?? null,
      isVerified:  user.isVerified ?? false,
    },
    refreshCookieOpts: REFRESH_COOKIE_OPTS,
    accessCookieOpts:  ACCESS_COOKIE_OPTS,
  }
}
