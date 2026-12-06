import { z } from 'zod';
import { BLOOD_GROUPS } from './services/compatibility.js';

const lng = z.coerce.number().finite().min(-180).max(180);
const lat = z.coerce.number().finite().min(-90).max(90);
const bloodGroup = z.enum(BLOOD_GROUPS, { errorMap: () => ({ message: 'Valid blood group is required' }) });

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    email: z.string().trim().email('A valid email is required').toLowerCase(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(100),
    role: z.enum(['donor', 'hospital'], { errorMap: () => ({ message: 'Role must be donor or hospital' }) }),
    phone: z.string().trim().min(5, 'Phone is required').max(20),
    hospitalName: z.string().trim().max(120).optional(),
    bloodGroup: bloodGroup.optional(),
    lng: lng.optional(),
    lat: lat.optional(),
    confirmEligibility: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const fail = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.role === 'donor') {
      if (!v.bloodGroup) fail('bloodGroup', 'Valid blood group is required');
      if (v.lng === undefined || v.lat === undefined) fail('lng', 'Valid location is required');
      if (v.confirmEligibility !== true) fail('confirmEligibility', 'Please confirm the eligibility checklist');
    }
    if (v.role === 'hospital' && !v.hospitalName) fail('hospitalName', 'Hospital name is required');
  });

export const loginSchema = z.object({ email: z.string(), password: z.string() });

export const requestSchema = z.object({
  bloodGroup,
  units: z.coerce.number().int('Units must be 1 to 10').min(1, 'Units must be 1 to 10').max(10, 'Units must be 1 to 10'),
  urgency: z.enum(['critical', 'urgent', 'normal'], { errorMap: () => ({ message: 'Invalid urgency' }) }).default('urgent'),
  lng,
  lat,
  deadlineMinutes: z.coerce.number().int().min(10, 'Deadline must be 10 to 1440 minutes').max(1440, 'Deadline must be 10 to 1440 minutes').default(120),
  note: z.string().max(300).optional(),
});

export const reportSchema = z.object({ reason: z.string().trim().min(5, 'Please describe the problem').max(300) });
export const passwordSchema = z.object({ password: z.string().min(1, 'Password is required') });
export const tokenSchema = z.object({ token: z.string().min(1, 'Link is missing') });
export const forgotSchema = z.object({ email: z.string().trim().email('A valid email is required').toLowerCase() });
export const resetSchema = z.object({
  token: z.string().min(1, 'Link is missing'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
});
export const etaSchema = z.object({
  minutes: z.coerce.number().int('Enter whole minutes').min(5, 'ETA must be 5 to 240 minutes').max(240, 'ETA must be 5 to 240 minutes'),
});

/** Express middleware: validate req.body, replace it with the parsed value, 400 with the first message on failure. */
export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) return res.status(400).json({ error: result.error.issues[0].message });
  req.body = result.data;
  next();
};
