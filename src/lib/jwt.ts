import { SignJWT, jwtVerify, type JWTPayload } from 'jose'
import { env } from '@/config/env'

export interface TokenPayload extends JWTPayload {
  sub:  string       // userId
  role: 'user' | 'creator' | 'admin'
}

const ACCESS_KEY  = new TextEncoder().encode(env.JWT_ACCESS_SECRET)
const REFRESH_KEY = new TextEncoder().encode(env.JWT_REFRESH_SECRET)

export async function signAccessToken(payload: Omit<TokenPayload, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(env.JWT_ACCESS_EXPIRES_IN)
    .sign(ACCESS_KEY)
}

export async function signRefreshToken(payload: Omit<TokenPayload, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(env.JWT_REFRESH_EXPIRES_IN)
    .sign(REFRESH_KEY)
}

export async function verifyAccessToken(token: string): Promise<TokenPayload> {
  const { payload } = await jwtVerify<TokenPayload>(token, ACCESS_KEY)
  return payload
}

export async function verifyRefreshToken(token: string): Promise<TokenPayload> {
  const { payload } = await jwtVerify<TokenPayload>(token, REFRESH_KEY)
  return payload
}
