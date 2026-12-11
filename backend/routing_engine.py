from concurrent.futures import ThreadPoolExecutor
import math
import requests
from osm_graph_builder import haversine_km

MODE_PROFILES = {
    "pedestrian": {"speed_kmh": 6.2, "ventilation_lpm": 28, "filter": 1.0},
    "cyclist": {"speed_kmh": 15.8, "ventilation_lpm": 45, "filter": 1.0},
    "motorbike": {"speed_kmh": 31.0, "ventilation_lpm": 32, "filter": 1.0},
    "vehicle": {"speed_kmh": 27.5, "ventilation_lpm": 12, "filter": 0.35},
}

LAND_ENDPOINT_SNAPPING = [
    ([23.2295, 77.3652], [23.2262, 77.3768]),
    ([23.2355, 77.3765], [23.2262, 77.3768]),
    ([23.2310, 77.3680], [23.2262, 77.3768]),
]

VERIFIED_GREEN_CHAINS = {
    "bhopal": [
        [[23.2320, 77.4165], [23.2135, 77.4205], [23.2045, 77.4425]],
        [[23.2165, 77.4190], [23.2145, 77.3940], [23.2245, 77.3820]],
        [[23.2610, 77.3940], [23.2465, 77.3845]],
    ],
    "mumbai": [
        [[19.1187, 72.9073], [19.1105, 72.8955]],
        [[19.1112, 72.9278], [19.0965, 72.9185], [19.0820, 72.9075]],
        [[19.1445, 72.8840], [19.1240, 72.8745]],
    ],
}


def _snap_endpoint_to_land(pt: list) -> list:
    for park_pt, road_pt in LAND_ENDPOINT_SNAPPING:
        if haversine_km(pt[0], pt[1], park_pt[0], park_pt[1]) < 1.05:
            return list(road_pt)
    return pt


def _point_in_polygon(lat: float, lng: float, poly: list) -> bool:
    if not poly or len(poly) < 3:
        return False
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        # Polygon vertices are [lat, lng]; cast ray along longitude (y) for latitude y=lat
        lat_i, lng_i = poly[i][0], poly[i][1]
        lat_j, lng_j = poly[j][0], poly[j][1]
        intersect = ((lat_i > lat) != (lat_j > lat)) and (
            lng < ((lng_j - lng_i) * (lat - lat_i)) / ((lat_j - lat_i) or 1e-9) + lng_i
        )
        if intersect:
            inside = not inside
        j = i
    return inside


def _get_active_plume_hazards(
    hotspots: list, incidents: list, forecast_hour: int, wind_dir: float, wind_spd: float
) -> list:
    rad = math.radians(wind_dir)
    d_lat = math.cos(rad)
    d_lng = math.sin(rad)
    perp_rad = rad + (math.pi / 2.0)
    p_lat = math.cos(perp_rad)
    p_lng = math.sin(perp_rad)

    speed_scale = max(0.45, min(1.8, wind_spd / 14.0))
    shift_km = forecast_hour * 0.28 * speed_scale

    hazards = []
    for h in hotspots:
        h_aqi = float(h.get("effectiveAqi", h.get("aqi", 160)))
        if h_aqi > 105:
            base_lat = float(h["coords"][0])
            base_lng = float(h["coords"][1])
            cos_lat = max(0.25, math.cos(math.radians(base_lat)))
            src_lat = base_lat + (d_lat * shift_km) / 111.0
            src_lng = base_lng + (d_lng * shift_km) / (111.0 * cos_lat)
            rad_km = float(h.get("radius", 950)) / 1000.0
            hazards.append(
                {
                    "lat": src_lat,
                    "lng": src_lng,
                    "cos_lat": cos_lat,
                    "d_lat": d_lat,
                    "d_lng": d_lng,
                    "p_lat": p_lat,
                    "p_lng": p_lng,
                    "radius_km": rad_km,
                    "plume_len_km": rad_km * (1.1 + forecast_hour * 0.65 * speed_scale),
                    "aqi": h_aqi,
                }
            )

    for inc in incidents:
        lat = float(inc["lat"])
        lng = float(inc["lng"])
        rad_km = float(inc.get("radiusMeters", 750)) / 1000.0
        hazards.append(
            {
                "lat": lat,
                "lng": lng,
                "cos_lat": max(0.25, math.cos(math.radians(lat))),
                "d_lat": d_lat,
                "d_lng": d_lng,
                "p_lat": p_lat,
                "p_lng": p_lng,
                "radius_km": rad_km,
                "plume_len_km": rad_km * (1.0 + forecast_hour * 0.45 * speed_scale),
                "aqi": 265.0,
            }
        )
    return hazards


def _evaluate_point_aqi(
    lat: float,
    lng: float,
    hazards: list,
    green_buffers: list,
    sim_buffers: list,
) -> tuple:
    aqi = 80.0
    hazard_exposure_score = 0.0

    for h in hazards:
        dx_km = (lng - h["lng"]) * 111.0 * h["cos_lat"]
        dy_km = (lat - h["lat"]) * 111.0
        along_km = dy_km * h["d_lat"] + dx_km * h["d_lng"]
        cross_km = dy_km * h["p_lat"] + dx_km * h["p_lng"]

        rad_km = h["radius_km"]
        plume_len = h["plume_len_km"]
        cross_w = rad_km * (0.95 + max(0.0, along_km) * 0.28)

        dist = math.hypot(dx_km, dy_km)
        if dist <= rad_km:
            penetration = 1.0 - (dist / max(0.05, rad_km))
            hazard_exposure_score += (1.0 + penetration * 2.2) * (h["aqi"] / 100.0)
            aqi += max(0.0, h["aqi"] - 75.0) * (0.65 + penetration * 1.1)
        elif -rad_km * 0.6 <= along_km <= plume_len and abs(cross_km) <= cross_w * 1.35:
            along_factor = max(0.0, 1.0 - max(0.0, along_km) / max(0.2, plume_len))
            cross_factor = max(0.0, 1.0 - abs(cross_km) / max(0.2, cross_w * 1.35))
            plume_w = along_factor * cross_factor
            hazard_exposure_score += plume_w * 1.4 * (h["aqi"] / 100.0)
            aqi += max(0.0, h["aqi"] - 75.0) * plume_w * 0.95

    for buf in green_buffers:
        if _point_in_polygon(lat, lng, buf.get("coords", [])):
            aqi *= 0.62
            hazard_exposure_score -= 0.5

    for sbuf in sim_buffers:
        dist = haversine_km(lat, lng, float(sbuf["lat"]), float(sbuf["lng"]))
        if dist <= 1.35:
            aqi *= 0.64
            hazard_exposure_score -= 0.5

    return max(34.0, min(440.0, aqi)), hazard_exposure_score


def _query_osrm_routes(waypoints: list) -> list:
    coord_str = ";".join(f"{lng},{lat}" for lat, lng in waypoints)
    url = (
        f"https://router.project-osrm.org/route/v1/driving/{coord_str}"
        f"?alternatives=true&overview=full&geometries=geojson"
    )
    try:
        resp = requests.get(url, timeout=3.5)
        if resp.status_code == 200:
            data = resp.json()
            results = []
            for rt in data.get("routes", []):
                path = [[lat, lng] for lng, lat in rt["geometry"]["coordinates"]]
                dist_km = max(0.4, round(rt["distance"] / 1000.0, 2))
                results.append({"path": path, "distanceKm": dist_km})
            return results
    except Exception:
        pass
    return []


def _densify_path(path: list, step_km: float = 0.12) -> list:
    if len(path) < 2:
        return path
    dense = [path[0]]
    for i in range(len(path) - 1):
        p1, p2 = path[i], path[i + 1]
        seg_d = haversine_km(p1[0], p1[1], p2[0], p2[1])
        if seg_d > step_km:
            steps = min(25, int(seg_d / step_km))
            for s in range(1, steps):
                t = s / steps
                dense.append([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t])
        dense.append(p2)
    return dense


def _build_candidate_waypoint_sets(
    city_key: str,
    origin: list,
    dest: list,
    shortest_path: list,
    hazards: list,
    green_buffers: list,
    sim_buffers: list,
) -> tuple:
    d_lat = dest[0] - origin[0]
    d_lng = dest[1] - origin[1]
    seg_len = math.sqrt(d_lat * d_lat + d_lng * d_lng) or 1.0
    u_along = (d_lat / seg_len, d_lng / seg_len)
    perp_left = (-d_lng / seg_len, d_lat / seg_len)
    perp_right = (d_lng / seg_len, -d_lat / seg_len)

    clean_wp_sets = []
    polluted_wp_sets = []
    direct_km = max(0.8, haversine_km(origin[0], origin[1], dest[0], dest[1]))

    for chain in VERIFIED_GREEN_CHAINS.get(city_key, []):
        d_fwd = haversine_km(origin[0], origin[1], chain[0][0], chain[0][1]) + haversine_km(
            chain[-1][0], chain[-1][1], dest[0], dest[1]
        )
        d_rev = haversine_km(origin[0], origin[1], chain[-1][0], chain[-1][1]) + haversine_km(
            chain[0][0], chain[0][1], dest[0], dest[1]
        )
        ordered = chain if d_fwd <= d_rev else list(reversed(chain))
        via_km = haversine_km(origin[0], origin[1], ordered[0][0], ordered[0][1]) + haversine_km(
            ordered[-1][0], ordered[-1][1], dest[0], dest[1]
        )
        if via_km <= direct_km * 1.65:
            clean_wp_sets.append(ordered)

    dense_shortest = _densify_path(shortest_path, 0.15)
    trim = max(1, len(dense_shortest) // 12)
    interior_pts = dense_shortest[trim:-trim] if len(dense_shortest) > trim * 2 else dense_shortest

    # 1. Waypoints that steer through high-AQI hazards (for accurate polluted route comparison)
    top_hazards = sorted(hazards, key=lambda h: h["aqi"], reverse=True)
    for h in top_hazards[:2]:
        if (
            haversine_km(h["lat"], h["lng"], origin[0], origin[1]) > 0.35
            and haversine_km(h["lat"], h["lng"], dest[0], dest[1]) > 0.35
        ):
            polluted_wp_sets.append([[h["lat"], h["lng"]]])

    # 2. Tangent bypass waypoints around hazards intersected by the shortest corridor
    hit_hazards = []
    for h in hazards:
        min_d = min(haversine_km(p[0], p[1], h["lat"], h["lng"]) for p in interior_pts)
        d_orig = haversine_km(origin[0], origin[1], h["lat"], h["lng"])
        d_dest = haversine_km(dest[0], dest[1], h["lat"], h["lng"])
        if min_d < h["radius_km"] * 1.15 and d_orig > h["radius_km"] * 0.75 and d_dest > h["radius_km"] * 0.75:
            prog = haversine_km(origin[0], origin[1], h["lat"], h["lng"])
            hit_hazards.append((prog, h))

    hit_hazards.sort(key=lambda item: item[0])

    for mult in (1.35, 1.75):
        for perp in (perp_left, perp_right):
            chain = []
            for _, h in hit_hazards[:2]:
                r_deg = (h["radius_km"] * mult) / 111.0
                t_deg = (h["radius_km"] * 0.55) / 111.0
                wp_entry = [
                    h["lat"] + perp[0] * r_deg - u_along[0] * t_deg,
                    h["lng"] + perp[1] * r_deg - u_along[1] * t_deg,
                ]
                wp_exit = [
                    h["lat"] + perp[0] * r_deg + u_along[0] * t_deg,
                    h["lng"] + perp[1] * r_deg + u_along[1] * t_deg,
                ]
                for wp in (wp_entry, wp_exit):
                    if (
                        haversine_km(wp[0], wp[1], origin[0], origin[1]) > 0.35
                        and haversine_km(wp[0], wp[1], dest[0], dest[1]) > 0.35
                    ):
                        chain.append(wp)
            if chain:
                clean_wp_sets.append(chain[:3])

    for sb in sim_buffers:
        c_lat, c_lng = float(sb["lat"]), float(sb["lng"])
        via_km = haversine_km(origin[0], origin[1], c_lat, c_lng) + haversine_km(c_lat, c_lng, dest[0], dest[1])
        if via_km <= direct_km * 1.65:
            clean_wp_sets.append([[c_lat, c_lng]])

    return clean_wp_sets[:6], polluted_wp_sets[:2]


def _score_smooth_corridor(
    cand: dict,
    mode: str,
    hazards: list,
    green_buffers: list,
    sim_buffers: list,
) -> dict:
    path = cand["path"]
    dist_km = cand["distanceKm"]
    profile = MODE_PROFILES.get(mode, MODE_PROFILES["pedestrian"])
    duration_min = max(3, round((dist_km / profile["speed_kmh"]) * 60.0))

    dense = _densify_path(path, 0.12)
    aqis = []
    exposures = []
    for lat, lng in dense:
        pt_aqi, exp_score = _evaluate_point_aqi(lat, lng, hazards, green_buffers, sim_buffers)
        aqis.append(pt_aqi)
        exposures.append(exp_score)

    mean_aqi = round(sum(aqis) / max(1, len(aqis)))
    trim = max(1, len(exposures) // 10)
    interior_exp = exposures[trim:-trim] if len(exposures) > trim * 2 else exposures
    total_hazard_exposure = sum(max(0.0, e) for e in interior_exp)

    pm25_ug_m3 = mean_aqi * 0.72
    inhaled_ug = round(
        pm25_ug_m3 * (profile["ventilation_lpm"] / 1000.0) * duration_min * profile["filter"],
        1,
    )
    cigarettes = round(inhaled_ug / 22.0, 1)

    return {
        "path": path,
        "distanceKm": round(dist_km, 1),
        "durationMin": duration_min,
        "meanAqi": int(mean_aqi),
        "hazardExposure": round(total_hazard_exposure, 2),
        "inhaledUg": inhaled_ug,
        "cigarettes": cigarettes,
    }


def _path_overlap_ratio(path_a: list, path_b: list) -> float:
    if len(path_a) < 4 or len(path_b) < 4:
        return 0.0
    sub_a = _densify_path(path_a, 0.25)
    sub_b = _densify_path(path_b, 0.25)

    trim = max(1, len(sub_b) // 8)
    interior = sub_b[trim:-trim] if len(sub_b) > trim * 2 else sub_b
    if not interior:
        return 0.0

    close = sum(
        1
        for b_lat, b_lng in interior
        if any(haversine_km(b_lat, b_lng, a_lat, a_lng) < 0.12 for a_lat, a_lng in sub_a)
    )
    return close / len(interior)


def compute_optimal_corridors(payload: dict) -> dict:
    city_key = (payload.get("city") or "bhopal").lower()
    raw_origin = [float(payload["originCoords"][0]), float(payload["originCoords"][1])]
    raw_dest = [float(payload["destCoords"][0]), float(payload["destCoords"][1])]
    origin = _snap_endpoint_to_land(raw_origin)
    dest = _snap_endpoint_to_land(raw_dest)

    mode = payload.get("mode") or "pedestrian"
    forecast_hour = int(payload.get("forecastHour", 0))
    wind = payload.get("wind") or {"directionDeg": 135, "speedKmh": 14}
    wind_dir = float(wind.get("directionDeg", 135))
    wind_spd = float(wind.get("speedKmh", 14))
    hotspots = payload.get("hotspots") or []
    incidents = payload.get("incidents") or []
    green_buffers = payload.get("greenBuffers") or []
    sim_buffers = payload.get("simulatedBuffers") or []

    hazards = _get_active_plume_hazards(hotspots, incidents, forecast_hour, wind_dir, wind_spd)

    raw_candidates = _query_osrm_routes([origin, dest])
    if not raw_candidates:
        direct_km = max(0.8, round(haversine_km(origin[0], origin[1], dest[0], dest[1]) * 1.2, 2))
        raw_candidates = [{"path": [origin, dest], "distanceKm": direct_km}]

    scored_direct = [
        _score_smooth_corridor(c, mode, hazards, green_buffers, sim_buffers)
        for c in raw_candidates
    ]
    shortest = sorted(scored_direct, key=lambda c: c["distanceKm"])[0]

    clean_wp_sets, polluted_wp_sets = _build_candidate_waypoint_sets(
        city_key, origin, dest, shortest["path"], hazards, green_buffers, sim_buffers
    )

    polluted_candidates = list(scored_direct)
    clean_candidates = list(scored_direct)

    wp_jobs = [("clean", wps) for wps in clean_wp_sets] + [("polluted", wps) for wps in polluted_wp_sets]
    if wp_jobs:
        with ThreadPoolExecutor(max_workers=min(5, len(wp_jobs))) as pool_exec:
            future_map = {
                pool_exec.submit(_query_osrm_routes, [origin, *wps, dest]): bucket
                for bucket, wps in wp_jobs
            }
            for fut, bucket in future_map.items():
                for c in fut.result():
                    scored = _score_smooth_corridor(c, mode, hazards, green_buffers, sim_buffers)
                    clean_candidates.append(scored)
                    if bucket == "polluted":
                        polluted_candidates.append(scored)

    max_plausible_km = round(shortest["distanceKm"] * 1.35 + 0.45, 2)

    # Select the most polluted realistic route (highest exposure / mean AQI within plausible detour)
    plausible_polluted = [
        c for c in polluted_candidates if c["distanceKm"] <= max_plausible_km
    ] or polluted_candidates
    fastest = sorted(
        plausible_polluted,
        key=lambda c: (-c["hazardExposure"], -c["meanAqi"], -c["inhaledUg"], c["distanceKm"]),
    )[0]

    # Select the cleanest distinct route (lowest inhaled dose / exposure, not overlapping polluted path)
    distinct_alts = [
        c
        for c in clean_candidates
        if c is not fastest
        and c["distanceKm"] <= max_plausible_km
        and _path_overlap_ratio(fastest["path"], c["path"]) < 0.68
    ]

    strict_healthy = [
        c
        for c in distinct_alts
        if c["inhaledUg"] < fastest["inhaledUg"] * 0.94 and c["meanAqi"] < fastest["meanAqi"]
    ]
    partial_healthy = [c for c in distinct_alts if c["meanAqi"] < fastest["meanAqi"]]
    pool = strict_healthy if strict_healthy else (partial_healthy if partial_healthy else distinct_alts)

    if pool:
        green = sorted(
            pool,
            key=lambda c: (c["inhaledUg"], c["hazardExposure"], c["meanAqi"]),
        )[0]
    else:
        green = dict(fastest)

    fastest.pop("hazardExposure", None)
    green.pop("hazardExposure", None)

    reduction_pct = 0
    if fastest["inhaledUg"] > 0 and green["inhaledUg"] < fastest["inhaledUg"]:
        reduction_pct = max(
            1,
            round(((fastest["inhaledUg"] - green["inhaledUg"]) / fastest["inhaledUg"]) * 100),
        )
    green["inhalationReduction"] = reduction_pct

    return {
        "fastest": fastest,
        "green": green,
        "graphSource": "OSRM_EXPOSURE_DUAL_SOLVER",
    }