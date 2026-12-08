import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
process.env.ECHO_WEB ??= root;
process.env.ECHO_PORT ??= process.argv[2] || '8765';
process.env.ECHO_PREFIX ??= '/model-v2/';
process.env.ECHO_DB ??= join(root, 'state', 'echo.sqlite');
await import('./echo-server/echo-server.mjs');
