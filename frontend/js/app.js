// Global Instant Logout Handler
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

const RESPIRATION_MODES = {
  pedestrian: { label: 'Pedestrian', ventilationLpm: 28, filterFactor: 1.0, minPerKm: 9.5 },
  cyclist: { label: 'Cyclist', ventilationLpm: 45, filterFactor: 1.0, minPerKm: 3.8 },
  motorbike: { label: 'Motorbike', ventilationLpm: 32, filterFactor: 1.0, minPerKm: 1.95 },
  vehicle: { label: 'Closed Car / EV', ventilationLpm: 12, filterFactor: 0.35, minPerKm: 2.2 }
};

let lastComputedRoutes = null;
let hourlyWindForecast = [];
let selectedOriginPlace = null;
let selectedDestPlace = null;
let liveGpsPulseMarker = null;

function getMakeWebhookUrl() {
  const candidate = (
    window.CONFIG?.MAKE_WEBHOOK_URL ||
    window.AEROROUTE_MAKE_WEBHOOK_URL ||
    ''
  ).trim();
  if (!candidate || candidate.includes('YOUR_ACTUAL_WEBHOOK_ID') || candidate.includes('YOUR_WEBHOOK_ID_HERE')) {
    return '';
  }
  return candidate;
}

function updateGeoJsonBadge(count) {
  const badge = document.getElementById('geojsonStoreBadge');
  if (badge) {
    badge.textContent = `${count} GEOJSON`;
  }
}

function recalculateCurrentRouteExposure() {
  if (!lastComputedRoutes || typeof computePathMeanAqi !== 'function') return;
  const { fastest, green } = lastComputedRoutes;
  const mode = document.getElementById('commuterMode')?.value || 'pedestrian';

  const updatedFastestAqi = computePathMeanAqi(fastest.path, false);
  const rawGreenAqi = computePathMeanAqi(green.path, true);
  const updatedGreenAqi = Math.max(38, Math.min(updatedFastestAqi - 20, rawGreenAqi));

  const updatedFastest = { ...fastest, meanAqi: updatedFastestAqi };
  const updatedGreen = { ...green, meanAqi: updatedGreenAqi };

  updateHealthImpactCard(updatedFastest, updatedGreen, mode);
}

async function refreshCityTelemetry(cityKey) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey] || window.CONFIG?.CITIES?.bhopal;
  if (!cityCfg || typeof API === 'undefined' || !API.getLiveCityForecast) return;

  try {
    const forecast = await API.getLiveCityForecast(cityKey);
    if (forecast) {
      const cityAqiEl = document.getElementById('cityAqiDisplay');
      const cityPmEl = document.getElementById('cityPmDisplay');
      const hotspotEl = document.getElementById('hotspotCountDisplay');

      if (cityAqiEl) {
        cityAqiEl.className = `ribbon-val ${forecast.statusClass}`;
        cityAqiEl.innerText = `${forecast.cityAqi} • ${forecast.statusLabel}`;
      }
      if (cityPmEl) cityPmEl.innerText = `${forecast.peakPm25} µg/m³`;
      if (hotspotEl) hotspotEl.innerText = `${forecast.hotspots.length} Active (${forecast.source})`;

      window.CONFIG.INITIAL_HOTSPOTS = forecast.hotspots;
      hourlyWindForecast = forecast.hourlyWinds || [forecast.wind];

      const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
      const activeWind = hourlyWindForecast[currentHr] || forecast.wind;
      if (typeof updateWindVector === 'function') {
        updateWindVector(activeWind, currentHr);
      }
    }
  } catch (err) {
    console.warn('Failed to load live city forecast metrics:', err);
  }
}

function setSearchPlace(type, placeObj) {
  if (type === 'origin') {
    selectedOriginPlace = placeObj;
    const input = document.getElementById('originSearchInput');
    if (input) input.value = placeObj.name;
  } else {
    selectedDestPlace = placeObj;
    const input = document.getElementById('destSearchInput');
    if (input) input.value = placeObj.name;
  }
}

function renderAutocompleteList(dropdownEl, items, onSelect) {
  if (!dropdownEl) return;
  if (!items || items.length === 0) {
    dropdownEl.classList.remove('open');
    dropdownEl.innerHTML = '';
    return;
  }

  dropdownEl.innerHTML = items
    .map(
      (item, idx) => `
      <div class="ac-item" data-idx="${idx}">
        <div class="ac-item-title">
          <span>📍 ${item.name}</span>
          <span class="ac-badge">${item.tag || 'Area'}</span>
        </div>
        <span class="ac-item-sub">${item.area || ''}</span>
      </div>
    `
    )
    .join('');

  dropdownEl.classList.add('open');

  dropdownEl.querySelectorAll('.ac-item').forEach(el => {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const idx = parseInt(el.getAttribute('data-idx'), 10);
      if (items[idx]) {
        onSelect(items[idx]);
      }
      dropdownEl.classList.remove('open');
    });
  });
}

function wireLocationAutocomplete(inputId, dropdownId, type) {
  const input = document.getElementById(inputId);
  const dropdown = document.getElementById(dropdownId);
  if (!input || !dropdown) return;

  let debounceTimer = null;

  const triggerSearch = async (query) => {
    const activeCity = window.CONFIG?.ACTIVE_CITY || 'bhopal';
    const results = typeof API.searchCityPlaces === 'function'
      ? await API.searchCityPlaces(query, activeCity)
      : [];
    renderAutocompleteList(dropdown, results, async (chosen) => {
      setSearchPlace(type, chosen);
      if (selectedOriginPlace && selectedDestPlace) {
        await runRouteCalculation();
      }
    });
  };

  input.addEventListener('focus', () => {
    triggerSearch('');
  });

  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      triggerSearch(input.value);
    }, 220);
  });

  input.addEventListener('blur', () => {
    setTimeout(() => dropdown.classList.remove('open'), 180);
  });
}

async function fetchLiveUserLocation() {
  const btnGps = document.getElementById('btnFetchLiveLocation');
  const originInput = document.getElementById('originSearchInput');

  if (!navigator.geolocation) {
    alert('Geolocation is not supported by your browser.');
    return;
  }

  if (btnGps) {
    btnGps.disabled = true;
    btnGps.textContent = '📡 Locating...';
  }
  if (originInput) {
    originInput.value = 'Fetching live GPS location...';
  }

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;

      const label = typeof API.reverseGeocodeCoords === 'function'
        ? await API.reverseGeocodeCoords(lat, lng)
        : `My Live Location (${lat.toFixed(4)}°, ${lng.toFixed(4)}°)`;

      const gpsPlace = {
        name: `📍 ${label}`,
        area: 'Live GPS Coordinates',
        coords: [lat, lng],
        tag: 'GPS'
      };
      setSearchPlace('origin', gpsPlace);

      const distToMumbai = Math.hypot(lat - 19.1045, lng - 72.8980);
      const distToBhopal = Math.hypot(lat - 23.2465, lng - 77.4185);
      const citySelect = document.getElementById('citySelector');
      if (distToMumbai < 0.45 && window.CONFIG?.ACTIVE_CITY !== 'mumbai') {
        if (citySelect) citySelect.value = 'mumbai';
        await applyCitySelection('mumbai', true);
      } else if (distToBhopal < 0.45 && window.CONFIG?.ACTIVE_CITY !== 'bhopal') {
        if (citySelect) citySelect.value = 'bhopal';
        await applyCitySelection('bhopal', true);
      }

      if (typeof mapInstance !== 'undefined' && mapInstance) {
        if (liveGpsPulseMarker && mapInstance.hasLayer(liveGpsPulseMarker)) {
          mapInstance.removeLayer(liveGpsPulseMarker);
        }
        mapInstance.invalidateSize(true);
        mapInstance.setView([lat, lng], 15, { animate: true });
        setTimeout(() => mapInstance.invalidateSize(true), 350);

        liveGpsPulseMarker = L.circleMarker([lat, lng], {
          radius: 9,
          fillColor: '#3b82f6',
          color: '#ffffff',
          weight: 3,
          fillOpacity: 1
        })
          .addTo(mapInstance)
          .bindPopup(`<b>📡 Your Live GPS Location</b><br/>${label}`)
          .openPopup();
      }

      if (btnGps) {
        btnGps.disabled = false;
        btnGps.textContent = '🎯 GPS';
      }

      if (selectedOriginPlace && selectedDestPlace) {
        await runRouteCalculation();
      }
    },
    (err) => {
      console.warn('GPS fetch error:', err.message);
      alert('Unable to access GPS. Please allow Location permission in your browser address bar and try again.');
      if (btnGps) {
        btnGps.disabled = false;
        btnGps.textContent = '🎯 GPS';
      }
      if (selectedOriginPlace && originInput) {
        originInput.value = selectedOriginPlace.name;
      }
    },
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
  );
}

async function applyCitySelection(cityKey, preserveOrigin = false) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey];
  if (!cityCfg) return;

  window.CONFIG.ACTIVE_CITY = cityKey;
  window.CONFIG.DEFAULT_CENTER = cityCfg.center;
  window.CONFIG.DEFAULT_ZOOM = cityCfg.zoom;
  window.CONFIG.INITIAL_HOTSPOTS = cityCfg.hotspots;
  window.CONFIG.GREEN_BUFFERS = cityCfg.greenBuffers;

  if (!preserveOrigin && cityCfg.defaultOrigin) {
    setSearchPlace('origin', cityCfg.defaultOrigin);
  }
  if (cityCfg.defaultDest) {
    setSearchPlace('dest', cityCfg.defaultDest);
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
  await runRouteCalculation();
}

function updateHealthImpactCard(fastest, green, modeKey = 'pedestrian') {
  if (!fastest || !green) return;
  lastComputedRoutes = { fastest, green };

  const mode = RESPIRATION_MODES[modeKey] || RESPIRATION_MODES.pedestrian;
  const ventRate = mode.ventilationLpm;
  const filter = mode.filterFactor;

  const durationFastest = fastest.durationMin || Math.max(3, Math.round((fastest.distanceKm || 3) * mode.minPerKm));
  const durationGreen = green.durationMin || Math.max(4, Math.round((green.distanceKm || 3.5) * mode.minPerKm));

  const fastestTimeEl = document.getElementById('fastestTime');
  const fastestAqiEl = document.getElementById('fastestAqi');
  const greenTimeEl = document.getElementById('greenTime');
  const greenAqiEl = document.getElementById('greenAqi');

  const distTagFast = fastest.distanceKm ? ` (${fastest.distanceKm} km)` : '';
  const distTagGreen = green.distanceKm ? ` (${green.distanceKm} km)` : '';

  if (fastestTimeEl) fastestTimeEl.innerText = `${durationFastest} min`;
  if (fastestAqiEl) fastestAqiEl.innerText = `${fastest.meanAqi}${distTagFast}`;
  if (greenTimeEl) greenTimeEl.innerText = `${durationGreen} min`;
  if (greenAqiEl) greenAqiEl.innerText = `${green.meanAqi}${distTagGreen}`;

  const pmFastest = (fastest.meanAqi || 180) * 0.72;
  const pmGreen = (green.meanAqi || 95) * 0.72;

  const fastestDoseNum = typeof fastest.inhaledUg === 'number'
    ? fastest.inhaledUg
    : Number((pmFastest * (ventRate / 1000) * durationFastest * filter).toFixed(1));
  const greenDoseNum = typeof green.inhaledUg === 'number'
    ? green.inhaledUg
    : Number((pmGreen * (ventRate / 1000) * durationGreen * filter).toFixed(1));

  const avertedNum = Math.max(0, Number((fastestDoseNum - greenDoseNum).toFixed(1)));
  const fastestCigs = (fastestDoseNum / 22).toFixed(1);
  const greenCigs = (greenDoseNum / 22).toFixed(1);
  const cigarettesSaved = (avertedNum / 22).toFixed(1);

  const ventEl = document.getElementById('ventilationRateVal');
  const avertedEl = document.getElementById('pmAvertedVal');
  const equivTextEl = document.getElementById('cigaretteEquivText');

  const fastestDosageEl = document.getElementById('fastestDosage');
  const fastestCigEl = document.getElementById('fastestCigarettes');
  const greenDosageEl = document.getElementById('greenDosage');
  const greenCigEl = document.getElementById('greenCigarettes');

  if (ventEl) ventEl.textContent = `${ventRate} L/min`;
  if (avertedEl) avertedEl.textContent = `${avertedNum.toFixed(1)} µg`;

  if (fastestDosageEl) fastestDosageEl.innerText = `Inhaled: ${fastestDoseNum.toFixed(1)} µg`;
  if (fastestCigEl) fastestCigEl.innerText = `≈ ${fastestCigs} cigarettes`;

  const percentReduction = fastestDoseNum > 0
    ? Math.max(0, Math.round(((fastestDoseNum - greenDoseNum) / fastestDoseNum) * 100))
    : 0;
  if (greenDosageEl) greenDosageEl.innerText = `-${percentReduction}% Inhalation`;
  if (greenCigEl) greenCigEl.innerText = `≈ ${greenCigs} cigarettes`;

  if (equivTextEl) {
    equivTextEl.innerHTML = `Choosing <b>AeroRoute</b> (${green.distanceKm || 'clean'} km road corridor) prevents inhaling <b>${avertedNum.toFixed(1)} µg</b> of PM<sub>2.5</sub>, equal to <b>${cigarettesSaved} fewer cigarettes</b>.`;
  }
}

async function runRouteCalculation(overrideOrigin = null) {
  const cityCfg = window.CONFIG?.CITIES?.[window.CONFIG?.ACTIVE_CITY || 'bhopal'];
  if (!selectedOriginPlace && cityCfg?.defaultOrigin) {
    setSearchPlace('origin', cityCfg.defaultOrigin);
  }
  if (!selectedDestPlace && cityCfg?.defaultDest) {
    setSearchPlace('dest', cityCfg.defaultDest);
  }
  const activeOrigin = overrideOrigin || selectedOriginPlace;
  if (!activeOrigin || !selectedDestPlace) return null;

  const mode = document.getElementById('commuterMode')?.value || 'pedestrian';
  const result = await API.buildDynamicCorridorsFromCoords(
    activeOrigin.coords,
    selectedDestPlace.coords,
    mode
  );

  if (typeof renderRoutes === 'function') {
    renderRoutes(result.fastest, result.green, {
      originLabel: activeOrigin.name,
      destLabel: selectedDestPlace.name
    });
  }
  updateHealthImpactCard(result.fastest, result.green, mode);

  const startNavBtn = document.getElementById('btnStartNavigation');
  if (startNavBtn && result?.green) {
    startNavBtn.style.display = 'inline-flex';
  }
  return result;
}

function beginNavigationFromCurrentOrOrigin() {
  if (!lastComputedRoutes?.green || typeof startLiveNavigation !== 'function') return;
  const mode = document.getElementById('commuterMode')?.value || 'pedestrian';
  const destName = selectedDestPlace?.name || 'Destination';

  if (navigator.geolocation && selectedDestPlace?.coords) {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const liveCoords = [pos.coords.latitude, pos.coords.longitude];
        const originCoords = selectedOriginPlace?.coords;
        const farFromOrigin = originCoords && typeof haversineKm === 'function'
          ? haversineKm(liveCoords[0], liveCoords[1], originCoords[0], originCoords[1]) > 0.15
          : false;

        if (farFromOrigin) {
          const liveOrigin = {
            name: 'Live GPS Start',
            area: 'Current GPS Position',
            coords: liveCoords,
            tag: 'GPS'
          };
          setSearchPlace('origin', liveOrigin);
          const fresh = await runRouteCalculation(liveOrigin);
          if (fresh?.green) {
            startLiveNavigation(fresh.green, mode, destName);
            return;
          }
        }
        startLiveNavigation(lastComputedRoutes.green, mode, destName);
      },
      () => {
        startLiveNavigation(lastComputedRoutes.green, mode, destName);
      },
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 2000 }
    );
  } else {
    startLiveNavigation(lastComputedRoutes.green, mode, destName);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof initMap === 'function') {
    initMap();
  }

  if (typeof updateBroadcastButtonState === 'function') {
    updateBroadcastButtonState(false, null);
  }

  const initCity = window.CONFIG?.CITIES?.bhopal;
  if (initCity) {
    setSearchPlace('origin', initCity.defaultOrigin);
    setSearchPlace('dest', initCity.defaultDest);
  }
  wireLocationAutocomplete('originSearchInput', 'originSuggestions', 'origin');
  wireLocationAutocomplete('destSearchInput', 'destSuggestions', 'dest');

  document.getElementById('btnFetchLiveLocation')?.addEventListener('click', fetchLiveUserLocation);

  document.getElementById('btnClearOrigin')?.addEventListener('click', () => {
    const inp = document.getElementById('originSearchInput');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
  });

  document.getElementById('btnClearDest')?.addEventListener('click', () => {
    const inp = document.getElementById('destSearchInput');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
  });

  document.getElementById('btnSwapLocations')?.addEventListener('click', async () => {
    if (!selectedOriginPlace || !selectedDestPlace) return;
    const temp = selectedOriginPlace;
    setSearchPlace('origin', selectedDestPlace);
    setSearchPlace('dest', temp);
    await runRouteCalculation();
  });

  document.getElementById('btnStartNavigation')?.addEventListener('click', () => {
    if (typeof isNavigatingLive !== 'undefined' && isNavigatingLive) {
      if (typeof stopLiveNavigation === 'function') stopLiveNavigation();
      return;
    }
    beginNavigationFromCurrentOrOrigin();
  });

  document.getElementById('btnStopNavigation')?.addEventListener('click', () => {
    if (typeof stopLiveNavigation === 'function') {
      stopLiveNavigation();
    }
  });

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

  const citySelector = document.getElementById('citySelector');
  if (citySelector) {
    citySelector.addEventListener('change', async (e) => {
      await applyCitySelection(e.target.value, false);
    });
  }

  document.getElementById('btnLogout')?.addEventListener('click', (e) => {
    e.preventDefault();
    window.handleOperatorLogout();
  });

  document.getElementById('commuterMode')?.addEventListener('change', async () => {
    if (lastComputedRoutes) {
      await runRouteCalculation();
    }
  });

  document.getElementById('btnToggleClickRoute')?.addEventListener('click', () => {
    if (typeof toggleClickToRoute === 'function') {
      toggleClickToRoute();
    }
  });

  const btnCompute = document.getElementById('btnComputeRoutes');
  if (btnCompute) {
    btnCompute.addEventListener('click', async () => {
      btnCompute.disabled = true;
      btnCompute.innerHTML = '<span>Computing...</span>';
      try {
        await runRouteCalculation();
      } catch (err) {
        console.error('Route computation failed:', err);
      } finally {
        btnCompute.disabled = false;
        btnCompute.innerHTML = `<span>Compute Clean Route</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;
      }
    });
  }

  document.getElementById('btnPickIncidentLocation')?.addEventListener('click', () => {
    if (typeof toggleIncidentPinMode === 'function') {
      toggleIncidentPinMode();
    }
  });

  // Report Incident Button -> Saves GeoJSON + Triggers Make.com -> Telegram Webhook
  const btnReport = document.getElementById('btnReportIncident');
  if (btnReport) {
    const originalBtnText = btnReport.textContent || 'Broadcast Incident Alert';

    btnReport.addEventListener('click', async (e) => {
      e.preventDefault();
      if (typeof hasPinnedIncidentLocation === 'function' && !hasPinnedIncidentLocation()) {
        alert('Please pin an incident spot on the map first.');
        return;
      }

      const activeCity = window.CONFIG?.ACTIVE_CITY || 'bhopal';
      const target = typeof getTargetIncidentCoords === 'function' ? getTargetIncidentCoords() : null;
      if (!target) {
        alert('No pinned incident coordinates found.');
        return;
      }

      const select = document.getElementById('incidentType');
      const rawType = select ? select.value : 'Open Municipal Waste Burning';
      const theme = (typeof API !== 'undefined' && API.getIncidentTheme)
        ? API.getIncidentTheme(rawType)
        : { color: '#f97316', label: 'Orange Broadcast Zone' };

      const locationStr = `${target.lat.toFixed(4)}° N, ${target.lng.toFixed(4)}° E (${activeCity.toUpperCase()})`;
      const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

      btnReport.disabled = true;
      btnReport.textContent = 'Deploying Color Zone & Alert...';

      let savedResult = null;
      try {
        if (typeof API !== 'undefined' && API.saveIncidentGeoJson) {
          savedResult = await API.saveIncidentGeoJson(target.lat, target.lng, rawType, activeCity, {
            sendAlert: false
          });
          updateGeoJsonBadge(savedResult.collection.features.length);
          if (typeof addIncidentGeoJsonFeature === 'function') {
            addIncidentGeoJsonFeature(savedResult.feature, true);
          }
        }
      } catch (saveErr) {
        console.warn('Incident save notice:', saveErr);
      }

      recalculateCurrentRouteExposure();

      const webhookUrl = getMakeWebhookUrl();
      let webhookSent = false;
      let webhookNote = '';

      if (!webhookUrl) {
        webhookNote = '⚠️ Make.com Webhook URL is not set in CONFIG.MAKE_WEBHOOK_URL.';
        console.warn(webhookNote);
      } else if (typeof API !== 'undefined' && typeof API.sendTelegramIncidentAlert === 'function') {
        const alertRes = await API.sendTelegramIncidentAlert(
          {
            id: savedResult?.feature?.id || `inc_${Date.now()}`,
            city: activeCity,
            incidentType: rawType,
            zoneLabel: theme.label,
            zoneColor: theme.color,
            lat: target.lat,
            lng: target.lng,
            radiusMeters: savedResult?.feature?.properties?.radiusMeters || 750,
            aqiPenalty: savedResult?.feature?.properties?.aqiPenalty || 45,
            reportedAt: savedResult?.feature?.properties?.reportedAt || new Date().toISOString(),
            locationText: locationStr,
            timeText: timeStr
          },
          webhookUrl
        );
        webhookSent = Boolean(alertRes?.sent);
        if (!webhookSent) {
          webhookNote = `⚠️ Telegram webhook did not confirm delivery (${alertRes?.reason || alertRes?.error || 'check webhook URL/scenario'}).`;
        }
      }

      if (typeof clearIncidentTargetPin === 'function') {
        clearIncidentTargetPin();
      }

      btnReport.disabled = false;
      btnReport.textContent = originalBtnText;

      if (webhookSent) {
        alert(
          `🚨 Color-Coded Incident Broadcast Sent to Make.com / Telegram!\n\n` +
          `Hazard: ${rawType}\n` +
          `Zone Marker: ${theme.label}\n` +
          `Location: ${locationStr}\n` +
          `Time: ${timeStr}`
        );
      } else {
        alert(
          `✅ Color-Coded Incident Zone Saved Locally!\n\n` +
          `Hazard: ${rawType}\n` +
          `Zone Marker: ${theme.label}\n` +
          `Location: ${locationStr}\n` +
          `${webhookNote}`
        );
      }
    });
  }

  document.getElementById('btnExportGeoJson')?.addEventListener('click', () => {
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

  document.getElementById('btnClearIncidents')?.addEventListener('click', () => {
    if (typeof API !== 'undefined' && API.clearStoredIncidents) API.clearStoredIncidents();
    if (typeof clearIncidentMarkers === 'function') clearIncidentMarkers();
    updateGeoJsonBadge(0);
    recalculateCurrentRouteExposure();
  });

  document.getElementById('toggleGreenBuffers')?.addEventListener('change', (e) => {
    if (typeof renderGreenBuffers === 'function') renderGreenBuffers(e.target.checked);
    const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
    if (typeof renderHotspots === 'function' && window.CONFIG?.INITIAL_HOTSPOTS) {
      renderHotspots(window.CONFIG.INITIAL_HOTSPOTS, currentHr);
    }
    recalculateCurrentRouteExposure();
  });

  document.getElementById('btnSimulateEcoBuffer')?.addEventListener('click', () => {
    if (typeof toggleEcoPlannerMode === 'function') toggleEcoPlannerMode();
  });

  document.getElementById('btnResetSimulatedBuffers')?.addEventListener('click', () => {
    if (typeof resetSimulatedEcoBuffers === 'function') resetSimulatedEcoBuffers();
  });

  const slider = document.getElementById('timeForecastSlider');
  const sliderLabel = document.getElementById('forecastHourLabel');
  if (slider && sliderLabel) {
    slider.addEventListener('input', (e) => {
      const hr = parseInt(e.target.value, 10);
      sliderLabel.innerText = hr === 0 ? 'Now (T+0)' : `T+${hr} Hours`;
      const hourWind = hourlyWindForecast[hr] || hourlyWindForecast[0] || null;
      if (typeof updateWindVector === 'function') updateWindVector(hourWind, hr);
      recalculateCurrentRouteExposure();
    });
  }

  try {
    if (typeof API !== 'undefined' && API.loadStoredIncidentsGeoJson) {
      const storedCollection = await API.loadStoredIncidentsGeoJson();
      if (typeof renderIncidentGeoJsonLayer === 'function') renderIncidentGeoJsonLayer(storedCollection);
      updateGeoJsonBadge(storedCollection.features.length);
    }
  } catch (err) {
    console.warn('GeoJSON hydration notice:', err);
  }

  await refreshCityTelemetry(window.CONFIG?.ACTIVE_CITY || 'bhopal');
  await runRouteCalculation();
});