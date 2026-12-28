import { env } from 'cloudflare:workers';
import { fetchLicenseSince } from '~/modules/license/activation';
import { prepareCore } from './bindCore';
import { requestRunner } from './requests';
import { requestDb } from './tunnel';

const run = requestRunner({ database: () => requestDb('erxes-core'), prepare: prepareCore });

/** Fetches the erxes license with a new deploy's activation key, once. */
export const fetchFirstLicense = () =>
  run(() => fetchLicenseSince(new Date(env.VERSION.timestamp)));
