"""
Spatial Dataset Loader for AeroRoute IQ
Contains Multi-City Nodes & Emission Hotspot Registries (Bhopal Pilot + Mumbai IIT Bombay).
"""

CITY_DATA = {
    "bhopal": {
        "name": "Bhopal (Pilot)",
        "center": [23.2599, 77.4126],
        "nodes": {
            "bhopal_station": {"name": "Bhopal Railway Station", "coords": [23.2683, 77.4126]},
            "mp_nagar": {"name": "MP Nagar Zone-1", "coords": [23.2332, 77.4343]},
            "new_market": {"name": "New Market Commercial Hub", "coords": [23.2348, 77.3999]},
            "arera_colony": {"name": "Arera Colony E-8", "coords": [23.2045, 77.4362]},
            "sirt_bhopal": {"name": "SIRT Campus, Ayodhya Bypass", "coords": [23.2845, 77.4561]},
            "bhopal_aiims": {"name": "AIIMS Bhopal", "coords": [23.2064, 77.4601]},
            "van_vihar": {"name": "Van Vihar Eco Buffer", "coords": [23.2312, 77.3653]},
            "bhel_industrial": {"name": "BHEL Industrial Zone", "coords": [23.2494, 77.4691]}
        },
        "hotspots": [
            {"id": "hs_01", "name": "BHEL Industrial Perimeter", "coords": [23.2494, 77.4691], "aqi": 285, "radius": 1300},
            {"id": "hs_02", "name": "Hamidia Road Freight Corridor", "coords": [23.2640, 77.4080], "aqi": 248, "radius": 950},
            {"id": "hs_03", "name": "MP Nagar Commercial Congestion", "coords": [23.2332, 77.4343], "aqi": 212, "radius": 850},
            {"id": "hs_04", "name": "Ayodhya Bypass Construction Belt", "coords": [23.2790, 77.4480], "aqi": 225, "radius": 1000},
            {"id": "hs_05", "name": "Van Vihar Green Buffer Zone", "coords": [23.2312, 77.3653], "aqi": 48, "radius": 1100}
        ]
    },
    "mumbai": {
        "name": "Mumbai (IIT Bombay)",
        "center": [19.1250, 72.9050],
        "nodes": {
            "iit_bombay": {"name": "IIT Bombay Main Gate, Powai", "coords": [19.1254, 72.9154]},
            "hiranandani_powai": {"name": "Hiranandani Gardens, Powai", "coords": [19.1187, 72.9073]},
            "vikhroli_station": {"name": "Vikhroli Railway Station (EEH)", "coords": [19.1112, 72.9278]},
            "andheri_east": {"name": "Andheri East MIDC / SEEPZ", "coords": [19.1268, 72.8748]},
            "bkc_hub": {"name": "Bandra Kurla Complex (BKC)", "coords": [19.0674, 72.8679]},
            "sgnp_gate": {"name": "Sanjay Gandhi National Park Eco Buffer", "coords": [19.2147, 72.9106]},
            "kurla_junction": {"name": "Kurla LBS Marg Traffic Hub", "coords": [19.0726, 72.8794]},
            "chembur_industrial": {"name": "Chembur Refinery & Trombay Belt", "coords": [19.0485, 72.9022]}
        },
        "hotspots": [
            {"id": "mum_hs_01", "name": "Chembur Refinery & Trombay Industrial Plume", "coords": [19.0485, 72.9022], "aqi": 274, "radius": 1400},
            {"id": "mum_hs_02", "name": "Kurla LBS Marg & Saki Naka Congestion", "coords": [19.0860, 72.8885], "aqi": 236, "radius": 1050},
            {"id": "mum_hs_03", "name": "Andheri MIDC / JVLR Heavy Transit", "coords": [19.1268, 72.8748], "aqi": 218, "radius": 950},
            {"id": "mum_hs_04", "name": "Eastern Express Highway (Vikhroli Freight)", "coords": [19.1112, 72.9278], "aqi": 196, "radius": 850},
            {"id": "mum_hs_05", "name": "Powai Lake & IITB Forested Eco Zone", "coords": [19.1290, 72.9050], "aqi": 46, "radius": 1200}
        ]
    }
}

# Flat merged lookup dictionaries so backend route generation works seamlessly for any city
NODES = {}
HOTSPOTS = []
for _city_key, _city_val in CITY_DATA.items():
    NODES.update(_city_val["nodes"])
    HOTSPOTS.extend(_city_val["hotspots"])


def get_all_hotspots(city_key=None):
    if city_key and city_key in CITY_DATA:
        return CITY_DATA[city_key]["hotspots"]
    return HOTSPOTS


def get_node_coords(node_key):
    return NODES.get(node_key, NODES["bhopal_station"])["coords"]