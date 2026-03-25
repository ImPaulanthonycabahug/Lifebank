/* ================================================================
   LifeBank Mapping — script.js  (Phase 2)
   Handles: auth, map init, markers, routing, search, UI.
   Architecture: module-like IIFE namespace, no globals except
   functions called by inline HTML handlers.
   ================================================================ */

'use strict';

/* ── Constants ──────────────────────────────────────────────── */
const FIXED_START = [10.6917, 122.5689];

const BRANCHES = [
  { name: 'LifeBank City Office',           lat: 10.6961, lng: 122.5691, phone: '+63 33 123-4567', hours: '7:00 AM – 9:00 PM',  address: 'Quezon St, Iloilo City' },
  { name: 'LifeBank Foundation Central',    lat: 10.6917, lng: 122.5689, phone: '+63 33 123-4568', hours: '24/7',                 address: 'Founders Ave, Iloilo City' },
  { name: 'LifeBank Center (Sta. Barbara)', lat: 10.8322, lng: 122.5254, phone: '+63 33 123-4569', hours: '7:00 AM – 6:00 PM',  address: 'Sta. Barbara, Iloilo' },
  { name: 'LifeBank Maasin Branch',         lat: 10.8914, lng: 122.4359, phone: '+63 33 123-4570', hours: '8:00 AM – 5:00 PM',  address: 'Maasin, Iloilo' },
  { name: 'LifeBank Oton Branch',           lat: 10.6860, lng: 122.4962, phone: '+63 33 123-4571', hours: '7:00 AM – 7:00 PM',  address: 'Oton, Iloilo' },
];

const ROUTE_COLORS = {
  car:      '#0057B8',
  walking:  '#17A05E',
  bicycle:  '#E67E00',
};

/* ── App state ──────────────────────────────────────────────── */
let isLoggedIn       = false;
let csrfToken        = '';
let travelMode       = 'car';

// Routing state
let stops            = [];
let stopIdCounter    = 0;
let routingControl   = null;
let watchId          = null;
let isTracking       = false;
let accuracyCircle   = null;

// Map interaction state
let tempMarker            = null;
let customMarkerMode      = false;
let pendingModalLatLng    = null;
let pendingModalMode      = 'stop';   // 'stop' | 'marker'
let heatMapLayer          = null;
let customMarkers         = [];

/* ── Icons ──────────────────────────────────────────────────── */
const mkIcon = (color) => L.divIcon({
  className: '',
  html: `<svg width="24" height="36" viewBox="0 0 24 36" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 9 12 24 12 24s12-15 12-24C24 5.37 18.63 0 12 0z" fill="${color}" stroke="white" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5" fill="white" opacity=".9"/>
  </svg>`,
  iconSize: [24, 36],
  iconAnchor: [12, 36],
  popupAnchor: [0, -36],
});

const ICON_BLUE   = mkIcon('#0057B8');
const ICON_GREEN  = mkIcon('#17A05E');
const ICON_RED    = mkIcon('#E53935');
const ICON_AMBER  = mkIcon('#E67E00');
const ICON_CUSTOM = L.divIcon({
  className: 'custom-marker-icon',
  html: '📍',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
});

/* ── Tile layers ────────────────────────────────────────────── */
const tileStreet = L.tileLayer(
  'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  { attribution: '© <a href="https://www.openstreetmap.org">OpenStreetMap</a> contributors', maxZoom: 19 }
);
const tileSatellite = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  { attribution: '© Esri', maxZoom: 18 }
);
const tileDark = L.tileLayer(
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
  { attribution: '© OpenStreetMap & CartoDB', maxZoom: 19 }
);

/* ── Map init ───────────────────────────────────────────────── */
const map = L.map('map', {
  center: FIXED_START,
  zoom: 13,
  layers: [tileStreet],
  zoomControl: false,
});

L.control.zoom({ position: 'bottomright' }).addTo(map);
L.control.layers(
  { 'Street': tileStreet, 'Satellite': tileSatellite, 'Dark': tileDark },
  {},
  { position: 'bottomright' }
).addTo(map);

/* ── Geocoder (hidden native UI, used programmatically) ─────── */
const geocoder = L.Control.Geocoder.nominatim();

/* ── Helpers ────────────────────────────────────────────────── */
function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function nextId() { return ++stopIdCounter; }
function getStart() { return stops.find(s => s.type === 'start'); }
function getEnd()   { return stops.find(s => s.type === 'end'); }
function getWaypoints() { return stops.filter(s => s.latlng).map(s => s.latlng); }

/* ── Toast notifications ────────────────────────────────────── */
function showToast(message, type = 'default', duration = 3000) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('show'));
  });
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

/* ── Stop management ────────────────────────────────────────── */
function initStops() {
  // Clean up existing markers
  stops.forEach(s => { if (s.marker && map.hasLayer(s.marker)) map.removeLayer(s.marker); });

  stops = [
    { id: nextId(), type: 'start', latlng: L.latLng(FIXED_START[0], FIXED_START[1]), label: 'Foundation Central', marker: null },
    { id: nextId(), type: 'end',   latlng: null, label: '', marker: null },
  ];

  const startMarker = L.marker(FIXED_START, { icon: ICON_GREEN }).addTo(map);
  startMarker.bindPopup(buildBranchPopup(BRANCHES[1], true));
  stops[0].marker = startMarker;

  renderStopList();
}

function renderStopList() {
  const container = document.getElementById('stop-list-container');
  if (!container) return;
  container.innerHTML = '';

  const intermediates = stops.filter(s => s.type === 'intermediate');
  intermediates.forEach((stop, i) => {
    const row = document.createElement('div');
    row.className = 'stop-row';

    const badge = document.createElement('span');
    badge.className = 'stop-index';
    badge.textContent = i + 2;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = stop.label || '';
    input.placeholder = 'Waypoint address…';
    input.onblur = () => { if (input.value !== stop.label) geocodeStopInput(stop.id, input.value); };
    input.onkeydown = e => { if (e.key === 'Enter') geocodeStopInput(stop.id, input.value); };

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-remove-stop';
    removeBtn.setAttribute('aria-label', 'Remove stop');
    removeBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    removeBtn.onclick = () => removeStop(stop.id);

    row.append(badge, input, removeBtn);
    container.appendChild(row);
  });
}

function geocodeStopInput(stopId, query) {
  if (!query.trim()) return;
  geocoder.geocode(query, results => {
    if (results && results.length > 0) updateStop(stopId, results[0].center, results[0].name);
  });
}

function updateStop(stopId, latlng, label) {
  const stop = stops.find(s => s.id === stopId);
  if (!stop) return;

  if (stop.marker && map.hasLayer(stop.marker)) map.removeLayer(stop.marker);

  stop.latlng = latlng;
  stop.label  = label;

  const icon = stop.type === 'start' ? ICON_GREEN : ICON_RED;
  stop.marker = L.marker(latlng, { icon }).addTo(map);

  // Sync the text input
  const inputId = stop.type === 'start' ? 'start' : stop.type === 'end' ? 'end' : null;
  if (inputId) {
    const el = document.getElementById(inputId);
    if (el) el.value = label;
  }

  renderStopList();
  tryDrawRoute();
}

function addStopField() {
  const newStop = { id: nextId(), type: 'intermediate', latlng: null, label: '', marker: null };
  stops.splice(stops.length - 1, 0, newStop);
  renderStopList();
  setTimeout(() => {
    const inputs = document.querySelectorAll('.stop-row input');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }, 100);
}

function removeStop(stopId) {
  const stop = stops.find(s => s.id === stopId);
  if (stop && stop.marker && map.hasLayer(stop.marker)) map.removeLayer(stop.marker);
  stops = stops.filter(s => s.id !== stopId);
  tryDrawRoute();
  renderStopList();
}

/* ── Mode selector ──────────────────────────────────────────── */
function selectMode(mode, btn) {
  travelMode = mode;
  document.querySelectorAll('.mode-tab').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (getWaypoints().length >= 2) tryDrawRoute();
}

/* ── Routing ────────────────────────────────────────────────── */
function tryDrawRoute() {
  const wps = getWaypoints();
  if (wps.length >= 2) drawRoute(wps);
}

function drawRoute(waypoints) {
  if (routingControl) { map.removeControl(routingControl); routingControl = null; }

  const profile = travelMode === 'walking' ? 'foot' : travelMode === 'bicycle' ? 'bike' : 'driving';
  const color   = ROUTE_COLORS[travelMode] || ROUTE_COLORS.car;

  routingControl = L.Routing.control({
    waypoints,
    router: L.Routing.osrmv1({
      serviceUrl: 'https://router.project-osrm.org/route/v1',
      profile,
    }),
    createMarker: () => null,
    lineOptions: { styles: [{ color, weight: 5, opacity: .9 }] },
    addWaypoints: false,
    draggableWaypoints: false,
    show: false,
  }).addTo(map);

  routingControl.on('routesfound', e => renderRouteResult(e.routes[0]));
  routingControl.on('routingerror', () => {
    const panel = document.getElementById('directions-panel');
    panel.innerHTML = `<div class="empty-state" style="color:var(--red)">
      <p>⚠️ Could not calculate route.<br>Try different locations.</p>
    </div>`;
  });
}

function renderRouteResult(route) {
  const distKm  = route.summary.totalDistance / 1000;
  const speed   = travelMode === 'car' ? 35 : travelMode === 'walking' ? 5 : 15;
  const timeMn  = Math.round((distKm / speed) * 60);

  let thirdStat;
  if (travelMode === 'car') {
    thirdStat = { val: '₱' + (15 + distKm * 2).toFixed(0), lbl: 'Est. Fare' };
  } else {
    const cals = Math.round(distKm * (travelMode === 'walking' ? 65 : 40));
    thirdStat = { val: `~${cals}`, lbl: 'kcal' };
  }

  // Stops summary
  let stopsHtml = '';
  stops.filter(s => s.latlng).forEach((s, i) => {
    stopsHtml += `<div class="stop-step">
      <span class="stop-step-num">${i + 1}</span>
      <span>${esc(s.label || 'Stop ' + (i + 1))}</span>
    </div>`;
  });

  // Instructions (max 30)
  let instrHtml = '';
  const shown = route.instructions.slice(0, 30);
  shown.forEach(step => {
    instrHtml += `<div class="instruction-row">
      <span class="instruction-dot"></span>
      <span>${esc(step.text)}</span>
      <small>${step.distance > 1000 ? (step.distance / 1000).toFixed(1) + 'km' : Math.round(step.distance) + 'm'}</small>
    </div>`;
  });
  if (route.instructions.length > 30) {
    instrHtml += `<div class="instruction-row" style="justify-content:center;color:var(--ink-3)">
      <span>… and ${route.instructions.length - 30} more steps</span>
    </div>`;
  }

  const panel = document.getElementById('directions-panel');
  panel.innerHTML = `
    <div class="route-summary">
      <div class="route-dest">→ ${esc(getEnd().label || 'Destination')}</div>
      <div class="stats-row">
        <div class="stat-box"><span class="stat-val">${distKm.toFixed(1)}</span><span class="stat-lbl">km</span></div>
        <div class="stat-box"><span class="stat-val">${timeMn}</span><span class="stat-lbl">min</span></div>
        <div class="stat-box"><span class="stat-val">${thirdStat.val}</span><span class="stat-lbl">${thirdStat.lbl}</span></div>
      </div>
      <div class="stops-list">${stopsHtml}</div>
      <button class="listen-btn" onclick="speakDirections()">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="11,5 6,9 2,9 2,15 6,15 11,19 11,5"/><path d="M15.54,8.46a5,5,0,0,1,0,7.07"/><path d="M19.07,4.93a10,10,0,0,1,0,14.14"/></svg>
        Listen to directions
      </button>
      <div class="directions-label">Turn-by-turn</div>
      ${instrHtml}
    </div>`;
}

function calculateFromInputs() {
  const startVal = document.getElementById('start').value.trim();
  const endVal   = document.getElementById('end').value.trim();

  if (!startVal && !endVal) { showToast('Enter a start and destination first', 'error'); return; }

  let pending = 0;
  const done = () => { if (--pending === 0) tryDrawRoute(); };

  if (startVal) {
    pending++;
    geocoder.geocode(startVal, results => {
      if (results && results.length > 0) updateStop(getStart().id, results[0].center, results[0].name);
      done();
    });
  }
  if (endVal) {
    pending++;
    geocoder.geocode(endVal, results => {
      if (results && results.length > 0) updateStop(getEnd().id, results[0].center, results[0].name);
      done();
    });
  }
}

/* ── Search ─────────────────────────────────────────────────── */
function handleSearchKeypress(e) {
  if (e.key === 'Enter') performUnifiedSearch();
}

function performUnifiedSearch() {
  const query = document.getElementById('map-search-input').value.trim();
  if (!query) return;

  // Check branch names first
  const match = BRANCHES.find(b => b.name.toLowerCase().includes(query.toLowerCase()));
  if (match) {
    map.setView([match.lat, match.lng], 16);
    showBranchPopup(match);
    return;
  }

  // Fallback to geocoder
  geocoder.geocode(query, results => {
    if (results && results.length > 0) {
      const best = results[0];
      cleanupTempMarker();
      tempMarker = L.marker(best.center, { icon: ICON_BLUE }).addTo(map);
      const pseudo = { name: best.name, lat: best.center.lat, lng: best.center.lng };
      showLocationPopup(pseudo, tempMarker);
      map.setView(best.center, 16);
    } else {
      showToast('Location not found', 'error');
    }
  });
}

/* ── Quick branch list ──────────────────────────────────────── */
function renderBranchList() {
  const container = document.getElementById('branchList');
  if (!container) return;
  BRANCHES.forEach(b => {
    const item = document.createElement('div');
    item.className = 'branch-item';
    item.innerHTML = `
      <div class="branch-item-name">${esc(b.name)}</div>
      <div class="branch-item-meta">
        <span class="branch-hours-dot"></span>
        <span>${esc(b.hours)}</span>
        <span style="margin-left:4px;color:var(--ink-4)">·</span>
        <span>${esc(b.address)}</span>
      </div>`;
    item.onclick = () => {
      map.setView([b.lat, b.lng], 16);
      showBranchPopup(b);
      toggleBranchList(false);
    };
    container.appendChild(item);
  });
}

function toggleBranchList(forceState) {
  const list = document.getElementById('branchList');
  const btn  = document.getElementById('branchToggleBtn');
  const open = forceState !== undefined ? forceState : !list.classList.contains('open');
  list.classList.toggle('open', open);
  btn.classList.toggle('open', open);
}

/* ── Branch markers ─────────────────────────────────────────── */
function buildBranchPopup(b, simple = false) {
  if (simple) {
    return `<div class="loc-popup">
      <div class="loc-popup-header">
        <div class="loc-popup-name">${esc(b.name)}</div>
        <div class="loc-popup-coords">${esc(b.address)}</div>
      </div>
    </div>`;
  }

  return `<div class="branch-popup">
    <div class="branch-popup-head">
      <div class="branch-popup-name">${esc(b.name)}</div>
    </div>
    <div class="branch-popup-body">
      <div class="branch-popup-row">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
        ${esc(b.address)}
      </div>
      <div class="branch-popup-row">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 13.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 2.7h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 10.1a16 16 0 0 0 5.99 5.99l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
        <a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>
      </div>
      <div class="branch-popup-row">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>
        ${esc(b.hours)}
      </div>
    </div>
    <div class="branch-popup-actions">
      <button class="branch-action-btn" onclick="setAsStart('${esc(b.name).replace(/'/g,"\\'")}',${b.lat},${b.lng});map.closePopup()">Start</button>
      <button class="branch-action-btn" onclick="addAsStop('${esc(b.name).replace(/'/g,"\\'")}',${b.lat},${b.lng})">+ Stop</button>
      <button class="branch-action-btn primary" onclick="setAsDestination('${esc(b.name).replace(/'/g,"\\'")}',${b.lat},${b.lng});map.closePopup()">Destination</button>
    </div>
  </div>`;
}

function showBranchPopup(b) {
  if (!b.marker) {
    b.marker = L.marker([b.lat, b.lng], { icon: ICON_BLUE }).addTo(map);
    b.marker.on('click', () => showBranchPopup(b));
  }
  b.marker.bindPopup(buildBranchPopup(b), {
    className: 'branch-popup-wrapper',
    maxWidth: 300,
    closeButton: true,
  }).openPopup();
}

/* ── Location popup (for map click / search result) ─────────── */
function showLocationPopup(loc, marker) {
  const content = `<div class="loc-popup">
    <div class="loc-popup-header">
      <div class="loc-popup-name">${esc(loc.name)}</div>
      <div class="loc-popup-coords">${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}</div>
    </div>
    <div class="loc-popup-actions">
      <button class="loc-action" onclick="setAsStart('${esc(loc.name).replace(/'/g,"\\'")}',${loc.lat},${loc.lng})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="10,8 6,12 10,16"/><line x1="6" y1="12" x2="18" y2="12"/></svg>
        Set as start
      </button>
      <button class="loc-action" onclick="addAsStop('${esc(loc.name).replace(/'/g,"\\'")}',${loc.lat},${loc.lng})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add as waypoint
      </button>
      <button class="loc-action primary" onclick="setAsDestination('${esc(loc.name).replace(/'/g,"\\'")}',${loc.lat},${loc.lng})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
        Set as destination
      </button>
    </div>
  </div>`;
  marker.bindPopup(content, { maxWidth: 260, closeButton: true }).openPopup();
}

function cleanupTempMarker() {
  if (tempMarker && map.hasLayer(tempMarker)) {
    map.removeLayer(tempMarker);
    tempMarker = null;
  }
}

/* ── Route actions ──────────────────────────────────────────── */
function setAsStart(name, lat, lng) {
  updateStop(getStart().id, L.latLng(lat, lng), name);
  map.setView([lat, lng], 15);
  map.closePopup();
  showToast('Start set: ' + name, 'success');
}

function addAsStop(name, lat, lng) {
  const newStop = { id: nextId(), type: 'intermediate', latlng: L.latLng(lat, lng), label: name, marker: null };
  stops.splice(stops.length - 1, 0, newStop);
  newStop.marker = L.marker([lat, lng], { icon: ICON_AMBER }).addTo(map);
  renderStopList();
  tryDrawRoute();
  map.setView([lat, lng], 15);
  map.closePopup();
  showToast('Waypoint added: ' + name, 'success');
}

function setAsDestination(name, lat, lng) {
  updateStop(getEnd().id, L.latLng(lat, lng), name);
  map.setView([lat, lng], 15);
  map.closePopup();
  showToast('Destination set: ' + name, 'success');
}

function swapLocations() {
  const start = getStart();
  const end   = getEnd();
  if (!start.latlng || !end.latlng) { showToast('Set both start and destination first', 'error'); return; }
  const tmpLL = start.latlng, tmpLbl = start.label;
  updateStop(start.id, end.latlng, end.label);
  updateStop(end.id, tmpLL, tmpLbl);
  showToast('Locations swapped', 'success');
}

function findNearestBranch() {
  const start = getStart();
  if (!start.latlng) { showToast('Set a starting point first', 'error'); return; }
  let minDist = Infinity, closest = null;
  BRANCHES.forEach(b => {
    const d = start.latlng.distanceTo(L.latLng(b.lat, b.lng));
    if (d < minDist) { minDist = d; closest = b; }
  });
  if (closest) {
    updateStop(getEnd().id, L.latLng(closest.lat, closest.lng), closest.name);
    showToast('Nearest branch: ' + closest.name, 'success');
  }
}

function saveRoute() {
  const start = getStart();
  const end   = getEnd();
  if (!start.latlng || !end.latlng) { showToast('Set start and destination first', 'error'); return; }

  saveFavourite({
    from: start.label || 'Start',
    to:   end.label   || 'End',
    startLat: start.latlng.lat, startLng: start.latlng.lng,
    endLat:   end.latlng.lat,   endLng:   end.latlng.lng,
  });

  // Also persist to backend (if logged in + stop has coords)
  const routeStops = stops.filter(s => s.type === 'intermediate' && s.latlng);
  if (routeStops.length) {
    routeStops.forEach(s => saveStopToBackend(
      s.latlng.lat, s.latlng.lng, s.label || 'Stop',
      start.label || 'Start', end.label || 'End'
    ));
  } else {
    saveStopToBackend(
      end.latlng.lat, end.latlng.lng, end.label || 'Destination',
      start.label || 'Start', end.label || 'End'
    );
  }

  showToast('Route saved!', 'success');
}

async function saveStopToBackend(lat, lng, label, routeStart, routeEnd) {
  try {
    const fd = new FormData();
    fd.append('lat', lat);
    fd.append('lng', lng);
    fd.append('label', label);
    fd.append('route_start', routeStart);
    fd.append('route_end', routeEnd);
    fd.append('csrf_token', csrfToken);
    const res = await fetch('Backend/save_stop.php', { method: 'POST', body: fd, credentials: 'same-origin' });
    const data = await res.json();
    if (!data.success) console.warn('save_stop.php:', data.message);
  } catch (e) { console.error('saveStopToBackend:', e); }
}

function resetToDefault() {
  if (routingControl) { map.removeControl(routingControl); routingControl = null; }
  if (accuracyCircle) { map.removeLayer(accuracyCircle); accuracyCircle = null; }
  if (heatMapLayer) { map.removeLayer(heatMapLayer); heatMapLayer = null; }
  cleanupTempMarker();
  stopTracking();
  initStops();
  map.setView(FIXED_START, 13);
  document.getElementById('start').value = 'Foundation Central (10.6917, 122.5689)';
  document.getElementById('end').value   = '';
  document.getElementById('directions-panel').innerHTML = `
    <div class="empty-state">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity="0.3"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <p>Search or click the map to begin navigating</p>
    </div>`;
  renderFavourites();
  showToast('Map reset', 'success');
}

/* ── GPS / Tracking ─────────────────────────────────────────── */
function useMyLocation() {
  if (!navigator.geolocation) { showToast('Geolocation not supported', 'error'); return; }
  navigator.geolocation.getCurrentPosition(
    pos => {
      const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
      updateStop(getStart().id, ll, 'My Location');
      map.setView(ll, 15);
      showToast('Start set to your location', 'success');
    },
    err => showToast('Could not get location: ' + err.message, 'error'),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function toggleTracking() {
  isTracking ? stopTracking() : startTracking();
}

function startTracking() {
  if (!navigator.geolocation) { showToast('Geolocation not supported', 'error'); return; }
  isTracking = true;
  const btn = document.getElementById('trackBtn');
  if (btn) btn.classList.add('active');

  watchId = navigator.geolocation.watchPosition(
    pos => {
      const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
      updateStop(getStart().id, ll, 'My Live Location');
      map.setView(ll, 16);
      if (accuracyCircle) map.removeLayer(accuracyCircle);
      accuracyCircle = L.circle(ll, {
        radius: pos.coords.accuracy,
        color: '#17A05E', fillColor: '#17A05E', fillOpacity: .12, weight: 1,
      }).addTo(map);
    },
    err => { stopTracking(); showToast('Location error: ' + err.message, 'error'); },
    { enableHighAccuracy: true }
  );
}

function stopTracking() {
  if (watchId) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  isTracking = false;
  const btn = document.getElementById('trackBtn');
  if (btn) btn.classList.remove('active');
  if (accuracyCircle) { map.removeLayer(accuracyCircle); accuracyCircle = null; }
}

/* ── Heat map ───────────────────────────────────────────────── */
const HEAT_DATA = BRANCHES.map((b, i) => ({
  lat: b.lat, lng: b.lng,
  intensity: [0.9, 1.0, 0.6, 0.4, 0.5][i] || 0.5,
}));

function toggleHeatMap() {
  const btn = document.getElementById('heatBtn');
  if (heatMapLayer) {
    map.removeLayer(heatMapLayer);
    heatMapLayer = null;
    if (btn) btn.classList.remove('active');
    showToast('Heat map off');
  } else {
    heatMapLayer = L.layerGroup();
    HEAT_DATA.forEach(p => {
      L.circle([p.lat, p.lng], {
        radius: 600 + p.intensity * 900,
        fillColor: '#E53935',
        fillOpacity: p.intensity * 0.35,
        color: '#E53935',
        weight: 0,
      }).addTo(heatMapLayer);
    });
    heatMapLayer.addTo(map);
    if (btn) btn.classList.add('active');
    showToast('Heat map on');
  }
}

/* ── Custom markers ─────────────────────────────────────────── */
function enableCustomMarkerMode() {
  customMarkerMode = !customMarkerMode;
  const btn = document.getElementById('markerBtn');
  if (customMarkerMode) {
    map.getContainer().style.cursor = 'crosshair';
    if (btn) btn.classList.add('active');
    showToast('Click map to place a marker');
  } else {
    map.getContainer().style.cursor = '';
    if (btn) btn.classList.remove('active');
  }
}

/* ── Modal ──────────────────────────────────────────────────── */
function openModal(latlng, mode = 'stop') {
  pendingModalLatLng = latlng;
  pendingModalMode   = mode;

  const overlay    = document.getElementById('stop-modal-overlay');
  const titleEl    = document.getElementById('stop-modal-title');
  const coordsEl   = document.getElementById('stop-modal-coords');
  const inputEl    = document.getElementById('stop-label-input');
  const confirmBtn = document.getElementById('stop-modal-confirm-btn');

  titleEl.textContent     = mode === 'stop' ? 'Add a waypoint' : 'Name this marker';
  coordsEl.textContent    = `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
  inputEl.value           = '';
  inputEl.placeholder     = mode === 'stop' ? 'Waypoint label (optional)' : 'Marker name…';
  confirmBtn.onclick      = () => mode === 'stop' ? confirmAddStop() : confirmAddCustomMarker();

  overlay.classList.add('open');
  setTimeout(() => inputEl.focus(), 100);
}

function closeStopModal() {
  document.getElementById('stop-modal-overlay').classList.remove('open');
  pendingModalLatLng = null;
}

function confirmAddStop() {
  if (!pendingModalLatLng) { closeStopModal(); return; }
  const label  = document.getElementById('stop-label-input').value.trim() || 'Stop';
  const latlng = pendingModalLatLng;

  const newStop = {
    id: nextId(), type: 'intermediate',
    latlng, label,
    marker: L.marker(latlng, { icon: ICON_AMBER }).addTo(map),
  };
  stops.splice(stops.length - 1, 0, newStop);
  renderStopList();
  tryDrawRoute();
  saveStopToBackend(latlng.lat, latlng.lng, label);
  showToast('Waypoint added: ' + label, 'success');
  closeStopModal();
}

function confirmAddCustomMarker() {
  if (!pendingModalLatLng) { closeStopModal(); return; }
  const label  = document.getElementById('stop-label-input').value.trim() || 'My Marker';
  const latlng = pendingModalLatLng;

  const marker = L.marker(latlng, { icon: ICON_CUSTOM }).addTo(map);

  const popup = document.createElement('div');
  popup.className = 'loc-popup';
  popup.innerHTML = `<div class="loc-popup-header">
    <div class="loc-popup-name"></div>
    <div class="loc-popup-coords">${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}</div>
  </div>
  <div class="loc-popup-actions">
    <button class="loc-action" style="color:var(--red)" onclick="removeCustomMarker(${latlng.lat},${latlng.lng})">Remove marker</button>
  </div>`;
  // Use textContent for the name to prevent XSS
  popup.querySelector('.loc-popup-name').textContent = label;
  marker.bindPopup(popup);

  customMarkers.push({ label, lat: latlng.lat, lng: latlng.lng, marker });
  showToast('Marker placed: ' + label, 'success');
  closeStopModal();
}

function removeCustomMarker(lat, lng) {
  const idx = customMarkers.findIndex(m => m.lat === lat && m.lng === lng);
  if (idx !== -1) {
    map.removeLayer(customMarkers[idx].marker);
    customMarkers.splice(idx, 1);
    map.closePopup();
    showToast('Marker removed');
  }
}

/* ── Map event handlers ─────────────────────────────────────── */
map.on('click', e => {
  if (customMarkerMode) {
    openModal(e.latlng, 'marker');
    customMarkerMode = false;
    map.getContainer().style.cursor = '';
    const btn = document.getElementById('markerBtn');
    if (btn) btn.classList.remove('active');
    return;
  }

  cleanupTempMarker();
  map.closePopup();

  const latlng = e.latlng;
  const label  = `${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}`;

  tempMarker = L.marker(latlng, { icon: ICON_RED }).addTo(map);
  showLocationPopup({ name: `Location (${label})`, lat: latlng.lat, lng: latlng.lng }, tempMarker);
});

map.on('contextmenu', e => {
  cleanupTempMarker();
  const latlng = e.latlng;
  const label  = `${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}`;

  tempMarker = L.marker(latlng, { icon: ICON_GREEN }).addTo(map);
  showLocationPopup({ name: `Location (${label})`, lat: latlng.lat, lng: latlng.lng }, tempMarker);
});

/* ── Voice ──────────────────────────────────────────────────── */
function speakDirections() {
  const items = document.querySelectorAll('.instruction-row span:nth-child(2)');
  const text  = Array.from(items).map(i => i.textContent).join('. ');
  if (!text) { showToast('No directions to speak', 'error'); return; }
  const utt  = new SpeechSynthesisUtterance(text);
  utt.rate   = 0.9;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utt);
  showToast('Reading directions aloud');
}

/* ── Favourites ─────────────────────────────────────────────── */
function getFavourites() {
  try { return JSON.parse(localStorage.getItem('lb_favourites') || '[]'); }
  catch { return []; }
}

function saveFavourite(route) {
  const favs = getFavourites();
  const exists = favs.some(f => f.from === route.from && f.to === route.to);
  if (!exists) {
    favs.unshift(route);
    if (favs.length > 10) favs.pop();
    localStorage.setItem('lb_favourites', JSON.stringify(favs));
  }
  renderFavourites();
}

function loadFavourite(i) {
  const fav = getFavourites()[i];
  if (!fav) return;
  updateStop(getStart().id, L.latLng(fav.startLat, fav.startLng), fav.from);
  updateStop(getEnd().id,   L.latLng(fav.endLat,   fav.endLng),   fav.to);
  map.setView([fav.startLat, fav.startLng], 13);
  showToast(`Route loaded: ${fav.from} → ${fav.to}`, 'success');
}

function removeFavourite(i) {
  const favs = getFavourites();
  favs.splice(i, 1);
  localStorage.setItem('lb_favourites', JSON.stringify(favs));
  renderFavourites();
}

function renderFavourites() {
  const container = document.getElementById('favoritesList');
  if (!container) return;
  const favs = getFavourites();
  if (!favs.length) { container.innerHTML = ''; return; }

  let html = `<div class="favs-section">
    <div class="favs-label">Saved routes</div>`;
  favs.forEach((f, i) => {
    html += `<div class="fav-row">
      <div class="fav-route">
        <strong>${esc(f.to)}</strong>
        <span>from ${esc(f.from)}</span>
      </div>
      <button class="fav-go" onclick="loadFavourite(${i})">Go</button>
      <button class="fav-del" onclick="removeFavourite(${i})" title="Remove">×</button>
    </div>`;
  });
  html += '</div>';
  container.innerHTML = html;
}

/* ── Theme ──────────────────────────────────────────────────── */
function applyTheme(theme) {
  document.body.classList.toggle('dark', theme === 'dark');

  const moonIcon = document.querySelector('.icon-moon');
  const sunIcon  = document.querySelector('.icon-sun');
  if (moonIcon) moonIcon.style.display = theme === 'dark' ? 'none' : '';
  if (sunIcon)  sunIcon.style.display  = theme === 'dark' ? '' : 'none';

  if (theme === 'dark') {
    if (!map.hasLayer(tileDark)) { map.removeLayer(tileStreet); map.addLayer(tileDark); }
  } else {
    if (!map.hasLayer(tileStreet)) { map.removeLayer(tileDark); map.addLayer(tileStreet); }
  }
}

/* ── Authentication ─────────────────────────────────────────── */
async function handleLogin() {
  const empId    = document.getElementById('username').value.trim();
  const pass     = document.getElementById('password').value;
  const errorEl  = document.getElementById('login-error');
  const btn      = document.querySelector('.btn-login');

  errorEl.classList.remove('visible');

  if (!empId || !pass) {
    errorEl.textContent = 'Please enter your Employee ID and Access Key.';
    errorEl.classList.add('visible');
    return;
  }

  const btnText = btn.querySelector('.btn-login-text');
  btnText.textContent = 'Authenticating…';
  btn.disabled = true;

  const fd = new FormData();
  fd.append('employee_id', empId);
  fd.append('password',    pass);
  fd.append('csrf_token',  csrfToken);

  try {
    const res  = await fetch('Backend/login.php', { method: 'POST', body: fd, credentials: 'same-origin' });
    const data = await res.json();

    if (data.success) {
      if (data.csrf_token) csrfToken = data.csrf_token;
      isLoggedIn = true;

      document.getElementById('login-overlay').style.display = 'none';
      const shell = document.getElementById('app-shell');
      shell.classList.add('visible');

      // Update topbar meta
      const metaEl = document.getElementById('topbar-meta');
      if (metaEl) {
        metaEl.innerHTML = `<div class="meta-pill">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          ${esc(empId)}
        </div>`;
      }

      setTimeout(() => map.invalidateSize(), 200);
      renderFavourites();
    } else {
      errorEl.textContent = data.message || 'Invalid credentials.';
      errorEl.classList.add('visible');
    }
  } catch {
    errorEl.textContent = 'Connection error. Please try again.';
    errorEl.classList.add('visible');
  } finally {
    btnText.textContent = 'Authenticate';
    btn.disabled = false;
  }
}

async function handleLogout() {
  if (!confirm('Are you sure you want to log out?')) return;
  try {
    await fetch('Backend/logout.php', { method: 'POST', credentials: 'same-origin' });
  } catch { /* ignore */ }
  window.location.reload();
}

/* ── Add branch markers to map ──────────────────────────────── */
function initBranchMarkers() {
  BRANCHES.forEach(b => {
    const marker = L.marker([b.lat, b.lng], { icon: ICON_BLUE }).addTo(map);
    b.marker = marker;
    marker.on('click', () => showBranchPopup(b));
  });
}

/* ── DOMContentLoaded bootstrap ─────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {

  // 1. Fetch CSRF token
  fetch('Backend/csrf_token.php', { credentials: 'same-origin' })
    .then(r => r.json())
    .then(d => { if (d.csrf_token) csrfToken = d.csrf_token; })
    .catch(() => {});

  // 2. Session expiry guard (re-check on tab focus)
  document.addEventListener('visibilitychange', () => {
    if (!isLoggedIn || document.hidden) return;
    fetch('Backend/session_check.php', { credentials: 'same-origin' })
      .then(r => r.json())
      .then(d => {
        if (!d.authenticated) {
          showToast('Session expired — please log in again', 'error', 4000);
          setTimeout(() => window.location.reload(), 2500);
        }
      })
      .catch(() => {});
  });

  // 3. Init map state
  initStops();
  initBranchMarkers();
  renderBranchList();
  renderFavourites();

  // 4. Theme
  const savedTheme = localStorage.getItem('lb_theme') || 'light';
  applyTheme(savedTheme);

  document.getElementById('themeToggle').addEventListener('click', () => {
    const next = document.body.classList.contains('dark') ? 'light' : 'dark';
    localStorage.setItem('lb_theme', next);
    applyTheme(next);
  });

  // 5. Enter key in login
  document.getElementById('password').addEventListener('keydown', e => {
    if (e.key === 'Enter') handleLogin();
  });

  // 6. Modal close on overlay click
  document.getElementById('stop-modal-overlay').addEventListener('click', e => {
    if (e.target.id === 'stop-modal-overlay') closeStopModal();
  });

  // 7. Keyboard shortcut X → add waypoint (only when logged in, not in input)
  document.addEventListener('keydown', e => {
    if (!isLoggedIn) return;
    const tag = document.activeElement?.tagName || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'x' || e.key === 'X') {
      addStopField();
      showToast('Waypoint field added');
    }
  });

  // 8. Close branch list when clicking outside
  document.addEventListener('click', e => {
    const list    = document.getElementById('branchList');
    const toggleBtn = document.getElementById('branchToggleBtn');
    if (list && toggleBtn && !toggleBtn.contains(e.target) && !list.contains(e.target)) {
      list.classList.remove('open');
      toggleBtn.classList.remove('open');
    }
  });
});