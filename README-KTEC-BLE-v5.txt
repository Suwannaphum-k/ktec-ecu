KTEC C3 BLE v5 package

Files:
- index.html: HTTPS-hosted dashboard with all 8 live gauge pages.
- flash.html: BLE .bin upload, CRC32 verification, SIM and real FLASH controls.
- tune.html: tune-file editor page. Live telemetry can use BLE; large .bin read/write editor transfers still require Wi-Fi in this build.
- ble-client-v5.js: Web Bluetooth transport and file-transfer client.
- KTEC_C3_ble_tunnel_v5.cpp: ESP32-C3 firmware with BLE tunnel endpoints for dashboard live data and ECU ID read.

Install:
1. Build and flash KTEC_C3_ble_tunnel_v5.cpp to ESP32-C3 over USB with the existing PlatformIO project/dependencies.
2. Change BLE_FLASH_PIN in the firmware from the example PIN before deploying.
3. Host index.html, flash.html, tune.html and ble-client-v5.js together on an HTTPS origin (for example GitHub Pages). Web Bluetooth is not available from an ordinary http://192.168.4.1 page.
4. Open the hosted index.html in Chrome or Edge, press CONNECT BLUETOOTH, and select KTEC-GAUGE.
5. Open FLASH, reconnect if the browser has created a new page context, choose a .bin file, then upload. SIM is the safe first test. Real FLASH requires explicit confirmation.

Important:
- Do not disconnect power or Bluetooth while ECU flashing is in progress.
- Keep the engine/ECU power stable and use a suitable automotive K-Line transceiver.
- The app-level BLE PIN is not a substitute for encrypted BLE pairing; change the example PIN and do not publish it.
- The dashboard live data is transported by BLE notifications; full-state snapshots are slower than the fast gauge frame by design.
