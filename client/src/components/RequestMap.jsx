import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const STATUS_COLOR = {
  NOTIFIED: '#b36200',
  ACCEPTED: '#1b7a43',
  COMPLETED: '#1b7a43',
  DECLINED: '#8a8080',
  EXPIRED: '#8a8080',
  CLOSED: '#8a8080',
  NO_SHOW: '#c4122f',
  WITHDRAWN: '#c4122f',
};

/**
 * Hospital in the centre, one dashed ring per wave radius, one dot per contacted donor.
 * Donor positions are rounded server-side (about 1 km), so this map cannot reveal a home address.
 */
export default function RequestMap({ center, rings, wavesSent, matches }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);

  useEffect(() => {
    if (!map.current) return;
    const [lng, lat] = center;
    layer.current.clearLayers();

    rings.forEach((km, i) => {
      const sent = i < wavesSent;
      L.circle([lat, lng], {
        radius: km * 1000,
        color: sent ? '#c4122f' : '#8a8080',
        weight: 1.5,
        dashArray: '6 6',
        fillOpacity: sent ? 0.04 : 0,
      }).addTo(layer.current).bindTooltip(`Wave ${i + 1}: ${km} km${sent ? '' : ' (not sent)'}`, { sticky: true });
    });

    matches.forEach((m) => {
      if (!m.approx) return;
      L.circleMarker([m.approx[1], m.approx[0]], {
        radius: 6,
        color: '#fff',
        weight: 1,
        fillColor: STATUS_COLOR[m.status] || '#8a8080',
        fillOpacity: 0.95,
      }).addTo(layer.current).bindTooltip(`${m.donorName} · ${m.distanceKm} km · ${m.status.toLowerCase()}`);
    });

    L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 2, fillColor: '#c4122f', fillOpacity: 1 })
      .addTo(layer.current)
      .bindTooltip('Hospital', { permanent: false });

    const shown = Math.max(1, Math.min(wavesSent, rings.length));
    // toBounds takes the side length in metres, so use the diameter of the outermost ring sent.
    map.current.fitBounds(L.latLng(lat, lng).toBounds(rings[shown - 1] * 2000), { padding: [10, 10] });
  }, [center, rings, wavesSent, matches]);

  return (
    <div>
      <div ref={el} className="map" role="img" aria-label="Map of the hospital, wave rings and contacted donors" />
      <p className="muted small legend">
        <span style={{ color: '#b36200' }}>●</span> waiting · <span style={{ color: '#1b7a43' }}>●</span> accepted ·{' '}
        <span style={{ color: '#8a8080' }}>●</span> declined/closed · <span style={{ color: '#c4122f' }}>●</span> no-show/withdrew.
        Donor positions are approximate (about 1 km).
      </p>
    </div>
  );
}
