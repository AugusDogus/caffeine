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

// SetThreadExecutionState flags
const ES_CONTINUOUS = 0x80000000;
const ES_SYSTEM_REQUIRED = 0x00000001;
const ES_DISPLAY_REQUIRED = 0x00000002;

// Load Windows libraries
const user32 = dlopen(`user32.${suffix}`, {
  SendInput: {
    args: [FFIType.u32, FFIType.ptr, FFIType.i32],
    returns: FFIType.u32,
  },
});

const kernel32 = dlopen(`kernel32.${suffix}`, {
  SetThreadExecutionState: {
    args: [FFIType.u32],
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

/**
 * Use SetThreadExecutionState to prevent sleep (alternative to key simulation)
 */
function setExecutionState(
  preventSleep: boolean,
  preventDisplayOff: boolean = true
): void {
  let state = ES_CONTINUOUS;
  if (preventSleep) state |= ES_SYSTEM_REQUIRED;
  if (preventDisplayOff) state |= ES_DISPLAY_REQUIRED;

  const result = kernel32.symbols.SetThreadExecutionState(state);
  if (result === 0) {
    console.error("SetThreadExecutionState failed");
  }
}

/**
 * Parse command line arguments
 */
interface CaffeineOptions {
  interval: number; // seconds between key simulations
  useStes: boolean; // use SetThreadExecutionState instead of SendInput
  allowScreensaver: boolean; // allow screensaver (only with -stes)
}

function parseArgs(): CaffeineOptions {
  const args = process.argv.slice(2);
  const options: CaffeineOptions = {
    interval: 59,
    useStes: false,
    allowScreensaver: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === "-stes") {
      options.useStes = true;
    } else if (arg === "-allowss") {
      options.useStes = true;
      options.allowScreensaver = true;
    } else if (/^\d+$/.test(arg)) {
      options.interval = parseInt(arg, 10);
    }
  }

  return options;
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  const options = parseArgs();

  console.log("☕ Caffeine - Keeping your system awake");
  console.log(`   Mode: ${options.useStes ? "SetThreadExecutionState" : "SendInput (F15)"}`);
  console.log(`   Interval: ${options.interval} seconds`);
  console.log("   Press Ctrl+C to stop\n");

  if (options.useStes) {
    // Use SetThreadExecutionState
    setExecutionState(true, !options.allowScreensaver);
    console.log("[*] Execution state set, system will stay awake");

    // Keep the process running
    await new Promise(() => {});
  } else {
    // Simulate F15 key press every interval
    console.log("[*] Starting key simulation loop...");

    // Immediate first simulation
    simulateF15();
    console.log(`[${new Date().toLocaleTimeString()}] Simulated F15 key press`);

    // Then every interval seconds
    setInterval(() => {
      simulateF15();
      console.log(`[${new Date().toLocaleTimeString()}] Simulated F15 key press`);
    }, options.interval * 1000);

    // Keep the process running
    await new Promise(() => {});
  }
}

main().catch(console.error);
