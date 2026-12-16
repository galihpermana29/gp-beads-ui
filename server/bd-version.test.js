import { describe, expect, test } from 'vitest';
import { describeBdProblem } from './bd-version.js';

describe('server/bd-version', () => {
  test('accepts the supported release line', () => {
    expect(describeBdProblem('bd version 1.1.2 (Homebrew)', 'bd')).toBeNull();
  });

  test('names the installed version when it is another one', () => {
    expect(describeBdProblem('bd version 1.10.0', 'bd')).toContain('1.10.0');
    expect(describeBdProblem('bd version 0.62.0', 'bd')).toContain('0.62.0');
  });

  test('explains what to do when bd is missing', () => {
    expect(describeBdProblem(null, '/opt/bd')).toContain('/opt/bd');
  });
});
