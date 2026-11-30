// Background Netlify Function: the AI assistant answers waiting leads (texts, emails, forms).
// Started by the app right after a lead writes in, so webhooks return at once. Up to 15 minutes.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.RILLY_IN_BACKGROUND = '1';
const appModule = require('../../src/app.js');

const app = appModule.createApp();

export default async () => {
  await app.runAssistant();
};
