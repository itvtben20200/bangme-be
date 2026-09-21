import { prisma } from '@/lib/prisma'

export async function getAgoraUidForUser(userId: string): Promise<number> {
  const user = await prisma.user.findUniqueOrThrow({
    where:  { id: userId },
    select: { agoraUid: true },
  })

  return user.agoraUid
}