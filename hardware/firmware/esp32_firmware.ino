// ESP32-S3 Taekwondo Smart Sock — Kixora App
// Packet format: {"f":1420,"d":84,"b":45,"i":890,"h":12}
//   f = FSR peak ADC (0-4095)
//   d = event duration (ms)
//   b = ball piezo peak ADC
//   i = instep piezo peak ADC
//   h = heel piezo peak ADC
//
// Uses non-blocking state machine — no delay() or blocking while loops.
// This ensures BLE stack always runs and no packets are dropped.

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <ArduinoJson.h>

// ─── BLE Config ──────────────────────────────────────────────
#define SERVICE_UUID        "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26a8"

BLEServer*         pServer         = NULL;
BLECharacteristic* pCharacteristic = NULL;
bool               deviceConnected = false;

// ─── Pin Definitions ─────────────────────────────────────────
const int INSTEP_PIN = 4;
const int BALL_PIN   = 5;
const int HEEL_PIN   = 6;
const int FSR_PIN    = 7;

// ─── Tuning ──────────────────────────────────────────────────
const int           THRESHOLD    = 700;   // ADC threshold to trigger (0-4095)
const unsigned long PEAK_WINDOW  = 80;    // ms to collect peak after first trigger
const unsigned long DEBOUNCE     = 500;   // ms before next event allowed

// ─── State Machine ───────────────────────────────────────────
enum State { IDLE, COLLECTING };
State state = IDLE;

unsigned long eventStart   = 0;   // when current event started
unsigned long lastSendTime = 0;   // for debounce

// Peak values collected during COLLECTING state
int peakInstep, peakBall, peakHeel, peakFsr;

// ─── BLE Callbacks ───────────────────────────────────────────
class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) {
    deviceConnected = true;
    Serial.println("[BLE] Phone connected!");
  }
  void onDisconnect(BLEServer* pServer) {
    deviceConnected = false;
    Serial.println("[BLE] Disconnected — restarting advertising...");
    BLEDevice::startAdvertising();
  }
};

// ─── Setup ───────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  pinMode(INSTEP_PIN, INPUT);
  pinMode(BALL_PIN,   INPUT);
  pinMode(HEEL_PIN,   INPUT);
  pinMode(FSR_PIN,    INPUT);
  analogReadResolution(12); // 12-bit: 0–4095

  BLEDevice::init("Kixora");
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService* pService = pServer->createService(SERVICE_UUID);
  pCharacteristic = pService->createCharacteristic(
    CHARACTERISTIC_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  pCharacteristic->addDescriptor(new BLE2902());
  pService->start();

  BLEAdvertising* pAdv = BLEDevice::getAdvertising();
  pAdv->addServiceUUID(SERVICE_UUID);
  pAdv->setScanResponse(false);
  pAdv->setMinPreferred(0x0);
  BLEDevice::startAdvertising();

  Serial.println("[Kixora] Ready. Waiting for phone...");
}

// ─── Send Packet ─────────────────────────────────────────────
void sendPacket(int b, int i, int h, int f, unsigned long duration) {
  StaticJsonDocument<128> doc;
  doc["f"] = f;
  doc["d"] = (int)duration;
  doc["b"] = b;
  doc["i"] = i;
  doc["h"] = h;

  char buf[128];
  serializeJson(doc, buf);

  Serial.print("[BLE TX] ");
  Serial.println(buf);

  if (deviceConnected) {
    pCharacteristic->setValue(buf);
    pCharacteristic->notify();
    // Small yield — lets BLE stack flush the notification
    delay(10);
  }
}

// ─── Main Loop ───────────────────────────────────────────────
void loop() {
  unsigned long now = millis();

  // Read all sensors every iteration (fast, ~0.1ms)
  int rI = analogRead(INSTEP_PIN);
  int rB = analogRead(BALL_PIN);
  int rH = analogRead(HEEL_PIN);
  int rF = analogRead(FSR_PIN);

  bool anyHit = (rI > THRESHOLD || rB > THRESHOLD || rH > THRESHOLD || rF > THRESHOLD);

  switch (state) {

    // ── IDLE: waiting for first trigger ──────────────────────
    case IDLE:
      if (anyHit && (now - lastSendTime > DEBOUNCE)) {
        // Start a new collection window
        state      = COLLECTING;
        eventStart = now;
        // Seed peaks with current readings
        peakInstep = rI;
        peakBall   = rB;
        peakHeel   = rH;
        peakFsr    = rF;
        Serial.println("[EVENT] Trigger detected — collecting peaks...");
      }
      break;

    // ── COLLECTING: keep updating peaks until window expires ─
    case COLLECTING:
      // Update peaks (no blocking — just compare and store)
      if (rI > peakInstep) peakInstep = rI;
      if (rB > peakBall)   peakBall   = rB;
      if (rH > peakHeel)   peakHeel   = rH;
      if (rF > peakFsr)    peakFsr    = rF;

      // When window expires → send and reset
      if (now - eventStart >= PEAK_WINDOW) {
        unsigned long duration = now - eventStart;
        sendPacket(peakBall, peakInstep, peakHeel, peakFsr, duration);
        lastSendTime = now;
        state        = IDLE;
      }
      break;
  }

  // No delay() here — loop runs as fast as possible (~10k/s)
  // This maximises peak capture resolution and keeps BLE stack healthy
}
