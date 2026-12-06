import mongoose from 'mongoose';
import { BLOOD_GROUPS } from '../services/compatibility.js';

const { Schema } = mongoose;

const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number], // [lng, lat]
      required: true,
      validate: {
        validator: (v) =>
          Array.isArray(v) && v.length === 2 && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90,
        message: 'coordinates must be [lng, lat]',
      },
    },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['donor', 'hospital', 'admin'], required: true },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    hospitalName: { type: String, trim: true, maxlength: 120 },
    verified: { type: Boolean, default: false }, // hospitals must be approved by an admin to raise requests
    emailVerified: { type: Boolean, default: false }, // donors are matched only after confirming their email
    tokenVersion: { type: Number, default: 0 }, // bumped on password reset: invalidates every older login token
  },
  { timestamps: true },
);

const donorSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    location: { type: pointSchema, required: true },
    lastDonationAt: { type: Date, default: null },
    available: { type: Boolean, default: true },
    eligibilityConfirmedAt: { type: Date, default: null }, // donor ticked the self-check at sign-up
    emailVerified: { type: Boolean, default: false }, // copy of User.emailVerified so $geoNear can filter on it
  },
  { timestamps: true },
);
donorSchema.index({ location: '2dsphere' });
donorSchema.index({ bloodGroup: 1, available: 1 });

const requestSchema = new Schema(
  {
    hospital: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    hospitalName: { type: String, required: true },
    contactPhone: { type: String, required: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    units: { type: Number, required: true, min: 1, max: 10 },
    urgency: { type: String, enum: ['critical', 'urgent', 'normal'], default: 'urgent' },
    location: { type: pointSchema, required: true },
    note: { type: String, maxlength: 300 },
    deadline: { type: Date, required: true },
    status: { type: String, enum: ['OPEN', 'FULFILLED', 'EXPIRED', 'CANCELLED'], default: 'OPEN' },
    unitsAccepted: { type: Number, default: 0 },
    wave: { type: Number, default: 0 }, // index of the next wave to run
    nextWaveAt: { type: Date, default: null },
    exhausted: { type: Boolean, default: false }, // all waves have run
    fulfilledAt: { type: Date, default: null },
  },
  { timestamps: true },
);
requestSchema.index({ status: 1, nextWaveAt: 1 });

const matchSchema = new Schema(
  {
    request: { type: Schema.Types.ObjectId, ref: 'Request', required: true },
    donor: { type: Schema.Types.ObjectId, ref: 'Donor', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    wave: { type: Number, required: true },
    distanceKm: { type: Number, required: true },
    status: {
      type: String,
      enum: ['NOTIFIED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CLOSED', 'COMPLETED', 'NO_SHOW', 'WITHDRAWN'],
      default: 'NOTIFIED',
    },
    respondedAt: Date,
    etaAt: { type: Date, default: null }, // when an accepted donor says they will arrive
  },
  { timestamps: true },
);
matchSchema.index({ request: 1, donor: 1 }, { unique: true }); // never notify a donor twice
matchSchema.index({ user: 1, status: 1 });

// Append-only trail of what the system did and why. Holds no phone numbers or donor names.
const auditSchema = new Schema(
  {
    request: { type: Schema.Types.ObjectId, ref: 'Request', index: true },
    action: { type: String, required: true },
    actor: { type: String, enum: ['system', 'hospital', 'donor', 'admin'], default: 'system' },
    detail: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const reportSchema = new Schema(
  {
    request: { type: Schema.Types.ObjectId, ref: 'Request', required: true },
    hospital: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, maxlength: 300 },
    status: { type: String, enum: ['OPEN', 'RESOLVED'], default: 'OPEN' },
  },
  { timestamps: true },
);
reportSchema.index({ request: 1, reporter: 1 }, { unique: true }); // one report per donor per request

// Single-use email links. Only a SHA-256 hash is stored, so a database leak does not leak working links.
const tokenSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['verify', 'reset'], required: true },
  hash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});
tokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB removes expired tokens itself
tokenSchema.index({ user: 1, type: 1 });

// A blood donation camp. Hospitals (and admins) host them; signed-in donors can sign up.
const driveSchema = new Schema(
  {
    host: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    hostName: { type: String, required: true },
    title: { type: String, required: true, maxlength: 100 },
    venue: { type: String, required: true, maxlength: 160 },
    startsAt: { type: Date, required: true, index: true },
    capacity: { type: Number, min: 1, max: 5000, default: 100 },
    attendees: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);

export const Drive = mongoose.models.Drive || mongoose.model('Drive', driveSchema);
export const Token = mongoose.models.Token || mongoose.model('Token', tokenSchema);
export const User = mongoose.models.User || mongoose.model('User', userSchema);
export const Donor = mongoose.models.Donor || mongoose.model('Donor', donorSchema);
export const Request = mongoose.models.Request || mongoose.model('Request', requestSchema);
export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditSchema);
export const Report = mongoose.models.Report || mongoose.model('Report', reportSchema);
