"use strict";
// KTEC BLE UART protocol: newline-delimited JSON notifications.
const UUID_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UUID_TX      = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"; // ESP32 -> browser notify
const UUID_RX      = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"; // browser -> ESP32 write
const $ = id => document.getElementById(id);
let device = null, server = null, tx = null, rx = null;
let decoder = new TextDecoder(), buffer = "";

function setStatus(message, type = "") {
  $("status").textContent = message;
  $("status").className = type;
}
function show(id, value, valid, decimals = 1) {
  const n = Number(value);
  $(id).textContent = valid && value !== null && value !== "" && Number.isFinite(n) ? n.toFixed(decimals) : "--";
}
function renderFrame(frame) {
  if (!frame || !Array.isArray(frame.v) || !Array.isArray(frame.ok)) return;
  const put = (id, index, decimals = 1) => show(id, frame.v[index], frame.ok[index] === 1 || frame.ok[index] === true, decimals);
  put("rpm", 0, 0); put("tps", 1, 1); put("ect", 2, 0); put("afr", 3, 1);
  put("batt", 4, 2); put("speed", 5, 1); put("iat", 6, 0); put("map", 7, 1);
  $("updated").textContent = "Updated " + new Date().toLocaleTimeString();
  setStatus(frame.l === 1 ? "BLE connected · ECU data active" : "BLE connected · waiting for ECU", "ok");
}
function onNotification(event) {
  buffer += decoder.decode(event.target.value);
  let pos;
  while ((pos = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, pos).trim();
    buffer = buffer.slice(pos + 1);
    if (!line) continue;
    try { renderFrame(JSON.parse(line)); }
    catch (err) { console.warn("Invalid KTEC BLE frame", err); }
  }
  if (buffer.length > 4096) buffer = "";
}
async function connect() {
  if (!navigator.bluetooth) {
    setStatus("เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth กรุณาใช้ Chrome หรือ Edge", "bad");
    return;
  }
  $("connect").disabled = true;
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "KTEC" }],
      optionalServices: [UUID_SERVICE]
    });
    device.addEventListener("gattserverdisconnected", onDisconnected);
    server = await device.gatt.connect();
    const service = await server.getPrimaryService(UUID_SERVICE);
    tx = await service.getCharacteristic(UUID_TX);
    await tx.startNotifications();
    tx.addEventListener("characteristicvaluechanged", onNotification);
    try { rx = await service.getCharacteristic(UUID_RX); } catch (_) { rx = null; }
    $("disconnect").disabled = false;
    setStatus("เชื่อมต่อ " + (device.name || "KTEC-GAUGE") + " แล้ว · กำลังรอข้อมูล", "ok");
  } catch (err) {
    setStatus("เชื่อมต่อไม่สำเร็จ: " + (err && err.message ? err.message : err), "bad");
    $("connect").disabled = false;
  }
}
function onDisconnected() {
  tx = null; rx = null; server = null;
  $("connect").disabled = false; $("disconnect").disabled = true;
  setStatus("Bluetooth disconnected", "bad");
}
function disconnect() {
  if (device && device.gatt && device.gatt.connected) device.gatt.disconnect();
  else onDisconnected();
}
$("connect").addEventListener("click", connect);
$("disconnect").addEventListener("click", disconnect);
