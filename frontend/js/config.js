window.CONFIG = {
  API_BASE_URL: 'http://127.0.0.1:5000/api',
  // Paste your exact Make.com Custom Webhook URL below (e.g., 'https://hook.eu1.make.com/xxxxxxxxxxxx')
  MAKE_WEBHOOK_URL: 'https://hook.eu1.make.com/xq7iotlsa8ra3vx28o4687u3xhcqcbt3',
  ACTIVE_CITY: 'bhopal',
  DEFAULT_CENTER: [23.2465, 77.4185],
  DEFAULT_ZOOM: 13,

  CITIES: {
    bhopal: {
      name: 'Bhopal',
      center: [23.2465, 77.4185],
      zoom: 13,
      bbox: '77.32,23.16,77.52,23.33',
      defaultOrigin: { name: 'Bhopal Railway Station', area: 'Platform 1 / Hamidia Rd', coords: [23.2686, 77.4130], tag: 'Transit' },
      defaultDest: { name: 'AIIMS Bhopal', area: 'Saket Nagar / Bagh Swaniya', coords: [23.2072, 77.4578], tag: 'Hospital' },
      ecoSummary: 'Eco buffers like <b>Van Vihar, Char Imli & Shahpura</b> filter particulate matter, providing a <b>15–25% localized PM reduction</b>.',
      popularPlaces: [
        { name: 'Bhopal Railway Station', area: 'Platform 1 / Hamidia Road', coords: [23.2686, 77.4130], tag: 'Transit' },
        { name: 'Rani Kamlapati Railway Station', area: 'Habibganj / Hoshangabad Rd', coords: [23.2215, 77.4385], tag: 'Transit' },
        { name: 'MP Nagar Zone-1', area: 'Board Office / Commercial Core', coords: [23.2332, 77.4343], tag: 'Commercial' },
        { name: 'MP Nagar Zone-2', area: 'Chetak Bridge / Press Complex', coords: [23.2305, 77.4375], tag: 'Commercial' },
        { name: 'DB City Mall', area: 'Arera Hills / Zone-1', coords: [23.2334, 77.4298], tag: 'Mall' },
        { name: 'New Market Commercial Hub', area: 'TT Nagar / Roshanpura', coords: [23.2358, 77.4012], tag: 'Market' },
        { name: 'SIRT Campus', area: 'Ayodhya Bypass Road', coords: [23.2797, 77.4608], tag: 'Campus' },
        { name: 'LNCT Campus', area: 'Raisen Road / Kalchuri Nagar', coords: [23.2512, 77.5245], tag: 'Campus' },
        { name: 'MANIT Bhopal', area: 'Link Road No. 3 / Mata Mandir', coords: [23.2162, 77.4085], tag: 'Campus' },
        { name: 'AIIMS Bhopal', area: 'Saket Nagar', coords: [23.2072, 77.4578], tag: 'Hospital' },
        { name: 'Van Vihar Gate-1', area: 'Bhadbhada Road Eco Entrance', coords: [23.2262, 77.3768], tag: 'Eco-Park' },
        { name: 'Boat Club / Upper Lake', area: 'Shyamla Hills Promenade', coords: [23.2452, 77.3785], tag: 'Lakefront' },
        { name: 'Char Imli Green Corridor', area: 'Link Road 2 / Forest Reserve', coords: [23.2185, 77.4220], tag: 'Eco-Zone' },
        { name: 'Shahpura Lakefront', area: 'E-7 / Manisha Market', coords: [23.2065, 77.4210], tag: 'Eco-Zone' },
        { name: 'Arera Colony E-8', area: '10 No. / 11 No. Market', coords: [23.2045, 77.4362], tag: 'Residential' },
        { name: 'Kolar Road (Chuna Bhatti)', area: 'Kolar Main Avenue', coords: [23.2125, 77.4070], tag: 'Residential' },
        { name: 'BHEL Township / Piplani', area: 'Govindpura Industrial Area', coords: [23.2440, 77.4565], tag: 'Industrial' },
        { name: 'Minal Residency', area: 'JK Road / Ayodhya Bypass', coords: [23.2695, 77.4465], tag: 'Residential' },
        { name: 'Lalghati Square', area: 'VIP Road / Airport Corridor', coords: [23.2775, 77.3672], tag: 'Transit' },
        { name: 'Karond Chauraha', area: 'Berasia Road North', coords: [23.2910, 77.4140], tag: 'Hub' },
        { name: 'Ashoka Garden', area: '80 Feet Road / Subhash Nagar', coords: [23.2555, 77.4310], tag: 'Residential' },
        { name: 'Misrod / Bawadia Kalan', area: 'Narmadapuram Road South', coords: [23.1785, 77.4545], tag: 'Suburb' }
      ],
      hotspots: [
        { name: 'Hamidia Road / Railway Station', coords: [23.2650, 77.4085], aqi: 215, radius: 950 },
        { name: 'MP Nagar Commercial Artery', coords: [23.2332, 77.4343], aqi: 205, radius: 950 },
        { name: 'North TT Nagar / New Market', coords: [23.2385, 77.3995], aqi: 185, radius: 850 },
        { name: 'Rani Kamlapati / Hoshangabad Rd', coords: [23.2215, 77.4385], aqi: 195, radius: 900 },
        { name: 'BHEL / Chhatrasal Industrial Belt', coords: [23.2465, 77.4620], aqi: 245, radius: 1150 },
        { name: 'Karond / Ayodhya Bypass North', coords: [23.2850, 77.4320], aqi: 190, radius: 950 },
        { name: 'Van Vihar / Upper Lake Fringe', coords: [23.2310, 77.3680], aqi: 54, radius: 1100 },
        { name: 'Char Imli / Shahpura Canopy', coords: [23.2140, 77.4215], aqi: 62, radius: 900 }
      ],
      greenBuffers: [
        {
          name: 'Van Vihar National Park Canopy',
          type: 'Protected Urban Forest',
          pmDepositionBenefit: '-24%',
          coords: [
            [23.2410, 77.3580],
            [23.2410, 77.3765],
            [23.2255, 77.3765],
            [23.2255, 77.3580]
          ]
        },
        {
          name: 'Char Imli & Shahpura Green Belt',
          type: 'High-Canopy Residential Reserve',
          pmDepositionBenefit: '-20%',
          coords: [
            [23.2245, 77.4135],
            [23.2245, 77.4285],
            [23.2040, 77.4285],
            [23.2040, 77.4135]
          ]
        }
      ]
    },

    mumbai: {
      name: 'Mumbai (IITB)',
      center: [19.1045, 72.8980],
      zoom: 12,
      bbox: '72.81,19.01,72.97,19.20',
      defaultOrigin: { name: 'IIT Bombay Main Gate', area: 'Adi Shankaracharya Marg, Powai', coords: [19.1282, 72.9158], tag: 'Campus' },
      defaultDest: { name: 'Bandra Kurla Complex (BKC)', area: 'G-Block Financial District', coords: [19.0668, 72.8691], tag: 'Business' },
      ecoSummary: 'Eco buffers like <b>SGNP / Aarey Forest & Vikhroli Mangroves</b> filter particulate matter, delivering a <b>18–26% localized PM reduction</b>.',
      popularPlaces: [
        { name: 'IIT Bombay Main Gate', area: 'Powai / JVLR', coords: [19.1282, 72.9158], tag: 'Campus' },
        { name: 'IIT Bombay Market Gate (Y-Point)', area: 'Powai Lakefront', coords: [19.1248, 72.9102], tag: 'Campus' },
        { name: 'Hiranandani Gardens', area: 'Central Avenue, Powai', coords: [19.1187, 72.9073], tag: 'Hub' },
        { name: 'Vikhroli Railway Station (West)', area: 'LBS Marg / Godrej', coords: [19.1112, 72.9278], tag: 'Transit' },
        { name: 'Kanjurmarg Station (West)', area: 'JVLR / LBS Junction', coords: [19.1285, 72.9282], tag: 'Transit' },
        { name: 'Ghatkopar Metro & Station', area: 'LBS Marg / Pant Nagar', coords: [19.0865, 72.9095], tag: 'Transit' },
        { name: 'R City Mall', area: 'LBS Marg, Ghatkopar West', coords: [19.0995, 72.9165], tag: 'Mall' },
        { name: 'Saki Naka Metro Junction', area: 'Andheri-Kurla Road', coords: [19.1030, 72.8880], tag: 'Transit' },
        { name: 'Andheri East Station / Metro', area: 'Western Express Highway', coords: [19.1155, 72.8690], tag: 'Transit' },
        { name: 'Chhatrapati Shivaji Airport (T2)', area: 'Sahar Elevated Road', coords: [19.0974, 72.8742], tag: 'Airport' },
        { name: 'Bandra Kurla Complex (BKC)', area: 'G-Block / Jio World Drive', coords: [19.0668, 72.8691], tag: 'Business' },
        { name: 'Kurla Railway Station (West)', area: 'LBS Marg / Sion-Bandra Link', coords: [19.0790, 72.8825], tag: 'Transit' },
        { name: 'Aarey Forest / SGNP Gate', area: 'Goregaon-Mulund Link Rd', coords: [19.1445, 72.8840], tag: 'Eco-Park' },
        { name: 'Chembur Naka / Diamond Garden', area: 'Sion-Trombay Road', coords: [19.0522, 72.9005], tag: 'Hub' },
        { name: 'Sion Circle', area: 'Eastern Express Highway', coords: [19.0435, 72.8635], tag: 'Transit' },
        { name: 'Dadar TT / Station East', area: 'Dr. Ambedkar Road', coords: [19.0185, 72.8445], tag: 'Transit' },
        { name: 'Bandra West (Linking Road)', area: 'Bandra Station West', coords: [19.0545, 72.8405], tag: 'Commercial' },
        { name: 'Lower Parel (Phoenix Palladium)', area: 'Senapati Bapat Marg', coords: [18.9955, 72.8255], tag: 'Business' },
        { name: 'Mulund West Check Naka', area: 'LBS Marg North', coords: [19.1725, 72.9425], tag: 'Hub' },
        { name: 'Goregaon East (NESCO / Hub)', area: 'Western Express Highway', coords: [19.1550, 72.8555], tag: 'Business' }
      ],
      hotspots: [
        { name: 'Saki Naka / Andheri-Kurla Junction', coords: [19.1030, 72.8880], aqi: 225, radius: 1050 },
        { name: 'Kurla LBS Marg Bottleneck', coords: [19.0790, 72.8825], aqi: 235, radius: 1050 },
        { name: 'Chembur Refinery & Highway Belt', coords: [19.0560, 72.8990], aqi: 255, radius: 1200 },
        { name: 'Ghatkopar EEH Interchange', coords: [19.0865, 72.9095], aqi: 195, radius: 950 },
        { name: 'JVLR / Powai West Traffic', coords: [19.1245, 72.8985], aqi: 185, radius: 850 },
        { name: 'Aarey / SGNP Forest Fringe', coords: [19.1460, 72.8830], aqi: 58, radius: 1200 },
        { name: 'Vikhroli Mangrove Eco-Buffer', coords: [19.0985, 72.9215], aqi: 64, radius: 1050 }
      ],
      greenBuffers: [
        {
          name: 'Aarey & SGNP Southern Canopy',
          type: 'Urban Forest Reserve',
          pmDepositionBenefit: '-25%',
          coords: [
            [19.1560, 72.8740],
            [19.1560, 72.8960],
            [19.1370, 72.8960],
            [19.1370, 72.8740]
          ]
        },
        {
          name: 'Vikhroli Creekside Mangrove Belt',
          type: 'Coastal Mangrove Bio-Shield',
          pmDepositionBenefit: '-22%',
          coords: [
            [19.1080, 72.9140],
            [19.1080, 72.9310],
            [19.0890, 72.9310],
            [19.0890, 72.9140]
          ]
        }
      ]
    }
  }
};

window.CONFIG.INITIAL_HOTSPOTS = window.CONFIG.CITIES.bhopal.hotspots;
window.CONFIG.GREEN_BUFFERS = window.CONFIG.CITIES.bhopal.greenBuffers;