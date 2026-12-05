import os
import sys

# Ensure backend directory is importable on Vercel Serverless & local runs
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)

from flask import Flask, jsonify, request
from flask_cors import CORS
from routing_engine import compute_optimal_corridors

app = Flask(__name__)
CORS(app)


@app.route("/api/health", methods=["GET"])
@app.route("/health", methods=["GET"])
def health_check():
    return jsonify({"status": "ok", "engine": "AeroRoute IQ Exposure-Weighted OSM A*"})


@app.route("/api/route", methods=["POST"])
@app.route("/route", methods=["POST"])
def calculate_route():
    payload = request.get_json(silent=True) or {}
    if not payload.get("originCoords") or not payload.get("destCoords"):
        return jsonify({"error": "originCoords and destCoords are required"}), 400

    try:
        result = compute_optimal_corridors(payload)
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)