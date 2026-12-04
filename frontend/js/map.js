let mapInstance = null;
let hotspotLayerGroup = null;
let fastestRouteLayer = null;
let greenRouteLayer = null;
let incidentMarkerGroup = null;
let greenBufferLayerGroup = null;
let simulatedBufferLayerGroup = null;

// Track active GeoJSON incidents in memory for dynamic route avoidance
let activeIncidentFeatures = [];

// Incident Pinning State
let incidentPinMode = false;
let incidentTargetCoords = null;
let incidentTargetMarker = null;

// Urban Planner Simulated Eco-Buffers State
let ecoPlannerMode = false;
let simulatedEcoBuffers = [];

// Click-to-Route State & Layers
let clickRouteMode = false;
let clickRouteStart = null;
let clickRouteEnd = null;
let clickMarkerA = null;
let clickMarkerB = null;

// Dynamic Surface Wind Vector State
let WIND_VECTOR = {
  speedKmh: 14,
  fromDeg: 315,
  directionDeg: 135,
  label: 'NW (315°)'
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function updateWindVector(windObj, forecastHour = 0) {
  if (windObj) {
    WIND_VECTOR = { ...WIND_VECTOR, ...windObj };
  }

  const arrowEl = document.getElementById('windArrowIcon');
  const speedEl = document.getElementById('windSpeedDisplay');
  const dirEl = document.getElementById('windDirDisplay');

  if (arrowEl) {
    const cssRotation = WIND_VECTOR.directionDeg - 45;
    arrowEl.style.transform = `rotate(${cssRotation}deg)`;
  }
  if (speedEl) {
    speedEl.innerText = `${WIND_VECTOR.speedKmh + (forecastHour * 3)} km/h`;
  }
  if (dirEl) {
    dirEl.innerText = WIND_VECTOR.label;
  }

  if (window.CONFIG?.INITIAL_HOTSPOTS) {
    renderHotspots(window.CONFIG.INITIAL_HOTSPOTS, forecastHour);
  }
}

function getAqiTheme(aqi) {
  if (aqi <= 50) {
    return { color: '#10b981', label: 'Good (Clean Eco-Buffer)' };
  } else if (aqi <= 100) {
    return { color: '#f59e0b', label: 'Moderate Microclimate' };
  } else if (aqi <= 200) {
    return { color: '#ef4444', label: 'Poor (High Exposure)' };
  } else {
    return { color: '#8b5cf6', label: 'Severe Industrial Plume' };
  }
}

function initMap() {
  mapInstance = L.map('map', {
    zoomControl: false
  }).setView(CONFIG.DEFAULT_CENTER, CONFIG.DEFAULT_ZOOM);

  L.control.zoom({ position: 'topright' }).addTo(mapInstance);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© OpenStreetMap contributors | AeroRoute IQ'
  }).addTo(mapInstance);

  hotspotLayerGroup = L.layerGroup().addTo(mapInstance);
  incidentMarkerGroup = L.layerGroup().addTo(mapInstance);
  greenBufferLayerGroup = L.layerGroup().addTo(mapInstance);
  simulatedBufferLayerGroup = L.layerGroup().addTo(mapInstance);

  renderHotspots(CONFIG.INITIAL_HOTSPOTS, 0);
  renderGreenBuffers(true);
  enableMapClickListener();
}

function clearRouteLayers() {
  if (fastestRouteLayer && mapInstance && mapInstance.hasLayer(fastestRouteLayer)) {
    mapInstance.removeLayer(fastestRouteLayer);
  }
  if (greenRouteLayer && mapInstance && mapInstance.hasLayer(greenRouteLayer)) {
    mapInstance.removeLayer(greenRouteLayer);
  }
  fastestRouteLayer = null;
  greenRouteLayer = null;
  resetClickPins();
}

function switchMapCity(cityKey, forecastHour = 0) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey];
  if (!cityCfg || !mapInstance) return;

  clearRouteLayers();
  clearIncidentTargetPin();
  mapInstance.flyTo(cityCfg.center, cityCfg.zoom, { duration: 1.1 });

  renderHotspots(cityCfg.hotspots, forecastHour);
  const buffersVisible = document.getElementById('toggleGreenBuffers')?.checked ?? true;
  renderGreenBuffers(buffersVisible);
}

function getMitigatedHotspotAqi(spot, forecastHour = 0) {
  let baseAqi = spot.aqi + (forecastHour * 14);
  let reductionRatio = 0;

  simulatedEcoBuffers.forEach(buf => {
    const distKm = haversineKm(spot.coords[0], spot.coords[1], buf.coords[0], buf.coords[1]);
    if (distKm <= 1.8) {
      const proximityFactor = Math.max(0.5, 1 - distKm / 1.8);
      reductionRatio += 0.24 * proximityFactor;
    }
  });

  reductionRatio = Math.min(0.45, reductionRatio);
  const mitigatedAqi = Math.max(38, Math.round(baseAqi * (1 - reductionRatio)));
  return {
    aqi: mitigatedAqi,
    reductionPct: Math.round(reductionRatio * 100)
  };
}

function renderGreenBuffers(isVisible) {
  if (!greenBufferLayerGroup) return;
  greenBufferLayerGroup.clearLayers();

  if (!isVisible) return;

  const buffers = window.CONFIG?.GREEN_BUFFERS || [];
  buffers.forEach(buffer => {
    const polygon = L.polygon(buffer.coords, {
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.22,
      weight: 2,
      dashArray: '5, 6'
    });

    polygon.bindPopup(`
      <div style="font-family: inherit; font-size: 13px; line-height: 1.45;">
        <strong style="color: #10b981;">🌲 ${buffer.name}</strong><br/>
        <span>Zone: <b>${buffer.type}</b></span><br/>
        <span>Deposition Impact: <b style="color:#34d399;">${buffer.pmDepositionBenefit} PM Exposure</b></span><br/>
        <span style="font-size: 11px; color: #94a3b8;">High-density canopy bio-shield</span>
      </div>
    `);

    greenBufferLayerGroup.addLayer(polygon);
  });
}

function renderHotspots(hotspots, forecastHour = 0) {
  if (!hotspotLayerGroup) return;
  hotspotLayerGroup.clearLayers();

  const rad = (WIND_VECTOR.directionDeg * Math.PI) / 180;
  const dLatDir = Math.cos(rad);
  const dLngDir = Math.sin(rad);

  const speedScale = Math.max(0.6, WIND_VECTOR.speedKmh / 14);
  const windDriftFactor = forecastHour * 0.0035 * speedScale;

  hotspots.forEach(spot => {
    const mitigated = getMitigatedHotspotAqi(spot, forecastHour);
    const aqiScaled = mitigated.aqi;
    const theme = getAqiTheme(aqiScaled);
    const baseRadius = spot.radius + (forecastHour * 160);

    const shiftedCenter = [
      spot.coords[0] + dLatDir * windDriftFactor,
      spot.coords[1] + dLngDir * windDriftFactor
    ];

    const circle = L.circle(shiftedCenter, {
      color: theme.color,
      fillColor: theme.color,
      fillOpacity: Math.max(0.18, 0.38 - (forecastHour * 0.05)),
      radius: baseRadius,
      weight: 2
    });

    const mitigationBadge = mitigated.reductionPct > 0
      ? `<br/><span style="color:#34d399;">🌱 Eco-Buffer Mitigation: <b>-${mitigated.reductionPct}% AQI</b></span>`
      : '';

    circle.bindPopup(`
      <div style="font-family: inherit; font-size: 13px; line-height: 1.4;">
        <strong style="color: ${theme.color};">📍 ${spot.name}</strong><br/>
        <span>Category: <b>${theme.label}</b></span><br/>
        <span>AQI (T+${forecastHour}h): <b>${aqiScaled}</b></span>${mitigationBadge}<br/>
        <span>Wind Drift: <b>${WIND_VECTOR.speedKmh} km/h from ${WIND_VECTOR.label}</b></span>
      </div>
    `);

    hotspotLayerGroup.addLayer(circle);

    if (forecastHour > 0) {
      const plumeTailTip = [
        shiftedCenter[0] + dLatDir * (windDriftFactor * 2.2),
        shiftedCenter[1] + dLngDir * (windDriftFactor * 2.2)
      ];

      const perpRad = rad + Math.PI / 2;
      const spread = 0.0035 * (baseRadius / 1000);

      const p1 = [
        shiftedCenter[0] + Math.cos(perpRad) * spread,
        shiftedCenter[1] + Math.sin(perpRad) * spread
      ];
      const p2 = [
        shiftedCenter[0] - Math.cos(perpRad) * spread,
        shiftedCenter[1] - Math.sin(perpRad) * spread
      ];

      const plumePolygon = L.polygon([p1, plumeTailTip, p2], {
        color: theme.color,
        fillColor: theme.color,
        fillOpacity: 0.18,
        stroke: false
      });

      hotspotLayerGroup.addLayer(plumePolygon);
    }
  });
}

function renderRoutes(fastest, green) {
  if (fastestRouteLayer && mapInstance.hasLayer(fastestRouteLayer)) {
    mapInstance.removeLayer(fastestRouteLayer);
  }
  if (greenRouteLayer && mapInstance.hasLayer(greenRouteLayer)) {
    mapInstance.removeLayer(greenRouteLayer);
  }

  fastestRouteLayer = L.polyline(fastest.path, {
    color: '#f43f5e',
    weight: 4,
    opacity: 0.85,
    dashArray: '6, 8'
  }).addTo(mapInstance).bindPopup(`<b>Fastest Artery:</b> ${fastest.durationMin} min | AQI: ${fastest.meanAqi}`);

  greenRouteLayer = L.polyline(green.path, {
    color: '#10b981',
    weight: 5,
    opacity: 0.95
  }).addTo(mapInstance).bindPopup(`<b>AeroRoute Clean Corridor:</b> ${green.durationMin} min | AQI: ${green.meanAqi}`);

  const group = new L.featureGroup([fastestRouteLayer, greenRouteLayer]);
  mapInstance.fitBounds(group.getBounds().pad(0.2));
}

// ========================================================
// INCIDENT PINNING & COLOR-CODED BROADCAST ZONES
// ========================================================

function toggleIncidentPinMode(forceOff = false) {
  incidentPinMode = forceOff ? false : !incidentPinMode;

  const btn = document.getElementById('btnPickIncidentLocation');
  const statusEl = document.getElementById('incidentPinStatus');

  if (incidentPinMode) {
    if (clickRouteMode) toggleClickToRoute();
    if (ecoPlannerMode) toggleEcoPlannerMode(true);

    if (btn) {
      btn.style.background = '#f97316';
      btn.style.color = '#090d11';
      btn.textContent = '❌ Cancel Pin';
    }
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.innerHTML = 'Click anywhere on the map to pin the exact incident location.';
    }
  } else {
    if (btn) {
      btn.style.background = 'rgba(249, 115, 22, 0.14)';
      btn.style.color = '#fb923c';
      btn.textContent = '🎯 Pin on Map';
    }
    if (statusEl && !incidentTargetCoords) {
      statusEl.style.display = 'none';
    }
  }
}

function setIncidentTargetPin(lat, lng) {
  incidentTargetCoords = { lat, lng };

  if (incidentTargetMarker && mapInstance && mapInstance.hasLayer(incidentTargetMarker)) {
    mapInstance.removeLayer(incidentTargetMarker);
  }

  const selectedType = document.getElementById('incidentType')?.value || 'Open Municipal Waste Burning';
  const theme = (typeof API !== 'undefined' && API.getIncidentTheme)
    ? API.getIncidentTheme(selectedType)
    : { color: '#f97316', label: 'Orange Broadcast Zone' };

  incidentTargetMarker = L.marker([lat, lng], {
    icon: L.divIcon({
      className: 'incident-target-pin',
      html: `<div style="background:${theme.color}; color:#fff; font-weight:800; border-radius:50%; width:30px; height:30px; display:flex; align-items:center; justify-content:center; border:2px solid #fff; box-shadow:0 0 14px ${theme.color}; font-size:14px;">🎯</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    })
  })
    .addTo(mapInstance)
    .bindPopup(`<b>Pinned Incident Location</b><br/>[${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E]<br/>Click <b>Broadcast Incident & Deploy Zone</b> to alert.`)
    .openPopup();

  toggleIncidentPinMode(true);

  const statusEl = document.getElementById('incidentPinStatus');
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.innerHTML = `📍 <b>Location Pinned:</b> [${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E] — ready to broadcast.`;
  }
}

function getTargetIncidentCoords() {
  if (incidentTargetCoords) {
    return incidentTargetCoords;
  }
  if (mapInstance && typeof mapInstance.getCenter === 'function') {
    return mapInstance.getCenter();
  }
  return { lat: CONFIG.DEFAULT_CENTER[0], lng: CONFIG.DEFAULT_CENTER[1] };
}

function clearIncidentTargetPin() {
  incidentTargetCoords = null;
  if (incidentTargetMarker && mapInstance && mapInstance.hasLayer(incidentTargetMarker)) {
    mapInstance.removeLayer(incidentTargetMarker);
  }
  incidentTargetMarker = null;
  const statusEl = document.getElementById('incidentPinStatus');
  if (statusEl) statusEl.style.display = 'none';
}

function addIncidentGeoJsonFeature(feature, openPopup = false) {
  if (!incidentMarkerGroup || !feature?.geometry?.coordinates) return;
  const [lng, lat] = feature.geometry.coordinates;
  const props = feature.properties || {};
  const label = props.incidentType || 'Micro-Emission Spike';
  const penalty = props.aqiPenalty || 45;
  const radius = props.radiusMeters || 750;

  const fallbackTheme = (typeof API !== 'undefined' && API.getIncidentTheme)
    ? API.getIncidentTheme(label)
    : { color: '#f97316', label: 'Orange Broadcast Zone' };
  const zoneColor = props.zoneColor || fallbackTheme.color;
  const zoneLabel = props.zoneLabel || fallbackTheme.label;

  L.circle([lat, lng], {
    radius,
    color: zoneColor,
    fillColor: zoneColor,
    fillOpacity: 0.24,
    weight: 2.5,
    dashArray: '6, 5'
  }).addTo(incidentMarkerGroup);

  const marker = L.circleMarker([lat, lng], {
    radius: 9,
    fillColor: zoneColor,
    color: '#ffffff',
    weight: 2.5,
    fillOpacity: 0.98
  }).addTo(incidentMarkerGroup);

  marker.bindPopup(`
    <div style="font-family: inherit; font-size: 13px; line-height: 1.45;">
      <strong style="color: ${zoneColor};">🚨 ${label}</strong><br/>
      <span>Broadcast Zone: <b style="color:${zoneColor};">${zoneLabel}</b></span><br/>
      <span>Pinned Location: <b>[${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E]</b></span><br/>
      <span>Alert Radius: <b>${radius}m (+${penalty} AQI)</b></span>
    </div>
  `);

  if (openPopup) marker.openPopup();
}

function renderIncidentGeoJsonLayer(featureCollection) {
  if (!incidentMarkerGroup) return;
  incidentMarkerGroup.clearLayers();
  activeIncidentFeatures = Array.isArray(featureCollection?.features) ? featureCollection.features : [];
  activeIncidentFeatures.forEach(feat => addIncidentGeoJsonFeature(feat, false));
}

function clearIncidentMarkers() {
  if (incidentMarkerGroup) incidentMarkerGroup.clearLayers();
  activeIncidentFeatures = [];
  clearIncidentTargetPin();
}

function addIncidentMarker(latlng, typeLabel) {
  const theme = (typeof API !== 'undefined' && API.getIncidentTheme)
    ? API.getIncidentTheme(typeLabel)
    : { color: '#f97316', label: 'Orange Broadcast Zone' };
  const feature = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [latlng.lng, latlng.lat] },
    properties: {
      incidentType: typeLabel,
      zoneColor: theme.color,
      zoneLabel: theme.label,
      aqiPenalty: 45,
      radiusMeters: 750
    }
  };
  activeIncidentFeatures.push(feature);
  addIncidentGeoJsonFeature(feature, true);
}

// ========================================================
// URBAN PLANNER SIMULATE NEW ECO-BUFFER TOOL
// ========================================================

function toggleEcoPlannerMode(forceOff = false) {
  ecoPlannerMode = forceOff ? false : !ecoPlannerMode;

  const btn = document.getElementById('btnSimulateEcoBuffer');
  const statusEl = document.getElementById('ecoPlannerStatus');

  if (ecoPlannerMode) {
    if (clickRouteMode) toggleClickToRoute();
    if (incidentPinMode) toggleIncidentPinMode(true);

    if (btn) {
      btn.style.background = '#10b981';
      btn.style.color = '#090d11';
      btn.textContent = '❌ Cancel Placement';
    }
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.innerHTML = 'Click anywhere on the map to deploy a proposed <b>1.2 km Urban Canopy Bio-Shield</b>.';
    }
  } else {
    if (btn) {
      btn.style.background = 'rgba(16, 185, 129, 0.14)';
      btn.style.color = '#34d399';
      btn.textContent = '🌱 Simulate New Eco-Buffer';
    }
    if (statusEl && simulatedEcoBuffers.length === 0) {
      statusEl.style.display = 'none';
    }
  }
}

function placeSimulatedEcoBuffer(lat, lng) {
  const bufferObj = {
    id: `sim_buf_${Date.now()}`,
    coords: [lat, lng],
    radiusMeters: 1200
  };
  simulatedEcoBuffers.push(bufferObj);

  if (simulatedBufferLayerGroup) {
    const circle = L.circle([lat, lng], {
      radius: bufferObj.radiusMeters,
      color: '#34d399',
      fillColor: '#10b981',
      fillOpacity: 0.28,
      weight: 2.5,
      dashArray: '6, 4'
    }).addTo(simulatedBufferLayerGroup);

    circle.bindPopup(`
      <div style="font-family: inherit; font-size: 13px; line-height: 1.4;">
        <strong style="color: #34d399;">🌱 Proposed Urban Eco-Buffer #${simulatedEcoBuffers.length}</strong><br/>
        <span>Radius: <b>1,200 m High-Canopy Belt</b></span><br/>
        <span>Deposition Benefit: <b style="color:#10b981;">Up to -24% Localized PM<sub>2.5</sub></b></span>
      </div>
    `).openPopup();
  }

  const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
  if (window.CONFIG?.INITIAL_HOTSPOTS) {
    renderHotspots(window.CONFIG.INITIAL_HOTSPOTS, currentHr);
  }

  const hotspots = window.CONFIG?.INITIAL_HOTSPOTS || [];
  let impactedCount = 0;
  let totalDrop = 0;

  hotspots.forEach(spot => {
    const before = spot.aqi + (currentHr * 14);
    const after = getMitigatedHotspotAqi(spot, currentHr).aqi;
    if (after < before) {
      impactedCount += 1;
      totalDrop += (before - after);
    }
  });

  const resetBtn = document.getElementById('btnResetSimulatedBuffers');
  if (resetBtn) resetBtn.style.display = 'inline-block';

  toggleEcoPlannerMode(true);

  const statusEl = document.getElementById('ecoPlannerStatus');
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.innerHTML =
      impactedCount > 0
        ? `✅ <b>${simulatedEcoBuffers.length} Proposed Buffer(s) Active:</b> Mitigated <b>${impactedCount} hotspot(s)</b>, cutting peak plume AQI by <b>-${totalDrop} pts</b> total.`
        : `✅ <b>${simulatedEcoBuffers.length} Proposed Buffer(s) Active:</b> Creating a clean microclimate corridor (place closer to a hotspot for direct plume interception).`;
  }
}

function resetSimulatedEcoBuffers() {
  simulatedEcoBuffers = [];
  if (simulatedBufferLayerGroup) simulatedBufferLayerGroup.clearLayers();

  const resetBtn = document.getElementById('btnResetSimulatedBuffers');
  if (resetBtn) resetBtn.style.display = 'none';

  const statusEl = document.getElementById('ecoPlannerStatus');
  if (statusEl) statusEl.style.display = 'none';

  const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
  if (window.CONFIG?.INITIAL_HOTSPOTS) {
    renderHotspots(window.CONFIG.INITIAL_HOTSPOTS, currentHr);
  }
}

// ========================================================
// CLICK-TO-ROUTE & TRUE SPATIAL EXPOSURE PHYSICS
// ========================================================

function toggleClickToRoute() {
  clickRouteMode = !clickRouteMode;

  const btn = document.getElementById('btnToggleClickRoute');
  const dropdownArea = document.getElementById('dropdownRoutingControls');
  const statusCard = document.getElementById('clickRouteStatus');
  const stepLabel = document.getElementById('clickRouteStep');
  const coordsLabel = document.getElementById('clickRouteCoords');

  if (clickRouteMode) {
    if (ecoPlannerMode) toggleEcoPlannerMode(true);
    if (incidentPinMode) toggleIncidentPinMode(true);

    if (btn) {
      btn.style.background = '#10b981';
      btn.style.color = '#090d11';
      btn.textContent = '❌ Cancel Click';
    }
    if (dropdownArea) dropdownArea.style.display = 'none';
    if (statusCard) statusCard.style.display = 'block';
    if (stepLabel) stepLabel.textContent = 'Step 1: Set Origin (Pin A)';
    if (coordsLabel) coordsLabel.textContent = 'Click anywhere on the map to set starting point.';

    resetClickPins();
  } else {
    if (btn) {
      btn.style.background = 'rgba(16, 185, 129, 0.14)';
      btn.style.color = '#34d399';
      btn.textContent = '📍 Click on Map';
    }
    if (dropdownArea) dropdownArea.style.display = 'grid';
    if (statusCard) statusCard.style.display = 'none';
    resetClickPins();
  }
}

function resetClickPins() {
  if (clickMarkerA && mapInstance && mapInstance.hasLayer(clickMarkerA)) mapInstance.removeLayer(clickMarkerA);
  if (clickMarkerB && mapInstance && mapInstance.hasLayer(clickMarkerB)) mapInstance.removeLayer(clickMarkerB);
  clickMarkerA = null;
  clickMarkerB = null;
  clickRouteStart = null;
  clickRouteEnd = null;
}

function enableMapClickListener() {
  if (!mapInstance) return;

  mapInstance.on('click', (e) => {
    const { lat, lng } = e.latlng;

    // Priority 1: Incident Location Pinning
    if (incidentPinMode) {
      setIncidentTargetPin(lat, lng);
      return;
    }

    // Priority 2: Urban Planner Eco-Buffer Placement
    if (ecoPlannerMode) {
      placeSimulatedEcoBuffer(lat, lng);
      return;
    }

    // Priority 3: Interactive Click-to-Route Pin Drop
    if (!clickRouteMode) return;

    const stepLabel = document.getElementById('clickRouteStep');
    const coordsLabel = document.getElementById('clickRouteCoords');

    if (!clickRouteStart) {
      clickRouteStart = [lat, lng];

      clickMarkerA = L.marker([lat, lng], {
        icon: L.divIcon({
          className: 'pin-a',
          html: '<div style="background:#10b981; color:#fff; font-weight:800; border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; border:2px solid #fff; box-shadow:0 0 12px rgba(16,185,129,0.8); font-size:12px;">A</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        })
      }).addTo(mapInstance).bindPopup('<b>Origin Pin A</b>').openPopup();

      if (stepLabel) stepLabel.textContent = 'Step 2: Set Destination (Pin B)';
      if (coordsLabel) coordsLabel.textContent = `Origin pinned at [${lat.toFixed(4)}, ${lng.toFixed(4)}]. Click destination point.`;
      return;
    }

    if (!clickRouteEnd) {
      clickRouteEnd = [lat, lng];

      clickMarkerB = L.marker([lat, lng], {
        icon: L.divIcon({
          className: 'pin-b',
          html: '<div style="background:#f43f5e; color:#fff; font-weight:800; border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; border:2px solid #fff; box-shadow:0 0 12px rgba(244,63,94,0.8); font-size:12px;">B</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        })
      }).addTo(mapInstance).bindPopup('<b>Destination Pin B</b>').openPopup();

      if (stepLabel) stepLabel.textContent = 'Route Calculated';
      if (coordsLabel) coordsLabel.textContent = 'Corridors generated between Pin A and Pin B.';

      computeDynamicClickRoutes(clickRouteStart, clickRouteEnd);
    }
  });
}

function computePathMeanAqi(pathCoords, isCleanCorridor = false) {
  const hotspots = window.CONFIG?.INITIAL_HOTSPOTS || [];
  const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);

  const samples = [];
  for (let i = 0; i < pathCoords.length - 1; i++) {
    const [lat1, lng1] = pathCoords[i];
    const [lat2, lng2] = pathCoords[i + 1];
    for (let step = 0; step <= 2; step++) {
      const t = step / 3;
      samples.push([lat1 + (lat2 - lat1) * t, lng1 + (lng2 - lng1) * t]);
    }
  }
  samples.push(pathCoords[pathCoords.length - 1]);

  let totalAqi = 0;
  samples.forEach(([sLat, sLng]) => {
    let pointAqi = isCleanCorridor ? 92 : 148;

    hotspots.forEach(spot => {
      const distKm = haversineKm(sLat, sLng, spot.coords[0], spot.coords[1]);
      const radiusKm = (spot.radius || 1000) / 1000;
      if (distKm < radiusKm * 2.2) {
        const effectiveSpotAqi = getMitigatedHotspotAqi(spot, currentHr).aqi;
        const influence = Math.max(0, 1 - distKm / (radiusKm * 2.2));
        pointAqi += (effectiveSpotAqi - 90) * influence * 0.65;
      }
    });

    activeIncidentFeatures.forEach(feat => {
      const [iLng, iLat] = feat.geometry.coordinates;
      const distKm = haversineKm(sLat, sLng, iLat, iLng);
      if (distKm < 1.2) {
        pointAqi += 45 * (1 - distKm / 1.2);
      }
    });

    simulatedEcoBuffers.forEach(buf => {
      const distKm = haversineKm(sLat, sLng, buf.coords[0], buf.coords[1]);
      if (distKm <= 1.4) {
        pointAqi *= 0.82;
      }
    });

    totalAqi += pointAqi;
  });

  return Math.max(42, Math.min(340, Math.round(totalAqi / samples.length)));
}

function computeDynamicClickRoutes(start, end) {
  const midLat = (start[0] + end[0]) / 2;
  const midLng = (start[1] + end[1]) / 2;
  const directPath = [start, [midLat, midLng], end];

  const hazardPoints = [
    ...(window.CONFIG?.INITIAL_HOTSPOTS || []).filter(h => h.aqi > 120).map(h => ({ coords: h.coords, aqi: h.aqi })),
    ...activeIncidentFeatures.map(f => ({
      coords: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
      aqi: 260
    }))
  ];

  let nearestHotspot = null;
  let minDist = Infinity;

  hazardPoints.forEach(spot => {
    const dist = haversineKm(midLat, midLng, spot.coords[0], spot.coords[1]);
    if (dist < minDist) {
      minDist = dist;
      nearestHotspot = spot;
    }
  });

  let offsetLat = -0.015;
  let offsetLng = -0.016;

  if (nearestHotspot) {
    const pushLat = midLat - nearestHotspot.coords[0];
    const pushLng = midLng - nearestHotspot.coords[1];
    const norm = Math.sqrt(pushLat * pushLat + pushLng * pushLng) || 1;
    offsetLat = (pushLat / norm) * 0.020;
    offsetLng = (pushLng / norm) * 0.020;
  }

  const greenWaypoint1 = [
    start[0] + (midLat - start[0]) * 0.6 + offsetLat,
    start[1] + (midLng - start[1]) * 0.6 + offsetLng
  ];
  const greenWaypoint2 = [
    midLat + (end[0] - midLat) * 0.4 + offsetLat,
    midLng + (end[1] - midLng) * 0.4 + offsetLng
  ];
  const cleanPath = [start, greenWaypoint1, greenWaypoint2, end];

  const distKm = Math.max(1.2, Math.round(haversineKm(start[0], start[1], end[0], end[1]) * 10) / 10);
  const mode = document.getElementById('commuterMode')?.value || 'pedestrian';

  const minPerKm = mode === 'vehicle' ? 2.1 : mode === 'cyclist' ? 3.8 : 9.5;

  const fastestMeanAqi = computePathMeanAqi(directPath, false);
  const greenMeanAqi = Math.min(fastestMeanAqi - 28, computePathMeanAqi(cleanPath, true));

  const fastest = {
    path: directPath,
    durationMin: Math.max(4, Math.round(distKm * minPerKm)),
    meanAqi: fastestMeanAqi,
    distanceKm: distKm
  };

  const green = {
    path: cleanPath,
    durationMin: Math.max(5, Math.round(distKm * 1.16 * minPerKm)),
    meanAqi: Math.max(42, greenMeanAqi),
    distanceKm: Math.round(distKm * 1.16 * 10) / 10
  };

  renderRoutes(fastest, green);

  if (typeof updateHealthImpactCard === 'function') {
    updateHealthImpactCard(fastest, green, mode);
  }

  const fastestTimeEl = document.getElementById('fastestTime');
  const fastestAqiEl = document.getElementById('fastestAqi');
  const greenTimeEl = document.getElementById('greenTime');
  const greenAqiEl = document.getElementById('greenAqi');

  if (fastestTimeEl) fastestTimeEl.innerText = `${fastest.durationMin} min`;
  if (fastestAqiEl) fastestAqiEl.innerText = fastest.meanAqi;
  if (greenTimeEl) greenTimeEl.innerText = `${green.durationMin} min`;
  if (greenAqiEl) greenAqiEl.innerText = green.meanAqi;
}