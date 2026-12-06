import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Admin() {
  const [hospitals, setHospitals] = useState([]);
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [h, r] = await Promise.all([api('/admin/hospitals'), api('/admin/reports')]);
      setHospitals(h);
      setReports(r);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function act(path, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError('');
    try {
      await api(path, { method: 'POST' });
    } catch (e) {
      setError(e.message);
    }
    load();
  }

  const pending = hospitals.filter((h) => !h.verified);
  const approved = hospitals.filter((h) => h.verified);

  return (
    <>
      <h2>Admin</h2>
      {error && <p className="error" role="alert">{error}</p>}

      <h3>Hospitals awaiting approval ({pending.length})</h3>
      {pending.length === 0 && <p className="muted">No pending hospitals.</p>}
      {pending.map((h) => (
        <div key={h._id} className="card slim row between wrap">
          <span><strong>{h.hospitalName}</strong> · {h.email} · {h.phone}<br />
            <span className="muted small">Verify the hospital independently (phone call or registration number) before approving.</span></span>
          <button className="btn sm" onClick={() => act(`/admin/hospitals/${h._id}/approve`)}>Approve</button>
        </div>
      ))}

      <h3>Open reports ({reports.length})</h3>
      {reports.length === 0 && <p className="muted">No open reports.</p>}
      {reports.map((r) => (
        <div key={r._id} className="card slim">
          <div className="row between wrap">
            <span><strong>{r.hospital?.hospitalName}</strong> · {r.request?.bloodGroup} · {r.request?.units} unit(s)</span>
            <span className="row">
              <button className="btn ghost sm" onClick={() => act(`/admin/reports/${r._id}/resolve`)}>Dismiss</button>
              {r.hospital?.verified && (
                <button className="btn sm" onClick={() => act(`/admin/hospitals/${r.hospital._id}/suspend`, 'Suspend this hospital and cancel its open requests?')}>Suspend hospital</button>
              )}
            </span>
          </div>
          <p className="muted">"{r.reason}"</p>
        </div>
      ))}

      <h3>Approved hospitals ({approved.length})</h3>
      {approved.map((h) => (
        <div key={h._id} className="card slim row between wrap">
          <span>{h.hospitalName} · {h.email}</span>
          <button className="btn ghost sm" onClick={() => act(`/admin/hospitals/${h._id}/suspend`, 'Suspend this hospital and cancel its open requests?')}>Suspend</button>
        </div>
      ))}
    </>
  );
}
