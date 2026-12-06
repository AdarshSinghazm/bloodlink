import { WAVES } from '../config.js';
import { Donor, Drive, Match, Request } from '../models/index.js';
import { audit } from './audit.js';
import { publish } from './events.js';

/**
 * Donor accepts an alert. Two atomic steps, no transaction needed:
 *   1. flip THIS match NOTIFIED -> ACCEPTED   (stops one donor double-clicking)
 *   2. claim a unit on the request            (stops N donors over-filling it)
 * Step 2 is a single conditional $inc, so MongoDB serialises concurrent accepts:
 * exactly `units` of them win and the rest get a polite 409.
 */
export async function acceptMatch(matchId, userId) {
  const match = await Match.findOneAndUpdate(
    { _id: matchId, user: userId, status: 'NOTIFIED' },
    { status: 'ACCEPTED', respondedAt: new Date() },
    { new: true },
  );
  if (!match) return { ok: false, code: 404, error: 'Alert not found or already answered' };

  const request = await Request.findOneAndUpdate(
    { _id: match.request, status: 'OPEN', $expr: { $lt: ['$unitsAccepted', '$units'] } },
    { $inc: { unitsAccepted: 1 } },
    { new: true },
  );

  if (!request) {
    await Match.updateOne({ _id: match._id }, { status: 'CLOSED' });
    return { ok: false, code: 409, error: 'Someone else is already on the way. Thank you, we will call you next time.' };
  }

  audit(request._id, 'donor.accepted', 'donor', { wave: match.wave, distanceKm: match.distanceKm });
  if (request.unitsAccepted >= request.units) {
    // Last unit claimed: close the request and release everyone still waiting.
    const done = await Request.updateOne(
      { _id: request._id, status: 'OPEN' },
      { status: 'FULFILLED', nextWaveAt: null, fulfilledAt: new Date() },
    );
    if (done.modifiedCount) audit(request._id, 'request.fulfilled', 'system', { minutes: Math.round((Date.now() - request.createdAt) / 60000) });
    const waiting = await Match.find({ request: request._id, status: 'NOTIFIED' }).select('user');
    await Match.updateMany({ request: request._id, status: 'NOTIFIED' }, { status: 'CLOSED' });
    for (const w of waiting) publish(`user:${w.user}`, 'alert', { requestId: String(request._id) });
  }

  publish(`request:${request._id}`, 'update', { accepted: request.unitsAccepted });
  return {
    ok: true,
    match,
    request: {
      hospitalName: request.hospitalName,
      contactPhone: request.contactPhone, // revealed only now, after the donor commits
    },
  };
}

export async function declineMatch(matchId, userId) {
  const match = await Match.findOneAndUpdate(
    { _id: matchId, user: userId, status: 'NOTIFIED' },
    { status: 'DECLINED', respondedAt: new Date() },
    { new: true },
  );
  if (match) {
    audit(match.request, 'donor.declined', 'donor', { wave: match.wave });
    publish(`request:${match.request}`, 'update', { declined: true });
  }
  return match;
}

/**
 * An accepted donor will not be coming (they withdrew, or the hospital marked a no-show).
 * Frees the unit and, if the request is still within its deadline, puts it back into the
 * escalation loop so replacement donors are contacted straight away.
 */
async function releaseAccepted(filter, newStatus, actor, now = new Date()) {
  const match = await Match.findOneAndUpdate(
    { ...filter, status: 'ACCEPTED' },
    { status: newStatus, respondedAt: now },
    { new: true },
  );
  if (!match) return null;

  const request = await Request.findOneAndUpdate(
    { _id: match.request, status: { $in: ['OPEN', 'FULFILLED'] }, unitsAccepted: { $gt: 0 } },
    { $inc: { unitsAccepted: -1 } },
    { new: true },
  );
  audit(match.request, newStatus === 'NO_SHOW' ? 'donor.no_show' : 'donor.withdrew', actor, { wave: match.wave });
  if (request && request.deadline > now && (request.status === 'FULFILLED' || request.exhausted)) {
    // Re-run the widest ring (donors already contacted are excluded), starting now.
    await Request.updateOne(
      { _id: request._id },
      {
        status: 'OPEN',
        fulfilledAt: null,
        exhausted: false,
        wave: Math.min(request.wave, WAVES.length - 1),
        nextWaveAt: now,
      },
    );
    audit(request._id, 'request.reopened', 'system', { reason: newStatus });
  }
  publish(`request:${match.request}`, 'update', { released: true });
  publish(`user:${match.user}`, 'alert', {});
  return match;
}

export const withdrawMatch = (matchId, userId) => releaseAccepted({ _id: matchId, user: userId }, 'WITHDRAWN', 'donor');

export async function noShowMatch(matchId, hospitalUserId) {
  const match = await Match.findById(matchId).select('request');
  if (!match || !(await Request.exists({ _id: match.request, hospital: hospitalUserId }))) return null;
  return releaseAccepted({ _id: matchId }, 'NO_SHOW', 'hospital');
}

/** Hospital confirms the donation happened: starts the donor's 90-day cooldown. */
export async function completeMatch(matchId, hospitalUserId) {
  const match = await Match.findById(matchId);
  if (!match) return null;
  const request = await Request.findOne({ _id: match.request, hospital: hospitalUserId });
  if (!request) return null;

  const done = await Match.findOneAndUpdate(
    { _id: matchId, status: 'ACCEPTED' },
    { status: 'COMPLETED' },
    { new: true },
  );
  if (!done) return null;
  await Donor.updateOne({ _id: done.donor }, { lastDonationAt: new Date() });
  audit(request._id, 'donation.completed', 'hospital', { wave: done.wave });
  publish(`request:${request._id}`, 'update', { completed: true });
  publish(`user:${done.user}`, 'alert', {});
  return done;
}

export async function cancelRequest(requestId, hospitalUserId) {
  const request = await Request.findOneAndUpdate(
    { _id: requestId, hospital: hospitalUserId, status: 'OPEN' },
    { status: 'CANCELLED', nextWaveAt: null },
    { new: true },
  );
  if (!request) return null;
  const waiting = await Match.find({ request: request._id, status: 'NOTIFIED' }).select('user');
  await Match.updateMany({ request: request._id, status: 'NOTIFIED' }, { status: 'CLOSED' });
  audit(request._id, 'request.cancelled', 'hospital');
  for (const w of waiting) publish(`user:${w.user}`, 'alert', {});
  publish(`request:${request._id}`, 'update', { status: 'CANCELLED' });
  return request;
}

/** Account deletion: free any committed slots, then remove the donor's data. */
export async function deleteDonorData(userId) {
  const accepted = await Match.find({ user: userId, status: 'ACCEPTED' }).select('_id');
  for (const m of accepted) await releaseAccepted({ _id: m._id }, 'WITHDRAWN', 'donor');
  await Match.deleteMany({ user: userId });
  await Donor.deleteOne({ user: userId });
  await Drive.updateMany({ attendees: userId }, { $pull: { attendees: userId } });
}
