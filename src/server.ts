import { createApp } from './app.js';

// C2: exactly one process. All nights live in this process's memory.
const port = Number(process.env.PORT ?? 3000);
const server = createApp().listen(port, () => {
  console.log(`night-watch listening on :${port}`);
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// A crash would wipe every live night: log and keep serving.
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
