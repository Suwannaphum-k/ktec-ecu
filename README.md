# KTEC BLE Portal (โครงการใหม่แยกจากเว็บเดิม)

## ไฟล์ในชุด
- `index.html` หน้าเว็บเกจใหม่
- `ble-client.js` Web Bluetooth client
- `manifest.webmanifest` ข้อมูล PWA
- `sw.js` cache หน้าเว็บหลังเปิดผ่าน HTTPS ครั้งแรก
- `firmware_example/ktec_ble_bridge.h` ตัวอย่าง BLE GATT สำหรับ ESP32-C3 (NimBLE-Arduino)

## วิธีใช้งานหน้าเว็บ
1. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้น GitHub Pages หรือโฮสต์ HTTPS
2. เปิด URL ด้วย Chrome หรือ Edge บน Windows/Android
3. เปิดเกจที่มีเฟิร์มแวร์ BLE GATT service แล้วกด CONNECT BLUETOOTH
4. เลือกอุปกรณ์ที่ชื่อขึ้นต้นด้วย `KTEC`

## BLE protocol ที่หน้าเว็บรอรับ
ใช้ Nordic UART Service UUID:
- Service: `6e400001-b5a3-f393-e0a9-e50e24dcca9e`
- TX (ESP32 -> browser, Notify): `6e400003-b5a3-f393-e0a9-e50e24dcca9e`
- RX (browser -> ESP32, Write): `6e400002-b5a3-f393-e0a9-e50e24dcca9e`

ส่งข้อมูลเป็น JSON 1 บรรทัดจบด้วย newline (`\n`) ตัวอย่าง:
```json
{"l":1,"v":[1450,12.5,82,14.7,13.9,48,31,42],"ok":[1,1,1,1,1,1,1,1]}
```
ลำดับ `v` และ `ok`:
0 RPM, 1 TPS %, 2 ECT °C, 3 AFR, 4 Battery V, 5 Speed km/h, 6 IAT °C, 7 MAP kPa.
`ok` ใช้ 1 เมื่อค่าถูกต้อง และ 0 เมื่อไม่มีข้อมูล

## ข้อจำกัดสำคัญ
- หน้าเว็บอย่างเดียวไม่ทำให้ ESP32-C3 มี BLE service เอง ต้องเพิ่ม BLE service ในเฟิร์มแวร์ด้วย
- ตัวอย่างใน `firmware_example` เป็นสะพาน BLE สำหรับทดสอบ protocol ยังไม่ได้ผูกกับตัวแปร sensor/K-Line ของ `ktec_c3.cpp` โดยอัตโนมัติ
- ต้องนำค่าจริงจากโครงสร้างข้อมูลในเฟิร์มแวร์มาเรียก `ktecBlePublish(...)` จึงจะแสดงค่า ECU จริง
- ESP32-C3 รองรับ BLE แต่ไม่รองรับ Bluetooth Classic SPP
- Web Bluetooth ต้องโหลดหน้าเว็บจาก HTTPS และต้องอนุญาต Bluetooth ในเบราว์เซอร์
- iOS Safari ไม่รองรับ Web Bluetooth ทั่วไป

## เฟิร์มแวร์
ติดตั้งไลบรารี `NimBLE-Arduino` ใน Arduino IDE/PlatformIO ก่อนใช้งานตัวอย่าง
