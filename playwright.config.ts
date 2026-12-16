import fs from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

const hasBundledChromium = fs.existsSync(chromium.executablePath());

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    ...(hasBundledChromium ? {} : { channel: 'chrome' }),
    headless: true,
    launchOptions: {
      args: ['--mute-audio'],
    },
    trace: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  },
});
