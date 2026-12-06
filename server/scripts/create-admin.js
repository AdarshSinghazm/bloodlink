// Creates (or resets) the first admin account on a real database.
// Usage: ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' MONGODB_URI=... npm run create-admin
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/db.js';
import { User } from '../src/models/index.js';

const email = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
const password = process.env.ADMIN_PASSWORD || '';
if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI (an in-memory DB would be thrown away immediately).');
if (!email || password.length < 10) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 10 characters.');

await connectDb(process.env.MONGODB_URI);
const passwordHash = await bcrypt.hash(password, 12);
const existing = await User.findOne({ email });
if (existing) {
  existing.role = 'admin';
  existing.passwordHash = passwordHash;
  existing.verified = true;
  await existing.save();
  console.log(`Updated ${email} as admin.`);
} else {
  await User.create({ name: 'Admin', email, passwordHash, role: 'admin', phone: '0000000000', verified: true });
  console.log(`Created admin ${email}.`);
}
await disconnectDb();
