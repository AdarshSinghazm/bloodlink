import { config, WAVES, INTERVAL_BY_URGENCY } from '../config.js';
import { Donor, Match, Request, User } from '../models/index.js';
import { audit } from './audit.js';
import { donorsFor } from './compatibility.js';
import { publish } from './events.js';
import { sendAlertEmail } from './notify.js';

const DAY_MS = 86_400_000;

export function waveInterval(urgency) {
  return config.waveIntervalMs ?? INTERVAL_BY_URGENCY[urgency] ?? INTERVAL_BY_URGENCY.urgent;
}

/**
 * Find eligible donors for one wave: compatible blood group, available, past the
 * donation cooldown, inside the wave radius, and never contacted for this request.
 * Exact blood-group matches are preferred (so O- is saved for those who need it), then nearest.
 */
export async function findCandidates(request, wave, now = new Date()) {
  const cutoff = new Date(now.getTime() - config.cooldownDays * DAY_MS);
  const alreadyContacted = await Match.distinct('donor', { request: request._id });

  const rows = await Donor.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: request.location.coordinates },
        distanceField: 'distM',
        maxDistance: wave.radiusKm * 1000,
        spherical: true,
        query: {
          available: true,
          emailVerified: true, // unverified sign-ups are never contacted
          bloodGroup: { $in: donorsFor(request.bloodGroup) },
          _id: { $nin: alreadyContacted },
          $or: [{ lastDonationAt: null }, { lastDonationAt: { $lte: cutoff } }],
        },
      },
    },
    { $limit: wave.count * 3 }, // over-fetch, then rank by exact match before distance
  ]);

  rows.sort((a, b) => {
    const exactA = a.bloodGroup === request.bloodGroup ? 0 : 1;
    const exactB = b.bloodGroup === request.bloodGroup ? 0 : 1;
    return exactA - exactB || a.distM - b.distM;
  });
  return rows.slice(0, wave.count);
}

/**
 * Run wave `waveIndex` for a request. The wave is claimed with an atomic
 * compare-and-set on `wave`, so two workers (or a tick racing a manual call)
 * can never run the same wave twice.
 */
export async function runWave(requestId, waveIndex, now = new Date()) {
  const plan = WAVES[waveIndex];
  if (!plan) return null;

  const claimed = await Request.findOneAndUpdate(
    { _id: requestId, status: 'OPEN', wave: waveIndex },
    { $inc: { wave: 1 }, $set: { nextWaveAt: null } },
    { new: true },
  );
  if (!claimed) return null; // someone else ran it, or the request is no longer open

  const candidates = await findCandidates(claimed, plan, now);

  let created = [];
  if (candidates.length) {
    const docs = candidates.map((d) => ({
      request: claimed._id,
      donor: d._id,
      user: d.user,
      wave: waveIndex,
      distanceKm: Math.round((d.distM / 1000) * 10) / 10,
    }));
    // ordered:false + the unique (request, donor) index = safe against duplicates.
    created = await Match.insertMany(docs, { ordered: false }).catch((err) => err.insertedDocs || []);
  }

  const lastWave = waveIndex >= WAVES.length - 1;
  const update = lastWave
    ? { exhausted: true, nextWaveAt: null }
    : // Empty ring: the next one runs immediately below, so no timer is needed.
      { nextWaveAt: created.length ? new Date(now.getTime() + waveInterval(claimed.urgency)) : null };
  await Request.updateOne({ _id: claimed._id }, update);

  audit(claimed._id, 'wave.sent', 'system', { wave: waveIndex, radiusKm: plan.radiusKm, notified: created.length });
  for (const m of created) publish(`user:${m.user}`, 'alert', { requestId: String(claimed._id) });
  if (created.length) {
    const distances = new Map(created.map((m) => [String(m.user), m.distanceKm]));
    const users = await User.find({ _id: { $in: created.map((m) => m.user) } }).select('name email');
    for (const u of users) sendAlertEmail(u, claimed, distances.get(String(u._id))); // background, never blocks
  }
  publish(`request:${claimed._id}`, 'update', { wave: waveIndex, notified: created.length });
  // Nobody in this ring: widen straight away so the hospital never waits on an empty search.
  if (!created.length && !lastWave) await runWave(claimed._id, waveIndex + 1, now);
  return { wave: waveIndex, notified: created.length };
}

/** Expire requests whose deadline passed and close their outstanding alerts. */
export async function expireOverdue(now = new Date()) {
  const overdue = await Request.find({ status: 'OPEN', deadline: { $lte: now } }).select('_id');
  for (const { _id } of overdue) {
    const res = await Request.updateOne({ _id, status: 'OPEN' }, { status: 'EXPIRED', nextWaveAt: null });
    if (res.modifiedCount) {
      await Match.updateMany({ request: _id, status: 'NOTIFIED' }, { status: 'EXPIRED' });
      audit(_id, 'request.expired', 'system');
      publish(`request:${_id}`, 'update', { status: 'EXPIRED' });
    }
  }
}

/** One scheduler pass: expire old requests, then run every wave that is due. */
export async function tick(now = new Date()) {
  await expireOverdue(now);
  const due = await Request.find({
    status: 'OPEN',
    nextWaveAt: { $ne: null, $lte: now },
  }).select('_id wave');
  for (const r of due) await runWave(r._id, r.wave, now);
}

export function startScheduler() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return; // never overlap passes
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error('[scheduler]', err);
    } finally {
      running = false;
    }
  }, config.tickMs);
  return () => clearInterval(timer);
}
