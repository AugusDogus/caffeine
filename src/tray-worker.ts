/**
 * Caffeine Worker - Simulates F15 key press on interval
 * Communicates with main thread via postMessage
 */

import { dlopen, FFIType, ptr, suffix } from "bun:ffi";

const user32 = dlopen(`user32.${suffix}`, {
  SendInput: {
    args: [FFIType.u32, FFIType.ptr, FFIType.i32],
    returns: FFIType.u32,
  },
});

const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const VK_F15 = 0x7e;
const INPUT_SIZE = 40;

function createKeyboardInput(vk: number, flags: number): Uint8Array {
  const buffer = new Uint8Array(INPUT_SIZE);
  const view = new DataView(buffer.buffer);
  view.setUint32(0, INPUT_KEYBOARD, true);
  view.setUint16(8, vk, true);
  view.setUint16(10, 0, true);
  view.setUint32(12, flags, true);
  view.setUint32(16, 0, true);
  return buffer;
}

function simulateF15(): void {
  const inputs = new Uint8Array(INPUT_SIZE * 2);
  inputs.set(createKeyboardInput(VK_F15, 0), 0);
  inputs.set(createKeyboardInput(VK_F15, KEYEVENTF_KEYUP), INPUT_SIZE);
  user32.symbols.SendInput(2, ptr(inputs), INPUT_SIZE);
  postMessage({ type: "simulated", time: new Date().toLocaleTimeString() });
}

declare const self: Worker;

let intervalId: ReturnType<typeof setInterval> | null = null;

self.onmessage = (event: MessageEvent) => {
  const { type, interval } = event.data;

  if (type === "start") {
    // Immediate first simulation
    simulateF15();
    // Then on interval
    intervalId = setInterval(simulateF15, interval * 1000);
  } else if (type === "simulate") {
    // Manual trigger
    simulateF15();
  } else if (type === "stop") {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }
};

postMessage({ type: "ready" });
