import nodemailer from 'nodemailer';
import { config } from '../config.js';

// SMTP_URL (e.g. smtps://user:pass@smtp.gmail.com) enables real email. Without it, mail is
// rendered to JSON and logged, so development needs no account.
// EMAIL_MODE=off disables mail; EMAIL_MODE=capture stores it in `outbox` (used by tests).
export const outbox = [];

let transport;
function getTransport() {
  if (!transport) {
    transport = process.env.SMTP_URL
      ? nodemailer.createTransport(process.env.SMTP_URL)
      : nodemailer.createTransport({ jsonTransport: true });
  }
  return transport;
}

/** Sends in the background with up to 3 attempts (2 s, 4 s back-off). Never throws to the caller. */
export function sendMail(message, attempt = 1) {
  if (process.env.EMAIL_MODE === 'off') return;
  if (process.env.EMAIL_MODE === 'capture') {
    outbox.push(message);
    return;
  }
  getTransport()
    .sendMail({ from: process.env.MAIL_FROM || 'BloodLink <alerts@bloodlink.local>', ...message })
    .then(() => {
      if (!process.env.SMTP_URL) console.log(`[mail:dev] to ${message.to}: ${message.subject}\n${message.text}\n`);
    })
    .catch((err) => {
      if (attempt < 3) setTimeout(() => sendMail(message, attempt + 1), 1000 * 2 ** attempt);
      else console.error(`[mail] gave up on ${message.to}: ${err.message}`);
    });
}

/** Alert email. Deliberately contains no phone numbers: contact is shared only after the donor accepts. */
export function sendAlertEmail(user, request, distanceKm) {
  const deadline = request.deadline.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  sendMail({
    to: user.email,
    subject: `Urgent: ${request.bloodGroup} blood needed ${distanceKm} km from you`,
    text:
      `Hi ${user.name},\n\n${request.hospitalName} needs ${request.bloodGroup} blood (${request.urgency}), ` +
      `about ${distanceKm} km from you, by ${deadline}.\n\n` +
      `Open BloodLink to accept or decline: ${config.clientOrigin}/donor\n\n` +
      `You can pause alerts any time from your profile. Final eligibility is checked by the hospital.`,
  });
}

export const verifyLink = (token) => `${config.clientOrigin}/verify?token=${token}`;
export const resetLink = (token) => `${config.clientOrigin}/reset?token=${token}`;

export function sendVerifyEmail(user, token) {
  sendMail({
    to: user.email,
    subject: 'Confirm your BloodLink email',
    text: `Hi ${user.name},\n\nConfirm your email to start receiving blood requests near you:\n${verifyLink(token)}\n\nThe link works once and expires in 24 hours. If you did not sign up, ignore this email.`,
  });
}

export function sendResetEmail(user, token) {
  sendMail({
    to: user.email,
    subject: 'Reset your BloodLink password',
    text: `Hi ${user.name},\n\nSomeone asked to reset your password. If that was you, open:\n${resetLink(token)}\n\nThe link works once and expires in 1 hour. If it was not you, ignore this email and your password stays the same.`,
  });
}
