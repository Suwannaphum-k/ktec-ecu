KTEC GAUGE - เพิ่มระบบ Bluetooth BLE
====================================

ไฟล์ในชุดนี้
- index.html                  หน้าเว็บ KTEC GAUGE สำหรับ GitHub Pages
- ble-client.js               ตัวค้นหา/เชื่อมต่อ BLE และรับข้อมูล JSON
- sw.js                       Service Worker รุ่นใหม่ (ล้าง cache หน้าเว็บเก่า)
- v2_web_ktec_style_BLE.cpp   เฟิร์มแวร์ ESP32 ที่เพิ่ม BLE GATT Server แล้ว

1) อัปเดตเว็บไซต์บน GitHub
- นำ index.html, ble-client.js และ sw.js ไปวางทับไฟล์เดิมใน root ของ Repository
- Commit changes แล้วรอ GitHub Pages Deploy
- เปิดเว็บด้วย Chrome หรือ Edge ผ่าน HTTPS
- เปิดเมนู (ไอคอนสามขีด) หรือกล่อง Preview แล้วกด CONNECT BLUETOOTH
- เลือกอุปกรณ์ชื่อ KTEC-GAUGE

2) อัปเดตเฟิร์มแวร์ ESP32
- ใช้ v2_web_ktec_style_BLE.cpp แทนไฟล์ .cpp เดิมในโปรเจกต์ Arduino/PlatformIO
- ติดตั้งไลบรารี NimBLE-Arduino 2.x (แนะนำ 2.6.0) ก่อน Build
- ถ้าใช้ PlatformIO ให้เพิ่มใน platformio.ini:

  lib_deps =
    lovyan03/LovyanGFX
    h2zero/NimBLE-Arduino@^2.6.0

  ถ้าโปรเจกต์มี lib_deps เดิมอยู่แล้ว ให้เพิ่มรายการ NimBLE-Arduino เข้าไป ไม่ต้องลบไลบรารีเดิม
- Build และอัปโหลดเฟิร์มแวร์ลง ESP32
- เมื่อเปิดเกจ จะประกาศชื่อ BLE: KTEC-GAUGE พร้อมกับ Wi-Fi AP เดิม KTEC-GAUGE

3) โปรโตคอล BLE ที่ใช้ร่วมกัน
- Service: 6e400001-b5a3-f393-e0a9-e50e24dcca9e
- TX Notify: 6e400003-b5a3-f393-e0a9-e50e24dcca9e
- JSON line คั่นด้วย newline (
) และแบ่งเป็น notification 20 bytes เพื่อรองรับ MTU เริ่มต้น
- ข้อมูลหลักใช้ 12 ช่องจาก CH_RPM, CH_TPS, CH_WT, CH_AFR, CH_BATT, CH_SPD, CH_IAT, CH_MAP, CH_INJ, CH_IGN, CH_TPSV, CH_ECTV
- มี fast telemetry, ค่า LIVE DATA, snapshot สถานะ/DTC/O2 และข้อมูล DRAG

ข้อจำกัดที่ตั้งใจไว้
- Bluetooth ในชุดนี้เป็นช่องทางอ่าน/รับ telemetry จากเกจ ไม่รับคำสั่งควบคุม ECU, ล้าง DTC, จูนแผนที่, แฟลช หรือ OTA ผ่าน BLE
- ฟังก์ชันเหล่านั้นให้ใช้หน้าเว็บผ่าน Wi-Fi AP เดิมของเกจที่ http://192.168.4.1
- หน้า AFR MAP ยังต้องใช้ Wi-Fi เพื่อดึงตาราง /afr
- Web Bluetooth ต้องใช้ secure context (เช่น GitHub Pages HTTPS) และ Chrome/Edge ที่รองรับ Web Bluetooth; iOS Safari ทั่วไปไม่รองรับ Web Bluetooth
- ไฟล์ .cpp นี้ยังต้อง Build บน environment ของบอร์ดจริงก่อนแฟลช ผมไม่ได้ยืนยันผลการคอมไพล์บนเครื่องของคุณ
