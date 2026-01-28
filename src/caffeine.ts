/**
 * Caffeine - Keep your Windows system awake
 *
 * Reverse engineered from caffeine.exe (https://www.zhornsoftware.co.uk/caffeine)
 * Uses SendInput to simulate F15 key press every 59 seconds.
 */

import { dlopen, FFIType, ptr, suffix } from "bun:ffi";

// Windows API constants
const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const VK_F15 = 0x7e;

// Load Windows user32.dll
const user32 = dlopen(`user32.${suffix}`, {
  SendInput: {
    args: [FFIType.u32, FFIType.ptr, FFIType.i32],
    returns: FFIType.u32,
  },
});

/**
 * INPUT structure for SendInput (x64)
 * Size: 40 bytes
 *
 * struct INPUT {
 *   DWORD type;        // offset 0, 4 bytes
 *   DWORD padding;     // offset 4, 4 bytes (alignment)
 *   KEYBDINPUT ki;     // offset 8, 32 bytes
 * }
 *
 * struct KEYBDINPUT {
 *   WORD wVk;          // offset 0, 2 bytes
 *   WORD wScan;        // offset 2, 2 bytes
 *   DWORD dwFlags;     // offset 4, 4 bytes
 *   DWORD time;        // offset 8, 4 bytes
 *   ULONG_PTR extra;   // offset 16, 8 bytes (x64)
 * }
 */
const INPUT_SIZE = 40;

function createKeyboardInput(vk: number, flags: number): Uint8Array {
  const buffer = new Uint8Array(INPUT_SIZE);
  const view = new DataView(buffer.buffer);

  // type = INPUT_KEYBOARD
  view.setUint32(0, INPUT_KEYBOARD, true);
  // padding (implicit zeros)

  // KEYBDINPUT at offset 8
  view.setUint16(8, vk, true); // wVk
  view.setUint16(10, 0, true); // wScan
  view.setUint32(12, flags, true); // dwFlags
  view.setUint32(16, 0, true); // time
  // dwExtraInfo is 0 (remaining bytes)

  return buffer;
}

/**
 * Simulate F15 key press and release
 */
function simulateF15(): void {
  // Create array of 2 INPUT structures (keydown + keyup)
  const inputs = new Uint8Array(INPUT_SIZE * 2);

  // Key down
  const keyDown = createKeyboardInput(VK_F15, 0);
  inputs.set(keyDown, 0);

  // Key up
  const keyUp = createKeyboardInput(VK_F15, KEYEVENTF_KEYUP);
  inputs.set(keyUp, INPUT_SIZE);

  const result = user32.symbols.SendInput(2, ptr(inputs), INPUT_SIZE);
  if (result !== 2) {
    console.error(`SendInput failed, only ${result}/2 events sent`);
  }
}

// Parse interval from command line (default: 59 seconds)
const interval = parseInt(process.argv[2] ?? "59", 10) || 59;

console.log("☕ Caffeine - Keeping your system awake");
console.log(`   Interval: ${interval} seconds`);
console.log("   Press Ctrl+C to stop\n");

// Immediate first simulation
simulateF15();
console.log(`[${new Date().toLocaleTimeString()}] Simulated F15 key press`);

// Then every interval seconds (setInterval keeps the process alive)
setInterval(() => {
  simulateF15();
  console.log(`[${new Date().toLocaleTimeString()}] Simulated F15 key press`);
}, interval * 1000);
