import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../api.js';
import { Icon } from './icons.jsx';

// [name, state, lng, lat]. Instant suggestions, no network call.
const CITY_ROWS = [
  ['New Delhi', 'Delhi', 77.209, 28.6139], ['Mumbai', 'Maharashtra', 72.8777, 19.076], ['Bengaluru', 'Karnataka', 77.5946, 12.9716],
  ['Chennai', 'Tamil Nadu', 80.2707, 13.0827], ['Kolkata', 'West Bengal', 88.3639, 22.5726], ['Hyderabad', 'Telangana', 78.4867, 17.385],
  ['Pune', 'Maharashtra', 73.8567, 18.5204], ['Ahmedabad', 'Gujarat', 72.5714, 23.0225], ['Jaipur', 'Rajasthan', 75.7873, 26.9124],
  ['Lucknow', 'Uttar Pradesh', 80.9462, 26.8467], ['Kanpur', 'Uttar Pradesh', 80.3319, 26.4499], ['Nagpur', 'Maharashtra', 79.0882, 21.1458],
  ['Indore', 'Madhya Pradesh', 75.8577, 22.7196], ['Bhopal', 'Madhya Pradesh', 77.4126, 23.2599], ['Patna', 'Bihar', 85.1376, 25.5941],
  ['Surat', 'Gujarat', 72.8311, 21.1702], ['Vadodara', 'Gujarat', 73.1812, 22.3072], ['Chandigarh', 'Chandigarh', 76.7794, 30.7333],
  ['Gurugram', 'Haryana', 77.0266, 28.4595], ['Noida', 'Uttar Pradesh', 77.391, 28.5355], ['Ghaziabad', 'Uttar Pradesh', 77.4538, 28.6692],
  ['Faridabad', 'Haryana', 77.3178, 28.4089], ['Kochi', 'Kerala', 76.2673, 9.9312], ['Thiruvananthapuram', 'Kerala', 76.9366, 8.5241],
  ['Coimbatore', 'Tamil Nadu', 76.9558, 11.0168], ['Madurai', 'Tamil Nadu', 78.1198, 9.9252], ['Visakhapatnam', 'Andhra Pradesh', 83.2185, 17.6868],
  ['Bhubaneswar', 'Odisha', 85.8245, 20.2961], ['Guwahati', 'Assam', 91.7362, 26.1445], ['Ranchi', 'Jharkhand', 85.3096, 23.3441],
  ['Raipur', 'Chhattisgarh', 81.6296, 21.2514], ['Dehradun', 'Uttarakhand', 78.0322, 30.3165], ['Amritsar', 'Punjab', 74.8723, 31.634],
  ['Ludhiana', 'Punjab', 75.8573, 30.901], ['Varanasi', 'Uttar Pradesh', 82.9739, 25.3176], ['Agra', 'Uttar Pradesh', 78.0081, 27.1767],
  ['Jodhpur', 'Rajasthan', 73.0243, 26.2389], ['Udaipur', 'Rajasthan', 73.7125, 24.5854], ['Mysuru', 'Karnataka', 76.6394, 12.2958],
  ['Mangaluru', 'Karnataka', 74.856, 12.9141], ['Srinagar', 'Jammu and Kashmir', 74.7973, 34.0837], ['Jammu', 'Jammu and Kashmir', 74.857, 32.7266],
  ['Shimla', 'Himachal Pradesh', 77.1734, 31.1048], ['Panaji', 'Goa', 73.8278, 15.4909],
];
const CITIES = CITY_ROWS.map(([name, state, lng, lat]) => ({ name, state, lng, lat }));

export const PRESETS = {
  'New Delhi': [77.209, 28.6139],
  Mumbai: [72.8777, 19.076],
  Bengaluru: [77.5946, 12.9716],
  Chennai: [80.2707, 13.0827],
};

const POPULAR = ['New Delhi', 'Mumbai', 'Bengaluru', 'Chennai', 'Kolkata', 'Hyderabad'];
const same = (a, b) => Math.abs(a[0] - b[0]) < 0.001 && Math.abs(a[1] - b[1]) < 0.001;

/** Small map: shows the chosen point and lets you click to move it. */
function PickMap({ value, onPick }) {
  const el = useRef(null);
  const map = useRef(null);
  const dot = useRef(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: false, zoomControl: true }).setView([value[1], value[0]], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    dot.current = L.circleMarker([value[1], value[0]], { radius: 9, color: '#fff', weight: 2, fillColor: '#c4122f', fillOpacity: 1 }).addTo(map.current);
    map.current.on('click', (e) => pick.current([Number(e.latlng.lng.toFixed(5)), Number(e.latlng.lat.toFixed(5))]));
    return () => map.current.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map.current || !Number.isFinite(value[0]) || !Number.isFinite(value[1])) return;
    dot.current.setLatLng([value[1], value[0]]);
    if (!map.current.getBounds().contains([value[1], value[0]])) map.current.setView([value[1], value[0]], map.current.getZoom());
  }, [value]);

  return <div ref={el} className="pickmap" role="img" aria-label="Map. Click to place the pin." />;
}

/**
 * Controlled lng/lat input. Type a city for instant suggestions, press Search for any address,
 * use your location, click the map, or open the coordinates box.
 */
export default function LocationPicker({ value, onChange }) {
  const [label, setLabel] = useState(() => CITIES.find((c) => same([c.lng, c.lat], value))?.name || '');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [found, setFound] = useState([]);
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState('');
  const box = useRef(null);
  const [lng, lat] = value;

  const q = query.trim().toLowerCase();
  const cityHits = useMemo(
    () => (q.length < 1 ? [] : CITIES.filter((c) => c.name.toLowerCase().startsWith(q) || c.name.toLowerCase().includes(q) || c.state.toLowerCase().startsWith(q)).slice(0, 5)),
    [q],
  );
  // The list shows instant city matches, then any address results, then an "Search address" action.
  const items = [
    ...cityHits.map((c) => ({ kind: 'city', c })),
    ...found.map((r) => ({ kind: 'addr', r })),
    ...(q.length >= 3 ? [{ kind: 'search' }] : []),
  ];

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function choose(lngLat, name, note = '') {
    onChange(lngLat);
    setLabel(name);
    setQuery('');
    setFound([]);
    setOpen(false);
    setActive(-1);
    setMsg(note);
  }

  async function searchAddress() {
    if (q.length < 3) return setMsg('Type at least 3 characters');
    setSearching(true);
    setMsg('');
    try {
      const res = await api(`/geocode?q=${encodeURIComponent(query.trim())}`);
      setFound(res);
      setOpen(true);
      if (res.length === 0) setMsg('No places found. Try adding the city name.');
    } catch (err) {
      setFound([]);
      setMsg(err.message);
    } finally {
      setSearching(false);
    }
  }

  function run(item) {
    if (item.kind === 'city') choose([item.c.lng, item.c.lat], `${item.c.name}, ${item.c.state}`);
    else if (item.kind === 'addr') choose([item.r.lng, item.r.lat], item.r.label.split(',').slice(0, 3).join(','));
    else searchAddress();
  }

  function onKey(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // this sits inside other forms, so it must not submit them
      e.stopPropagation();
      if (active >= 0 && items[active]) run(items[active]);
      else if (cityHits.length === 1) run({ kind: 'city', c: cityHits[0] });
      else searchAddress();
    }
  }

  function locate() {
    if (!navigator.geolocation) return setMsg('Geolocation is not available in this browser');
    setMsg('Locating…');
    navigator.geolocation.getCurrentPosition(
      (p) => choose([Number(p.coords.longitude.toFixed(5)), Number(p.coords.latitude.toFixed(5))], 'Your current location'),
      () => setMsg('Could not get your location. Search for a place or pick a city.'),
      { timeout: 8000 },
    );
  }

  return (
    <div className="field locpick" ref={box}>
      <label htmlFor="addr">Location</label>

      <div className="loc-current" aria-live="polite">
        <Icon name="pin" />
        <span><b>{label || 'Pinned on the map'}</b><small>{Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}</small></span>
      </div>

      <div className="loc-search">
        <Icon name="search" />
        <input
          id="addr"
          role="combobox"
          aria-expanded={open && items.length > 0}
          aria-controls="loc-list"
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Search a city, area or address"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setFound([]);
            setOpen(true);
            setActive(-1);
            setMsg('');
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
        />
        {open && items.length > 0 && (
          <ul className="loc-list" id="loc-list" role="listbox">
            {items.map((it, i) => (
              <li key={i} role="option" aria-selected={i === active}>
                <button type="button" className={i === active ? 'act' : ''} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                  {it.kind === 'city' && <><Icon name="pin" /><span><b>{it.c.name}</b><small>{it.c.state}</small></span></>}
                  {it.kind === 'addr' && <><Icon name="search" /><span>{it.r.label}</span></>}
                  {it.kind === 'search' && <><Icon name="search" /><span><b>{searching ? 'Searching…' : `Search address for “${query.trim()}”`}</b><small>Finds streets, areas and landmarks</small></span></>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="chips loc-chips">
        <button type="button" onClick={locate}><Icon name="pin" />Use my location</button>
        {POPULAR.map((n) => {
          const c = CITIES.find((x) => x.name === n);
          return <button key={n} type="button" className={same([c.lng, c.lat], value) ? 'on' : ''} onClick={() => choose([c.lng, c.lat], `${c.name}, ${c.state}`)}>{n}</button>;
        })}
      </div>

      <PickMap value={value} onPick={(p) => { onChange(p); setLabel(''); setMsg('Pin moved'); }} />
      <span className="muted small">{msg || 'Click the map to move the pin.'}</span>

      <details className="loc-coords">
        <summary>Enter coordinates</summary>
        <div className="row" style={{ marginTop: 8 }}>
          <input type="number" step="any" value={lng} onChange={(e) => { onChange([Number(e.target.value), lat]); setLabel(''); }} aria-label="Longitude" />
          <input type="number" step="any" value={lat} onChange={(e) => { onChange([lng, Number(e.target.value)]); setLabel(''); }} aria-label="Latitude" />
        </div>
        <span className="muted small">Longitude, then latitude.</span>
      </details>
    </div>
  );
}
