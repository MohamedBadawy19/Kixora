// ─────────────────────────────────────────────────────────
// Web Bluetooth — ESP32-S3 connection
//
// BLE packet from ESP32 (JSON string, notify characteristic):
//   {"f":1420,"d":84,"b":45,"i":890,"h":12}
//   f = FSR peak force (N) — sensor on DORSAL (top) of foot
//   d = event duration (ms)
//   b = ball piezo raw ADC (0-4095)
//   i = instep piezo raw ADC (0-4095)
//   h = heel piezo raw ADC (0-4095)
//
// Classification happens HERE in the app (no ML on ESP32 needed).
// See classifyKick() in utils/metrics.js
// ─────────────────────────────────────────────────────────

import { classifyKick, piezosToZones, estimateForce } from '../utils/metrics.js';
import { isFootwork, isPunch } from './imu.js';

export const DEFAULT_SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const DEFAULT_CHAR_UUID    = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';

let bleDevice = null;
let bleCharacteristic = null;
let onKickCallback = null;
let onDisconnectCallback = null;

export async function connectBluetooth(onKick, onDisconnect) {
  if (!navigator.bluetooth) {
    // On Android Chrome over HTTP: navigator.bluetooth is undefined (not a secure context)
    // On desktop Chrome over HTTP localhost: works fine
    const isHttps = location.protocol === 'https:';
    const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isHttps && !isLocalhost) {
      throw new Error(
        'HTTPS required for Bluetooth on mobile. ' +
        'Open https://' + location.hostname + ':5173 and accept the security warning.'
      );
    }
    throw new Error('Web Bluetooth not supported in this browser. Use Chrome on Android/desktop.');
  }

  onKickCallback = onKick;
  onDisconnectCallback = onDisconnect;

  const svcUuid = localStorage.getItem('kixora_ble_service') || DEFAULT_SERVICE_UUID;
  const chUuid  = localStorage.getItem('kixora_ble_char')    || DEFAULT_CHAR_UUID;

  bleDevice = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: 'Kixora' }],
    optionalServices: [svcUuid],
  });

  bleDevice.addEventListener('gattserverdisconnected', () => {
    if (onDisconnectCallback) onDisconnectCallback();
  });

  const server  = await bleDevice.gatt.connect();
  const service = await server.getPrimaryService(svcUuid);
  bleCharacteristic = await service.getCharacteristic(chUuid);

  await bleCharacteristic.startNotifications();
  bleCharacteristic.addEventListener('characteristicvaluechanged', handlePacket);

  return bleDevice.name;
}

function handlePacket(event) {
  try {
    const raw = new TextDecoder().decode(event.target.value);
    const packet = JSON.parse(raw);

    // ── IMU gate: ignore packet if athlete is not kicking ──────────────────
    // isFootwork() → person stepping/walking  — foot contact is accidental
    // isPunch()    → person punching, foot planted — not a kick motion
    // Both fail-open: if model not loaded, packets are NEVER blocked.

    const rawPiezos = { b: packet.b || 0, i: packet.i || 0, h: packet.h || 0 };

    if (isFootwork()) {
      // Cross-check with heel piezo:
      // Real footwork step → heel makes contact (h is elevated).
      // Real kick → instep or ball dominates, heel is LOW.
      // If heel is low AND ball/instep has a significant reading → looks like
      // a kick not a step → allow it through despite the IMU saying Footwork.
      const heelContact   = rawPiezos.h > 150;
      const kickSignal    = rawPiezos.b > 200 || rawPiezos.i > 200;
      if (!heelContact && kickSignal) {
        console.debug('[BLE] Footwork IMU but kick piezo pattern (no heel, ball/instep active) → allowing');
        // fall through to classification
      } else {
        console.debug(`[BLE] Packet ignored — IMU: Footwork (heel:${rawPiezos.h}, ball:${rawPiezos.b}, instep:${rawPiezos.i})`);
        return;
      }
    }

    if (isPunch()) {
      console.debug('[BLE] Packet ignored — IMU: Punch (foot planted)');
      return;
    }



    // App-side classification (no ML needed)
    const { kick_type, confidence, dominant_zone, zone_correct } = classifyKick(rawPiezos);
    if (!kick_type) return; // noise / footwork, ignore

    const zones      = piezosToZones(rawPiezos);
    const peakForce  = estimateForce(kick_type, packet.f || 0, rawPiezos);
    const impulse_ns = peakForce * (packet.d || 0);

    const kickData = {
      kick_type,
      peak_force_n: peakForce,
      duration_ms:  packet.d || 0,
      impulse_ns,
      raw_piezos: rawPiezos,
      zones,
      classification_confidence: confidence,
      dominant_zone,
      zone_correct,
    };

    if (onKickCallback) onKickCallback(kickData);
  } catch (e) {
    console.warn('BLE packet parse error:', e.message);
  }
}

export async function disconnectBluetooth() {
  if (bleCharacteristic) {
    try {
      await bleCharacteristic.stopNotifications();
      bleCharacteristic.removeEventListener('characteristicvaluechanged', handlePacket);
    } catch (_) {}
  }
  if (bleDevice?.gatt?.connected) bleDevice.gatt.disconnect();
  bleDevice = null;
  bleCharacteristic = null;
}

export function isBluetoothConnected() {
  return bleDevice?.gatt?.connected ?? false;
}
