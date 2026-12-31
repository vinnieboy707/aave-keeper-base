// PURPOSE: Hidden input for secret values that must survive a Termux paste.
/**
 * Hidden input for secret values that must survive a Termux paste.
 *
 * A Termux paste can wrap the value in bracketed-paste markers
 * (`ESC[200~` ... `ESC[201~`) or arrive with other terminal escape sequences.
 * If those characters are kept, a valid key becomes an invalid one and the
 * refusal looks like the key was wrong. The filter removes every escape
 * sequence and control character before the value is seen by the caller, and
 * the prompt echoes nothing, so the value is neither shown nor stored.
 */
export interface HiddenFeed {
  /** The value accepted so far, with escape sequences and control characters removed. */
  value: string;
  /** True once Enter (CR or LF) arrived. */
  done: boolean;
  /** True once Ctrl+C arrived. */
  cancelled: boolean;
}

type FilterState = 'normal' | 'escape' | 'csi' | 'osc' | 'oscEscape';

/**
 * Incremental hidden-input parser: feed it raw terminal chunks, read back the
 * clean value. Kept separate from the TTY so the paste-marker rule is testable
 * without a terminal.
 */
export class HiddenInputFilter {
  private value = '';
  private state: FilterState = 'normal';

  push(chunk: string): HiddenFeed {
    let done = false;
    let cancelled = false;
    for (const char of chunk) {
      if (done || cancelled) break;
      const code = char.codePointAt(0) ?? 0;
      if (this.state === 'escape') {
        if (char === '[') this.state = 'csi';
        else if (char === ']') this.state = 'osc';
        else this.state = 'normal';
        continue;
      }
      if (this.state === 'csi') {
        // CSI ends at the first byte in 0x40..0x7E. `ESC[200~` and `ESC[201~` end here.
        if (code >= 0x40 && code <= 0x7e) this.state = 'normal';
        continue;
      }
      if (this.state === 'osc') {
        if (code === 0x07) this.state = 'normal';
        else if (code === 0x1b) this.state = 'oscEscape';
        continue;
      }
      if (this.state === 'oscEscape') {
        this.state = char === '\\' ? 'normal' : 'osc';
        continue;
      }

      if (char === '\x1b') {
        this.state = 'escape';
        continue;
      }
      if (char === '\r' || char === '\n') {
        done = true;
        continue;
      }
      if (char === '\x03') {
        cancelled = true;
        continue;
      }
      if (char === '\x7f' || char === '\b') {
        this.value = this.value.slice(0, -1);
        continue;
      }
      // Other control characters (tabs, bell, function keys) are not part of a key or password.
      if (code < 0x20) continue;
      this.value += char;
    }
    return { value: this.value, done, cancelled };
  }
}

/** Removes paste markers and control characters from an already-read value. */
export function sanitizeHiddenInput(raw: string): string {
  return new HiddenInputFilter().push(raw).value;
}

export interface HiddenInputSource {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => void;
  resume(): void;
  pause(): void;
  setEncoding(encoding: BufferEncoding): void;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  off(event: 'data', listener: (chunk: string) => void): unknown;
}

export interface HiddenOutputSink {
  write(text: string): unknown;
}

/**
 * Reads one secret line with echo off. Refuses a non-terminal stdin: reading a
 * secret from a pipe or a file is not the hidden prompt this exists for.
 */
export async function readHiddenLine(
  label: string,
  options: { stdin?: HiddenInputSource; stderr?: HiddenOutputSink } = {},
): Promise<string> {
  const stdin = options.stdin ?? process.stdin;
  const stderr = options.stderr ?? process.stderr;
  if (stdin.isTTY !== true || typeof stdin.setRawMode !== 'function') {
    throw new Error(
      'no terminal for a hidden prompt: run this command in the phone terminal, not a pipe or a file',
    );
  }
  stderr.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  const filter = new HiddenInputFilter();
  return new Promise<string>((resolve, reject) => {
    const finish = (): void => {
      stdin.setRawMode?.(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
    };
    const onData = (chunk: string): void => {
      const feed = filter.push(chunk);
      if (feed.cancelled) {
        finish();
        reject(new Error('cancelled at the hidden prompt'));
        return;
      }
      if (feed.done) {
        finish();
        resolve(feed.value);
      }
    };
    stdin.on('data', onData);
  });
}
