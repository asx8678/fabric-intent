import { SUPPORTED_PI_VERSIONS } from '../skills/fabric-intent/pi/worker-policy.mjs';

// The runtime accepts multiple releases; CI and local tests use only the newest.
export const RELEASE_PI_VERSION = SUPPORTED_PI_VERSIONS.at(-1);
if (import.meta.main) console.log(RELEASE_PI_VERSION);
