/**
 * #1118 — Unit tests for redactSensitiveFields
 * PII field masking, nested traversal, array handling, allowlist passthrough, immutability
 */
import {
  redactSensitiveFields,
  redactUrlQueryParams,
  REDACTED_FIELDS,
} from '../utils/redactSensitiveFields';

describe('redactSensitiveFields', () => {
  // ── Top-level denylist fields ─────────────────────────────────────────────
  describe('top-level sensitive fields', () => {
    it.each([...REDACTED_FIELDS])('redacts "%s" field', (field) => {
      const input = { [field]: 'sensitive-value', safe: 'keep-me' };
      const output = redactSensitiveFields(input);
      expect(output[field]).toBe('[REDACTED]');
      expect(output.safe).toBe('keep-me');
    });

    it('redacts password at top level', () => {
      const output = redactSensitiveFields({ password: 'secret123', name: 'Alice' });
      expect(output.password).toBe('[REDACTED]');
      expect(output.name).toBe('Alice');
    });

    it('redacts token at top level', () => {
      const output = redactSensitiveFields({ token: 'abc.def.ghi' });
      expect(output.token).toBe('[REDACTED]');
    });

    it('redacts secret at top level', () => {
      const output = redactSensitiveFields({ secret: 'shh' });
      expect(output.secret).toBe('[REDACTED]');
    });
  });

  // ── Field name normalization (case + separators) ───────────────────────────
  describe('field name normalization', () => {
    it('redacts camelCase variations (accessToken)', () => {
      const output = redactSensitiveFields({ accessToken: 'tok' });
      expect(output.accessToken).toBe('[REDACTED]');
    });

    it('redacts snake_case variations (api_key → apikey)', () => {
      const output = redactSensitiveFields({ api_key: 'key-val' });
      expect(output.api_key).toBe('[REDACTED]');
    });

    it('redacts kebab-case variations (api-secret → apisecret)', () => {
      const output = redactSensitiveFields({ 'api-secret': 'sec' });
      expect(output['api-secret']).toBe('[REDACTED]');
    });

    it('redacts mixed-case keys (Password, AccessToken, APIKey)', () => {
      const output = redactSensitiveFields({
        Password: 'pw',
        AccessToken: 'tok',
        APIKey: 'key',
        safe: 'keep-me',
      });
      expect(output.Password).toBe('[REDACTED]');
      expect(output.AccessToken).toBe('[REDACTED]');
      expect(output.APIKey).toBe('[REDACTED]');
      expect(output.safe).toBe('keep-me');
    });

    it('redacts separator-variant keys (api-key, webhook_secret, Access_Token)', () => {
      const output = redactSensitiveFields({
        'api-key': 'key-val',
        webhook_secret: 'whsec',
        Access_Token: 'tok',
        safe: 'keep-me',
      });
      expect(output['api-key']).toBe('[REDACTED]');
      expect(output.webhook_secret).toBe('[REDACTED]');
      expect(output.Access_Token).toBe('[REDACTED]');
      expect(output.safe).toBe('keep-me');
    });

    it('redacts mixed-case and separator-variant keys in nested objects', () => {
      const input = {
        user: {
          name: 'Bob',
          credentials: {
            Password: 'hunter2',
            Access_Token: 'tok',
            'api-key': 'key-val',
          },
        },
        platform: 'web',
      };
      const output = redactSensitiveFields(input);
      expect((output.user as any).credentials.Password).toBe('[REDACTED]');
      expect((output.user as any).credentials.Access_Token).toBe('[REDACTED]');
      expect((output.user as any).credentials['api-key']).toBe('[REDACTED]');
      expect((output.user as any).name).toBe('Bob');
      expect(output.platform).toBe('web');
    });

    it('redacts mixed-case and separator-variant keys in arrays of objects', () => {
      const input = {
        entries: [
          { name: 'Alice', AccessToken: 'tok1', webhook_secret: 'whsec1' },
          { name: 'Bob', Password: 'pw2', 'api-key': 'key2' },
        ],
      };
      const output = redactSensitiveFields(input);
      const entries = output.entries as any[];
      expect(entries[0].AccessToken).toBe('[REDACTED]');
      expect(entries[0].webhook_secret).toBe('[REDACTED]');
      expect(entries[0].name).toBe('Alice');
      expect(entries[1].Password).toBe('[REDACTED]');
      expect(entries[1]['api-key']).toBe('[REDACTED]');
      expect(entries[1].name).toBe('Bob');
    });

    it('redacts mixed-case and separator-variant keys in objects nested inside arrays', () => {
      const input = {
        groups: [
          {
            label: 'g1',
            members: [
              { id: 1, Access_Token: 'tok', APIKey: 'key' },
              { id: 2, 'api-key': 'key2', webhook_secret: 'whsec' },
            ],
          },
        ],
      };
      const output = redactSensitiveFields(input);
      const members = (output.groups as any[])[0].members as any[];
      expect(members[0].Access_Token).toBe('[REDACTED]');
      expect(members[0].APIKey).toBe('[REDACTED]');
      expect(members[0].id).toBe(1);
      expect(members[1]['api-key']).toBe('[REDACTED]');
      expect(members[1].webhook_secret).toBe('[REDACTED]');
      expect(members[1].id).toBe(2);
    });
  });

  // ── Nested object traversal ───────────────────────────────────────────────
  describe('nested object traversal', () => {
    it('redacts sensitive fields in nested objects', () => {
      const input = {
        user: {
          name: 'Bob',
          credentials: {
            password: 'hunter2',
            token: 'xyz',
          },
        },
        platform: 'web',
      };
      const output = redactSensitiveFields(input);
      expect((output.user as any).credentials.password).toBe('[REDACTED]');
      expect((output.user as any).credentials.token).toBe('[REDACTED]');
      expect((output.user as any).name).toBe('Bob');
      expect(output.platform).toBe('web');
    });

    it('handles deeply nested objects', () => {
      const input = { a: { b: { c: { d: { secret: 'deep' } } } } };
      const output = redactSensitiveFields(input);
      expect((output as any).a.b.c.d.secret).toBe('[REDACTED]');
    });
  });

  // ── Array traversal ───────────────────────────────────────────────────────
  describe('arrays of objects', () => {
    it('redacts sensitive fields in each array element', () => {
      const input = {
        users: [
          { name: 'Alice', password: 'pw1' },
          { name: 'Bob', password: 'pw2' },
        ],
      };
      const output = redactSensitiveFields(input);
      const users = output.users as any[];
      expect(users[0].password).toBe('[REDACTED]');
      expect(users[1].password).toBe('[REDACTED]');
      expect(users[0].name).toBe('Alice');
    });

    it('passes through primitive arrays unchanged', () => {
      const input = { tags: ['a', 'b', 'c'] };
      const output = redactSensitiveFields(input);
      expect(output.tags).toEqual(['a', 'b', 'c']);
    });

    it('handles mixed arrays (primitives and objects)', () => {
      const input = { items: [1, { password: 'p' }, 'str'] };
      const output = redactSensitiveFields(input);
      const items = output.items as any[];
      expect(items[0]).toBe(1);
      expect(items[1].password).toBe('[REDACTED]');
      expect(items[2]).toBe('str');
    });

    it('redacts sensitive keys inside an array of objects', () => {
      const input = {
        accounts: [
          { id: 1, apiKey: 'key-1', profile: { name: 'Alice' } },
          { id: 2, apiKey: 'key-2', profile: { name: 'Bob' } },
        ],
      };
      const output = redactSensitiveFields(input);
      const accounts = output.accounts as any[];
      expect(accounts[0].apiKey).toBe('[REDACTED]');
      expect(accounts[1].apiKey).toBe('[REDACTED]');
      expect(accounts[0].id).toBe(1);
      expect(accounts[1].profile.name).toBe('Bob');
    });

    it('redacts nested arrays and objects recursively', () => {
      const input = {
        groups: [
          {
            name: 'g1',
            members: [
              { name: 'Alice', token: 'tok-1' },
              [{ name: 'Bob', secret: 'shh' }],
            ],
          },
        ],
      };
      const output = redactSensitiveFields(input);
      const groups = output.groups as any[];
      expect(groups[0].members[0].token).toBe('[REDACTED]');
      expect(groups[0].members[0].name).toBe('Alice');
      expect(groups[0].members[1][0].secret).toBe('[REDACTED]');
      expect(groups[0].members[1][0].name).toBe('Bob');
    });

    it('does not mutate the input object when redacting arrays', () => {
      const input = {
        users: [{ name: 'Alice', password: 'pw1' }],
        nested: [[{ token: 'tok' }]],
      };
      const snapshot = JSON.parse(JSON.stringify(input));
      const output = redactSensitiveFields(input);
      expect(input).toEqual(snapshot);
      expect((output.users as any[])[0].password).toBe('[REDACTED]');
      expect((output.nested as any[])[0][0].token).toBe('[REDACTED]');
    });
  });

  // ── Allowlist passthrough ─────────────────────────────────────────────────
  describe('allowlist passthrough', () => {
    it('passes through fields not in the denylist unchanged', () => {
      const input = {
        id: '123',
        email: 'alice@example.com',
        role: 'admin',
        createdAt: '2025-01-01',
      };
      const output = redactSensitiveFields(input);
      expect(output).toEqual(input);
    });

    it('passes through null values unchanged', () => {
      const input = { refreshToken: 'tok', nullField: null };
      const output = redactSensitiveFields(input);
      expect(output.refreshToken).toBe('[REDACTED]');
      expect(output.nullField).toBeNull();
    });

    it('passes through numeric values unchanged', () => {
      const input = { count: 42, amount: 9.99 };
      const output = redactSensitiveFields(input);
      expect(output.count).toBe(42);
      expect(output.amount).toBe(9.99);
    });

    it('passes through boolean values unchanged', () => {
      const input = { active: true, deleted: false };
      const output = redactSensitiveFields(input);
      expect(output.active).toBe(true);
      expect(output.deleted).toBe(false);
    });
  });

  // ── Immutability ──────────────────────────────────────────────────────────
  describe('immutability', () => {
    it('does not mutate the original input object', () => {
      const input = { password: 'original', name: 'Alice' };
      const clone = { ...input };
      redactSensitiveFields(input);
      expect(input.password).toBe('original');
      expect(input).toEqual(clone);
    });

    it('does not mutate nested objects', () => {
      const inner = { secret: 'original-secret', value: 42 };
      const input = { nested: inner };
      redactSensitiveFields(input);
      expect(inner.secret).toBe('original-secret');
    });

    it('does not mutate objects inside arrays', () => {
      const item = { password: 'pw', name: 'Bob' };
      const input = { list: [item] };
      redactSensitiveFields(input);
      expect(item.password).toBe('pw');
    });

    it('leaves the input deeply equal to its pre-call snapshot', () => {
      const input = {
        password: 'top-secret',
        user: { name: 'Alice', credentials: { token: 'tok', apiKey: 'key' } },
        users: [
          { name: 'Bob', password: 'pw1', nested: { secret: 's1' } },
          { name: 'Carol', password: 'pw2' },
        ],
        tags: ['a', 'b'],
      };
      const snapshot = JSON.parse(JSON.stringify(input));

      redactSensitiveFields(input);

      expect(input).toEqual(snapshot);
    });

    it('returns a new object reference rather than the input', () => {
      const input = { password: 'secret', name: 'Alice' };
      const output = redactSensitiveFields(input);

      expect(output).not.toBe(input);
      expect(output).toEqual({ password: '[REDACTED]', name: 'Alice' });
    });

    it('returns new references for nested objects and arrays of objects', () => {
      const nested = { secret: 's', value: 1 };
      const item = { password: 'pw', name: 'Bob' };
      const input = { nested, list: [item] };

      const output = redactSensitiveFields(input);

      expect(output).not.toBe(input);
      expect(output.nested).not.toBe(nested);
      expect(output.list).not.toBe(input.list);
      expect((output.list as any[])[0]).not.toBe(item);
      expect((output.nested as any).secret).toBe('[REDACTED]');
      expect((output.list as any[])[0].password).toBe('[REDACTED]');
      expect(nested.secret).toBe('s');
      expect(item.password).toBe('pw');
    });
  });

  // ── Recursive redaction (nested objects + arrays) ─────────────────────────
  describe('recursive redaction of nested objects and arrays', () => {
    it('redacts sensitive keys in objects nested inside arrays at multiple depths', () => {
      const input = {
        org: {
          members: [
            {
              name: 'Alice',
              sessions: [{ accessToken: 'tok-1', ip: '1.2.3.4' }],
            },
          ],
        },
      };
      const output = redactSensitiveFields(input);
      const session = (output as any).org.members[0].sessions[0];
      expect(session.accessToken).toBe('[REDACTED]');
      expect(session.ip).toBe('1.2.3.4');
      expect((output as any).org.members[0].name).toBe('Alice');
    });

    it('redacts sensitive keys in arrays nested inside arrays', () => {
      const input = {
        groups: [[{ apiKey: 'k1', label: 'a' }], [{ apiKey: 'k2', label: 'b' }]],
      };
      const output = redactSensitiveFields(input);
      const groups = (output as any).groups;
      expect(groups[0][0].apiKey).toBe('[REDACTED]');
      expect(groups[1][0].apiKey).toBe('[REDACTED]');
      expect(groups[0][0].label).toBe('a');
      expect(groups[1][0].label).toBe('b');
    });

    it('redacts sensitive keys at several depths in one payload', () => {
      const input = {
        password: 'top',
        level1: {
          token: 'l1',
          level2: {
            secret: 'l2',
            level3: { api_key: 'l3', keep: 'yes' },
          },
        },
      };
      const output = redactSensitiveFields(input);
      expect(output.password).toBe('[REDACTED]');
      expect((output as any).level1.token).toBe('[REDACTED]');
      expect((output as any).level1.level2.secret).toBe('[REDACTED]');
      expect((output as any).level1.level2.level3.api_key).toBe('[REDACTED]');
      expect((output as any).level1.level2.level3.keep).toBe('yes');
    });

    it('leaves the input object unchanged after redacting nested structures', () => {
      const input = {
        user: { password: 'pw', profile: { token: 'tok' } },
        list: [{ secret: 's', name: 'Bob' }],
      };
      const snapshot = JSON.parse(JSON.stringify(input));
      redactSensitiveFields(input);
      expect(input).toEqual(snapshot);
    });

    it('passes non-sensitive nested fields through untouched', () => {
      const input = {
        user: { name: 'Alice', meta: { role: 'admin', tags: ['x', 'y'] } },
        items: [{ id: 1, active: true }],
      };
      const output = redactSensitiveFields(input);
      expect(output).toEqual(input);
    });
  });

  // ── Edge cases ────────────────────────────────────────────────────────────
  describe('edge cases', () => {
    it('handles an empty object', () => {
      expect(redactSensitiveFields({})).toEqual({});
    });

    it('returns the same structure when no sensitive keys are present', () => {
      const input = { a: 1, b: 'hello', c: { d: true } };
      const output = redactSensitiveFields(input);
      expect(output).toEqual(input);
    });
  });

  // ── URL query redaction ───────────────────────────────────────────────────
  describe('redactUrlQueryParams', () => {
    it('preserves the fragment verbatim when redacting a full URL', () => {
      const url = 'https://example.com/api/items?token=abc123&page=2#section-1';
      const output = redactUrlQueryParams(url);
      expect(output).toBe('https://example.com/api/items?token=[REDACTED]&page=2#section-1');
      expect(output.endsWith('#section-1')).toBe(true);
    });

    it('preserves non-sensitive query params and their ordering in a full URL', () => {
      const url = 'https://example.com/search?page=2&token=abc123&sort=asc&limit=10#results';
      const output = redactUrlQueryParams(url);
      expect(output).toBe(
        'https://example.com/search?page=2&token=[REDACTED]&sort=asc&limit=10#results'
      );
    });

    it('preserves the fragment verbatim for a bare request target', () => {
      const target = '/path?token=abc&page=2#section';
      const output = redactUrlQueryParams(target);
      expect(output).toBe('/path?token=[REDACTED]&page=2#section');
      expect(output.endsWith('#section')).toBe(true);
    });

    it('preserves non-sensitive params and ordering for a bare request target', () => {
      const target = '/path?page=2&token=abc&sort=asc#section';
      const output = redactUrlQueryParams(target);
      expect(output).toBe('/path?page=2&token=[REDACTED]&sort=asc#section');
    });

    it('falls back to the raw key for a malformed percent-encoded key in a full URL', () => {
      const url = 'https://example.com/api?%E0%A4%A=keep&token=abc#frag';
      const output = redactUrlQueryParams(url);
      expect(output).toBe('https://example.com/api?%E0%A4%A=keep&token=[REDACTED]#frag');
    });

    it('falls back to the raw key for a malformed percent-encoded key in a bare request target', () => {
      const target = '/path?%E0%A4%A=keep&token=abc#frag';
      const output = redactUrlQueryParams(target);
      expect(output).toBe('/path?%E0%A4%A=keep&token=[REDACTED]#frag');
    });

    it('redacts percent-encoded sensitive keys', () => {
      const url = 'https://example.com/api?%74oken=abc123&page=2#frag';
      const output = redactUrlQueryParams(url);
      expect(output).toBe('https://example.com/api?%74oken=[REDACTED]&page=2#frag');
    });

    it('redacts percent-encoded underscore in sensitive keys', () => {
      const url = 'https://example.com/api?access%5Ftoken=abc123&page=2';
      const output = redactUrlQueryParams(url);
      expect(output).toBe('https://example.com/api?access%5Ftoken=[REDACTED]&page=2');
    });

    it('redacts plus-encoded sensitive keys', () => {
      const url = 'https://example.com/api?access+token=abc123&page=2#frag';
      const output = redactUrlQueryParams(url);
      expect(output).toBe('https://example.com/api?access+token=[REDACTED]&page=2#frag');
    });

    it('does not throw on malformed percent-encoding and leaves the input unchanged', () => {
      const url = 'https://example.com/api?%E0%A4%A=abc&page=2#frag';
      let output: string | undefined;
      expect(() => {
        output = redactUrlQueryParams(url);
      }).not.toThrow();
      expect(output).toBe(url);
    });

    it('preserves non-sensitive params, ordering and fragment alongside encoded keys', () => {
      const url = 'https://example.com/search?page=2&%74oken=abc&sort=asc&limit=10#results';
      const output = redactUrlQueryParams(url);
      expect(output).toBe(
        'https://example.com/search?page=2&%74oken=[REDACTED]&sort=asc&limit=10#results'
      );
    });

    it('returns a plain path unchanged', () => {
      expect(redactUrlQueryParams('/api/items/42')).toBe('/api/items/42');
    });

    it('returns a query-less full URL unchanged', () => {
      const url = 'https://example.com/api/items/42';
      expect(redactUrlQueryParams(url)).toBe(url);
    });

    it('returns an empty string unchanged', () => {
      expect(redactUrlQueryParams('')).toBe('');
    });

    it('returns URLs without a query string unchanged', () => {
      expect(redactUrlQueryParams('https://example.com/api/items')).toBe(
        'https://example.com/api/items'
      );
      expect(redactUrlQueryParams('https://example.com/api/items#section-1')).toBe(
        'https://example.com/api/items#section-1'
      );
      expect(redactUrlQueryParams('/path/only')).toBe('/path/only');
    });

    it('returns a fragment-only URL unchanged', () => {
      expect(redactUrlQueryParams('#section-1')).toBe('#section-1');
    });

    it('preserves a fragment that contains a question mark', () => {
      const url = 'https://example.com/api?token=abc#frag?token=keep';
      expect(redactUrlQueryParams(url)).toBe(
        'https://example.com/api?token=[REDACTED]#frag?token=keep'
      );
    });

    it('does not throw on malformed percent-encoding and still redacts a raw key match', () => {
      const url = 'https://example.com/api?token=abc&bad=%E0%A4%A&page=2';
      expect(() => redactUrlQueryParams(url)).not.toThrow();
      expect(redactUrlQueryParams(url)).toBe(
        'https://example.com/api?token=[REDACTED]&bad=%E0%A4%A&page=2'
      );
    });

    it('leaves a malformed percent-encoded key untouched when it is not sensitive', () => {
      const target = '/path?%E0%A4%A=1&token=abc';
      expect(redactUrlQueryParams(target)).toBe('/path?%E0%A4%A=1&token=[REDACTED]');
    });

    it('redacts percent-encoded sensitive keys and preserves the raw key', () => {
      const url = 'https://example.com/api?%74oken=abc&page=2';
      expect(redactUrlQueryParams(url)).toBe(
        'https://example.com/api?%74oken=[REDACTED]&page=2'
      );
    });

    it('redacts a sensitive key with no value and preserves empty pairs', () => {
      const target = '/path?token&page=2&&sort=asc';
      expect(redactUrlQueryParams(target)).toBe('/path?token=[REDACTED]&page=2&&sort=asc');
    });
  });
});
