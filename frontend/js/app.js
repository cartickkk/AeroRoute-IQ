// Global Instant Logout Handler (never blocked by offline/Supabase network timeouts)
window.handleOperatorLogout = function handleOperatorLogout() {
  try {
    sessionStorage.removeItem('aeroroute_demo_mode');
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
        localStorage.removeItem(key);
      }
    });
  } catch (e) {
    console.warn('Storage cleanup notice:', e);
  }

  const client = window.supabaseClient || window.supabase;
  if (client && client.auth && typeof client.auth.signOut === 'function') {
    Promise.resolve().then(() => client.auth.signOut({ scope: 'local' })).catch(() => {});
  }

  window.location.href = 'login.html';
};

// Auth Guard: Verify Supabase Session or Offline Judge Demo Mode
async function checkAuthSession() {
  if (sessionStorage.getItem('aeroroute_demo_mode') === 'true') {
    return;
  }

  const client = window.supabaseClient || window.supabase;
  if (client && client.auth) {
    try {
      const { data: { session } } = await client.auth.getSession();
      if (!session) {
        window.location.replace('login.html');
      }
    } catch (err) {
      console.warn('Auth guard verification bypassed:', err);
    }
  }
}
checkAuthSession();

// Ventilation Rates & Vehicle Infiltration Filter Factors
const RESPIRATION_MODES = {
  pedestrian: { label: 'Pedestrian', ventilationLpm: 28, filterFactor: 1.0 },
  cyclist: { label: 'Cyclist', ventilationLpm: 45, filterFactor: 1.0 },
  vehicle: { label: 'Closed Car / EV', ventilationLpm: 12, filterFactor: 0.35 }
};

let lastComputedRoutes = null;
let liveWindTelemetry = null;

function updateGeoJsonBadge(count) {
  const badge = document.getElementById('geojsonStoreBadge');
  if (badge) {
    badge.textContent = `${count} GEOJSON`;
  }
}

async function refreshCityTelemetry(cityKey) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey] || window.CONFIG?.CITIES?.bhopal;
  if (!cityCfg || typeof API === 'undefined' || !API.getLiveTelemetry) return;

  try {
    const telemetry = await API.getLiveTelemetry(cityCfg.center[0], cityCfg.center[1]);
    if (telemetry) {
      const cityAqiEl = document.getElementById('cityAqiDisplay');
      const cityPmEl = document.getElementById('cityPmDisplay');
      const hotspotEl = document.getElementById('hotspotCountDisplay');

      if (cityAqiEl) {
        cityAqiEl.className = `ribbon-val ${telemetry.statusClass}`;
        cityAqiEl.innerText = `${telemetry.cityAqi} • ${telemetry.statusLabel}`;
      }
      if (cityPmEl) cityPmEl.innerText = `${telemetry.peakPm25} µg/m³`;
      if (hotspotEl) hotspotEl.innerText = `${cityCfg.hotspots.length} Active (${telemetry.source})`;

      liveWindTelemetry = telemetry.wind;
      const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
      if (typeof updateWindVector === 'function') {
        updateWindVector(telemetry.wind, currentHr);
      }
    }
  } catch (err) {
    console.warn('Failed to load live telemetry metrics:', err);
  }
}

async function applyCitySelection(cityKey) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey];
  if (!cityCfg) return;

  window.CONFIG.ACTIVE_CITY = cityKey;
  window.CONFIG.DEFAULT_CENTER = cityCfg.center;
  window.CONFIG.DEFAULT_ZOOM = cityCfg.zoom;
  window.CONFIG.INITIAL_HOTSPOTS = cityCfg.hotspots;
  window.CONFIG.GREEN_BUFFERS = cityCfg.greenBuffers;

  const originSelect = document.getElementById('originSelect');
  const destSelect = document.getElementById('destSelect');

  if (originSelect) {
    originSelect.innerHTML = cityCfg.origins
      .map(o => `<option value="${o.value}" ${o.value === cityCfg.defaultOrigin ? 'selected' : ''}>${o.label}</option>`)
      .join('');
  }
  if (destSelect) {
    destSelect.innerHTML = cityCfg.destinations
      .map(d => `<option value="${d.value}" ${d.value === cityCfg.defaultDest ? 'selected' : ''}>${d.label}</option>`)
      .join('');
  }

  const ecoTextEl = document.getElementById('ecoBufferSummaryText');
  if (ecoTextEl && cityCfg.ecoSummary) {
    ecoTextEl.innerHTML = cityCfg.ecoSummary;
  }

  const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
  if (typeof switchMapCity === 'function') {
    switchMapCity(cityKey, currentHr);
  }

  await refreshCityTelemetry(cityKey);
}

function updateHealthImpactCard(fastest, green, modeKey = 'pedestrian') {
  if (!fastest || !green) return;
  lastComputedRoutes = { fastest, green };

  const mode = RESPIRATION_MODES[modeKey] || RESPIRATION_MODES.pedestrian;
  const ventRate = mode.ventilationLpm;
  const filter = mode.filterFactor;

  const pmFastest = (fastest.meanAqi || 200) * 0.75;
  const pmGreen = (green.meanAqi || 100) * 0.75;

  const durationFastest = fastest.durationMin || 18;
  const durationGreen = green.durationMin || 21;

  const fastestDoseUg = (pmFastest * (ventRate / 1000) * durationFastest * filter).toFixed(1);
  const greenDoseUg = (pmGreen * (ventRate / 1000) * durationGreen * filter).toFixed(1);

  const avertedUg = Math.max(0, (fastestDoseUg - greenDoseUg)).toFixed(1);
  const fastestCigs = (fastestDoseUg / 22).toFixed(1);
  const greenCigs = (greenDoseUg / 22).toFixed(1);
  const cigarettesSaved = (avertedUg / 22).toFixed(1);

  const ventEl = document.getElementById('ventilationRateVal');
  const avertedEl = document.getElementById('pmAvertedVal');
  const equivTextEl = document.getElementById('cigaretteEquivText');

  const fastestDosageEl = document.getElementById('fastestDosage');
  const fastestCigEl = document.getElementById('fastestCigarettes');
  const greenDosageEl = document.getElementById('greenDosage');
  const greenCigEl = document.getElementById('greenCigarettes');

  if (ventEl) ventEl.textContent = `${ventRate} L/min`;
  if (avertedEl) avertedEl.textContent = `${avertedUg} µg`;

  if (fastestDosageEl) fastestDosageEl.innerText = `Inhaled: ${fastestDoseUg} µg`;
  if (fastestCigEl) fastestCigEl.innerText = `≈ ${fastestCigs} cigarettes`;

  const percentReduction = Math.round(((fastestDoseUg - greenDoseUg) / (fastestDoseUg || 1)) * 100);
  if (greenDosageEl) greenDosageEl.innerText = `-${Math.max(0, percentReduction)}% Inhalation`;
  if (greenCigEl) greenCigEl.innerText = `≈ ${greenCigs} cigarettes`;

  if (equivTextEl) {
    equivTextEl.innerHTML = `Choosing <b>AeroRoute</b> prevents inhaling an estimated <b>${avertedUg} µg</b> of toxic PM<sub>2.5</sub>, equivalent to smoking <b>${cigarettesSaved} fewer cigarettes</b>.`;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Initialize Map immediately
  if (typeof initMap === 'function') {
    initMap();
  }

  // 1b. Wire Organized Sidebar Workspace Tabs
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-tab');
      tabButtons.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      tabPanes.forEach(pane => pane.classList.remove('active'));

      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const targetPane = document.getElementById(targetId);
      if (targetPane) targetPane.classList.add('active');
    });
  });

  // 2a. Multi-City Switcher
  const citySelector = document.getElementById('citySelector');
  if (citySelector) {
    citySelector.addEventListener('change', async (e) => {
      await applyCitySelection(e.target.value);
    });
  }

  // 2b. Operator Logout
  const btnLogout = document.getElementById('btnLogout');
  if (btnLogout) {
    btnLogout.addEventListener('click', (e) => {
      e.preventDefault();
      window.handleOperatorLogout();
    });
  }

  // 2c. Commuter Mode Selector Change Listener
  const modeSelector = document.getElementById('commuterMode');
  if (modeSelector) {
    modeSelector.addEventListener('change', (e) => {
      const selectedMode = e.target.value;
      if (lastComputedRoutes) {
        updateHealthImpactCard(lastComputedRoutes.fastest, lastComputedRoutes.green, selectedMode);
      }
    });
  }

  // 2d. Click-to-Route Mode Button
  const btnToggleClick = document.getElementById('btnToggleClickRoute');
  if (btnToggleClick) {
    btnToggleClick.addEventListener('click', () => {
      if (typeof toggleClickToRoute === 'function') {
        toggleClickToRoute();
      }
    });
  }

  // 2e. Compute Clean Route Button
  const btnCompute = document.getElementById('btnComputeRoutes');
  if (btnCompute) {
    btnCompute.addEventListener('click', async () => {
      btnCompute.disabled = true;
      btnCompute.innerHTML = '<span>Computing cleanest corridor...</span>';

      const origin = document.getElementById('originSelect')?.value || 'bhopal_station';
      const dest = document.getElementById('destSelect')?.value || 'sirt_bhopal';
      const mode = document.getElementById('commuterMode')?.value || 'pedestrian';

      try {
        const result = await API.computeRoutes(origin, dest, mode);
        if (typeof renderRoutes === 'function') {
          renderRoutes(result.fastest, result.green);
        }

        const fastestTimeEl = document.getElementById('fastestTime');
        const fastestAqiEl = document.getElementById('fastestAqi');
        const greenTimeEl = document.getElementById('greenTime');
        const greenAqiEl = document.getElementById('greenAqi');

        if (fastestTimeEl) fastestTimeEl.innerText = `${result.fastest.durationMin} min`;
        if (fastestAqiEl) fastestAqiEl.innerText = result.fastest.meanAqi;
        if (greenTimeEl) greenTimeEl.innerText = `${result.green.durationMin} min`;
        if (greenAqiEl) greenAqiEl.innerText = result.green.meanAqi;

        updateHealthImpactCard(result.fastest, result.green, mode);
      } catch (err) {
        console.error('Route computation failed:', err);
      } finally {
        btnCompute.disabled = false;
        btnCompute.innerHTML = `<span>Compute Clean Route</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;
      }
    });
  }

  // 2f-1. Incident Pin on Map Button
  const btnPickIncident = document.getElementById('btnPickIncidentLocation');
  if (btnPickIncident) {
    btnPickIncident.addEventListener('click', () => {
      if (typeof toggleIncidentPinMode === 'function') {
        toggleIncidentPinMode();
      }
    });
  }

  // 2f-2. Report Incident Button
  const btnReport = document.getElementById('btnReportIncident');
  if (btnReport) {
    btnReport.addEventListener('click', async (e) => {
      e.preventDefault();
      const activeCity = window.CONFIG?.ACTIVE_CITY || 'bhopal';
      const target = (typeof getTargetIncidentCoords === 'function')
        ? getTargetIncidentCoords()
        : { lat: CONFIG.DEFAULT_CENTER[0], lng: CONFIG.DEFAULT_CENTER[1] };

      const select = document.getElementById('incidentType');
      const rawType = select ? select.value : 'Open Municipal Waste Burning';
      const theme = (typeof API !== 'undefined' && API.getIncidentTheme)
        ? API.getIncidentTheme(rawType)
        : { color: '#f97316', label: 'Orange Broadcast Zone' };

      const locationStr = `${target.lat.toFixed(4)}° N, ${target.lng.toFixed(4)}° E (${activeCity.toUpperCase()})`;
      const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

      const originalText = btnReport.textContent;
      btnReport.disabled = true;
      btnReport.textContent = 'Deploying Color Zone & Alert...';

      let savedResult = null;
      if (typeof API !== 'undefined' && API.saveIncidentGeoJson) {
        savedResult = await API.saveIncidentGeoJson(target.lat, target.lng, rawType, activeCity);
        updateGeoJsonBadge(savedResult.collection.features.length);
        if (typeof addIncidentGeoJsonFeature === 'function') {
          addIncidentGeoJsonFeature(savedResult.feature, true);
        }
      } else if (typeof addIncidentMarker === 'function') {
        addIncidentMarker(target, rawType);
      }

      if (typeof clearIncidentTargetPin === 'function') {
        clearIncidentTargetPin();
      }

      try {
        const webhookUrl = window.CONFIG?.MAKE_WEBHOOK_URL;
        if (!webhookUrl) {
          throw new Error('MAKE_WEBHOOK_URL not configured in config.js');
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);

        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            incidentType: rawType,
            broadcastZone: theme.label,
            zoneColor: theme.color,
            location: locationStr,
            timestamp: timeStr,
            geojson: savedResult?.feature || null
          })
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(`Webhook returned HTTP status ${response.status}`);
        }

        alert(`🚨 Color-Coded Incident Broadcast Sent!\n\nHazard: ${rawType}\nZone Marker: ${theme.label}\nLocation: ${locationStr}\n\nAutomated dispatch sent to Telegram channel.`);
      } catch (err) {
        console.warn('Make.com Webhook notice:', err.message);
        alert(`✅ Color-Coded Incident Zone Deployed!\n\nHazard: ${rawType}\nZone Marker: ${theme.label}\nLocation: ${locationStr}\nPersisted in Spatial GeoJSON Store.`);
      } finally {
        btnReport.disabled = false;
        btnReport.textContent = originalText;
      }
    });
  }

  // 2g. Export GeoJSON FeatureCollection Button
  const btnExportGeoJson = document.getElementById('btnExportGeoJson');
  if (btnExportGeoJson) {
    btnExportGeoJson.addEventListener('click', () => {
      if (typeof API === 'undefined' || !API.getLocalGeoJsonCollection) return;
      const collection = API.getLocalGeoJsonCollection();
      const blob = new Blob([JSON.stringify(collection, null, 2)], { type: 'application/geo+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aeroroute_incidents_${new Date().toISOString().slice(0, 10)}.geojson`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  // 2h. Clear Stored Incidents Button
  const btnClearIncidents = document.getElementById('btnClearIncidents');
  if (btnClearIncidents) {
    btnClearIncidents.addEventListener('click', () => {
      if (typeof API !== 'undefined' && API.clearStoredIncidents) {
        API.clearStoredIncidents();
      }
      if (typeof clearIncidentMarkers === 'function') {
        clearIncidentMarkers();
      }
      updateGeoJsonBadge(0);
    });
  }

  // 2i. Municipal Green Buffer Layer Toggle
  const toggleBuffers = document.getElementById('toggleGreenBuffers');
  if (toggleBuffers) {
    toggleBuffers.addEventListener('change', (e) => {
      if (typeof renderGreenBuffers === 'function') {
        renderGreenBuffers(e.target.checked);
      }
    });
  }

  // 2j. Urban Planner Simulate New Eco-Buffer Buttons
  const btnSimEco = document.getElementById('btnSimulateEcoBuffer');
  if (btnSimEco) {
    btnSimEco.addEventListener('click', () => {
      if (typeof toggleEcoPlannerMode === 'function') {
        toggleEcoPlannerMode();
      }
    });
  }

  const btnResetEco = document.getElementById('btnResetSimulatedBuffers');
  if (btnResetEco) {
    btnResetEco.addEventListener('click', () => {
      if (typeof resetSimulatedEcoBuffers === 'function') {
        resetSimulatedEcoBuffers();
      }
    });
  }

  // 2k. 3-Hour Forecast Slider with Live Vector Plume Dispersion
  const slider = document.getElementById('timeForecastSlider');
  const sliderLabel = document.getElementById('forecastHourLabel');

  if (slider && sliderLabel) {
    slider.addEventListener('input', (e) => {
      const hr = parseInt(e.target.value);
      sliderLabel.innerText = hr === 0 ? 'Now (T+0)' : `T+${hr} Hours`;

      if (typeof updateWindVector === 'function') {
        updateWindVector(liveWindTelemetry, hr);
      }
    });
  }

  // 3. Hydrate Persisted Spatial GeoJSON Incidents onto Map
  try {
    if (typeof API !== 'undefined' && API.loadStoredIncidentsGeoJson) {
      const storedCollection = await API.loadStoredIncidentsGeoJson();
      if (typeof renderIncidentGeoJsonLayer === 'function') {
        renderIncidentGeoJsonLayer(storedCollection);
      }
      updateGeoJsonBadge(storedCollection.features.length);
    }
  } catch (err) {
    console.warn('GeoJSON hydration notice:', err);
  }

  // 4. Load Live Weather & Air Quality Telemetry for initial city
  await refreshCityTelemetry(window.CONFIG?.ACTIVE_CITY || 'bhopal');
});