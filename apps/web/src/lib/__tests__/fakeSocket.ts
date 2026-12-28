import type { StreamMessage } from '@erxes/core-contract';

/** Stands in for the browser's WebSocket (`vi.stubGlobal`): the test says what core does. */
export class FakeSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static all: FakeSocket[] = [];

  readyState = FakeSocket.OPEN;
  /** What the browser said. */
  readonly said: string[] = [];
  /** The address, without core's own. */
  readonly url: string;

  constructor(address: URL) {
    super();
    this.url = `${address.pathname}${address.search}`;
    FakeSocket.all.push(this);
  }

  send(said: string) {
    this.said.push(said);
  }

  close() {
    this.readyState = FakeSocket.CLOSED;
  }

  /** Core says something. */
  tell(message: StreamMessage | 'pong') {
    const data = typeof message === 'string' ? message : JSON.stringify(message);

    this.dispatchEvent(new MessageEvent('message', { data }));
  }

  hello(resync = true, run = 'one', mode: 'live' | 'polling' = 'live') {
    this.tell({ event: 'hello', data: { mode, at: Date.now(), run, resync } });
  }

  /** Core closes it, or the network drops it. */
  end(code = 1006, reason = '') {
    this.close();
    this.dispatchEvent(Object.assign(new Event('close'), { code, reason }));
  }

  static open() {
    return FakeSocket.all.filter((socket) => socket.readyState === FakeSocket.OPEN);
  }

  /** The newest open one. */
  static current() {
    const socket = FakeSocket.open().at(-1);

    if (!socket) throw new Error('no stream is open');

    return socket;
  }

  /** What the newest open one says the browser knows. */
  static known() {
    const { searchParams } = new URL(FakeSocket.current().url, 'https://erxes.test');

    return { since: Number(searchParams.get('since')), run: searchParams.get('run') };
  }
}
