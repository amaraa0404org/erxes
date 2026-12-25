import { Duplex } from 'node:stream';
import type { TunnelConnection } from './bindings';

type Done = (error: Error | null) => void;

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

/** A Worker's TCP connection with the parts of `net.Socket` that `pg` uses. */
export class TunnelSocket extends Duplex {
  private connection: TunnelConnection | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private hungUp = false;

  constructor(private readonly open: () => TunnelConnection) {
    super();
  }

  /** `pg` connects the socket it is given. */
  connect() {
    const connection = this.open();

    this.connection = connection;
    this.writer = connection.writable.getWriter();
    // How it ended shows where it is read or written.
    connection.closed.catch(() => undefined);
    void this.pump(connection);

    return this;
  }

  setNoDelay() {
    return this;
  }

  setKeepAlive() {
    return this;
  }

  ref() {
    return this;
  }

  unref() {
    return this;
  }

  private async pump({ opened, readable }: TunnelConnection) {
    try {
      await opened;
      this.emit('connect');

      const chunks: AsyncIterable<Uint8Array> = readable;

      for await (const chunk of chunks) this.push(Buffer.from(chunk));

      this.push(null);
      this.destroy();
    } catch (error) {
      // Closing it here ends the read with an error too: that one is no news.
      if (this.hungUp) this.destroy();
      else this.destroy(asError(error));
    }
  }

  override _read() {
    // `pump` pushes what arrives; Postgres sends no more than the queries asked for.
  }

  private async send(chunk: Uint8Array, done: Done) {
    try {
      await this.writer?.write(chunk);
      done(null);
    } catch (error) {
      done(asError(error));
    }
  }

  override _write(chunk: Uint8Array, _encoding: string, done: Done) {
    void this.send(chunk, done);
  }

  private async hangUp(error: Error | null, done: Done) {
    this.hungUp = true;

    try {
      await this.connection?.close();
    } catch {
      // The other side closed first.
    }

    done(error);
  }

  override _final(done: Done) {
    void this.hangUp(null, done);
  }

  override _destroy(error: Error | null, done: Done) {
    void this.hangUp(error, done);
  }
}
