/**
 * Windows System Tray implementation using Bun FFI + Worker
 * Based on the Zig implementation in main.zig
 */

import { dlopen, FFIType, ptr, suffix, JSCallback } from "bun:ffi";

// ============================================================================
// Windows API Constants
// ============================================================================

const WM_APP = 0x8000;
const WM_TRAYICON = WM_APP + 1;
const WM_CREATE = 0x0001;
const WM_DESTROY = 0x0002;
const WM_COMMAND = 0x0111;
const WM_LBUTTONUP = 0x0202;
const WM_RBUTTONUP = 0x0205;

const NIF_MESSAGE = 0x00000001;
const NIF_ICON = 0x00000002;
const NIF_TIP = 0x00000004;
const NIM_ADD = 0x00000000;
const NIM_DELETE = 0x00000002;

const IDI_APPLICATION = 32512;
const TPM_RIGHTBUTTON = 0x0002;
const TPM_BOTTOMALIGN = 0x0020;
const MF_STRING = 0x00000000;
const MF_SEPARATOR = 0x00000800;
const CW_USEDEFAULT = 0x80000000 | 0;
const SW_HIDE = 0;

const IDM_SIMULATE = 2001;
const IDM_EXIT = 2002;
const TRAY_UID = 1001;

// ============================================================================
// FFI Library Loading
// ============================================================================

const user32 = dlopen(`user32.${suffix}`, {
  RegisterClassExW: { args: [FFIType.ptr], returns: FFIType.u16 },
  CreateWindowExW: {
    args: [FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: FFIType.ptr,
  },
  ShowWindow: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  GetMessageW: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.u32], returns: FFIType.i32 },
  TranslateMessage: { args: [FFIType.ptr], returns: FFIType.i32 },
  DispatchMessageW: { args: [FFIType.ptr], returns: FFIType.i64 },
  DefWindowProcW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64], returns: FFIType.i64 },
  PostQuitMessage: { args: [FFIType.i32], returns: FFIType.void },
  LoadIconW: { args: [FFIType.ptr, FFIType.u64], returns: FFIType.ptr },
  DestroyWindow: { args: [FFIType.ptr], returns: FFIType.i32 },
  CreatePopupMenu: { args: [], returns: FFIType.ptr },
  AppendMenuW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
  TrackPopupMenu: { args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  DestroyMenu: { args: [FFIType.ptr], returns: FFIType.i32 },
  GetCursorPos: { args: [FFIType.ptr], returns: FFIType.i32 },
  SetForegroundWindow: { args: [FFIType.ptr], returns: FFIType.i32 },
});

const shell32 = dlopen(`shell32.${suffix}`, {
  Shell_NotifyIconW: { args: [FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
});

const kernel32 = dlopen(`kernel32.${suffix}`, {
  GetModuleHandleW: { args: [FFIType.ptr], returns: FFIType.ptr },
});

// ============================================================================
// Helpers
// ============================================================================

function toUtf16(str: string): Uint8Array {
  const utf16 = new Uint8Array((str.length + 1) * 2);
  for (let i = 0; i < str.length; i++) {
    utf16[i * 2] = str.charCodeAt(i) & 0xff;
    utf16[i * 2 + 1] = (str.charCodeAt(i) >> 8) & 0xff;
  }
  return utf16;
}

// ============================================================================
// Global State
// ============================================================================

let g_hWnd: number = 0;
let g_notifyIconData: Uint8Array | null = null;
let g_wndProcCallback: JSCallback | null = null;
let g_worker: Worker | null = null;

// ============================================================================
// Worker Setup
// ============================================================================

async function startWorker(interval: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // Reference the worker - it will be bundled when using:
    // bun build --compile ./src/tray.ts ./src/tray-worker.ts
    g_worker = new Worker("./src/tray-worker.ts");

    g_worker.onmessage = (event) => {
      const { type } = event.data;
      if (type === "ready") {
        g_worker!.postMessage({ type: "start", interval });
        resolve();
      }
      // Note: "simulated" messages won't be received while GetMessageW is blocking
    };

    g_worker.onerror = (err) => {
      console.error("[Worker Error]", err);
      reject(err);
    };
  });
}

function triggerSimulation(): void {
  g_worker?.postMessage({ type: "simulate" });
}

function stopWorker(): void {
  g_worker?.postMessage({ type: "stop" });
  g_worker?.terminate();
  g_worker = null;
}

// ============================================================================
// Tray Functions
// ============================================================================

function createNotifyIconData(hWnd: number, hIcon: number, tooltip: string): Uint8Array {
  const buffer = new Uint8Array(976);
  const view = new DataView(buffer.buffer);

  view.setUint32(0, 976, true); // cbSize
  view.setBigUint64(8, BigInt(hWnd), true); // hWnd
  view.setUint32(16, TRAY_UID, true); // uID
  view.setUint32(20, NIF_MESSAGE | NIF_ICON | NIF_TIP, true); // uFlags
  view.setUint32(24, WM_TRAYICON, true); // uCallbackMessage
  view.setBigUint64(32, BigInt(hIcon), true); // hIcon

  // szTip at offset 40
  const tipUtf16 = toUtf16(tooltip);
  buffer.set(tipUtf16.slice(0, Math.min(tipUtf16.length, 254)), 40);

  return buffer;
}

function trayAdd(hWnd: number, hIcon: number): void {
  g_notifyIconData = createNotifyIconData(hWnd, hIcon, "Caffeine - Keeping awake");
  shell32.symbols.Shell_NotifyIconW(NIM_ADD, ptr(g_notifyIconData));
}

function trayDelete(): void {
  if (g_notifyIconData) {
    shell32.symbols.Shell_NotifyIconW(NIM_DELETE, ptr(g_notifyIconData));
    g_notifyIconData = null;
  }
}

function showContextMenu(hWnd: number): void {
  const menu = user32.symbols.CreatePopupMenu();
  if (!menu) return;

  const simulateText = toUtf16("Simulate F15 Now");
  const exitText = toUtf16("Exit");

  user32.symbols.AppendMenuW(menu, MF_STRING, IDM_SIMULATE, ptr(simulateText));
  user32.symbols.AppendMenuW(menu, MF_SEPARATOR, 0, null);
  user32.symbols.AppendMenuW(menu, MF_STRING, IDM_EXIT, ptr(exitText));

  const point = new Uint8Array(8);
  user32.symbols.GetCursorPos(ptr(point));
  const view = new DataView(point.buffer);
  const x = view.getInt32(0, true);
  const y = view.getInt32(4, true);

  user32.symbols.SetForegroundWindow(hWnd);
  user32.symbols.TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, x, y, 0, hWnd, null);
  user32.symbols.DestroyMenu(menu);
}

// ============================================================================
// Window Procedure
// ============================================================================

function createWndProc(): JSCallback {
  return new JSCallback(
    (hWnd: number, msg: number, wParam: number, lParam: number): bigint => {
      if (msg === WM_CREATE) {
        g_hWnd = hWnd;
        const hIcon = user32.symbols.LoadIconW(null, IDI_APPLICATION);
        trayAdd(hWnd, Number(hIcon));
        return 0n;
      }

      if (msg === WM_TRAYICON) {
        const event = Number(lParam) & 0xffff;
        if (event === WM_LBUTTONUP) {
          triggerSimulation();
          return 0n;
        } else if (event === WM_RBUTTONUP) {
          showContextMenu(hWnd);
          return 0n;
        }
        return 0n;
      }

      if (msg === WM_COMMAND) {
        const cmd = Number(wParam) & 0xffff;
        if (cmd === IDM_SIMULATE) {
          triggerSimulation();
          return 0n;
        } else if (cmd === IDM_EXIT) {
          user32.symbols.DestroyWindow(hWnd);
          return 0n;
        }
        return 0n;
      }

      if (msg === WM_DESTROY) {
        trayDelete();
        stopWorker();
        user32.symbols.PostQuitMessage(0);
        return 0n;
      }

      return user32.symbols.DefWindowProcW(hWnd, msg, wParam, lParam);
    },
    {
      returns: FFIType.i64,
      args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64],
    }
  );
}

// ============================================================================
// WNDCLASSEXW Structure
// ============================================================================

function createWndClassEx(wndProcPtr: bigint, hInstance: bigint, classNamePtr: bigint, hIcon: bigint): Uint8Array {
  const buffer = new Uint8Array(80);
  const view = new DataView(buffer.buffer);

  view.setUint32(0, 80, true);
  view.setUint32(4, 0, true);
  view.setBigUint64(8, wndProcPtr, true);
  view.setInt32(16, 0, true);
  view.setInt32(20, 0, true);
  view.setBigUint64(24, hInstance, true);
  view.setBigUint64(32, hIcon, true);
  view.setBigUint64(40, 0n, true);
  view.setBigUint64(48, 0n, true);
  view.setBigUint64(56, 0n, true);
  view.setBigUint64(64, classNamePtr, true);
  view.setBigUint64(72, 0n, true);

  return buffer;
}

// ============================================================================
// Main
// ============================================================================

const interval = parseInt(process.argv[2] ?? "59", 10) || 59;

console.log("☕ Caffeine with System Tray");
console.log(`   Interval: ${interval} seconds`);

// Start the worker and wait for it to be ready
await startWorker(interval);

// Get module handle
const hInstance = kernel32.symbols.GetModuleHandleW(null);

// Create window class
const className = toUtf16("CaffeineTrayClass");
g_wndProcCallback = createWndProc();
const hIcon = user32.symbols.LoadIconW(null, IDI_APPLICATION);

const wndClass = createWndClassEx(
  BigInt(Number(g_wndProcCallback.ptr)),
  BigInt(Number(hInstance)),
  BigInt(Number(ptr(className))),
  BigInt(Number(hIcon))
);

const classAtom = user32.symbols.RegisterClassExW(ptr(wndClass));
if (classAtom === 0) {
  console.error("Failed to register window class");
  process.exit(1);
}

// Create window
const windowName = toUtf16("Caffeine");
const hWnd = user32.symbols.CreateWindowExW(
  0, ptr(className), ptr(windowName), 0,
  CW_USEDEFAULT, CW_USEDEFAULT, 0, 0,
  null, null, hInstance, null
);

if (!hWnd) {
  console.error("Failed to create window");
  process.exit(1);
}

user32.symbols.ShowWindow(hWnd, SW_HIDE);

console.log("\n   Left-click tray icon to simulate F15");
console.log("   Right-click for menu\n");

// Blocking message loop - worker handles the timer in a separate thread
const msg = new Uint8Array(48);
while (user32.symbols.GetMessageW(ptr(msg), null, 0, 0) !== 0) {
  user32.symbols.TranslateMessage(ptr(msg));
  user32.symbols.DispatchMessageW(ptr(msg));
}

// Cleanup
g_wndProcCallback.close();
console.log("Exiting...");
