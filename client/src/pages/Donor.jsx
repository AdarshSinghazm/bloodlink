import { useI18n } from '../i18n.jsx';
import { Activity, DrivesPanel, Hero, PlatformStats, QuickActions } from '../components/Dash.jsx';
import { AlertCard, CommitmentCard, EligibilityHeader, EmailBanner, Messages, useDonor } from '../donorData.jsx';

const STATUS_TEXT = {
  NOTIFIED: 'You were alerted by',
  ACCEPTED: 'You accepted a request from',
  COMPLETED: 'You donated for',
  DECLINED: 'You declined a request from',
  EXPIRED: 'A request expired from',
  CLOSED: 'A request was closed by',
  NO_SHOW: 'Marked as no-show at',
  WITHDRAWN: 'You withdrew from',
};

export default function Donor() {
  const { t } = useI18n();
  const d = useDonor();
  if (!d.profile) return <p className="muted">{d.error || 'Loading…'}</p>;

  const activity = d.matches.slice(0, 5).map((m) => ({
    icon: m.status === 'COMPLETED' ? 'drop' : m.status === 'ACCEPTED' ? 'check' : 'heart',
    text: `${STATUS_TEXT[m.status] || 'Update from'} ${m.request.hospitalName} (${m.request.bloodGroup})`,
    at: m.createdAt,
  }));

  return (
    <>
      <EmailBanner d={d} />
      <Messages d={d} />

      {/* Anything that needs the donor right now comes first. */}
      {d.open.length > 0 && <h3>{t('urgent_near')}</h3>}
      {d.open.map((m) => <AlertCard key={m.id} m={m} d={d} />)}

      {d.onTheWay.length > 0 && <h3>{t('commitments')}</h3>}
      {d.onTheWay.map((m) => <CommitmentCard key={m.id} m={m} d={d} />)}

      <section className="card">
        <EligibilityHeader d={d} />
        {d.open.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t('none_open')}</p>}
      </section>

      <div className="dash">
        <div>
          <Hero
            title={t('d_hero1')}
            accent={t('d_hero2')}
            body={t('d_hero_body')}
            to="/drives"
            cta={t('d_find_drives')}
          />
        </div>
        <QuickActions
          items={[
            ['/donor/alerts', 'drop', t('q_req'), t('q_req_s')],
            ['/drives', 'calendar', t('q_drive'), t('q_drive_s')],
            ['/donor/profile', 'pin', t('q_loc'), t('q_loc_s')],
          ]}
        />
      </div>

      <PlatformStats />

      <div className="grid2" style={{ marginTop: 16 }}>
        <DrivesPanel />
        <Activity items={activity} empty={t('no_activity')} />
      </div>
    </>
  );
}
