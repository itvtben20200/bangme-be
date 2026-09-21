/**
 * prisma/seed.ts
 * Seeds 5 creator accounts with profiles and seductive swimwear/beach images.
 * Run: npm run db:seed
 */

import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// Images are full Unsplash URLs — replace with your own CDN keys when ready
const CREATORS = [
  {
    username:    'ariakim',
    displayName: 'Aria Kim',
    email:       'aria.kim@bangme.dev',
    password:    'Creator@1234',
    bio:         'Lifestyle & fashion lover 🌸 Sharing my world exclusively with my subscribers. New content daily 💫',
    isVerified:  true,
    subPrice:    9.99,
    messagePrice: 2,
    gender:      'female',
    dateOfBirth: new Date('1996-04-15'),
    // beautiful model on beach — replace with your own
    avatarKey:   'https://images.unsplash.com/photo-1520813792240-56fc4a3765a7?w=400&h=400&fit=crop&q=85',
    bannerKey:   'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&h=400&fit=crop&q=85',
  },
  {
    username:    'miarusso',
    displayName: 'Mia Russo',
    email:       'mia.russo@bangme.dev',
    password:    'Creator@1234',
    bio:         'Fitness model & certified PT 🔥 Workout routines, diet tips & exclusive content for my subscribers only!',
    isVerified:  true,
    subPrice:    14.99,
    messagePrice: 3,
    gender:      'female',
    dateOfBirth: new Date('1994-08-22'),
    // athletic fitness model in sportswear — replace with your own
    avatarKey:   'https://images.unsplash.com/photo-1546961342-ea5f62d5a27b?w=400&h=400&fit=crop&q=85',
    bannerKey:   'https://images.unsplash.com/photo-1571019613454-1cb2f99b2d8b?w=1200&h=400&fit=crop&q=85',
  },
  {
    username:    'sofiavega',
    displayName: 'Sofia Vega',
    email:       'sofia.vega@bangme.dev',
    password:    'Creator@1234',
    bio:         'Fashion & beauty creator ✨ Featured in Vogue, Elle & Cosmopolitan. Exclusive behind-the-scenes for subscribers 💋',
    isVerified:  true,
    subPrice:    19.99,
    messagePrice: 5,
    gender:      'female',
    dateOfBirth: new Date('1997-02-10'),
    // elegant fashion model — replace with your own
    avatarKey:   'https://images.unsplash.com/photo-1502823403499-6ccfcf4fb453?w=400&h=400&fit=crop&q=85',
    bannerKey:   'https://images.unsplash.com/photo-1469334031218-e382a71b716b?w=1200&h=400&fit=crop&q=85',
  },
  {
    username:    'leilanour',
    displayName: 'Leila Nour',
    email:       'leila.nour@bangme.dev',
    password:    'Creator@1234',
    bio:         'Professional dancer & choreographer 💃 Exclusive dance tutorials, rehearsal clips & personal content here!',
    isVerified:  false,
    subPrice:    7.99,
    messagePrice: 2,
    gender:      'female',
    dateOfBirth: new Date('1995-11-05'),
    // dancer pose — replace with your own
    avatarKey:   'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?w=400&h=400&fit=crop&q=85',
    bannerKey:   'https://images.unsplash.com/photo-1504609813442-a8924e83f76e?w=1200&h=400&fit=crop&q=85',
  },
  {
    username:    'lunapark',
    displayName: 'Luna Park',
    email:       'luna.park@bangme.dev',
    password:    'Creator@1234',
    bio:         'Singer-songwriter 🎵 Behind-the-studio access, unreleased tracks & private performances for my fans only 🎤',
    isVerified:  true,
    subPrice:    11.99,
    messagePrice: 3,
    gender:      'female',
    dateOfBirth: new Date('1998-06-25'),
    // beautiful woman, music vibes — replace with your own
    avatarKey:   'https://images.unsplash.com/photo-1488426862026-3ee34a7d66df?w=400&h=400&fit=crop&q=85',
    bannerKey:   'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=1200&h=400&fit=crop&q=85',
  },
]

async function main() {
  console.log('🌱  Seeding / updating creator images…\n')

  for (const c of CREATORS) {
    const existing = await prisma.user.findUnique({ where: { username: c.username } })

    if (existing) {
      // Update images and profile data on existing account
      await prisma.user.update({
        where: { username: c.username },
        data:  {
          avatarKey:   c.avatarKey,
          bannerKey:   c.bannerKey,
          gender:      c.gender,
          dateOfBirth: c.dateOfBirth,
        },
      })
      console.log(`🖼️   Updated images for @${c.username}`)
      continue
    }

    // Create brand new account
    const passwordHash = await bcrypt.hash(c.password, 12)
    await prisma.user.create({
      data: {
        username:    c.username,
        displayName: c.displayName,
        email:       c.email,
        passwordHash,
        role:        'creator',
        bio:         c.bio,
        isVerified:  c.isVerified,
        avatarKey:   c.avatarKey,
        bannerKey:   c.bannerKey,
        gender:      c.gender,
        dateOfBirth: c.dateOfBirth,
        wallet: { create: { balance: 0 } },
        creatorProfile: {
          create: {
            monthlySubPrice:      c.subPrice,
            messagePrice:         c.messagePrice,
            audioCallPricePerMin: 8,
            videoCallPricePerMin: 15,
          },
        },
      },
    })
    console.log(`✅  Created @${c.username}`)
  }

  // Patch gender/DOB/avatar on E2E test accounts that became creators
  const E2E_PATCHES = [
    { username: 'djmike88',  gender: 'male', dateOfBirth: new Date('1988-11-05'), avatarKey: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=400&fit=crop&q=85', bannerKey: 'https://images.unsplash.com/photo-1571741140674-8949ca7df2a7?w=1200&h=400&fit=crop&q=85' },
    { username: 'tylerbolt', gender: 'male', dateOfBirth: new Date('1992-07-22'), avatarKey: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&h=400&fit=crop&q=85', bannerKey: 'https://images.unsplash.com/photo-1536104968055-4d61aa56f46a?w=1200&h=400&fit=crop&q=85' },
    { username: 'nicko09',   gender: 'male', dateOfBirth: new Date('1993-06-01'), avatarKey: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=400&h=400&fit=crop&q=85', bannerKey: 'https://images.unsplash.com/photo-1519699047748-de8e457a634e?w=1200&h=400&fit=crop&q=85' },
    { username: 'marcuswave', gender: 'male',       dateOfBirth: new Date('1995-03-15') },
    { username: 'skyler_nb',  gender: 'non-binary', dateOfBirth: new Date('1997-04-10'), avatarKey: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&h=400&fit=crop&q=85', bannerKey: 'https://images.unsplash.com/photo-1519834785169-98be25ec3f84?w=1200&h=400&fit=crop&q=85' },
    { username: 'alex_bnd',   gender: 'non-binary', dateOfBirth: new Date('2000-09-25'), avatarKey: 'https://images.unsplash.com/photo-1522556189639-b150ed9c4330?w=400&h=400&fit=crop&q=85', bannerKey: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=1200&h=400&fit=crop&q=85' },
  ]
  for (const patch of E2E_PATCHES) {
    const { username, ...data } = patch
    const exists = await prisma.user.findUnique({ where: { username } })
    if (exists) {
      await prisma.user.update({ where: { username }, data })
      console.log(`🔧  Patched @${username}`)
    }
  }

  console.log('\n✨  Done!')
  console.log('\n📋  Creator credentials:')
  console.log('    Password for all: Creator@1234')
  CREATORS.forEach(c => console.log(`    ${c.username.padEnd(14)} │ ${c.email}`))
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
