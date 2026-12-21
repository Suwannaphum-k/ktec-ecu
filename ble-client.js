"use strict";
// KTEC-GAUGE Web Bluetooth client. Frames are newline-delimited JSON.
// Must match the NimBLE service/characteristic UUIDs in the ESP32 firmware.
(function () {
  const UUID_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
  const UUID_TX      = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

  let device = null;
  let server = null;
  let tx = null;
  let decoder = new TextDecoder("utf-8");
  let buffer = "";
  let frameHandler = null;
  let statusHandler = null;
  let connected = false;

  function status(message, state) {
    if (typeof statusHandler === "function") statusHandler(message, state || "info");
  }

  function resetConnection() {
    connected = false;
    tx = null;
    server = null;
    buffer = "";
  }

  function onDisconnected() {
    resetConnection();
    status("Bluetooth disconnected", "disconnected");
  }

  function onNotification(event) {
    try {
      buffer += decoder.decode(event.target.value, { stream: true });
      if (buffer.length > 24000) buffer = "";
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        try {
          const frame = JSON.parse(line);
          if (typeof frameHandler === "function") frameHandler(frame);
        } catch (error) {
          console.warn("KTEC BLE: invalid JSON frame", error);
        }
      }
    } catch (error) {
      console.warn("KTEC BLE: notification decode failed", error);
      buffer = "";
    }
  }

  async function connect(onFrame, onStatus) {
    frameHandler = onFrame;
    statusHandler = onStatus;
    if (!navigator.bluetooth) {
      const error = new Error("เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth กรุณาใช้ Chrome หรือ Edge บน HTTPS");
      status(error.message, "error");
      throw error;
    }

    status("กำลังค้นหา KTEC-GAUGE...", "connecting");
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "KTEC" }],
        optionalServices: [UUID_SERVICE]
      });
      device.removeEventListener("gattserverdisconnected", onDisconnected);
      device.addEventListener("gattserverdisconnected", onDisconnected);
      server = await device.gatt.connect();
      const service = await server.getPrimaryService(UUID_SERVICE);
      tx = await service.getCharacteristic(UUID_TX);
      await tx.startNotifications();
      tx.removeEventListener("characteristicvaluechanged", onNotification);
      tx.addEventListener("characteristicvaluechanged", onNotification);
      connected = true;
      status("เชื่อมต่อ " + (device.name || "KTEC-GAUGE") + " แล้ว · กำลังรับข้อมูล ECU", "connected");
      return device.name || "KTEC-GAUGE";
    } catch (error) {
      resetConnection();
      const message = "เชื่อมต่อ Bluetooth ไม่สำเร็จ: " + (error && error.message ? error.message : error);
      status(message, "error");
      throw error;
    }
  }

  function disconnect() {
    if (device && device.gatt && device.gatt.connected) {
      device.gatt.disconnect();
    } else {
      onDisconnected();
    }
  }

  window.KtecBle = {
    connect,
    disconnect,
    isConnected: () => connected,
    isSupported: () => !!navigator.bluetooth
  };
})();
