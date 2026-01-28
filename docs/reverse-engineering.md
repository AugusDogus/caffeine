# Caffeine.exe Reverse Engineering Analysis

## Overview

[Caffeine](https://www.zhornsoftware.co.uk/caffeine) is a Windows utility that prevents the computer from going to sleep by simulating keyboard activity.

## Binary Information

- **File**: `caffeine.exe`
- **Size**: 433,664 bytes
- **Type**: PE32+ executable (GUI) x86-64
- **Framework**: MFC (Microsoft Foundation Classes) - detected via `Afx*` window classes
- **Version analyzed**: v1.98 (November 2024)

## Behavior Analysis via Frida

### Startup Sequence

1. **Command Line Parsing**: Reads command line via `GetCommandLineW`
2. **Window Creation**: Creates MFC windows:
   - `AfxFrameOrView90su` - Main frame window
   - `Afx:0000000140000000:0` - Child window
3. **System Tray Icon**: Registers tray icon via `Shell_NotifyIconW`:
   - `NIM_ADD` - Add icon to system tray
   - `NIM_SETVERSION` - Set notification version
   - `NIM_MODIFY` - Update icon state
4. **Timer Setup**: Creates a 1-second timer (ID: 0x4c8) for UI updates

### Keep-Awake Mechanism

Every ~59 seconds, caffeine.exe calls:

```c
SendInput(2, pInputs, sizeof(INPUT));
```

Where `pInputs` contains two `INPUT` structures:

| Event | Virtual Key | Flags |
|-------|-------------|-------|
| 1 | `VK_F15` (0x7E) | `KEYDOWN` |
| 2 | `VK_F15` (0x7E) | `KEYUP` |

This simulates pressing and releasing the F15 key, which:
- Resets the system idle timer
- Prevents screensaver activation
- Prevents automatic sleep/hibernate
- Is invisible to most applications (F15 is rarely used)

### Alternative Modes (from documentation)

The `-stes` command line flag uses a different approach:

```c
SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED);
```

This tells Windows directly not to sleep, without simulating keystrokes.

## Windows API Summary

| API | Module | Purpose |
|-----|--------|---------|
| `SendInput` | user32.dll | Simulate keyboard input |
| `SetTimer` | user32.dll | Schedule periodic key simulation |
| `Shell_NotifyIconW` | shell32.dll | System tray icon |
| `CreateWindowExW` | user32.dll | Create windows |
| `SetThreadExecutionState` | kernel32.dll | Alternative keep-awake (with `-stes`) |

## Data Structures

### INPUT Structure (x64)

```c
typedef struct tagINPUT {
    DWORD type;           // 0 = MOUSE, 1 = KEYBOARD, 2 = HARDWARE
    DWORD padding;        // alignment on x64
    union {
        MOUSEINPUT mi;
        KEYBDINPUT ki;
        HARDWAREINPUT hi;
    };
} INPUT;
// sizeof(INPUT) = 40 bytes on x64
```

### KEYBDINPUT Structure

```c
typedef struct tagKEYBDINPUT {
    WORD  wVk;           // Virtual key code
    WORD  wScan;         // Hardware scan code
    DWORD dwFlags;       // KEYEVENTF_* flags
    DWORD time;          // Timestamp
    ULONG_PTR dwExtraInfo;
} KEYBDINPUT;
```

### KEYEVENTF Flags

| Flag | Value | Meaning |
|------|-------|---------|
| `KEYEVENTF_EXTENDEDKEY` | 0x0001 | Extended key |
| `KEYEVENTF_KEYUP` | 0x0002 | Key release |
| `KEYEVENTF_UNICODE` | 0x0004 | Unicode character |
| `KEYEVENTF_SCANCODE` | 0x0008 | Use scan code |

## Virtual Key Codes

| Key | Code | Notes |
|-----|------|-------|
| `VK_F15` | 0x7E | Default key (rarely used) |
| `VK_SHIFT` | 0x10 | Alternative with `-useshift` |
| `VK_APPS` | 0x5D | Context menu key (legacy) |

## Reimplementation Strategy

To create a TypeScript/Node.js equivalent:

1. Use `ffi-napi` or `koffi` for native Windows API calls
2. Call `SendInput` with F15 key events every 59 seconds
3. Optionally use `SetThreadExecutionState` for the `-stes` mode
4. Add system tray icon support (optional, for parity)
