/// <reference types="frida-gum" />
/**
 * Frida script to trace Windows API calls in caffeine.exe
 *
 * Based on https://www.zhornsoftware.co.uk/caffeine documentation:
 * - Default: Simulates F15 key-up event every 59 seconds
 * - With -stes: Uses SetThreadExecutionState API
 * - With -useshift: Uses Shift key instead of F15
 */

console.log("[*] Frida script loaded");

/**
 * Decode SetThreadExecutionState flags
 * @param {number} state
 * @returns {string}
 */
function formatExecutionState(state) {
  const s = state >>> 0;
  /** @type {string[]} */
  const flags = [];
  if (s & 0x00000001) flags.push("ES_SYSTEM_REQUIRED");
  if (s & 0x00000002) flags.push("ES_DISPLAY_REQUIRED");
  if (s & 0x00000004) flags.push("ES_USER_PRESENT");
  if (s & 0x00000040) flags.push("ES_AWAYMODE_REQUIRED");
  if (s & 0x80000000) flags.push("ES_CONTINUOUS");
  return flags.length > 0 ? flags.join(" | ") : "NONE";
}

/** @type {Record<number, string>} */
const VK_NAMES = {
  0x7e: "VK_F15",
  0x10: "VK_SHIFT",
  0x5d: "VK_APPS",
  0x11: "VK_CONTROL",
  0x12: "VK_MENU",
  0x14: "VK_CAPITAL",
  0x1b: "VK_ESCAPE",
  0x20: "VK_SPACE",
};

console.log("[*] Hooking Windows APIs...");

// Get module references
const kernel32 = Process.getModuleByName("kernel32.dll");
const user32 = Process.getModuleByName("user32.dll");
const shell32 = Process.getModuleByName("shell32.dll");

// Hook SetThreadExecutionState - used with -stes flag
const setThreadExecutionState = kernel32.getExportByName(
  "SetThreadExecutionState"
);
if (setThreadExecutionState) {
  Interceptor.attach(setThreadExecutionState, {
    onEnter(args) {
      const state = args[0].toInt32() >>> 0;
      console.log(
        `[API] SetThreadExecutionState: ${formatExecutionState(state)} (0x${state.toString(16)})`
      );
    },
    onLeave(retval) {
      console.log(
        `[API] SetThreadExecutionState => 0x${(retval.toInt32() >>> 0).toString(16)}`
      );
    },
  });
  console.log("[+] Hooked SetThreadExecutionState");
}

// Hook SetTimer - used for the 59 second interval
const setTimer = user32.getExportByName("SetTimer");
if (setTimer) {
  Interceptor.attach(setTimer, {
    onEnter(args) {
      this.elapse = args[2].toInt32();
    },
    onLeave(retval) {
      const secs = this.elapse / 1000;
      // Only log interesting timers (skip system noise)
      if (this.elapse === 59000 || this.elapse === 1000 || secs >= 50) {
        console.log(
          `[API] SetTimer: interval=${this.elapse}ms (${secs}s) => timerID=${retval}`
        );
      }
    },
  });
  console.log("[+] Hooked SetTimer");
}

// Hook keybd_event - legacy key simulation
const keybdEvent = user32.getExportByName("keybd_event");
if (keybdEvent) {
  Interceptor.attach(keybdEvent, {
    onEnter(args) {
      const vk = args[0].toInt32();
      const flags = args[2].toInt32();

      const keyName = VK_NAMES[vk] || `VK_0x${vk.toString(16)}`;
      let flagStr = flags & 0x0002 ? "KEYUP" : "KEYDOWN";
      if (flags & 0x0001) flagStr += "+EXTENDED";

      console.log(`[API] keybd_event: key=${keyName}, flags=${flagStr}`);
    },
  });
  console.log("[+] Hooked keybd_event");
}

// Hook SendInput - modern input simulation (this is what caffeine actually uses!)
const sendInput = user32.getExportByName("SendInput");
if (sendInput) {
  Interceptor.attach(sendInput, {
    onEnter(args) {
      const count = args[0].toInt32();
      const pInputs = args[1];
      // sizeof(INPUT) on x64 = 40 bytes (4 byte type + 4 padding + 32 byte union)
      const INPUT_SIZE = 40;

      console.log(`[API] SendInput: nInputs=${count}`);

      for (let i = 0; i < count; i++) {
        const inputPtr = pInputs.add(i * INPUT_SIZE);
        const type = inputPtr.readU32();

        if (type === 1) {
          // INPUT_KEYBOARD
          // KEYBDINPUT structure starts at offset 8 (after type + padding)
          const ki = inputPtr.add(8);
          const wVk = ki.readU16();
          const wScan = ki.add(2).readU16();
          const dwFlags = ki.add(4).readU32();

          const keyName = VK_NAMES[wVk] || `VK_0x${wVk.toString(16)}`;

          /** @type {string[]} */
          const flagNames = [];
          if (dwFlags & 0x0001) flagNames.push("EXTENDEDKEY");
          if (dwFlags & 0x0002) flagNames.push("KEYUP");
          if (dwFlags & 0x0004) flagNames.push("UNICODE");
          if (dwFlags & 0x0008) flagNames.push("SCANCODE");
          const flagStr = flagNames.length > 0 ? flagNames.join("|") : "KEYDOWN";

          console.log(
            `  [KEYBOARD] vk=${keyName} (0x${wVk.toString(16)}), scan=0x${wScan.toString(16)}, flags=${flagStr}`
          );
        } else if (type === 0) {
          // INPUT_MOUSE
          console.log("  [MOUSE] mouse input event");
        } else if (type === 2) {
          // INPUT_HARDWARE
          console.log("  [HARDWARE] hardware input event");
        }
      }
    },
  });
  console.log("[+] Hooked SendInput");
}

// Hook Shell_NotifyIconW for system tray icon
const shellNotifyIcon = shell32.getExportByName("Shell_NotifyIconW");
if (shellNotifyIcon) {
  Interceptor.attach(shellNotifyIcon, {
    onEnter(args) {
      const msg = args[0].toInt32();
      /** @type {Record<number, string>} */
      const msgNames = {
        0: "NIM_ADD",
        1: "NIM_MODIFY",
        2: "NIM_DELETE",
        4: "NIM_SETVERSION",
      };
      const msgName = msgNames[msg] || `NIM_${msg}`;
      console.log(`[API] Shell_NotifyIconW: ${msgName}`);
    },
  });
  console.log("[+] Hooked Shell_NotifyIconW");
}

// Hook CreateWindowExW - for window creation tracking
const createWindowExW = user32.getExportByName("CreateWindowExW");
if (createWindowExW) {
  Interceptor.attach(createWindowExW, {
    onEnter(args) {
      try {
        const className = args[1].isNull()
          ? "null"
          : args[1].readUtf16String();
        const windowName = args[2].isNull()
          ? "null"
          : args[2].readUtf16String();
        // Only log Afx (MFC) windows - these are the app's own windows
        if (className && className.startsWith("Afx")) {
          console.log(
            `[API] CreateWindowExW: class="${className}", title="${windowName}"`
          );
        }
      } catch {
        // Ignore read errors
      }
    },
    onLeave(retval) {
      // Don't log return value to reduce noise
    },
  });
  console.log("[+] Hooked CreateWindowExW");
}

// Hook GetCommandLineW to see arguments
const getCommandLineW = kernel32.getExportByName("GetCommandLineW");
if (getCommandLineW) {
  let logged = false;
  Interceptor.attach(getCommandLineW, {
    onLeave(retval) {
      if (logged) return;
      try {
        const cmdLine = retval.readUtf16String();
        console.log(`[API] GetCommandLineW => "${cmdLine}"`);
        logged = true;
      } catch {
        // Ignore read errors
      }
    },
  });
  console.log("[+] Hooked GetCommandLineW");
}

console.log("[*] All hooks installed. Monitoring API calls...");
console.log("[*] Caffeine uses SendInput to simulate F15 key every ~59 seconds");
