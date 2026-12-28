import { createApp } from '~/app';
import { prepareCore } from './bindCore';
import { withStreams } from './liveStreams';
import { serveApp } from './serveApp';
import { requestDb } from './tunnel';

/** Where core's app listens inside the Worker: only the Worker reaches it. */
const PORT = 3400;

/** The app this Worker answers with, loaded with its modules by the first request. */
export const app = withStreams(
  serveApp({
    server: createApp().listen(PORT),
    port: PORT,
    database: () => requestDb('erxes-core'),
    prepare: prepareCore,
  }),
);
