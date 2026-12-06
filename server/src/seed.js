import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { Donor, Drive, User } from './models/index.js';

// DEMO ONLY: fake data so the app is not empty on first run. Refuses to run in production.
export const DEMO = {
  password: 'demo1234',
  hospitalEmail: 'hospital@demo.test',
  adminEmail: 'admin@demo.test',
  donorEmail: (i) => `donor${i}@demo.test`,
  center: { lng: 77.209, lat: 28.6139 }, // New Delhi
};

// Rough Indian blood-group distribution.
const GROUP_WEIGHTS = [['O+', 36], ['B+', 32], ['A+', 22], ['AB+', 7], ['O-', 1], ['B-', 1], ['A-', 1], ['AB-', 0.5]];

function pickGroup(rand) {
  const total = GROUP_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [g, w] of GROUP_WEIGHTS) if ((r -= w) <= 0) return g;
  return 'O+';
}

export async function seedDemo(donorCount = 300) {
  if (config.isProd) throw new Error('Refusing to seed demo data in production');
  if (await User.exists({ email: DEMO.hospitalEmail })) return;

  const passwordHash = await bcrypt.hash(DEMO.password, 10); // hashed once, shared by all demo accounts
  await User.create({
    name: 'Demo Platform Admin',
    email: DEMO.adminEmail,
    passwordHash,
    role: 'admin',
    phone: '+91 11 5550 9999',
    verified: true, emailVerified: true,
  });
  const hospital = await User.create({
    name: 'Demo Hospital Admin',
    email: DEMO.hospitalEmail,
    passwordHash,
    role: 'hospital',
    phone: '+91 11 5550 0000',
    hospitalName: 'City General Hospital',
    verified: true, emailVerified: true,
  });

  const day = 86_400_000;
  await Drive.insertMany([
    { host: hospital._id, hostName: 'City General Hospital', title: 'Mega Blood Donation Camp', venue: 'Community Hall, Connaught Place, New Delhi', startsAt: new Date(Date.now() + 6 * day), capacity: 150 },
    { host: hospital._id, hostName: 'City General Hospital', title: 'Community Blood Drive', venue: 'City General Hospital, Block B lobby', startsAt: new Date(Date.now() + 13 * day), capacity: 80 },
  ]);

  const rand = Math.random;
  const users = [];
  for (let i = 1; i <= donorCount; i++) {
    users.push({
      name: `Demo Donor ${i}`,
      email: DEMO.donorEmail(i),
      passwordHash,
      role: 'donor',
      phone: `+91 98000 ${String(10000 + i)}`,
      verified: true, emailVerified: true,
    });
  }
  const created = await User.insertMany(users);

  const donors = created.map((u, i) => {
    // Scatter within roughly 35 km of the centre.
    const dLat = (rand() - 0.5) * 0.6;
    const dLng = (rand() - 0.5) * 0.6;
    const inCooldown = rand() < 0.2; // 20% donated recently
    return {
      user: u._id,
      bloodGroup: pickGroup(rand),
      location: { type: 'Point', coordinates: [DEMO.center.lng + dLng, DEMO.center.lat + dLat] },
      lastDonationAt: inCooldown ? new Date(Date.now() - rand() * 60 * 86_400_000) : null,
      available: rand() < 0.9,
      eligibilityConfirmedAt: new Date(),
      emailVerified: true,
    };
  });
  await Donor.insertMany(donors);
  console.log(`[seed] demo data ready (password ${DEMO.password}): ${DEMO.adminEmail}, ${DEMO.hospitalEmail}, donor1..donor${donorCount}@demo.test`);
}
