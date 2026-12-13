const GEOJSON_STORAGE_KEY = 'aeroroute_incidents_geojson_v1';

const INCIDENT_COLOR_MAP = {
  'Open Municipal Waste Burning': { color: '#f97316', label: 'Orange Broadcast Zone' },
  'Uncovered Construction Dust Plume': { color: '#eab308', label: 'Amber Broadcast Zone' },
  'Heavy Commercial Diesel Idling': { color: '#ec4899', label: 'Magenta Broadcast Zone' },
  'Local Boiler / Furnace Smoke': { color: '#a855f7', label: 'Violet Broadcast Zone' }
};

function resolveMakeWebhookUrl(explicitUrl = '') {
  const candidate = (
    explicitUrl ||
    window.CONFIG?.MAKE_WEBHOOK_URL ||
    window.AEROROUTE_MAKE_WEBHOOK_URL ||
    ''
  ).trim();

  if (!candidate || candidate.includes('YOUR_ACTUAL_WEBHOOK_ID') || candidate.includes('YOUR_WEBHOOK_ID_HERE')) {
    return '';
  }
  return candidate;
}

function calcDistanceKm(lat1, lon1, lat2, lon2) {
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

function getBackendRouteEndpoint() {
  const host = window.location.hostname;
  if (host === '127.0.0.1' || host === 'localhost') {
    return 'http://127.0.0.1:5000/api/route';
  }
  return '/api/route';
}

const API = {
  getIncidentTheme(incidentType) {
    return INCIDENT_COLOR_MAP[incidentType] || { color: '#f97316', label: 'Orange Broadcast Zone' };
  },

  classifyAqiStatus(aqi) {
    if (aqi <= 50) return { label: 'Good', cssClass: 'safe' };
    if (aqi <= 100) return { label: 'Moderate', cssClass: 'warning' };
    if (aqi <= 200) return { label: 'Poor', cssClass: 'danger' };
    return { label: 'Severe', cssClass: 'danger' };
  },

  parseWindVector(speedKmh, fromDeg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const normalizedFrom = ((Math.round(fromDeg) % 360) + 360) % 360;
    const cardinal = dirs[Math.round(normalizedFrom / 45) % 8];
    const downwindDeg = (normalizedFrom + 180) % 360;

    return {
      speedKmh: Math.round(speedKmh),
      fromDeg: normalizedFrom,
      directionDeg: downwindDeg,
      label: `${cardinal} (${normalizedFrom}°)`
    };
  },

  findCurrentHourIndex(timeArray) {
    if (!Array.isArray(timeArray) || timeArray.length === 0) return 0;
    const nowMs = Date.now();
    let bestIdx = 0;
    let minDiff = Infinity;
    timeArray.forEach((isoStr, idx) => {
      const diff = Math.abs(new Date(isoStr).getTime() - nowMs);
      if (diff < minDiff) {
        minDiff = diff;
        bestIdx = idx;
      }
    });
    return bestIdx;
  },

  async searchCityPlaces(queryText, cityKey = 'bhopal') {
    const cityCfg = window.CONFIG?.CITIES?.[cityKey] || window.CONFIG?.CITIES?.bhopal;
    const popular = cityCfg.popularPlaces || [];
    const q = (queryText || '').trim().toLowerCase();

    const localMatches = q
      ? popular.filter(
          p => p.name.toLowerCase().includes(q) || p.area.toLowerCase().includes(q)
        )
      : popular.slice(0, 8);

    if (q.length < 3) {
      return localMatches.slice(0, 8);
    }

    try {
      const cityName = cityKey === 'mumbai' ? 'Mumbai' : 'Bhopal';
      const viewbox = cityCfg.bbox || '77.32,23.16,77.52,23.33';
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        `${queryText}, ${cityName}, India`
      )}&viewbox=${viewbox}&bounded=1&limit=5`;

      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return localMatches.slice(0, 8);
      const data = await res.json();

      const liveMatches = (Array.isArray(data) ? data : []).map(item => {
        const parts = (item.display_name || '').split(',').map(s => s.trim());
        return {
          name: parts[0] || queryText,
          area: parts.slice(1, 3).join(', ') || cityName,
          coords: [parseFloat(item.lat), parseFloat(item.lon)],
          tag: 'OSM Live'
        };
      });

      const merged = [...localMatches];
      liveMatches.forEach(lm => {
        if (!merged.some(m => m.name.toLowerCase() === lm.name.toLowerCase())) {
          merged.push(lm);
        }
      });
      return merged.slice(0, 8);
    } catch {
      return localMatches.slice(0, 8);
    }
  },

  async reverseGeocodeCoords(lat, lng) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=17`;
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const addr = data.address || {};
      const street = addr.road || addr.suburb || addr.neighbourhood || addr.college || addr.amenity;
      const area = addr.city_district || addr.city || addr.town || 'Live GPS';
      return street ? `${street}, ${area}` : `My Location (${lat.toFixed(4)}°, ${lng.toFixed(4)}°)`;
    } catch {
      return `My Live GPS (${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E)`;
    }
  },

  getDiurnalRushFactor(hourOffset = 0) {
    const hr = (new Date().getHours() + hourOffset) % 24;
    if ((hr >= 8 && hr <= 10) || (hr >= 18 && hr <= 21)) return 1.14;
    if (hr >= 12 && hr <= 16) return 0.92;
    if (hr >= 1 && hr <= 5) return 0.84;
    return 1.0;
  },

  async getLiveCityForecast(cityKey = 'bhopal') {
    const cityCfg = window.CONFIG?.CITIES?.[cityKey] || window.CONFIG?.CITIES?.bhopal;
    const hotspots = cityCfg.hotspots || [];

    try {
      const lats = [cityCfg.center[0], ...hotspots.map(h => h.coords[0])].join(',');
      const lons = [cityCfg.center[1], ...hotspots.map(h => h.coords[1])].join(',');

      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${cityCfg.center[0]}&longitude=${cityCfg.center[1]}&hourly=wind_speed_10m,wind_direction_10m&forecast_days=2&timezone=auto`;
      const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&hourly=us_aqi,pm2_5&forecast_days=2&timezone=auto`;

      const [weatherRes, airRes] = await Promise.all([
        fetch(weatherUrl, { signal: AbortSignal.timeout(3200) }),
        fetch(airUrl, { signal: AbortSignal.timeout(3200) })
      ]);

      if (!weatherRes.ok || !airRes.ok) throw new Error('Live multi-point forecast unavailable');

      const weatherData = await weatherRes.json();
      const airRaw = await airRes.json();
      const airList = Array.isArray(airRaw) ? airRaw : [airRaw];

      const wHourly = weatherData.hourly || {};
      const wBaseIdx = this.findCurrentHourIndex(wHourly.time);

      const hourlyWinds = [0, 1, 2, 3].map(offset => {
        const idx = Math.min((wHourly.wind_speed_10m?.length || 1) - 1, wBaseIdx + offset);
        const spd = wHourly.wind_speed_10m?.[idx] ?? (14 + offset * 2);
        const dir = wHourly.wind_direction_10m?.[idx] ?? 315;
        return this.parseWindVector(spd, dir);
      });

      const centerAir = airList[0]?.hourly || {};
      const aBaseIdx = this.findCurrentHourIndex(centerAir.time);
      const baseRegionalAqi = Number(centerAir.us_aqi?.[aBaseIdx] ?? 110);

      const dynamicHotspots = hotspots.map((spot, i) => {
        const locAir = airList[i + 1]?.hourly || centerAir;
        const locIdx = this.findCurrentHourIndex(locAir.time);
        const isCleanZone = spot.aqi <= 75;

        const forecastAqi = [0, 1, 2, 3].map(hrOffset => {
          const tIdx = Math.min((locAir.us_aqi?.length || 1) - 1, locIdx + hrOffset);
          const locRegionalAqi = Number(locAir.us_aqi?.[tIdx] ?? baseRegionalAqi);
          const windSpd = hourlyWinds[hrOffset]?.speedKmh ?? 14;
          const ventilationFactor = Math.max(0.82, Math.min(1.12, 14 / Math.max(6, windSpd)));
          const rushFactor = this.getDiurnalRushFactor(hrOffset);

          if (isCleanZone) {
            const cleanBlended = spot.aqi * 0.65 + locRegionalAqi * 0.35;
            return Math.max(28, Math.min(110, Math.round(cleanBlended * ventilationFactor)));
          }

          const regionalRatio = Math.max(0.65, Math.min(1.5, locRegionalAqi / 110));
          const blended = spot.aqi * (0.62 + 0.38 * regionalRatio) * ventilationFactor * rushFactor;
          return Math.max(55, Math.min(420, Math.round(blended)));
        });

        return {
          ...spot,
          aqi: forecastAqi[0],
          forecastAqi
        };
      });

      const liveCityAqi = Math.round(baseRegionalAqi);
      const peakLivePm = Math.max(
        Math.round(centerAir.pm2_5?.[aBaseIdx] ?? 65),
        ...dynamicHotspots.map(h => Math.round(h.aqi * 0.68))
      );
      const statusMeta = this.classifyAqiStatus(liveCityAqi);

      return {
        source: 'LIVE',
        cityAqi: liveCityAqi,
        statusLabel: statusMeta.label,
        statusClass: statusMeta.cssClass,
        peakPm25: peakLivePm,
        hourlyWinds,
        wind: hourlyWinds[0],
        hotspots: dynamicHotspots
      };
    } catch (err) {
      console.warn('Live multi-coordinate forecast fallback activated:', err.message);
      const fallbackStatus = await this.getCityStatus(cityKey);
      const statusMeta = this.classifyAqiStatus(fallbackStatus.cityAqi);

      const hourlyWinds = [0, 1, 2, 3].map((hr, idx) =>
        this.parseWindVector(14 + idx * 2, (315 + idx * 8) % 360)
      );
      const dynamicHotspots = hotspots.map(spot => ({
        ...spot,
        forecastAqi: [0, 1, 2, 3].map(hr =>
          Math.round(spot.aqi * this.getDiurnalRushFactor(hr))
        )
      }));

      return {
        source: 'SIM',
        cityAqi: fallbackStatus.cityAqi,
        statusLabel: statusMeta.label,
        statusClass: statusMeta.cssClass,
        peakPm25: fallbackStatus.peakPm25,
        hourlyWinds,
        wind: hourlyWinds[0],
        hotspots: dynamicHotspots
      };
    }
  },

  getLocalGeoJsonCollection() {
    try {
      const raw = localStorage.getItem(GEOJSON_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse stored GeoJSON:', e);
    }
    return {
      type: 'FeatureCollection',
      metadata: {
        system: 'AeroRoute IQ Spatial Store',
        crs: 'EPSG:4326',
        generatedAt: new Date().toISOString()
      },
      features: []
    };
  },

  async sendTelegramIncidentAlert(payload, explicitWebhookUrl = '') {
    const webhookUrl = resolveMakeWebhookUrl(explicitWebhookUrl);
    if (!webhookUrl) {
      console.warn('Make.com webhook URL is not configured in CONFIG.MAKE_WEBHOOK_URL.');
      return { sent: false, reason: 'missing_webhook_url' };
    }

    const latNum = Number(payload.lat);
    const lngNum = Number(payload.lng);
    const cityUpper = (payload.city || 'bhopal').toUpperCase();
    const incidentType = payload.incidentType || 'Open Municipal Waste Burning';
    const zoneLabel = payload.zoneLabel || 'Orange Broadcast Zone';
    const reportedAt = payload.reportedAt || new Date().toISOString();

    const body = JSON.stringify({
      source: 'AeroRoute IQ',
      incident_id: payload.id || `inc_${Date.now()}`,
      city: payload.city || 'bhopal',
      incident_type: incidentType,
      zone_label: zoneLabel,
      zone_color: payload.zoneColor || '#f97316',
      latitude: latNum,
      longitude: lngNum,
      location: payload.locationText || `${latNum.toFixed(4)}° N, ${lngNum.toFixed(4)}° E (${cityUpper})`,
      radius_meters: payload.radiusMeters || 750,
      aqi_penalty: payload.aqiPenalty || 45,
      reported_at: reportedAt,
      message: `🚨 AeroRoute IQ Alert (${cityUpper}): ${incidentType} at ${latNum.toFixed(4)}, ${lngNum.toFixed(4)} [${zoneLabel}]`
    });

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(6000)
      });
      return { sent: res.ok, status: res.status };
    } catch (primaryErr) {
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body,
          signal: AbortSignal.timeout(6000)
        });
        return { sent: true, mode: 'no-cors' };
      } catch (fallbackErr) {
        console.warn('Make.com webhook delivery failed:', fallbackErr?.message || primaryErr?.message);
        return { sent: false, error: fallbackErr?.message || primaryErr?.message };
      }
    }
  },

  async saveIncidentGeoJson(lat, lng, incidentType, cityKey = 'bhopal', extraOptions = {}) {
    const theme = this.getIncidentTheme(incidentType);
    const reportedAt = new Date().toISOString();
    const id = `inc_${Date.now()}`;

    const feature = {
      type: 'Feature',
      id,
      geometry: {
        type: 'Point',
        coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))]
      },
      properties: {
        incidentType,
        zoneColor: theme.color,
        zoneLabel: theme.label,
        city: cityKey,
        aqiPenalty: 45,
        radiusMeters: 750,
        reportedAt
      }
    };

    const collection = this.getLocalGeoJsonCollection();
    collection.features.push(feature);
    collection.metadata.generatedAt = reportedAt;
    localStorage.setItem(GEOJSON_STORAGE_KEY, JSON.stringify(collection));

    let syncedToSupabase = false;
    const client = window.supabaseClient;
    if (client && typeof client.from === 'function') {
      try {
        const { error } = await client.from('spatial_incidents').insert([{
          incident_id: feature.id,
          city: cityKey,
          incident_type: incidentType,
          latitude: lat,
          longitude: lng,
          geojson: feature,
          created_at: reportedAt
        }]);
        syncedToSupabase = !error;
      } catch {
        syncedToSupabase = false;
      }
    }

    let alertedTelegram = false;
    if (extraOptions.sendAlert === true) {
      const alertResult = await this.sendTelegramIncidentAlert(
        {
          id,
          city: cityKey,
          incidentType,
          zoneLabel: theme.label,
          zoneColor: theme.color,
          lat,
          lng,
          radiusMeters: feature.properties.radiusMeters,
          aqiPenalty: feature.properties.aqiPenalty,
          reportedAt
        },
        extraOptions.webhookUrl
      );
      alertedTelegram = Boolean(alertResult?.sent);
    }

    return { feature, collection, syncedToSupabase, alertedTelegram };
  },

  async loadStoredIncidentsGeoJson() {
    const localCollection = this.getLocalGeoJsonCollection();

    const client = window.supabaseClient;
    if (client && typeof client.from === 'function') {
      try {
        const { data, error } = await client
          .from('spatial_incidents')
          .select('incident_id, geojson')
          .order('created_at', { ascending: true })
          .limit(50);

        if (!error && Array.isArray(data) && data.length > 0) {
          const existingIds = new Set(localCollection.features.map(f => f.id));
          data.forEach(row => {
            if (row.geojson && !existingIds.has(row.incident_id)) {
              localCollection.features.push(row.geojson);
            }
          });
          localStorage.setItem(GEOJSON_STORAGE_KEY, JSON.stringify(localCollection));
        }
      } catch {
        // Stay on local GeoJSON store
      }
    }

    return localCollection;
  },

  clearStoredIncidents() {
    localStorage.removeItem(GEOJSON_STORAGE_KEY);
    return this.getLocalGeoJsonCollection();
  },

  async getCityStatus(cityKey = 'bhopal') {
    return cityKey === 'mumbai'
      ? { cityAqi: 186, peakPm25: 142, activeHotspots: 7 }
      : { cityAqi: 218, peakPm25: 168, activeHotspots: 8 };
  },

  async _queryOsrmWaypoints(waypoints) {
    const coordStr = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?alternatives=true&overview=full&geometries=geojson`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.routes || []).map(rt => ({
        path: rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        distanceKm: Math.max(0.4, Math.round((rt.distance / 1000) * 10) / 10)
      }));
    } catch {
      return [];
    }
  },

  async fetchOsrmBackupRoutes(originCoords, destCoords, commuterMode, requestBody) {
    const speedKmh = commuterMode === 'motorbike' ? 31.0 : commuterMode === 'vehicle' ? 27.5 : commuterMode === 'cyclist' ? 15.8 : 6.2;
    const ventLpm = commuterMode === 'motorbike' ? 32 : commuterMode === 'vehicle' ? 12 : commuterMode === 'cyclist' ? 45 : 28;
    const filter = commuterMode === 'vehicle' ? 0.35 : 1.0;

    const directRoutes = await this._queryOsrmWaypoints([originCoords, destCoords]);
    if (directRoutes.length === 0) throw new Error('OSRM backup unavailable');

    const hazards = (requestBody?.hotspots || []).filter(h => (h.effectiveAqi || h.aqi) > 115);

    const scoreCandidate = (cand) => {
      const durationMin = Math.max(3, Math.round((cand.distanceKm / speedKmh) * 60));
      const meanAqi = typeof computePathMeanAqi === 'function'
        ? computePathMeanAqi(cand.path, false)
        : 145;
      const hazardScore = hazards.reduce((acc, h) => {
        const rKm = (h.radius || 950) / 1000;
        const hits = cand.path.filter(p => calcDistanceKm(p[0], p[1], h.coords[0], h.coords[1]) <= rKm).length;
        return acc + hits * ((h.effectiveAqi || h.aqi) / 100);
      }, 0);
      const inhaledUg = Math.round((meanAqi * 0.72) * (ventLpm / 1000) * durationMin * filter * 10) / 10;
      return {
        path: cand.path,
        distanceKm: cand.distanceKm,
        durationMin,
        meanAqi,
        hazardScore,
        inhaledUg,
        cigarettes: Math.round((inhaledUg / 22) * 10) / 10
      };
    };

    const scoredDirect = directRoutes.map(scoreCandidate);
    const shortest = [...scoredDirect].sort((a, b) => a.distanceKm - b.distanceKm)[0];

    const dLat = destCoords[0] - originCoords[0];
    const dLng = destCoords[1] - originCoords[1];
    const len = Math.sqrt(dLat * dLat + dLng * dLng) || 1;
    const uAlong = [dLat / len, dLng / len];
    const perpLeft = [-dLng / len, dLat / len];
    const perpRight = [dLng / len, -dLat / len];

    const cleanWpSets = [];
    const pollutedWpSets = [];

    const topHazards = [...hazards].sort((a, b) => (b.effectiveAqi || b.aqi) - (a.effectiveAqi || a.aqi));
    topHazards.slice(0, 2).forEach(h => {
      pollutedWpSets.push([h.coords]);
      const rKm = (h.radius || 950) / 1000;
      const minD = Math.min(...shortest.path.map(p => calcDistanceKm(p[0], p[1], h.coords[0], h.coords[1])));
      if (minD < rKm * 1.15) {
        const rDeg = (rKm * 1.55) / 111.0;
        const tDeg = (rKm * 0.6) / 111.0;
        [perpLeft, perpRight].forEach(perp => {
          cleanWpSets.push([
            [h.coords[0] + perp[0] * rDeg - uAlong[0] * tDeg, h.coords[1] + perp[1] * rDeg - uAlong[1] * tDeg],
            [h.coords[0] + perp[0] * rDeg + uAlong[0] * tDeg, h.coords[1] + perp[1] * rDeg + uAlong[1] * tDeg]
          ]);
        });
      }
    });

    (requestBody?.greenBuffers || []).forEach(buf => {
      if (Array.isArray(buf.coords) && buf.coords.length > 0) {
        const cLat = buf.coords.reduce((s, p) => s + p[0], 0) / buf.coords.length;
        const cLng = buf.coords.reduce((s, p) => s + p[1], 0) / buf.coords.length;
        cleanWpSets.push([[cLat, cLng]]);
      }
    });

    const midLat = (originCoords[0] + destCoords[0]) / 2;
    const midLng = (originCoords[1] + destCoords[1]) / 2;
    const offset = Math.min(0.014, Math.max(0.006, len * 0.28));
    cleanWpSets.push([[midLat + perpLeft[0] * offset, midLng + perpLeft[1] * offset]]);
    cleanWpSets.push([[midLat + perpRight[0] * offset, midLng + perpRight[1] * offset]]);

    const allWpJobs = [
      ...cleanWpSets.slice(0, 5).map(wps => ({ bucket: 'clean', wps })),
      ...pollutedWpSets.map(wps => ({ bucket: 'polluted', wps }))
    ];

    const altResults = await Promise.all(
      allWpJobs.map(async job => ({
        bucket: job.bucket,
        routes: await this._queryOsrmWaypoints([originCoords, ...job.wps, destCoords])
      }))
    );

    const allScored = [...scoredDirect];
    const pollutedPool = [...scoredDirect];

    altResults.forEach(entry => {
      entry.routes.forEach(rt => {
        const sc = scoreCandidate(rt);
        allScored.push(sc);
        if (entry.bucket === 'polluted') pollutedPool.push(sc);
      });
    });

    const maxKm = shortest.distanceKm * 1.35 + 0.45;
    const plausiblePolluted = pollutedPool.filter(c => c.distanceKm <= maxKm);
    const fastest = (plausiblePolluted.length > 0 ? plausiblePolluted : pollutedPool)
      .sort((a, b) => (b.hazardScore - a.hazardScore) || (b.meanAqi - a.meanAqi) || (b.inhaledUg - a.inhaledUg))[0];

    const alts = allScored.filter(c => c !== fastest && c.distanceKm <= maxKm);
    const healthy = alts.filter(c => c.inhaledUg < fastest.inhaledUg);
    const pool = healthy.length > 0 ? healthy : alts;

    const green = pool.sort((a, b) => (a.inhaledUg - b.inhaledUg) || (a.meanAqi - b.meanAqi))[0] || { ...shortest };
    return { fastest, green, graphSource: 'OSRM_CLIENT_DUAL_SOLVER' };
  },

  async buildDynamicCorridorsFromCoords(originCoords, destCoords, commuterMode = 'pedestrian') {
    const activeCity = window.CONFIG?.ACTIVE_CITY || 'bhopal';
    const currentHr = parseInt(document.getElementById('timeForecastSlider')?.value || '0', 10);
    const buffersEnabled = document.getElementById('toggleGreenBuffers')?.checked ?? true;

    const hotspotsPayload = (window.CONFIG?.INITIAL_HOTSPOTS || []).map(spot => ({
      name: spot.name,
      coords: spot.coords,
      radius: spot.radius || 950,
      aqi: spot.aqi,
      effectiveAqi: typeof getMitigatedHotspotAqi === 'function'
        ? getMitigatedHotspotAqi(spot, currentHr).aqi
        : spot.aqi
    }));

    const incidentsPayload = (typeof activeIncidentFeatures !== 'undefined' && Array.isArray(activeIncidentFeatures))
      ? activeIncidentFeatures.map(f => ({
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          radiusMeters: f.properties?.radiusMeters || 750
        }))
      : [];

    const simBuffersPayload = (typeof simulatedEcoBuffers !== 'undefined' && Array.isArray(simulatedEcoBuffers))
      ? simulatedEcoBuffers.map(b => ({ lat: b.coords[0], lng: b.coords[1] }))
      : [];

    const requestBody = {
      city: activeCity,
      originCoords,
      destCoords,
      mode: commuterMode,
      forecastHour: currentHr,
      wind: typeof WIND_VECTOR !== 'undefined' ? WIND_VECTOR : { directionDeg: 135, speedKmh: 14 },
      hotspots: hotspotsPayload,
      incidents: incidentsPayload,
      greenBuffers: buffersEnabled ? (window.CONFIG?.GREEN_BUFFERS || []) : [],
      simulatedBuffers: simBuffersPayload
    };

    try {
      const endpoint = getBackendRouteEndpoint();
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        throw new Error(`Backend route solver returned HTTP ${response.status}`);
      }

      const data = await response.json();
      if (data.fastest && data.green) {
        return data;
      }
      throw new Error('Malformed route response');
    } catch (err) {
      console.warn('Primary backend solver fallback, using client tangent bypass:', err.message);
      return await this.fetchOsrmBackupRoutes(originCoords, destCoords, commuterMode, requestBody);
    }
  },

  async computeRoutes(originKey, destKey, commuterMode) {
    const cityCfg = CONFIG.CITIES[CONFIG.ACTIVE_CITY] || CONFIG.CITIES.bhopal;
    const originCoords = CONFIG.NODES?.[originKey]?.coords || cityCfg.defaultOrigin.coords;
    const destCoords = CONFIG.NODES?.[destKey]?.coords || cityCfg.defaultDest.coords;
    return this.buildDynamicCorridorsFromCoords(originCoords, destCoords, commuterMode);
  }
};