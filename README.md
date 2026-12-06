# BloodLink

Emergency blood-donor matching on the MERN stack (MongoDB, Express, React, Node).

A hospital raises an urgent request. BloodLink finds donors who can actually donate (compatible blood group, available, outside the 90-day cooldown) and contacts them in **widening waves**, closest first, until the need is covered. Phone numbers stay private until the other side commits.

> BloodLink is a coordination tool, not a medical system. The hospital confirms final eligibility and screening.

## Run it locally

Needs Node 20+. No database install required in development (it uses an in-memory MongoDB).

```powershell
cd server
npm install
npm start          # API on :4000, loads demo data
```
```powershell
cd client
npm install
npm run dev        # app on http://localhost:5173
```

Demo logins (password `demo1234`): `admin@demo.test`, `hospital@demo.test`, and `donor1@demo.test` … `donor300@demo.test`.

Suggested demo: sign in as the hospital, raise an O+ request, press **Demo: simulate donor replies**, and watch the map, waves and activity log update. New hospitals you register wait for the admin to approve them.

Demo waves fire every 30 s (`WAVE_INTERVAL_MS`); real defaults are 5 / 10 / 30 min by urgency.

```powershell
cd server
npm test                    # 42 tests (unit + integration against a real MongoDB engine)
npm run simulate -- O+      # compare wave strategy vs notify-everyone (assumed donor behaviour)
npm run loadtest            # index check, search latency, accept race at scale
```

## Features

- ABO/Rh compatibility, exact blood group ranked first, then nearest; 90-day cooldown; availability toggle
- Timed escalation waves (5 km, 15 km, 50 km), automatic, with an activity log of every step
- Atomic accept: exactly `units` donors win, everyone else gets a polite "someone is on the way"
- No-show and withdraw: the unit is freed and replacements are contacted right away
- Admin approval for hospitals, suspend after reports, donors can report fake requests, 5-open-request cap
- Email alerts (Nodemailer; logged to the console unless `SMTP_URL` is set), live updates over SSE
- Map of hospital, wave rings and donors (donor positions rounded to about 1 km)
- Hospital dashboard: fulfilment rate, average time to fulfil, accept rate per wave
- Donor self-check at sign-up, English and Hindi on donor screens, account and data deletion
- Email verification: donors are never contacted until they confirm their email
- Password reset by emailed one-hour link; a reset signs out every device (token versioning)
- Address search (OpenStreetMap Nominatim, called from the server with caching and a 1 request/second limit)
- Donor ETA ("I'm on my way"); the hospital sees who is arriving and who is overdue
- Empty rings are skipped instantly: if nobody is eligible within 5 km, the 15 km ring goes out straight away
- Blood drives: verified hospitals and admins host camps, donors register (capacity enforced atomically)
- Find Donors: counts of eligible donors by blood group and distance (no names or numbers), with one-click "Request" prefill
- Sidebar app shell per role (donor, hospital, admin), location picker with instant city suggestions, address search and a click-to-pin map
- Login page has demo-account buttons (fill or copy) when the server runs in demo mode; 404 page, error boundary, page titles, English and Hindi sidebar

Email links are single-use, expire (24 h verify, 1 h reset), and only a SHA-256 hash is stored. Forgot-password answers identically for known and unknown emails. In demo mode (no SMTP server) the app shows the link on screen so you can click through; this is never enabled in production.

## How it works

```
Hospital ──POST /api/requests──▶ Express ──▶ MongoDB (2dsphere index)
                                    │            ▲
        scheduler tick (5 s) ───────┤  runWave() │ $geoNear: compatible + available
                                    │            │  + cooldown + inside radius
Donor ◀── SSE alert / email ◀───────┘            │
Donor ──POST accept──▶ atomic claim (conditional $inc) ──▶ request FULFILLED
```

| Concern | Decision |
|---|---|
| Who gets contacted | ABO/Rh table; exact group first (saves O- for those who need it), then nearest |
| Waves | 5 km/5 donors, 15 km/15, 50 km/40, on a timer per urgency; an empty ring escalates immediately |
| Several servers, one wave | `findOneAndUpdate({wave: n}, {$inc: {wave: 1}})` claims the wave atomically. `nextWaveAt` lives in the DB, so a restart just resumes |
| Many donors accept the last slot | Conditional `$inc` where `unitsAccepted < units`. MongoDB serialises it, so no transaction is needed |
| Same donor double-click | Match flips NOTIFIED to ACCEPTED atomically first |
| Never contact twice | Unique index on (request, donor) |
| Privacy | Phones shown only after accept. Map positions rounded. Audit log and emails contain no phone numbers |
| Live updates | SSE. The login token is exchanged for a 60 s single-purpose ticket so it never sits in a URL; logs record the path only |
| Auth and abuse | bcrypt, JWT, role checks, zod validation, rate limits, helmet, admin approval, report and suspend flow |

## Measured (scripts/loadtest.js, in-memory MongoDB, 50,000 donors, one laptop)

| Check | Result |
|---|---|
| Geo query uses the 2dsphere index | Yes (`GEO_NEAR_2D`, no `COLLSCAN`) |
| Donor search, wave 1 (5 km) | p50 8.6 ms, p95 11.2 ms |
| Donor search, wave 2 (15 km) | p50 38.5 ms, p95 47.8 ms |
| Donor search, wave 3 (50 km) | p50 197.5 ms, p95 254.4 ms (the widest ring is the slow one) |
| 200 simultaneous accepts for 10 units | 829 ms, exactly 10 winners, never over-filled |

Re-run on your machine and against Atlas before quoting numbers. They come from an in-memory database on one laptop, not production hardware.

### Strategy simulation (assumed donor behaviour, see `scripts/simulate.js`)

For a common group (O+): waves finish in a median of 22 min contacting about 15 donors, against 57 min and about 390 donors when everyone is notified at once. For a rare group (B-) the two are close (71% vs 73% fulfilled in time). The donor model is an assumption, not measured data.

## Layout

```
server/src
  config.js                   wave plan, intervals, env
  models/index.js             User, Donor (2dsphere), Request, Match, AuditLog, Report
  validation.js               zod schemas
  services/compatibility.js   ABO/Rh table
  services/matching.js        findCandidates, runWave, expireOverdue, tick, scheduler
  services/respond.js         accept / decline / withdraw / no-show / complete / cancel (atomic)
  services/notify.js          email with retry; audit.js; events.js (SSE hub)
  routes/                     auth, admin, donors, requests, stream
server/test                   unit + integration tests (including the accept race)
server/scripts                simulate.js, loadtest.js
client/src
  pages/                      Login, Register, Donor, Hospital, RequestDetail, Admin
  components/                 LocationPicker, RequestMap (Leaflet)
.github/workflows/ci.yml      tests and client build on every push
```

## Deploy (all free tiers)

1. **MongoDB Atlas**: create a free cluster, copy the connection string.
2. **API on Render** (or Railway/Fly): root `server`, build `npm install --omit=dev`, start `npm start`. Set `MONGODB_URI`, `JWT_SECRET` (long random), `CLIENT_ORIGIN` (your frontend URL), `NODE_ENV=production`, optionally `SMTP_URL`. Leave `SEED_DEMO` unset. Create your first admin by inserting a user with `role: "admin"` (there is deliberately no public admin sign-up).
3. **Frontend on Vercel/Netlify**: root `client`, build `npm run build`, output `dist`. Set `VITE_API_URL` to the API URL.
4. **Keep it awake**: free API hosts sleep when idle, and a sleeping server cannot send waves. Ping `/api/health` every 5 minutes (UptimeRobot is free).

## Known limits (honest list)

- The SSE hub is in-process. Several API instances would each need Redis pub/sub for live updates (not built, because I could not test it here). The scheduler itself is already multi-instance safe.
- Email only; no SMS or push. Gmail SMTP needs an app password. Real email delivery has not been tested here (only the captured-mail path and the demo path).
- Address search depends on a free public service (Nominatim) and degrades to the city list if it is down.
- Login tokens are kept in localStorage (7 days). An httpOnly cookie would be stronger against XSS.
- Hindi covers donor screens only. Hospital and admin screens are English.
- Admin approval is only as good as the admin's checking. A real deployment needs a documented verification process.
- Simulation and load-test numbers are from a laptop with assumed donor behaviour.
- No recorded demo GIF yet.
