// Where the built back office is, for a client's server: createApi(site, { admin: { dir: adminDir } }).
import { fileURLToPath } from 'node:url';

export const adminDir = fileURLToPath(new URL('./dist', import.meta.url));
