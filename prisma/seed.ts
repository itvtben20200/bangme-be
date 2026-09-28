/**
 * prisma/seed.ts
 * Seeds 5 creator accounts with profiles and seductive swimwear/beach images.
 * Run: npm run db:seed
 */

import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

const TEST_USERS = [
  {
    username: 'leslie055',
    displayName: 'Leslie',
    email: 'leslie055@bangme.dev',
    password: 'Test12345678!',
    role: 'user' as const,
    gender: 'female',
    dateOfBirth: new Date('1999-05-18'),
    avatarKey: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1519125323398-675f0ddb6308?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'benjo07',
    displayName: 'Benjo',
    email: 'benjo07@bangme.dev',
    password: 'Developer123!',
    role: 'user' as const,
    gender: 'male',
    dateOfBirth: new Date('1993-09-07'),
    avatarKey: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'testadmin',
    displayName: 'Test Admin',
    email: 'admin@bangme.dev',
    password: 'Admin@1234',
    role: 'admin' as const,
    gender: null,
    dateOfBirth: null,
    avatarKey: null,
    bannerKey: null,
  },
]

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

const FILTER_CREATORS = [
  {
    username: 'djmike88',
    displayName: 'DJ Mike',
    email: 'dj.mike88@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'DJ, producer, and nightlife creator sharing sets, remixes, and behind-the-scenes studio moments.',
    isVerified: true,
    subPrice: 8.99,
    messagePrice: 2,
    gender: 'male',
    dateOfBirth: new Date('1988-11-05'),
    avatarKey: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1571741140674-8949ca7df2a7?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'tylerbolt',
    displayName: 'Tyler Bolt',
    email: 'tyler.bolt@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'Fitness, travel, and creator lifestyle content with subscriber-only updates.',
    isVerified: true,
    subPrice: 10.99,
    messagePrice: 3,
    gender: 'male',
    dateOfBirth: new Date('1992-07-22'),
    avatarKey: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1536104968055-4d61aa56f46a?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'nicko09',
    displayName: 'Nick O',
    email: 'nick.o09@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'Model and lifestyle creator posting premium shoots and daily updates.',
    isVerified: false,
    subPrice: 6.99,
    messagePrice: 2,
    gender: 'male',
    dateOfBirth: new Date('1993-06-01'),
    avatarKey: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1519699047748-de8e457a634e?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'marcuswave',
    displayName: 'Marcus Wave',
    email: 'marcus.wave@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'Surf, wellness, and private travel content for subscribers.',
    isVerified: false,
    subPrice: 7.99,
    messagePrice: 2,
    gender: 'male',
    dateOfBirth: new Date('1995-03-15'),
    avatarKey: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'skyler_nb',
    displayName: 'Skyler NB',
    email: 'skyler.nb@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'Non-binary fashion and performance creator with premium behind-the-scenes content.',
    isVerified: true,
    subPrice: 12.99,
    messagePrice: 3,
    gender: 'non-binary',
    dateOfBirth: new Date('1997-04-10'),
    avatarKey: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1519834785169-98be25ec3f84?w=1200&h=400&fit=crop&q=85',
  },
  {
    username: 'alex_bnd',
    displayName: 'Alex Bnd',
    email: 'alex.bnd@bangme.dev',
    password: 'BangMe@Seed1',
    bio: 'Music, editorial shoots, and community updates for fans.',
    isVerified: false,
    subPrice: 9.99,
    messagePrice: 3,
    gender: 'non-binary',
    dateOfBirth: new Date('2000-09-25'),
    avatarKey: 'https://images.unsplash.com/photo-1522556189639-b150ed9c4330?w=400&h=400&fit=crop&q=85',
    bannerKey: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=1200&h=400&fit=crop&q=85',
  },
]

async function upsertUser(account: typeof TEST_USERS[number]) {
  const passwordHash = await bcrypt.hash(account.password, 12)
  const user = await prisma.user.upsert({
    where: { username: account.username },
    update: {
      email: account.email,
      displayName: account.displayName,
      passwordHash,
      role: account.role,
      isVerified: true,
      gender: account.gender,
      dateOfBirth: account.dateOfBirth,
      avatarKey: account.avatarKey,
      bannerKey: account.bannerKey,
      wallet: { upsert: { create: { balance: 250 }, update: { balance: 250 } } },
    },
    create: {
      username: account.username,
      email: account.email,
      displayName: account.displayName,
      passwordHash,
      role: account.role,
      isVerified: true,
      gender: account.gender,
      dateOfBirth: account.dateOfBirth,
      avatarKey: account.avatarKey,
      bannerKey: account.bannerKey,
      wallet: { create: { balance: 250 } },
    },
  })
  console.log(`👤  Seeded @${account.username} (${account.role})`)
  return user
}

async function upsertCreator(c: typeof CREATORS[number] | typeof FILTER_CREATORS[number]) {
  const passwordHash = await bcrypt.hash(c.password, 12)
  const user = await prisma.user.upsert({
    where: { username: c.username },
    update: {
      email: c.email,
      displayName: c.displayName,
      passwordHash,
      role: 'creator',
      bio: c.bio,
      isVerified: c.isVerified,
      avatarKey: c.avatarKey,
      bannerKey: c.bannerKey,
      gender: c.gender,
      dateOfBirth: c.dateOfBirth,
      wallet: { upsert: { create: { balance: 100 }, update: {} } },
      creatorProfile: {
        upsert: {
          create: {
            monthlySubPrice: c.subPrice,
            messagePrice: c.messagePrice,
            audioCallPricePerMin: 8,
            videoCallPricePerMin: 15,
          },
          update: {
            monthlySubPrice: c.subPrice,
            messagePrice: c.messagePrice,
            audioCallPricePerMin: 8,
            videoCallPricePerMin: 15,
          },
        },
      },
    },
    create: {
      username: c.username,
      displayName: c.displayName,
      email: c.email,
      passwordHash,
      role: 'creator',
      bio: c.bio,
      isVerified: c.isVerified,
      avatarKey: c.avatarKey,
      bannerKey: c.bannerKey,
      gender: c.gender,
      dateOfBirth: c.dateOfBirth,
      wallet: { create: { balance: 100 } },
      creatorProfile: {
        create: {
          monthlySubPrice: c.subPrice,
          messagePrice: c.messagePrice,
          audioCallPricePerMin: 8,
          videoCallPricePerMin: 15,
        },
      },
    },
  })
  console.log(`✅  Seeded creator @${c.username}`)
  return user
}

async function main() {
  console.log('🌱  Seeding BangMe demo/test data…\n')

  const [aria, ...otherCreators] = await Promise.all(CREATORS.map(upsertCreator))
  await Promise.all(FILTER_CREATORS.map(upsertCreator))
  const [fan, subscriber] = await Promise.all(TEST_USERS.map(upsertUser))

  await prisma.follow.upsert({
    where: { followerId_followingId: { followerId: fan.id, followingId: aria.id } },
    update: {},
    create: { followerId: fan.id, followingId: aria.id },
  })
  await prisma.follow.upsert({
    where: { followerId_followingId: { followerId: subscriber.id, followingId: aria.id } },
    update: {},
    create: { followerId: subscriber.id, followingId: aria.id },
  })
  await prisma.subscription.upsert({
    where: { subscriberId_creatorId: { subscriberId: subscriber.id, creatorId: aria.id } },
    update: { price: 9.99, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), paymentMethod: 'coins' },
    create: {
      subscriberId: subscriber.id,
      creatorId: aria.id,
      price: 9.99,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      paymentMethod: 'coins',
    },
  })
  await prisma.platformSettings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton' },
  })

  console.log('\n✨  Done!')
  console.log('\n📋  Primary tester credentials:')
  console.log('    Fan:        leslie055@bangme.dev / Test12345678!')
  console.log('    Subscriber: benjo07@bangme.dev / Developer123!')
  console.log('    Admin:      admin@bangme.dev / Admin@1234')
  console.log('\n📋  Creator credentials:')
  console.log('    Main creators password: Creator@1234')
  CREATORS.forEach(c => console.log(`    ${c.username.padEnd(14)} │ ${c.email}`))
  console.log('    Filter creators password: BangMe@Seed1')
  FILTER_CREATORS.forEach(c => console.log(`    ${c.username.padEnd(14)} │ ${c.email}`))
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
