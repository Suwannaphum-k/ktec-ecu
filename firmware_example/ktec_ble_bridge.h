#pragma once
#include <Arduino.h>
#include <NimBLEDevice.h>

// Nordic UART Service UUIDs (same UUIDs as ble-client.js)
static const char* KTEC_BLE_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
static const char* KTEC_BLE_RX_UUID      = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
static const char* KTEC_BLE_TX_UUID      = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

inline NimBLECharacteristic* ktecBleTx = nullptr;
inline NimBLECharacteristic* ktecBleRx = nullptr;

class KtecBleRxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& info) override {
    std::string value = c->getValue();
    // TODO: route received commands through a safe command queue.
    // Do not execute ECU flash/tune commands directly inside this callback.
    (void)value; (void)info;
  }
};

inline void ktecBleBegin(const char* deviceName = "KTEC-GAUGE") {
  NimBLEDevice::init(deviceName);
  NimBLEServer* server = NimBLEDevice::createServer();
  NimBLEService* service = server->createService(KTEC_BLE_SERVICE_UUID);
  ktecBleTx = service->createCharacteristic(
    KTEC_BLE_TX_UUID, NIMBLE_PROPERTY::NOTIFY
  );
  ktecBleRx = service->createCharacteristic(
    KTEC_BLE_RX_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
  );
  ktecBleRx->setCallbacks(new KtecBleRxCallbacks());
  service->start();
  NimBLEAdvertising* advertising = NimBLEDevice::getAdvertising();
  advertising->addServiceUUID(KTEC_BLE_SERVICE_UUID);
  advertising->start();
}

// Call this from a non-time-critical task with a compact JSON line.
// Keep the line short enough for BLE notifications; add fragmentation if larger.
inline void ktecBlePublish(const char* jsonLine) {
  if (!ktecBleTx || !jsonLine) return;
  ktecBleTx->setValue((uint8_t*)jsonLine, strlen(jsonLine));
  ktecBleTx->notify();
}
