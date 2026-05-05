"""
export_for_browser.py
Run this ONCE from the imu_model/ directory:
    cd imu_model
    pip install onnxmltools skl2onnx xgboost joblib
    python export_for_browser.py

Outputs:
    ../public/imu_model.onnx       ← XGBoost model for onnxruntime-web
    ../public/imu_scaler.json      ← StandardScaler params (mean + std)
"""

import joblib
import json
import numpy as np
import os

# Resolve paths relative to this script file (works from any cwd)
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(SCRIPT_DIR, '..', 'public')
os.makedirs(OUT_DIR, exist_ok=True)

# ── Load saved artefacts ────────────────────────────────────────────────
print("Loading model artefacts...")
model  = joblib.load(os.path.join(SCRIPT_DIR, 'imu_model_final.pkl'))
scaler = joblib.load(os.path.join(SCRIPT_DIR, 'imu_scaler.pkl'))
le     = joblib.load(os.path.join(SCRIPT_DIR, 'imu_label_encoder.pkl'))

print(f"  Classes (encoded): {dict(zip(le.classes_, le.transform(le.classes_)))}")
# Expected: Footwork=0, Kick=1, Punch=2

# ── Export scaler params as JSON ──────────────────────────────────────────────
scaler_json = {
    'mean_': scaler.mean_.tolist(),
    'scale_': scaler.scale_.tolist(),
    'n_features': int(scaler.n_features_in_),
    'classes': le.classes_.tolist(),          # ['Footwork', 'Kick', 'Punch']
    'class_indices': {                         # for the JS side
        c: int(le.transform([c])[0])
        for c in le.classes_
    },
}
scaler_path = os.path.join(OUT_DIR, 'imu_scaler.json')
with open(scaler_path, 'w') as f:
    json.dump(scaler_json, f)
print(f"[OK] Scaler exported -> {scaler_path}")

# ── Export XGBoost model to ONNX ──────────────────────────────────────────────
onnx_path = os.path.join(OUT_DIR, 'imu_model.onnx')

try:
    # Method 1: onnxmltools (preferred)
    from onnxmltools import convert_xgboost
    from onnxmltools.convert.common.data_types import FloatTensorType

    n_features = scaler.n_features_in_
    initial_type = [('float_input', FloatTensorType([None, n_features]))]
    onnx_model = convert_xgboost(model, initial_types=initial_type)

    with open(onnx_path, 'wb') as f:
        f.write(onnx_model.SerializeToString())
    print(f"[OK] ONNX model exported (onnxmltools) -> {onnx_path}")

except ImportError:
    print("onnxmltools not found, trying XGBoost native ONNX export...")
    try:
        booster = model.get_booster()
        booster.save_model(onnx_path)
        print(f"[OK] ONNX model exported (XGBoost native) -> {onnx_path}")
    except Exception as e:
        print(f"[FAIL] ONNX export failed: {e}")
        print("Install deps: pip install onnxmltools skl2onnx")

print("\nDone! Now run: npm install onnxruntime-web")
