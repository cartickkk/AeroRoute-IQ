// Auto-detect environment for seamless local + Vercel deployment
const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

const CITIES_CONFIG = {
  bhopal: {
    key: 'bhopal',
    label: 'Bhopal (Pilot)',
    center: [23.2599, 77.4126],
    zoom: 12,
    defaultOrigin: 'bhopal_station',
    defaultDest: 'sirt_bhopal',
    ecoSummary: 'Eco buffers like <b>Van Vihar & Lake Fringe</b> naturally filter particulate matter, providing a <b>15–25% localized PM reduction</b>.',
    origins: [
      { value: 'bhopal_station', label: 'Bhopal Railway Station' },
      { value: 'mp_nagar', label: 'MP Nagar Zone-1' },
      { value: 'new_market', label: 'New Market Commercial Hub' },
      { value: 'arera_colony', label: 'Arera Colony E-8' }
    ],
    destinations: [
      { value: 'sirt_bhopal', label: 'SIRT Campus, Ayodhya Bypass' },
      { value: 'bhopal_aiims', label: 'AIIMS Bhopal' },
      { value: 'van_vihar', label: 'Van Vihar Eco Buffer' },
      { value: 'bhel_industrial', label: 'BHEL Industrial Zone' }
    ],
    nodes: {
      bhopal_station: { name: 'Bhopal Railway Station', coords: [23.2683, 77.4126] },
      mp_nagar: { name: 'MP Nagar Zone-1', coords: [23.2332, 77.4343] },
      new_market: { name: 'New Market Commercial Hub', coords: [23.2348, 77.3999] },
      arera_colony: { name: 'Arera Colony E-8', coords: [23.2045, 77.4362] },
      sirt_bhopal: { name: 'SIRT Campus, Ayodhya Bypass', coords: [23.2845, 77.4561] },
      bhopal_aiims: { name: 'AIIMS Bhopal', coords: [23.2064, 77.4601] },
      van_vihar: { name: 'Van Vihar Eco Buffer', coords: [23.2312, 77.3653] },
      bhel_industrial: { name: 'BHEL Industrial Zone', coords: [23.2494, 77.4691] }
    },
    hotspots: [
      { name: 'BHEL Industrial Perimeter', coords: [23.2494, 77.4691], aqi: 285, radius: 1300 },
      { name: 'Hamidia Road Freight Corridor', coords: [23.2640, 77.4080], aqi: 248, radius: 950 },
      { name: 'MP Nagar Commercial Congestion', coords: [23.2332, 77.4343], aqi: 212, radius: 850 },
      { name: 'Ayodhya Bypass Construction Belt', coords: [23.2790, 77.4480], aqi: 225, radius: 1000 },
      { name: 'New Market Peak Hour Corridor', coords: [23.2348, 77.3999], aqi: 185, radius: 750 },
      { name: 'Rani Kamlapati Station Hub', coords: [23.2290, 77.4385], aqi: 162, radius: 700 },
      { name: 'Arera Colony Residential Canopy', coords: [23.2045, 77.4362], aqi: 72, radius: 900 },
      { name: 'Van Vihar Green Buffer Zone', coords: [23.2312, 77.3653], aqi: 48, radius: 1100 }
    ],
    greenBuffers: [
      {
        name: 'Van Vihar National Eco Buffer',
        type: 'Protected Biosphere Reserve',
        pmDepositionBenefit: '-24%',
        coords: [
          [23.2360, 77.3620],
          [23.2310, 77.3780],
          [23.2180, 77.3850],
          [23.2120, 77.3710],
          [23.2200, 77.3540]
        ]
      },
      {
        name: 'Upper Lake (Bhoj Wetland) Eco Fringe',
        type: 'Riparian Wetland & Shoreline Buffer',
        pmDepositionBenefit: '-18%',
        coords: [
          [23.2570, 77.3780],
          [23.2500, 77.3950],
          [23.2380, 77.3820],
          [23.2420, 77.3550],
          [23.2510, 77.3400]
        ]
      },
      {
        name: 'Char Imli / Arera High-Canopy Corridor',
        type: 'Urban Forestry Canopy Belt',
        pmDepositionBenefit: '-15%',
        coords: [
          [23.2230, 77.4180],
          [23.2290, 77.4280],
          [23.2180, 77.4350],
          [23.2110, 77.4220]
        ]
      }
    ]
  },
  mumbai: {
    key: 'mumbai',
    label: 'Mumbai (IIT Bombay)',
    center: [19.1150, 72.9050],
    zoom: 12,
    defaultOrigin: 'vikhroli_station',
    defaultDest: 'iit_bombay',
    ecoSummary: 'Eco buffers like <b>Powai Lake & Sanjay Gandhi National Park</b> filter urban aerosols, providing a <b>16–25% localized PM reduction</b>.',
    origins: [
      { value: 'vikhroli_station', label: 'Vikhroli Railway Station (EEH)' },
      { value: 'andheri_east', label: 'Andheri East MIDC / SEEPZ' },
      { value: 'kurla_junction', label: 'Kurla LBS Marg Traffic Hub' },
      { value: 'hiranandani_powai', label: 'Hiranandani Gardens, Powai' }
    ],
    destinations: [
      { value: 'iit_bombay', label: 'IIT Bombay Main Gate, Powai' },
      { value: 'bkc_hub', label: 'Bandra Kurla Complex (BKC)' },
      { value: 'sgnp_gate', label: 'Sanjay Gandhi National Park Eco Buffer' },
      { value: 'chembur_industrial', label: 'Chembur Refinery & Trombay Belt' }
    ],
    nodes: {
      iit_bombay: { name: 'IIT Bombay Main Gate, Powai', coords: [19.1254, 72.9154] },
      hiranandani_powai: { name: 'Hiranandani Gardens, Powai', coords: [19.1187, 72.9073] },
      vikhroli_station: { name: 'Vikhroli Railway Station (EEH)', coords: [19.1112, 72.9278] },
      andheri_east: { name: 'Andheri East MIDC / SEEPZ', coords: [19.1268, 72.8748] },
      bkc_hub: { name: 'Bandra Kurla Complex (BKC)', coords: [19.0674, 72.8679] },
      sgnp_gate: { name: 'Sanjay Gandhi National Park Eco Buffer', coords: [19.2147, 72.9106] },
      kurla_junction: { name: 'Kurla LBS Marg Traffic Hub', coords: [19.0726, 72.8794] },
      chembur_industrial: { name: 'Chembur Refinery & Trombay Belt', coords: [19.0485, 72.9022] }
    },
    hotspots: [
      { name: 'Chembur Refinery & Trombay Industrial Plume', coords: [19.0485, 72.9022], aqi: 274, radius: 1400 },
      { name: 'Kurla LBS Marg & Saki Naka Congestion', coords: [19.0860, 72.8885], aqi: 236, radius: 1050 },
      { name: 'Andheri MIDC / JVLR Heavy Transit', coords: [19.1268, 72.8748], aqi: 218, radius: 950 },
      { name: 'Eastern Express Highway (Vikhroli Freight)', coords: [19.1112, 72.9278], aqi: 196, radius: 850 },
      { name: 'BKC Construction & Vehicular Hub', coords: [19.0674, 72.8679], aqi: 178, radius: 800 },
      { name: 'Powai Lake & IITB Forested Eco Zone', coords: [19.1290, 72.9050], aqi: 46, radius: 1200 },
      { name: 'Aarey Milk Colony Canopy Belt', coords: [19.1460, 72.8820], aqi: 54, radius: 1150 }
    ],
    greenBuffers: [
      {
        name: 'IIT Bombay & Powai Lake Riparian Eco Buffer',
        type: 'Lakeside Forested Microclimate',
        pmDepositionBenefit: '-22%',
        coords: [
          [19.1380, 72.8980],
          [19.1370, 72.9180],
          [19.1240, 72.9170],
          [19.1230, 72.8970]
        ]
      },
      {
        name: 'Aarey Forest & SGNP Southern Canopy Shield',
        type: 'Protected Urban Forest Reserve',
        pmDepositionBenefit: '-25%',
        coords: [
          [19.1620, 72.8720],
          [19.1580, 72.8960],
          [19.1410, 72.8940],
          [19.1440, 72.8700]
        ]
      },
      {
        name: 'Vikhroli Mangrove Coastal Bio-Shield',
        type: 'Estuarine Mangrove Wetland',
        pmDepositionBenefit: '-19%',
        coords: [
          [19.1150, 72.9340],
          [19.1130, 72.9480],
          [19.0940, 72.9450],
          [19.0960, 72.9310]
        ]
      }
    ]
  }
};

const CONFIG = {
  API_BASE_URL: isLocalhost ? 'http://127.0.0.1:5000/api' : `${window.location.origin}/api`,
  SUPABASE_URL: 'https://lajeqjtepahrefdngyjs.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxhamVxanRlcGFocmVmZG5neWpzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA5MTIzODQsImV4cCI6MjEwNjQ4ODM4NH0.PYQzAe48tbOCJeUr-s9LyoAAVlVi7RKwvDue8EAHCLU',
  MAKE_WEBHOOK_URL: 'https://hook.eu1.make.com/24q985o629h9l0w6w02556b8q8m33302',
  ACTIVE_CITY: 'bhopal',
  CITIES: CITIES_CONFIG,
  DEFAULT_CENTER: CITIES_CONFIG.bhopal.center,
  DEFAULT_ZOOM: CITIES_CONFIG.bhopal.zoom,
  NODES: { ...CITIES_CONFIG.bhopal.nodes, ...CITIES_CONFIG.mumbai.nodes },
  INITIAL_HOTSPOTS: CITIES_CONFIG.bhopal.hotspots,
  GREEN_BUFFERS: CITIES_CONFIG.bhopal.greenBuffers
};

window.CONFIG = CONFIG;