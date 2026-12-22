/*
 * A platform in its own process, for the tests that kill one at work and start another on the same home
 * folder (DECISIONS.md D138): `platform.mjs <home>`, with the token in TOKEN and the PATH that has the fake
 * CLIs in AI_PATH. Prints its port.
 */
import { createPlatform } from '../../server/app.ts';
import { createHome } from '../../server/home.ts';

const { AI_PATH: PATH, TOKEN: token } = process.env;
const aiEnv = { ...process.env, PATH, ...(process.platform === 'win32' ? { Path: PATH } : {}) };
const server = createPlatform({ home: createHome(process.argv[2]), token, aiEnv });
const http = server.listen(0, '127.0.0.1', () => console.log(`port ${http.address().port}`));
// a busy computer can leave the test's connection idle longer than Node's five seconds
http.keepAliveTimeout = 120_000;
