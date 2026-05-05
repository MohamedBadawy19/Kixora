# Kixora — AI Taekwondo Training Assistant

> A real-time, sensor-driven taekwondo coaching app powered by an on-device ONNX model and the Gemini AI API.

[![Netlify Status](https://api.netlify.com/api/v1/badges/placeholder/deploy-status)](https://app.netlify.com)

---

## 🥋 What It Does

Kixora connects to a **smart ESP32 training sock** over Web Bluetooth and gives athletes:

- **Real-time kick classification** — Roundhouse, Front, Side, and Back kicks identified by an on-device IMU ONNX model
- **Live force & accuracy feedback** — Force gauge, foot contact zone map, and strike scoring
- **AI coaching** — Post-session notes and conversational coaching powered by Gemini 2.5
- **Training history** — Session log with charts, ACWR load tracking, and trend analysis
- **Fully offline-capable** — The ONNX model and all data run entirely in the browser

---

## 🏗️ Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + Vite |
| Styling | Vanilla CSS (custom design system) |
| ML Inference | ONNX Runtime Web (in-browser, no server) |
| AI Coaching | Google Gemini 2.5 Flash (direct API call) |
| Connectivity | Web Bluetooth API |
| Storage | Dexie.js (IndexedDB) |
| Routing | React Router v7 |
| State | Zustand |
| Hosting | Netlify (HTTPS, auto-deploy from GitHub) |

---

## 📁 Project Structure

```
Kixora/
├── src/
│   ├── components/       # Reusable UI (ForceGauge, FootMap, BottomNav, SplashScreen)
│   ├── pages/            # App screens (Train, Coach, History, Settings)
│   ├── services/         # bluetooth.js · gemini.js · imu.js (ONNX inference)
│   ├── utils/            # metrics.js · mockData.js
│   ├── db/               # Dexie IndexedDB schema
│   └── App.jsx
├── public/
│   ├── imu_model.onnx    # Exported ONNX model (runs in browser)
│   ├── imu_scaler.json   # Feature scaler parameters
│   └── manifest.json     # PWA manifest
├── hardware/
│   ├── firmware/         # ESP32 Arduino firmware (.ino)
│   └── model_training/   # Jupyter notebook + Python model files
├── docs/                 # Design notes and brainstorm documents
├── netlify.toml          # Netlify build & redirect config
└── vite.config.js
```

---

## 🚀 Running Locally

```bash
npm install
npm run dev
```

The dev server starts on `https://localhost:5173` with a self-signed cert (required for Web Bluetooth). Accept the browser warning once.

To access from your phone on the same Wi-Fi network, use your laptop's local IP (shown in the terminal).

---

## 📱 Deploying to Phone (Netlify)

This app is hosted on Netlify for phone access without running a local server.

1. Push to GitHub
2. Connect repo on [netlify.com](https://netlify.com) → New site from Git
3. Build command: `npm run build` | Publish directory: `dist`
4. Netlify provides automatic HTTPS — required for Web Bluetooth on Android Chrome

---

## 🔑 Gemini API Key

The Gemini API key is stored **per device** in `localStorage` — it is never committed to this repo or sent to any server other than Google's API directly.

Enter your key in the app's **Settings** page after opening it for the first time.

Get a free key at: [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)

---

## 🔌 Hardware

The ESP32 firmware in `hardware/firmware/` connects to the app over BLE. The IMU (MPU-6050 or similar) streams accelerometer + gyroscope data at ~50 Hz. The ONNX model was trained on this data using XGBoost (see `hardware/model_training/`).

---

## 📄 License

MIT
