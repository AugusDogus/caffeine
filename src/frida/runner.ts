/**
 * Frida runner - instruments executables to trace Windows API calls
 */

import * as frida from "frida";
import { readFileSync } from "fs";
import { join } from "path";

async function main() {
  const target = process.argv[2] || "./caffeine.exe";
  const monitorDuration = parseInt(process.argv[3]) || 15;
  const scriptPath = join(import.meta.dir, "scripts", "trace-apis.js");

  console.log("[*] Loading Frida script from:", scriptPath);
  const fridaScript = readFileSync(scriptPath, "utf-8");

  console.log(`[*] Spawning ${target} with Frida instrumentation...\n`);

  const device = await frida.getLocalDevice();
  const pid = await device.spawn(target);
  const session = await device.attach(pid);

  const script = await session.createScript(fridaScript);

  // Handle messages from send()
  script.message.connect((message) => {
    if (message.type === "send") {
      console.log(message.payload);
    } else if (message.type === "error") {
      console.error("[Frida Error]", message.stack);
    }
  });

  // Handle console.log from Frida script
  script.logHandler = (level, text) => {
    console.log(text);
  };

  await script.load();
  await device.resume(pid);

  console.log(`[*] Process spawned with PID: ${pid}`);
  console.log(`[*] Monitoring for ${monitorDuration} seconds...\n`);

  // Run for specified duration then exit
  await new Promise((resolve) => setTimeout(resolve, monitorDuration * 1000));

  console.log("\n[*] Detaching and cleaning up...");
  await session.detach();

  // Kill the spawned process
  try {
    await device.kill(pid);
  } catch {
    // Process may have already exited
  }

  process.exit(0);
}

main().catch(console.error);
