# Caffeine

A TypeScript implementation of [Caffeine](https://www.zhornsoftware.co.uk/caffeine) - keeps your Windows system awake by simulating keyboard activity.

## How It Works

Caffeine prevents your computer from going to sleep by simulating F15 key presses every 59 seconds. The F15 key is used because:
- It resets the system idle timer
- It's rarely used by applications
- It doesn't produce visible effects

## Usage

```bash
# Default: simulate F15 key every 59 seconds
bun run start

# Custom interval (in seconds)
bun run src/caffeine.ts 30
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

Calls `SendInput` with two `INPUT` structures:
1. F15 key down (`VK_F15 = 0x7E`)
2. F15 key up (`VK_F15 = 0x7E`, `KEYEVENTF_KEYUP`)

## Credits

- Original software: [Zhorn Software](https://www.zhornsoftware.co.uk/caffeine)
- Reverse engineering: Frida dynamic instrumentation
