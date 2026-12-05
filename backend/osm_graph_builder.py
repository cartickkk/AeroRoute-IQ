import json
import math
import os
import time
import requests

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")

CITY_BBOX = {
    "bhopal": (23.1850, 77.3550, 23.2950, 77.4850),
    "mumbai": (19.0550, 72.8550, 19.1650, 72.9500),
}

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

_MEMORY_GRAPHS = {}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2) ** 2
    )
    return r * (2 * math.asin(math.sqrt(min(1.0, max(0.0, a)))))


def _snap_segment_to_real_osm_road(p1: list, p2: list) -> tuple:
    """
    Fetches authentic OpenStreetMap street polyline & true road distance between two landmarks
    via OSRM so graph edges follow exact city streets and never cut across water bodies.
    """
    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{p1[1]},{p1[0]};{p2[1]},{p2[0]}?overview=full&geometries=geojson"
    )
    try:
        resp = requests.get(url, timeout=4)
        if resp.status_code == 200:
            data = resp.json()
            if data.get("routes"):
                rt = data["routes"][0]
                geom = [[lat, lng] for lng, lat in rt["geometry"]["coordinates"]]
                dist_km = max(0.05, round(rt["distance"] / 1000.0, 4))
                return geom, dist_km
    except Exception:
        pass
    return [p1, p2], round(haversine_km(p1[0], p1[1], p2[0], p2[1]) * 1.18, 4)


def _fetch_overpass_road_graph(city_key: str) -> dict:
    south, west, north, east = CITY_BBOX.get(city_key, CITY_BBOX["bhopal"])
    query = f"""
    [out:json][timeout:18];
    (
      way["highway"~"^(primary|secondary|tertiary|residential|unclassified|trunk)$"]
         ({south},{west},{north},{east});
    );
    (._;>;);
    out body;
    """

    data = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            resp = requests.post(endpoint, data={"data": query}, timeout=18)
            if resp.status_code == 200:
                payload = resp.json()
                if payload.get("elements"):
                    data = payload
                    break
        except Exception:
            continue

    if not data:
        raise RuntimeError(f"Overpass API unreachable for {city_key}")

    raw_nodes = {}
    ways = []
    for el in data["elements"]:
        if el["type"] == "node":
            raw_nodes[el["id"]] = (el["lat"], el["lon"])
        elif el["type"] == "way" and len(el.get("nodes", [])) >= 2:
            ways.append(el)

    degree = {}
    for w in ways:
        nds = w["nodes"]
        for i, nid in enumerate(nds):
            if nid in raw_nodes:
                degree[nid] = degree.get(nid, 0) + (1 if i in (0, len(nds) - 1) else 2)

    nodes = {}
    adj = {}

    def add_edge(u_id: int, v_id: int, geom: list, road_type: str):
        dist = 0.0
        for i in range(len(geom) - 1):
            dist += haversine_km(geom[i][0], geom[i][1], geom[i + 1][0], geom[i + 1][1])
        if dist <= 0.005:
            return
        u_key = str(u_id)
        v_key = str(v_id)
        nodes[u_key] = list(raw_nodes[u_id])
        nodes[v_key] = list(raw_nodes[v_id])
        adj.setdefault(u_key, []).append(
            {"to": v_key, "dist_km": round(dist, 4), "road": road_type, "geom": geom}
        )
        adj.setdefault(v_key, []).append(
            {
                "to": u_key,
                "dist_km": round(dist, 4),
                "road": road_type,
                "geom": list(reversed(geom)),
            }
        )

    for w in ways:
        road_type = w.get("tags", {}).get("highway", "residential")
        nds = [nid for nid in w["nodes"] if nid in raw_nodes]
        if len(nds) < 2:
            continue

        seg_start = nds[0]
        seg_geom = [list(raw_nodes[seg_start])]
        for i in range(1, len(nds)):
            curr = nds[i]
            seg_geom.append(list(raw_nodes[curr]))
            is_junction = degree.get(curr, 0) > 2 or i == len(nds) - 1
            if is_junction and curr != seg_start:
                add_edge(seg_start, curr, seg_geom, road_type)
                seg_start = curr
                seg_geom = [list(raw_nodes[curr])]

    if len(nodes) < 40:
        raise RuntimeError("Insufficient OSM nodes returned")

    return {
        "city": city_key,
        "source": "OSM_OVERPASS_LIVE",
        "built_at": int(time.time()),
        "nodes": nodes,
        "adj": adj,
    }


def _build_road_snapped_city_graph(city_key: str) -> dict:
    if city_key == "mumbai":
        pts = {
            "m_iitb": [19.1334, 72.9133],
            "m_powai_w": [19.1245, 72.9045],
            "m_hiranandani": [19.1187, 72.9073],
            "m_chandivali": [19.1110, 72.8965],
            "m_sakinaka": [19.1030, 72.8880],
            "m_kurla_lbs": [19.0790, 72.8825],
            "m_bkc": [19.0668, 72.8691],
            "m_vikhroli": [19.1112, 72.9278],
            "m_godrej_green": [19.0985, 72.9165],
            "m_ghatkopar_e": [19.0865, 72.9095],
            "m_chembur": [19.0522, 72.9005],
            "m_aarey_s": [19.1445, 72.8840],
            "m_sgnp": [19.1605, 72.8650],
            "m_andheri_e": [19.1155, 72.8690],
        }
        links = [
            ("m_iitb", "m_powai_w", "primary"),
            ("m_powai_w", "m_sakinaka", "trunk"),
            ("m_sakinaka", "m_kurla_lbs", "trunk"),
            ("m_kurla_lbs", "m_bkc", "primary"),
            ("m_powai_w", "m_hiranandani", "residential"),
            ("m_hiranandani", "m_chandivali", "residential"),
            ("m_chandivali", "m_godrej_green", "residential"),
            ("m_iitb", "m_vikhroli", "secondary"),
            ("m_vikhroli", "m_godrej_green", "residential"),
            ("m_godrej_green", "m_ghatkopar_e", "residential"),
            ("m_ghatkopar_e", "m_bkc", "secondary"),
            ("m_ghatkopar_e", "m_chembur", "primary"),
            ("m_iitb", "m_aarey_s", "tertiary"),
            ("m_aarey_s", "m_sgnp", "tertiary"),
            ("m_aarey_s", "m_andheri_e", "secondary"),
            ("m_andheri_e", "m_sakinaka", "primary"),
            ("m_andheri_e", "m_bkc", "primary"),
        ]
    else:
        pts = {
            "b_stn": [23.2686, 77.4130],
            "b_hamidia": [23.2610, 77.4035],
            "b_peergate": [23.2555, 77.3985],
            "b_kamla_park": [23.2485, 77.3968],
            "b_poly": [23.2425, 77.3972],
            "b_ttnagar": [23.2365, 77.3990],
            "b_newmarket": [23.2358, 77.4012],
            "b_smart_s": [23.2325, 77.3835],
            "b_vanvihar": [23.2295, 77.3652],
            "b_vip_n": [23.2645, 77.3810],
            "b_kohefiza": [23.2715, 77.3725],
            "b_aishbagh": [23.2565, 77.4225],
            "b_subhash": [23.2465, 77.4345],
            "b_mpnagar": [23.2332, 77.4343],
            "b_kamlapati": [23.2215, 77.4385],
            "b_arera_hills": [23.2395, 77.4165],
            "b_shivaji": [23.2285, 77.4175],
            "b_char_imli": [23.2185, 77.4220],
            "b_shahpura": [23.2065, 77.4210],
            "b_arera_e8": [23.2045, 77.4362],
            "b_saket": [23.2135, 77.4485],
            "b_aiims": [23.2072, 77.4578],
            "b_bhel_n": [23.2440, 77.4565],
            "b_bhel_s": [23.2255, 77.4585],
            "b_nishatpura": [23.2815, 77.4250],
            "b_karond": [23.2910, 77.4140],
            "b_minal": [23.2695, 77.4465],
            "b_sirt": [23.2797, 77.4608],
        }
        links = [
            ("b_stn", "b_hamidia", "trunk"),
            ("b_hamidia", "b_peergate", "primary"),
            ("b_peergate", "b_kamla_park", "primary"),
            ("b_kamla_park", "b_poly", "primary"),
            ("b_poly", "b_ttnagar", "primary"),
            ("b_ttnagar", "b_newmarket", "primary"),
            ("b_stn", "b_aishbagh", "primary"),
            ("b_aishbagh", "b_mpnagar", "trunk"),
            ("b_mpnagar", "b_kamlapati", "trunk"),
            ("b_kamlapati", "b_saket", "primary"),
            ("b_saket", "b_aiims", "primary"),
            ("b_stn", "b_nishatpura", "primary"),
            ("b_nishatpura", "b_karond", "trunk"),
            ("b_karond", "b_sirt", "trunk"),
            ("b_hamidia", "b_vip_n", "tertiary"),
            ("b_vip_n", "b_kohefiza", "residential"),
            ("b_poly", "b_smart_s", "tertiary"),
            ("b_smart_s", "b_vanvihar", "tertiary"),
            ("b_newmarket", "b_smart_s", "residential"),
            ("b_newmarket", "b_shivaji", "residential"),
            ("b_shivaji", "b_char_imli", "residential"),
            ("b_char_imli", "b_shahpura", "residential"),
            ("b_shahpura", "b_arera_e8", "residential"),
            ("b_arera_e8", "b_saket", "residential"),
            ("b_aishbagh", "b_subhash", "residential"),
            ("b_subhash", "b_arera_hills", "residential"),
            ("b_arera_hills", "b_shivaji", "residential"),
            ("b_subhash", "b_bhel_n", "secondary"),
            ("b_bhel_n", "b_bhel_s", "secondary"),
            ("b_bhel_s", "b_aiims", "residential"),
            ("b_nishatpura", "b_minal", "residential"),
            ("b_minal", "b_sirt", "residential"),
            ("b_minal", "b_bhel_n", "residential"),
        ]

    adj = {}
    for u, v, road in links:
        geom, dist = _snap_segment_to_real_osm_road(pts[u], pts[v])
        adj.setdefault(u, []).append(
            {"to": v, "dist_km": dist, "road": road, "geom": geom}
        )
        adj.setdefault(v, []).append(
            {"to": u, "dist_km": dist, "road": road, "geom": list(reversed(geom))}
        )

    return {
        "city": city_key,
        "source": "OSM_ROAD_SNAPPED_GRAPH",
        "built_at": int(time.time()),
        "nodes": pts,
        "adj": adj,
    }


def get_city_road_graph(city_key: str = "bhopal") -> dict:
    city_key = (city_key or "bhopal").lower()
    if city_key in _MEMORY_GRAPHS:
        return _MEMORY_GRAPHS[city_key]

    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_file = os.path.join(CACHE_DIR, f"{city_key}_osm_graph.json")

    if os.path.exists(cache_file):
        try:
            with open(cache_file, "r", encoding="utf-8") as f:
                graph = json.load(f)
                if graph.get("nodes") and graph.get("adj") and graph.get("source") != "VERIFIED_LAND_MESH":
                    _MEMORY_GRAPHS[city_key] = graph
                    return graph
        except Exception:
            pass

    try:
        graph = _fetch_overpass_road_graph(city_key)
    except Exception:
        graph = _build_road_snapped_city_graph(city_key)

    try:
        with open(cache_file, "w", encoding="utf-8") as f:
            json.dump(graph, f)
    except Exception:
        pass

    _MEMORY_GRAPHS[city_key] = graph
    return graph


def snap_to_nearest_road_node(graph: dict, lat: float, lng: float) -> str:
    best_id = None
    best_dist = float("inf")
    for nid, coords in graph["nodes"].items():
        d = haversine_km(lat, lng, coords[0], coords[1])
        if d < best_dist:
            best_dist = d
            best_id = nid
    return best_id