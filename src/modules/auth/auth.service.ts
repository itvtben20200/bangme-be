import bcrypt                          from 'bcryptjs'
import { prisma }                      from '@/lib/prisma'
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '@/lib/jwt'
import { AppError }                    from '@/middleware/errorHandler'
import { env }                         from '@/config/env'
import type { RegisterInput, LoginInput } from './auth.schema'

const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure:   process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  maxAge:   7 * 24 * 60 * 60 * 1000, // 7 days
  path:     '/',
}

const ACCESS_COOKIE_OPTS = {
  httpOnly: true,
  secure:   process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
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
  let finalRole: 'user' | 'creator' | 'admin' = data.role ?? 'user'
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
      wallet:       { create: { balance: 0 } },
      ...(finalRole === 'creator' ? { creatorProfile: { create: {} } } : {}),
    },
    select: {
      id: true, username: true, email: true,
      displayName: true, role: true, avatarKey: true, isVerified: true,
    },
  })

  return issueTokens(user)
}

export async function loginUser(data: LoginInput) {
  const user = await prisma.user.findUnique({
    where:  { email: data.email },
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

  await prisma.user.update({
    where: { id: user.id },
    data:  { lastSeenAt: new Date() },
  })

  const { passwordHash: _, isBanned: __, ...safeUser } = user
  return issueTokens(safeUser)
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

// ─── Internal helpers ─────────────────────────────────────────────────────────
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
