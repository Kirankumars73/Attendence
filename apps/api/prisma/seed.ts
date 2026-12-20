import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { ulid } from 'ulid';
import { DEFAULT_POLICY, normalizeName } from '@presence/shared';

const candidates = [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../../.env')];
for (const file of candidates) {
  if (fs.existsSync(file) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(file);
    break;
  }
}

const prisma = new PrismaClient();

const DEMO_NAMES = [
  'Aarav Sharma',
  'Ananya Patel',
  'Rohan Verma',
  'Priya Nair',
  'Kabir Gupta',
  'Meera Iyer',
  'Vikram Reddy',
  'Diya Kulkarni',
  'Arjun Singh',
  'Ishita Joshi',
  'Siddharth Rao',
  'Kavya Menon',
  'Aditya Desai',
  'Sneha Chatterjee',
  'Karan Malhotra',
  'Nisha Kapoor',
  'Rahul Bhatia',
  'Pooja Agarwal',
  'Devansh Tiwari',
  'Riya Banerjee',
  'Nikhil Pillai',
  'Tanvi Gokhale',
  'Varun Saxena',
  'Aditi Mishra',
  'Harshvardhan Jain',
  'Shruti Sinha',
  'Manav Choudhary',
  'Simran Kaur',
  'Pranav Hegde',
  'Neha Dubey',
];

async function main(): Promise<void> {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@presence.local').toLowerCase();
  const trainerEmail = (process.env.SEED_TRAINER_EMAIL ?? 'trainer@presence.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const trainerPassword = process.env.SEED_TRAINER_PASSWORD;

  if (!adminPassword || adminPassword.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be set (min 12 chars) before running seed.');
  }
  if (!trainerPassword || trainerPassword.length < 12) {
    throw new Error('SEED_TRAINER_PASSWORD must be set (min 12 chars) before running seed.');
  }

  const adminHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
  const trainerHash = await argon2.hash(trainerPassword, { type: argon2.argon2id });

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      id: ulid(),
      email: adminEmail,
      passwordHash: adminHash,
      name: 'System Admin',
      role: 'admin',
      status: 'active',
    },
  });

  const trainer = await prisma.user.upsert({
    where: { email: trainerEmail },
    update: {},
    create: {
      id: ulid(),
      email: trainerEmail,
      passwordHash: trainerHash,
      name: 'Demo Trainer',
      role: 'trainer',
      status: 'active',
    },
  });

  const existingDefaultPolicy = await prisma.policy.findFirst({
    where: { cohortId: null },
    orderBy: { version: 'desc' },
  });
  if (!existingDefaultPolicy) {
    await prisma.policy.create({
      data: {
        id: ulid(),
        cohortId: null,
        version: 1,
        scanIntervalS: DEFAULT_POLICY.scanIntervalS,
        allowCustomScanInterval: DEFAULT_POLICY.allowCustomScanInterval,
        minScanIntervalS: DEFAULT_POLICY.minScanIntervalS,
        maxScanIntervalS: DEFAULT_POLICY.maxScanIntervalS,
        gapToleranceS: DEFAULT_POLICY.gapToleranceS,
        presentThresholdPct: DEFAULT_POLICY.presentThresholdPct,
        absentBelowPct: DEFAULT_POLICY.absentBelowPct,
        lateGraceMin: DEFAULT_POLICY.lateGraceMin,
        earlyLeaveGraceMin: DEFAULT_POLICY.earlyLeaveGraceMin,
        countUnverified: DEFAULT_POLICY.countUnverified,
        minRssi: DEFAULT_POLICY.minRssi,
        autoDetectOutages: DEFAULT_POLICY.autoDetectOutages,
        outageThresholdS: DEFAULT_POLICY.outageThresholdS,
        finalizeGraceMin: DEFAULT_POLICY.finalizeGraceMin,
        maxUploadLagHours: DEFAULT_POLICY.maxUploadLagHours,
        scanWindowPaddingMin: DEFAULT_POLICY.scanWindowPaddingMin,
        requireRelayCode: DEFAULT_POLICY.requireRelayCode,
      },
    });
  }

  let cohort = await prisma.cohort.findFirst({
    where: { ownerId: trainer.id, name: 'Demo Cohort 2026' },
  });
  if (!cohort) {
    cohort = await prisma.cohort.create({
      data: {
        id: ulid(),
        name: 'Demo Cohort 2026',
        ownerId: trainer.id,
        timezone: 'Asia/Kolkata',
        status: 'active',
      },
    });
  }

  for (let i = 0; i < DEMO_NAMES.length; i += 1) {
    const fullName = DEMO_NAMES[i];
    if (!fullName) continue;
    const externalId = `TRN-${String(i + 1).padStart(3, '0')}`;
    await prisma.trainee.upsert({
      where: {
        cohortId_externalId: { cohortId: cohort.id, externalId },
      },
      update: {},
      create: {
        id: ulid(),
        cohortId: cohort.id,
        externalId,
        fullName,
        fullNameNormalized: normalizeName(fullName),
        status: 'active',
        source: 'import',
      },
    });
  }

  console.log(
    `Seed complete: admin=${adminEmail}, trainer=${trainerEmail}, cohort=${cohort.id} (30 trainees)`,
  );
}

main()
  .catch((err: unknown) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
