# Caffeine

A TypeScript implementation of [Caffeine](https://www.zhornsoftware.co.uk/caffeine) - keeps your Windows system awake by simulating keyboard activity.

## How It Works

Caffeine prevents your computer from going to sleep by simulating F15 key presses every 59 seconds. The F15 key is used because:
- It resets the system idle timer
- It's rarely used by applications
- It doesn't produce visible effects

Alternatively, with the `-stes` flag, it uses the `SetThreadExecutionState` Windows API to directly tell Windows not to sleep.

## Usage

```bash
# Default mode: simulate F15 key every 59 seconds
bun run start

# Custom interval (in seconds)
bun run src/caffeine.ts 30

# Use SetThreadExecutionState instead of key simulation
bun run src/caffeine.ts -stes

# Allow screensaver but prevent sleep
bun run src/caffeine.ts -allowss
```

## Development

This project was reverse-engineered from `caffeine.exe` using Frida. See [docs/reverse-engineering.md](docs/reverse-engineering.md) for the analysis.

### Tracing API Calls

```bash
# Trace the original caffeine.exe
bun run trace:exe

# Trace any executable
bun run trace ./some-program.exe 30
```

### Requirements

- [Bun](https://bun.sh) runtime
- Windows (uses Windows-specific FFI calls)

## Technical Details

### Default Mode (SendInput)

Calls `SendInput` with two `INPUT` structures:
1. F15 key down (`VK_F15 = 0x7E`)
2. F15 key up (`VK_F15 = 0x7E`, `KEYEVENTF_KEYUP`)

### SetThreadExecutionState Mode (-stes)

Calls `SetThreadExecutionState` with flags:
- `ES_CONTINUOUS` - Request persists until changed
- `ES_SYSTEM_REQUIRED` - Prevent system sleep
- `ES_DISPLAY_REQUIRED` - Prevent display off (unless `-allowss`)

## Credits

- Original software: [Zhorn Software](https://www.zhornsoftware.co.uk/caffeine)
- Reverse engineering: Frida dynamic instrumentation
