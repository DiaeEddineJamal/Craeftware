/* The person's commands run by Forge (D135): their output read in lines. */
import { describe, expect, it } from 'vitest';
import { lineReader } from './commands.js';

describe("Forge's commands (D135)", () => {
  it('read each stream in lines, without blank lines or PowerShell’s progress records', () => {
    const got: string[] = [];
    const r = lineReader((l) => got.push(l));
    r.take(Buffer.from('#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="x"><Obj S="progress">'));
    r.take(Buffer.from('<TN>x</TN>\r\n</Obj></Objs>\r\n1 check pa'));
    r.take(Buffer.from('ssed\n\n'));
    r.take(Buffer.from('done'));
    r.end();
    expect(got).toEqual(['1 check passed', 'done']);
  });
});
