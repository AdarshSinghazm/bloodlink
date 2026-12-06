import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { Donor, User } from '../src/models/index.js';
export { outbox } from '../src/services/notify.js';

// Read lazily by the app, so setting them here is early enough.
process.env.EMAIL_MODE = 'capture'; // mail goes to `outbox` so tests can read the links
process.env.LOG_OFF = '1';
process.env.RATE_LIMIT_OFF = '1';

export async function startTestServer() {
  await connectDb(''); // in-memory MongoDB
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { body, token } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* empty body */
    }
    return { status: res.status, body: json };
  }

  let counter = 0;
  /** Registers a donor. By default the email is already confirmed; pass verified:false to test the real flow. */
  async function registerDonor(bloodGroup, lng, lat, { verified = true } = {}) {
    counter++;
    const email = `d${counter}@t.test`;
    const r = await call('POST', '/api/auth/register', {
      body: { name: `Donor ${counter}`, email, password: 'testpass123', role: 'donor', phone: `900000${counter}`, bloodGroup, lng, lat, confirmEligibility: true },
    });
    if (verified) {
      await User.updateOne({ _id: r.body.user.id }, { emailVerified: true });
      await Donor.updateOne({ user: r.body.user.id }, { emailVerified: true });
    }
    return { token: r.body.token, id: r.body.user.id, email };
  }
  /** Registers a hospital; approved=false leaves it pending like a real sign-up. */
  async function registerHospital({ approved = true } = {}) {
    counter++;
    const r = await call('POST', '/api/auth/register', {
      body: { name: 'Admin', email: `h${counter}@t.test`, password: 'testpass123', role: 'hospital', phone: '1100000', hospitalName: 'Test Hospital' },
    });
    if (approved) await User.updateOne({ _id: r.body.user.id }, { verified: true });
    return { token: r.body.token, id: r.body.user.id };
  }
  async function loginAdmin() {
    counter++;
    const email = `a${counter}@t.test`;
    await User.create({ name: 'Root', email, passwordHash: await bcrypt.hash('testpass123', 4), role: 'admin', phone: '1', verified: true });
    const r = await call('POST', '/api/auth/login', { body: { email, password: 'testpass123' } });
    return { token: r.body.token, id: r.body.user.id };
  }

  async function close() {
    await new Promise((r) => server.close(r));
    await disconnectDb();
  }
  return { call, registerDonor, registerHospital, loginAdmin, close };
}

// 0.01 degrees of latitude is about 1.11 km.
export const HOSPITAL = { lng: 77.2, lat: 28.6 };
export const kmNorth = (km) => HOSPITAL.lat + km / 111;
