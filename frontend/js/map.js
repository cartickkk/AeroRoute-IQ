let mapInstance = null;
let hotspotLayerGroup = null;
let fastestRouteLayer = null;
let greenRouteLayer = null;
let routeOriginMarker = null;
let routeDestMarker = null;
let incidentMarkerGroup = null;
let greenBufferLayerGroup = null;
let simulatedBufferLayerGroup = null;

// Live GPS Turn-by-Turn Navigation State
let liveNavMarker = null;
let liveNavAccuracyCircle = null;
let liveNavTrailLayer = null;
let liveNavWatchId = null;
let isNavigatingLive = false;

const NAV_MODE_EMOJIS = {
  pedestrian: '🚶',
  cyclist: '🚴',
  motorbike: '🏍️',
  vehicle: '🚗'
};

let activeIncidentFeatures = [];
let incidentPinMode = false;
let incidentTargetCoords = null;
let incidentTargetMarker = null;

let ecoPlannerMode = false;
let simulatedEcoBuffers = [];

let clickRouteMode = false;
let clickRouteStart = null;
let clickRouteEnd = null;
let clickMarkerA = null;
let clickMarkerB = null;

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

function isPointInPolygon(lat, lng, polygonCoords) {
  if (!Array.isArray(polygonCoords) || polygonCoords.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygonCoords.length - 1; i < polygonCoords.length; j = i++) {
    const xi = polygonCoords[i][0], yi = polygonCoords[i][1];
    const xj = polygonCoords[j][0], yj = polygonCoords[j][1];
    const intersect = ((yi > lng) !== (yj > lng)) &&
      (lat < ((xj - xi) * (lng - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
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
    speedEl.innerText = `${WIND_VECTOR.speedKmh} km/h`;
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
  const center = window.CONFIG?.DEFAULT_CENTER || [23.2465, 77.4185];
  const zoom = window.CONFIG?.DEFAULT_ZOOM || 13;

  mapInstance = L.map('map', {
    zoomControl: false
  }).setView(center, zoom);

  L.control.zoom({ position: 'topright' }).addTo(mapInstance);

  const primaryBase = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors | AeroRoute IQ'
  });

  let fallbackActivated = false;
  primaryBase.on('tileerror', () => {
    if (fallbackActivated) return;
    fallbackActivated = true;
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxNativeZoom: 18,
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri | AeroRoute IQ'
      }
    ).addTo(mapInstance);
  });

  primaryBase.addTo(mapInstance);

  hotspotLayerGroup = L.layerGroup().addTo(mapInstance);
  incidentMarkerGroup = L.layerGroup().addTo(mapInstance);
  greenBufferLayerGroup = L.layerGroup().addTo(mapInstance);
  simulatedBufferLayerGroup = L.layerGroup().addTo(mapInstance);

  setTimeout(() => mapInstance.invalidateSize(true), 120);
  setTimeout(() => mapInstance.invalidateSize(true), 500);
  window.addEventListener('resize', () => mapInstance.invalidateSize(true));
  mapInstance.on('moveend zoomend', () => mapInstance.invalidateSize(false));

  if (window.CONFIG?.INITIAL_HOTSPOTS) {
    renderHotspots(window.CONFIG.INITIAL_HOTSPOTS, 0);
  }
  renderGreenBuffers(true);
  enableMapClickListener();
}

function stopLiveNavigation() {
  isNavigatingLive = false;
  if (liveNavWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(liveNavWatchId);
    liveNavWatchId = null;
  }
  if (liveNavMarker && mapInstance && mapInstance.hasLayer(liveNavMarker)) {
    mapInstance.removeLayer(liveNavMarker);
  }
  if (liveNavAccuracyCircle && mapInstance && mapInstance.hasLayer(liveNavAccuracyCircle)) {
    mapInstance.removeLayer(liveNavAccuracyCircle);
  }
  if (liveNavTrailLayer && mapInstance && mapInstance.hasLayer(liveNavTrailLayer)) {
    mapInstance.removeLayer(liveNavTrailLayer);
  }
  liveNavMarker = null;
  liveNavAccuracyCircle = null;
  liveNavTrailLayer = null;

  const navHud = document.getElementById('liveNavHud');
  if (navHud) navHud.style.display = 'none';

  const startBtn = document.getElementById('btnStartNavigation');
  if (startBtn) {
    startBtn.innerHTML = '▶️ Start';
    startBtn.style.background = 'linear-gradient(135deg, #0ea5e9, #0284c7)';
  }
}

function _snapToNearestRouteSegment(lat, lng, path) {
  if (!Array.isArray(path) || path.length === 0) return { point: [lat, lng], index: 0, distKm: 0 };
  let bestIdx = 0;
  let minD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = haversineKm(lat, lng, path[i][0], path[i][1]);
    if (d < minD) {
      minD = d;
      bestIdx = i;
    }
  }
  const snapped = minD <= 0.12 ? path[bestIdx] : [lat, lng];
  return { point: snapped, index: bestIdx, distKm: minD };
}

function startLiveNavigation(routeObj, modeKey = 'pedestrian', destLabel = 'Destination') {
  if (!mapInstance || !routeObj || !Array.isArray(routeObj.path) || routeObj.path.length < 2) return;

  stopLiveNavigation();
  isNavigatingLive = true;

  const emoji = NAV_MODE_EMOJIS[modeKey] || '🚶';
  const speedKmh =
    modeKey === 'motorbike' ? 31.0 :
    modeKey === 'vehicle' ? 27.5 :
    modeKey === 'cyclist' ? 15.8 : 6.2;

  const routePath = routeObj.path;
  const startCoord = routePath[0];
  const destCoord = routePath[routePath.length - 1];
  const totalDistKm = Number(routeObj.distanceKm || haversineKm(startCoord[0], startCoord[1], destCoord[0], destCoord[1]) || 1.0);
  const totalDurationMin = Number(routeObj.durationMin || Math.max(3, Math.round((totalDistKm / speedKmh) * 60)));

  const navHud = document.getElementById('liveNavHud');
  const avatarEl = document.getElementById('navModeAvatar');
  const instrEl = document.getElementById('navInstructionText');
  const distEl = document.getElementById('navRemainingDist');
  const minEl = document.getElementById('navRemainingMin');
  const aqiEl = document.getElementById('navLiveStreetAqi');
  const barEl = document.getElementById('navProgressBar');
  const startBtn = document.getElementById('btnStartNavigation');

  if (navHud) navHud.style.display = 'block';
  if (avatarEl) avatarEl.textContent = emoji;
  if (instrEl) instrEl.textContent = `Zooming to Start • Live GPS → ${destLabel}`;
  if (distEl) distEl.textContent = `${totalDistKm.toFixed(1)} km`;
  if (minEl) minEl.textContent = `${totalDurationMin} min`;
  if (aqiEl) aqiEl.textContent = `AQI ${routeObj.meanAqi || 90}`;
  if (barEl) barEl.style.width = '0%';
  if (startBtn) {
    startBtn.innerHTML = '⏹️ Stop';
    startBtn.style.background = 'linear-gradient(135deg, #f43f5e, #e11d48)';
  }

  const navIcon = L.divIcon({
    className: 'gmaps-live-nav-puck',
    html: `
      <div style="position:relative; width:46px; height:46px; display:flex; align-items:center; justify-content:center;">
        <div style="position:absolute; inset:0; border-radius:50%; background:rgba(56, 189, 248, 0.30); border:2px solid #38bdf8; box-shadow:0 0 20px rgba(56, 189, 248, 0.9);"></div>
        <div style="position:relative; width:32px; height:32px; border-radius:50%; background:#0f172a; border:2.5px solid #ffffff; display:flex; align-items:center; justify-content:center; font-size:17px; box-shadow:0 3px 10px rgba(0,0,0,0.65);">
          ${emoji}
        </div>
      </div>
    `,
    iconSize: [46, 46],
    iconAnchor: [23, 23]
  });

  liveNavMarker = L.marker(startCoord, {
    icon: navIcon,
    zIndexOffset: 2500
  }).addTo(mapInstance);

  liveNavAccuracyCircle = L.circle(startCoord, {
    radius: 35,
    color: '#38bdf8',
    fillColor: '#38bdf8',
    fillOpacity: 0.14,
    weight: 1.5
  }).addTo(mapInstance);

  const traveledTrail = [startCoord];
  liveNavTrailLayer = L.polyline(traveledTrail, {
    color: '#38bdf8',
    weight: 6,
    opacity: 0.95
  }).addTo(mapInstance);

  mapInstance.invalidateSize(true);
  mapInstance.flyTo(startCoord, 16, { duration: 0.85 });

  if (!navigator.geolocation) {
    if (instrEl) instrEl.textContent = 'GPS unavailable on this browser';
    return;
  }

  liveNavWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (!isNavigatingLive || !liveNavMarker) return;

      const rawLat = pos.coords.latitude;
      const rawLng = pos.coords.longitude;
      const accuracyM = Math.min(120, Math.max(12, Math.round(pos.coords.accuracy || 25)));

      const snap = _snapToNearestRouteSegment(rawLat, rawLng, routePath);
      const activeCoord = snap.point;

      liveNavMarker.setLatLng(activeCoord);
      if (liveNavAccuracyCircle) {
        liveNavAccuracyCircle.setLatLng([rawLat, rawLng]);
        liveNavAccuracyCircle.setRadius(accuracyM);
      }

      const lastPt = traveledTrail[traveledTrail.length - 1];
      if (!lastPt || haversineKm(lastPt[0], lastPt[1], activeCoord[0], activeCoord[1]) > 0.005) {
        traveledTrail.push(activeCoord);
        liveNavTrailLayer.setLatLngs(traveledTrail);
      }

      mapInstance.setView(activeCoord, Math.max(16, mapInstance.getZoom()), { animate: true });

      const remDistKm = haversineKm(activeCoord[0], activeCoord[1], destCoord[0], destCoord[1]);
      const remMin = remDistKm < 0.05 ? 0 : Math.max(1, Math.round((remDistKm / speedKmh) * 60));
      const progressPct = Math.max(0, Math.min(100, Math.round((1 - remDistKm / Math.max(0.2, totalDistKm)) * 100)));
      const liveLocalAqi = typeof computePathMeanAqi === 'function'
        ? computePathMeanAqi([activeCoord, destCoord], true)
        : (routeObj.meanAqi || 90);

      if (distEl) distEl.textContent = `${remDistKm.toFixed(2)} km`;
      if (minEl) minEl.textContent = `${remMin} min`;
      if (aqiEl) aqiEl.textContent = `AQI ${liveLocalAqi}`;
      if (barEl) barEl.style.width = `${progressPct}%`;

      if (remDistKm <= 0.06) {
        if (instrEl) instrEl.textContent = `🎉 Arrived at ${destLabel}!`;
        if (barEl) barEl.style.width = '100%';
      } else if (snap.distKm > 0.25) {
        if (instrEl) instrEl.textContent = `Live GPS • ${Math.round(snap.distKm * 1000)}m from Clean Corridor`;
      } else {
        if (instrEl) instrEl.textContent = `Live GPS on Clean Corridor → ${destLabel}`;
      }
    },
    (err) => {
      console.warn('Live GPS watch notice:', err.message);
      if (instrEl) {
        instrEl.textContent = 'Waiting for GPS signal lock...';
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 1000,
      timeout: 10000
    }
  );
}

function clearRouteLayers() {
  stopLiveNavigation();
  if (fastestRouteLayer && mapInstance && mapInstance.hasLayer(fastestRouteLayer)) {
    mapInstance.removeLayer(fastestRouteLayer);
  }
  if (greenRouteLayer && mapInstance && mapInstance.hasLayer(greenRouteLayer)) {
    mapInstance.removeLayer(greenRouteLayer);
  }
  if (routeOriginMarker && mapInstance && mapInstance.hasLayer(routeOriginMarker)) {
    mapInstance.removeLayer(routeOriginMarker);
  }
  if (routeDestMarker && mapInstance && mapInstance.hasLayer(routeDestMarker)) {
    mapInstance.removeLayer(routeDestMarker);
  }
  fastestRouteLayer = null;
  greenRouteLayer = null;
  routeOriginMarker = null;
  routeDestMarker = null;
  resetClickPins();
}

function switchMapCity(cityKey, forecastHour = 0) {
  const cityCfg = window.CONFIG?.CITIES?.[cityKey];
  if (!cityCfg || !mapInstance) return;

  clearRouteLayers();
  clearIncidentTargetPin();
  mapInstance.invalidateSize(true);
  mapInstance.setView(cityCfg.center, cityCfg.zoom, { animate: true });

  renderHotspots(window.CONFIG.INITIAL_HOTSPOTS || cityCfg.hotspots, forecastHour);
  const buffersVisible = document.getElementById('toggleGreenBuffers')?.checked ?? true;
  renderGreenBuffers(buffersVisible);
}

function getMitigatedHotspotAqi(spot, forecastHour = 0) {
  const hrIdx = Math.max(0, Math.min(3, forecastHour));
  const baseAqi = Array.isArray(spot.forecastAqi) && typeof spot.forecastAqi[hrIdx] === 'number'
    ? spot.forecastAqi[hrIdx]
    : spot.aqi + (hrIdx * 12);

  let reductionRatio = 0;

  simulatedEcoBuffers.forEach(buf => {
    const distKm = haversineKm(spot.coords[0], spot.coords[1], buf.coords[0], buf.coords[1]);
    if (distKm <= 1.8) {
      const proximityFactor = Math.max(0.5, 1 - distKm / 1.8);
      reductionRatio += 0.24 * proximityFactor;
    }
  });

  const buffersEnabled = document.getElementById('toggleGreenBuffers')?.checked ?? true;
  if (buffersEnabled && Array.isArray(window.CONFIG?.GREEN_BUFFERS)) {
    window.CONFIG.GREEN_BUFFERS.forEach(buf => {
      if (isPointInPolygon(spot.coords[0], spot.coords[1], buf.coords)) {
        reductionRatio += 0.16;
      }
    });
  }

  reductionRatio = Math.min(0.45, reductionRatio);
  const mitigatedAqi = Math.max(32, Math.round(baseAqi * (1 - reductionRatio)));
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
        <span style="font-size: 11px; color: #94a3b8;">Active canopy bio-shield (dynamically lowers corridor AQI)</span>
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

  const speedScale = Math.max(0.5, WIND_VECTOR.speedKmh / 14);
  const windDriftFactor = forecastHour * 0.0036 * speedScale;

  hotspots.forEach(spot => {
    const mitigated = getMitigatedHotspotAqi(spot, forecastHour);
    const aqiScaled = mitigated.aqi;
    const theme = getAqiTheme(aqiScaled);
    const dynamicScale = Math.max(0.85, Math.min(1.45, aqiScaled / Math.max(80, spot.aqi)));
    const baseRadius = Math.round(spot.radius * dynamicScale + (forecastHour * 130));

    const shiftedCenter = [
      spot.coords[0] + dLatDir * windDriftFactor,
      spot.coords[1] + dLngDir * windDriftFactor
    ];

    const circle = L.circle(shiftedCenter, {
      color: theme.color,
      fillColor: theme.color,
      fillOpacity: Math.max(0.18, 0.36 - (forecastHour * 0.04)),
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
        <span>Live Forecast AQI (T+${forecastHour}h): <b>${aqiScaled}</b></span>${mitigationBadge}<br/>
        <span>Wind Trajectory: <b>${WIND_VECTOR.speedKmh} km/h from ${WIND_VECTOR.label}</b></span>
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

function renderRoutes(fastest, green, labels = {}) {
  if (!mapInstance) return;

  stopLiveNavigation();

  if (fastestRouteLayer && mapInstance.hasLayer(fastestRouteLayer)) {
    mapInstance.removeLayer(fastestRouteLayer);
  }
  if (greenRouteLayer && mapInstance && mapInstance.hasLayer(greenRouteLayer)) {
    mapInstance.removeLayer(greenRouteLayer);
  }
  if (routeOriginMarker && mapInstance && mapInstance.hasLayer(routeOriginMarker)) {
    mapInstance.removeLayer(routeOriginMarker);
  }
  if (routeDestMarker && mapInstance && mapInstance.hasLayer(routeDestMarker)) {
    mapInstance.removeLayer(routeDestMarker);
  }

  greenRouteLayer = L.polyline(green.path, {
    color: '#10b981',
    weight: 6,
    opacity: 0.84
  }).addTo(mapInstance).bindPopup(`<b>AeroRoute Clean Corridor:</b> ${green.durationMin} min (${green.distanceKm || ''} km) | Mean AQI: ${green.meanAqi}`);

  fastestRouteLayer = L.polyline(fastest.path, {
    color: '#f43f5e',
    weight: 4,
    opacity: 0.98,
    dashArray: '8, 8'
  }).addTo(mapInstance).bindPopup(`<b>Fastest Road Artery:</b> ${fastest.durationMin} min (${fastest.distanceKm || ''} km) | Mean AQI: ${fastest.meanAqi}`);

  fastestRouteLayer.bringToFront();

  const startCoord = fastest.path?.[0] || green.path?.[0];
  const endCoord = fastest.path?.[fastest.path.length - 1] || green.path?.[green.path.length - 1];
  const originTitle = labels.originLabel || 'Selected Origin';
  const destTitle = labels.destLabel || 'Selected Destination';

  if (startCoord) {
    routeOriginMarker = L.marker(startCoord, {
      icon: L.divIcon({
        className: 'route-endpoint-origin',
        html: `
          <div style="position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center;">
            <div style="position:absolute; inset:0; border-radius:50%; background:rgba(16,185,129,0.28); border:1.5px solid #34d399;"></div>
            <div style="position:relative; background:#10b981; color:#052e16; font-weight:800; border-radius:50%; width:22px; height:22px; display:flex; align-items:center; justify-content:center; border:2px solid #ffffff; box-shadow:0 0 10px rgba(16,185,129,0.9); font-size:11px;">A</div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      })
    })
      .addTo(mapInstance)
      .bindPopup(`<b>🟢 Origin (Start):</b> ${originTitle}<br/><span style="font-size:11px; color:#94a3b8;">[${startCoord[0].toFixed(4)}° N, ${startCoord[1].toFixed(4)}° E]</span>`);
  }

  if (endCoord) {
    routeDestMarker = L.marker(endCoord, {
      icon: L.divIcon({
        className: 'route-endpoint-dest',
        html: `
          <div style="position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center;">
            <div style="position:absolute; inset:0; border-radius:50%; background:rgba(244,63,94,0.28); border:1.5px solid #fb7185;"></div>
            <div style="position:relative; background:#f43f5e; color:#ffffff; font-weight:800; border-radius:50%; width:22px; height:22px; display:flex; align-items:center; justify-content:center; border:2px solid #ffffff; box-shadow:0 0 10px rgba(244,63,94,0.9); font-size:11px;">B</div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      })
    })
      .addTo(mapInstance)
      .bindPopup(`<b>🔴 Destination (End):</b> ${destTitle}<br/><span style="font-size:11px; color:#94a3b8;">[${endCoord[0].toFixed(4)}° N, ${endCoord[1].toFixed(4)}° E]</span>`);
  }

  const layers = [fastestRouteLayer, greenRouteLayer];
  if (routeOriginMarker) layers.push(routeOriginMarker);
  if (routeDestMarker) layers.push(routeDestMarker);

  const group = new L.featureGroup(layers);
  mapInstance.invalidateSize(true);
  mapInstance.fitBounds(group.getBounds().pad(0.22), { maxZoom: 15 });
}

function updateBroadcastButtonState(isPinned, coords = null) {
  const btnReport = document.getElementById('btnReportIncident');
  const statusEl = document.getElementById('incidentPinStatus');

  if (btnReport) {
    if (isPinned && coords) {
      btnReport.disabled = false;
      btnReport.style.opacity = '1';
      btnReport.style.cursor = 'pointer';
      btnReport.textContent = '🚨 Broadcast Incident & Deploy Zone';
    } else {
      btnReport.disabled = true;
      btnReport.style.opacity = '0.45';
      btnReport.style.cursor = 'not-allowed';
      btnReport.textContent = '🔒 Pin Location on Map to Enable Broadcast';
    }
  }

  if (statusEl) {
    if (isPinned && coords) {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(249, 115, 22, 0.12)';
      statusEl.style.borderLeftColor = '#f97316';
      statusEl.style.color = '#fed7aa';
      statusEl.innerHTML = `📍 <b>Location Pinned:</b> [${coords.lat.toFixed(4)}° N, ${coords.lng.toFixed(4)}° E] — Broadcast unlocked.`;
    } else if (!incidentPinMode) {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(148, 163, 184, 0.08)';
      statusEl.style.borderLeftColor = '#64748b';
      statusEl.style.color = '#cbd5e1';
      statusEl.innerHTML = 'Step 1: Click <b>🎯 Pin on Map</b> above and select the exact incident spot to unlock Broadcast.';
    }
  }
}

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
      statusEl.style.background = 'rgba(249, 115, 22, 0.12)';
      statusEl.style.borderLeftColor = '#f97316';
      statusEl.style.color = '#fed7aa';
      statusEl.innerHTML = 'Click anywhere on the map to pin the exact incident location.';
    }
  } else {
    if (btn) {
      btn.style.background = 'rgba(249, 115, 22, 0.14)';
      btn.style.color = '#fb923c';
      btn.textContent = '🎯 Pin on Map';
    }
    updateBroadcastButtonState(Boolean(incidentTargetCoords), incidentTargetCoords);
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
    .bindPopup(`<b>Pinned Incident Location</b><br/>[${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E]<br/>Broadcast button is now unlocked.`)
    .openPopup();

  toggleIncidentPinMode(true);
  updateBroadcastButtonState(true, incidentTargetCoords);
}

function hasPinnedIncidentLocation() {
  return Boolean(incidentTargetCoords);
}

function getTargetIncidentCoords() {
  return incidentTargetCoords;
}

function clearIncidentTargetPin() {
  incidentTargetCoords = null;
  if (incidentTargetMarker && mapInstance && mapInstance.hasLayer(incidentTargetMarker)) {
    mapInstance.removeLayer(incidentTargetMarker);
  }
  incidentTargetMarker = null;
  updateBroadcastButtonState(false, null);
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
    const hrIdx = Math.max(0, Math.min(3, currentHr));
    const before = Array.isArray(spot.forecastAqi) ? spot.forecastAqi[hrIdx] : (spot.aqi + hrIdx * 12);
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

  if (typeof recalculateCurrentRouteExposure === 'function') {
    recalculateCurrentRouteExposure();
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

  if (typeof recalculateCurrentRouteExposure === 'function') {
    recalculateCurrentRouteExposure();
  }
}

function toggleClickToRoute() {
  clickRouteMode = !clickRouteMode;

  const btn = document.getElementById('btnToggleClickRoute');
  const searchArea = document.getElementById('searchRoutingControls');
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
    if (searchArea) searchArea.style.display = 'none';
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
    if (searchArea) searchArea.style.display = 'flex';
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

    if (incidentPinMode) {
      setIncidentTargetPin(lat, lng);
      return;
    }

    if (ecoPlannerMode) {
      placeSimulatedEcoBuffer(lat, lng);
      return;
    }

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

      if (stepLabel) stepLabel.textContent = 'Solving Clean Corridor...';
      if (coordsLabel) coordsLabel.textContent = 'Computing cleanest OpenStreetMap road corridor...';

      computeDynamicClickRoutes(clickRouteStart, clickRouteEnd);
    }
  });
}

function computePathMeanAqi(pathCoords, isCleanCorridor = false) {
  if (!Array.isArray(pathCoords) || pathCoords.length === 0) return isCleanCorridor ? 95 : 185;

  const hotspots = window.CONFIG?.INITIAL_HOTSPOTS || [];
  const greenBuffers = window.CONFIG?.GREEN_BUFFERS || [];
  const buffersEnabled = document.getElementById('toggleGreenBuffers')?.checked ?? true;
  const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);

  const rad = (WIND_VECTOR.directionDeg * Math.PI) / 180;
  const dLatDir = Math.cos(rad);
  const dLngDir = Math.sin(rad);
  const speedScale = Math.max(0.5, WIND_VECTOR.speedKmh / 14);
  const windDriftFactor = currentHr * 0.0036 * speedScale;

  const stride = Math.max(1, Math.floor(pathCoords.length / 18));
  const samples = [];
  for (let i = 0; i < pathCoords.length; i += stride) {
    samples.push(pathCoords[i]);
  }
  samples.push(pathCoords[pathCoords.length - 1]);

  let totalAqi = 0;
  samples.forEach(([sLat, sLng]) => {
    let pointAqi = isCleanCorridor ? 82 : 124;

    hotspots.forEach(spot => {
      const shiftedLat = spot.coords[0] + dLatDir * windDriftFactor;
      const shiftedLng = spot.coords[1] + dLngDir * windDriftFactor;
      const distKm = haversineKm(sLat, sLng, shiftedLat, shiftedLng);
      const radiusKm = ((spot.radius || 1000) + currentHr * 130) / 1000;

      if (distKm < radiusKm * 1.8) {
        const effectiveSpotAqi = getMitigatedHotspotAqi(spot, currentHr).aqi;
        const influence = Math.max(0, 1 - distKm / (radiusKm * 1.8));
        pointAqi += (effectiveSpotAqi - 80) * influence * 0.85;
      }
    });

    activeIncidentFeatures.forEach(feat => {
      const [iLng, iLat] = feat.geometry.coordinates;
      const distKm = haversineKm(sLat, sLng, iLat, iLng);
      if (distKm < 1.2) {
        pointAqi += 45 * (1 - distKm / 1.2);
      }
    });

    if (buffersEnabled) {
      greenBuffers.forEach(buf => {
        if (isPointInPolygon(sLat, sLng, buf.coords)) {
          pointAqi *= 0.72;
        }
      });
    }

    simulatedEcoBuffers.forEach(buf => {
      const distKm = haversineKm(sLat, sLng, buf.coords[0], buf.coords[1]);
      if (distKm <= 1.4) {
        pointAqi *= 0.72;
      }
    });

    totalAqi += pointAqi;
  });

  return Math.max(38, Math.min(350, Math.round(totalAqi / samples.length)));
}

async function computeDynamicClickRoutes(start, end) {
  const mode = document.getElementById('commuterMode')?.value || 'pedestrian';
  const stepLabel = document.getElementById('clickRouteStep');
  const coordsLabel = document.getElementById('clickRouteCoords');

  if (typeof API !== 'undefined' && API.buildDynamicCorridorsFromCoords) {
    const result = await API.buildDynamicCorridorsFromCoords(start, end, mode);
    renderRoutes(result.fastest, result.green, {
      originLabel: 'Pinned Origin (A)',
      destLabel: 'Pinned Destination (B)'
    });

    if (typeof updateHealthImpactCard === 'function') {
      updateHealthImpactCard(result.fastest, result.green, mode);
    }

    const startNavBtn = document.getElementById('btnStartNavigation');
    if (startNavBtn && result?.green) {
      startNavBtn.style.display = 'inline-flex';
    }

    if (stepLabel) stepLabel.textContent = 'Clean Corridor Solved';
    if (coordsLabel) {
      coordsLabel.textContent = `Fastest: ${result.fastest.distanceKm} km | Clean: ${result.green.distanceKm} km.`;
    }
  }
}