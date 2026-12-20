import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const rawFixture = (name) => path.join(rootDir, 'data/recordings', `${name}.wav`);
const alignedFixture = (name) => path.join(rootDir, 'e2e/.generated', `${name}-aligned.wav`);

const fakeMicArgs = (wavPath) => [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${wavPath}`,
];

const chromiumProject = (name, testMatch, wavPath) => ({
  name,
  testMatch,
  use: {
    ...devices['Desktop Chrome'],
    // New headless Chrome (not chromium-headless-shell) for authentic audio/media support.
    channel: 'chromium',
    launchOptions: { args: fakeMicArgs(wavPath) },
  },
});

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    permissions: ['microphone'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
  projects: [
    chromiumProject('tuner-and-manual-finish', /tuner\.e2e\.mjs/, rawFixture('c_major_tongued')),
    chromiumProject(
      'exercise-missing-notes',
      /missing-notes\.e2e\.mjs/,
      alignedFixture('c_major_missing_notes'),
    ),
    chromiumProject('exercise-slurred', /slurred\.e2e\.mjs/, alignedFixture('c_major_slurred')),
  ],
});
