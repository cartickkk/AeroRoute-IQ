const GEOJSON_STORAGE_KEY = 'aeroroute_incidents_geojson_v1';

const INCIDENT_COLOR_MAP = {
  'Open Municipal Waste Burning': { color: '#f97316', label: 'Orange Broadcast Zone' },
  'Uncovered Construction Dust Plume': { color: '#eab308', label: 'Amber Broadcast Zone' },
  'Heavy Commercial Diesel Idling': { color: '#ec4899', label: 'Magenta Broadcast Zone' },
  'Local Boiler / Furnace Smoke': { color: '#a855f7', label: 'Violet Broadcast Zone' }
};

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

  async getLiveTelemetry(lat = CONFIG.DEFAULT_CENTER[0], lon = CONFIG.DEFAULT_CENTER[1]) {
    try {
      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=wind_speed_10m,wind_direction_10m`;
      const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5`;

      const [weatherRes, airRes] = await Promise.all([
        fetch(weatherUrl, { signal: AbortSignal.timeout(2500) }),
        fetch(airUrl, { signal: AbortSignal.timeout(2500) })
      ]);

      if (!weatherRes.ok || !airRes.ok) throw new Error('Live telemetry feed unavailable');

      const weatherData = await weatherRes.json();
      const airData = await airRes.json();

      const liveWindSpeed = weatherData?.current?.wind_speed_10m ?? 14;
      const liveWindFromDeg = weatherData?.current?.wind_direction_10m ?? 315;
      const liveAqi = Math.round(airData?.current?.us_aqi ?? 165);
      const livePm25 = Math.round(airData?.current?.pm_2_5 ?? Math.round(liveAqi * 0.72));

      const wind = this.parseWindVector(liveWindSpeed, liveWindFromDeg);
      const statusMeta = this.classifyAqiStatus(liveAqi);

      return {
        source: 'LIVE',
        cityAqi: liveAqi,
        statusLabel: statusMeta.label,
        statusClass: statusMeta.cssClass,
        peakPm25: livePm25,
        activeHotspots: CONFIG.INITIAL_HOTSPOTS ? CONFIG.INITIAL_HOTSPOTS.length : 8,
        wind
      };
    } catch (err) {
      console.warn('Live feed fallback activated:', err.message);
      const fallbackStatus = await this.getCityStatus();
      const statusMeta = this.classifyAqiStatus(fallbackStatus.cityAqi);

      return {
        source: 'SIM',
        cityAqi: fallbackStatus.cityAqi,
        statusLabel: statusMeta.label,
        statusClass: statusMeta.cssClass,
        peakPm25: fallbackStatus.peakPm25,
        activeHotspots: fallbackStatus.activeHotspots,
        wind: this.parseWindVector(14, 315)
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

  async saveIncidentGeoJson(lat, lng, incidentType, cityKey = 'bhopal') {
    const theme = this.getIncidentTheme(incidentType);

    const feature = {
      type: 'Feature',
      id: `inc_${Date.now()}`,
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
        reportedAt: new Date().toISOString()
      }
    };

    const collection = this.getLocalGeoJsonCollection();
    collection.features.push(feature);
    collection.metadata.generatedAt = new Date().toISOString();
    localStorage.setItem(GEOJSON_STORAGE_KEY, JSON.stringify(collection));

    let syncedToSupabase = false;
    const client = window.supabaseClient;
    if (client && typeof client.from === 'function') {
      Promise.resolve()
        .then(() =>
          client.from('spatial_incidents').insert([{
            incident_id: feature.id,
            city: cityKey,
            incident_type: incidentType,
            latitude: lat,
            longitude: lng,
            geojson: feature,
            created_at: feature.properties.reportedAt
          }])
        )
        .catch(() => {});
    }

    return { feature, collection, syncedToSupabase };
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

  async getCityStatus() {
    try {
      const res = await fetch(`${CONFIG.API_BASE_URL}/status`, { signal: AbortSignal.timeout(1200) });
      if (!res.ok) throw new Error();
      return await res.json();
    } catch {
      return { cityAqi: 218, peakPm25: 168, activeHotspots: 8 };
    }
  },

  async computeRoutes(originKey, destKey, commuterMode) {
    try {
      const res = await fetch(`${CONFIG.API_BASE_URL}/route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin: originKey, destination: destKey, mode: commuterMode }),
        signal: AbortSignal.timeout(1500)
      });
      if (!res.ok) throw new Error();
      return await res.json();
    } catch {
      const origin = CONFIG.NODES[originKey].coords;
      const dest = CONFIG.NODES[destKey].coords;
      
      const midLat = (origin[0] + dest[0]) / 2;
      const midLng = (origin[1] + dest[1]) / 2;

      const fastestPath = [origin, [midLat + 0.003, midLng + 0.002], dest];
      const cleanPath = [origin, [midLat - 0.015, midLng - 0.012], dest];

      return {
        fastest: { path: fastestPath, durationMin: 18, meanAqi: 235 },
        green: { path: cleanPath, durationMin: 22, meanAqi: 114, inhalationReduction: 38 }
      };
    }
  }
};