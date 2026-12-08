import { getConfig } from './config.js';
import { getDb } from './db.js';
import { createApp } from './app.js';
import { pollAllReplies } from './services/replies.js';
import { recoverInterruptedSends, workerTick } from './services/sender.js';

const config = getConfig();
getDb();
const recovered = recoverInterruptedSends();
if (recovered) console.warn(`[startup] ${recovered} interrupted send(s) marked failed (not resent)`);

const app = createApp();
app.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port}`);
});

let sending = false;
setInterval(async () => {
  if (sending) return; // never overlap ticks
  sending = true;
  try {
    await workerTick();
  } finally {
    sending = false;
  }
}, config.workerIntervalMs);

setInterval(() => {
  void pollAllReplies();
}, config.replyPollIntervalMs);
