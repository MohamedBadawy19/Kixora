// ESP32-S3 Taekwondo Smart Sock (BLE + Filters) — FIXED for Kixora App
// Packet format: {"f":1420,"d":84,"b":45,"i":890,"h":12}
//   f = FSR peak force (raw ADC 0-4095)
//   d = event duration (ms)
//   b = ball piezo raw ADC (0-4095)
//   i = instep piezo raw ADC (0-4095)
//   h = heel piezo raw ADC (0-4095)

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <ArduinoJson.h>

// --- BLE Configuration ---
#define SERVICE_UUID        "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26a8"

BLEServer* pServer = NULL;
BLECharacteristic* pCharacteristic = NULL;
bool deviceConnected = false;

// --- Pin Definitions ---
const int instepPin = 4;
const int ballPin   = 5;
const int heelPin   = 6;
const int fsrPin    = 7;

// --- Impact & Debounce Settings ---
const int threshold          = 700;   // Min ADC to register a hit (0-4095)
const unsigned long debounce = 400;   // ms between allowed hits
unsigned long lastHitTime    = 0;     // Global debounce (one packet per kick)

// --- Peak Capture Window ---
// After first threshold crossing, sample for this duration to find peak
const unsigned long peakWindow = 80; // ms

// --- BLE Server Callbacks ---
class MyServerCallbacks : public BLEServerCallbacks {
    void onConnect(BLEServer* pServer) {
      deviceConnected = true;
      Serial.println("Phone connected!");
    }
    void onDisconnect(BLEServer* pServer) {
      deviceConnected = false;
      Serial.println("Phone disconnected. Restarting advertising...");
      pServer->startAdvertising();
    }
};

void setup() {
  Serial.begin(115200);
  pinMode(instepPin, INPUT);
  pinMode(ballPin,   INPUT);
  pinMode(heelPin,   INPUT);
  pinMode(fsrPin,    INPUT);
  analogReadResolution(12); // 12-bit: 0-4095

  BLEDevice::init("Kixora"); // ← App filter: namePrefix 'Kixora'
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService* pService = pServer->createService(SERVICE_UUID);
  pCharacteristic = pService->createCharacteristic(
    CHARACTERISTIC_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  pCharacteristic->addDescriptor(new BLE2902());
  pService->start();

  BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(false);
  pAdvertising->setMinPreferred(0x0);
  BLEDevice::startAdvertising();

  Serial.println("Kixora Smart Sock Ready. Waiting for connection...");
}

void loop() {
  unsigned long currentTime = millis();

  // Read all sensors every loop
  int rawInstep = analogRead(instepPin);
  int rawBall   = analogRead(ballPin);
  int rawHeel   = analogRead(heelPin);
  int rawFsr    = analogRead(fsrPin);

  // Check if ANY sensor crossed the threshold
  bool anyHit = (rawInstep > threshold || rawBall > threshold || rawHeel > threshold || rawFsr > threshold);

  if (anyHit && (currentTime - lastHitTime > debounce)) {
    // --- Peak Capture Window ---
    // Sample all sensors for peakWindow ms and keep the max
    unsigned long startTime = currentTime;
    int peakInstep = rawInstep, peakBall = rawBall, peakHeel = rawHeel, peakFsr = rawFsr;

    while (millis() - startTime < peakWindow) {
      int v;
      v = analogRead(instepPin); if (v > peakInstep) peakInstep = v;
      v = analogRead(ballPin);   if (v > peakBall)   peakBall   = v;
      v = analogRead(heelPin);   if (v > peakHeel)   peakHeel   = v;
      v = analogRead(fsrPin);    if (v > peakFsr)    peakFsr    = v;
      delay(1);
    }

    unsigned long duration = millis() - startTime; // ~peakWindow ms
    lastHitTime = millis();

    // Build packet matching Kixora app format
    StaticJsonDocument<128> doc;
    doc["f"] = peakFsr;     // FSR peak (raw ADC)
    doc["d"] = duration;    // event duration (ms)
    doc["b"] = peakBall;    // ball piezo
    doc["i"] = peakInstep;  // instep piezo
    doc["h"] = peakHeel;    // heel piezo

    char jsonString[128];
    serializeJson(doc, jsonString);

    Serial.print("BLE Sent: ");
    Serial.println(jsonString);

    if (deviceConnected) {
      pCharacteristic->setValue(jsonString);
      pCharacteristic->notify();
    }
  }

  delay(1);
}
