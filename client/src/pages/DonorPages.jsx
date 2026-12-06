import { useEffect, useState } from 'react';
import { useI18n } from '../i18n.jsx';
import LocationPicker from '../components/LocationPicker.jsx';
import { BloodTag } from '../components/ui.jsx';
import { AlertCard, CommitmentCard, EligibilityHeader, EmailBanner, Messages, fmtTime, useDonor } from '../donorData.jsx';

/** Notifications: every open alert and every commitment, in one place. */
export function DonorAlerts() {
  const { t } = useI18n();
  const d = useDonor();
  if (!d.profile) return <p className="muted">{d.error || 'Loading…'}</p>;
  return (
    <div className="measure">
      <h2 className="page-title">Notifications</h2>
      <EmailBanner d={d} />
      <Messages d={d} />
      <h3>{t('urgent_near')}</h3>
      {d.open.length === 0 && <p className="muted">{t('none_open')}</p>}
      {d.open.map((m) => <AlertCard key={m.id} m={m} d={d} />)}
      {d.onTheWay.length > 0 && <h3>{t('commitments')}</h3>}
      {d.onTheWay.map((m) => <CommitmentCard key={m.id} m={m} d={d} />)}
    </div>
  );
}

/** My Donations: confirmed donations plus the full request history. */
export function DonorDonations() {
  const { t } = useI18n();
  const d = useDonor();
  if (!d.profile) return <p className="muted">{d.error || 'Loading…'}</p>;
  const last = d.profile.lastDonationAt;
  return (
    <div className="measure">
      <h2 className="page-title">My Donations</h2>
      <section className="card">
        <div className="row between wrap">
          <div>
            <div className="big">{d.completed.length}</div>
            <div className="muted small">donation{d.completed.length === 1 ? '' : 's'} confirmed by hospitals</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <strong>{d.profile.eligible ? t('eligible') : `${t('eligible_again')} ${new Date(d.profile.nextEligibleAt).toLocaleDateString()}`}</strong>
            {last && <div className="muted small">Last donation {new Date(last).toLocaleDateString()}</div>}
          </div>
        </div>
      </section>
      <h3>{t('history')}</h3>
      {d.matches.length === 0 ? (
        <p className="muted">{t('nothing')}</p>
      ) : (
        <section className="card panel-flush list">
          {d.matches.map((m) => (
            <div key={m.id} className="row between wrap">
              <div className="row">
                <BloodTag group={m.request.bloodGroup} size="sm" />
                <div>
                  <div>{m.request.hospitalName}</div>
                  <div className="muted small">{fmtTime(m.createdAt)}</div>
                </div>
              </div>
              <span className={`tag ${m.status.toLowerCase()}`}>{m.status.replace('_', ' ').toLowerCase()}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export function DonorProfile() {
  const { t } = useI18n();
  const d = useDonor();
  const [loc, setLoc] = useState(null);
  useEffect(() => {
    if (d.profile && !loc) setLoc(d.profile.location);
  }, [d.profile, loc]);
  if (!d.profile) return <p className="muted">{d.error || 'Loading…'}</p>;
  return (
    <div className="measure">
      <h2 className="page-title">Profile</h2>
      <section className="card"><EligibilityHeader d={d} /></section>
      <Messages d={d} />
      <section className="card">
        <h3>{t('profile_location')}</h3>
        <p className="muted small">Your location decides which requests reach you first. It is never shown to hospitals; they only see an approximate distance.</p>
        {loc && <LocationPicker value={loc} onChange={setLoc} />}
        <button className="btn" onClick={() => d.saveLocation(loc)}>{t('save_location')}</button>
      </section>
    </div>
  );
}
