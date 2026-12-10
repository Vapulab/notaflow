import { describe, expect, test } from 'vitest';
import { type NotificationInput, validateNotificationInput } from './notificationInput';

const base: NotificationInput = { title: 'Aviso', body: 'Texto', audience: 'all', popup: false };

describe('validateNotificationInput', () => {
  test('trims the title and the body and keeps the rest', () => {
    expect(
      validateNotificationInput({
        ...base,
        title: '  Aviso  ',
        body: '\n Linha 1\nLinha 2 \n',
        link: { url: '/app/notificacoes', label: ' Ver ' },
        popup: true,
      }),
    ).toEqual({
      title: 'Aviso',
      body: 'Linha 1\nLinha 2',
      link: { url: '/app/notificacoes', label: 'Ver' },
      audience: 'all',
      popup: true,
    });
  });

  test.each([
    ['an empty title', { title: '   ' }],
    ['a title of 121 characters', { title: 'a'.repeat(121) }],
    ['an empty body', { body: '' }],
    ['a body of 2,001 characters', { body: 'a'.repeat(2001) }],
    ['a label of 41 characters', { link: { url: '/app', label: 'a'.repeat(41) } }],
    ['an http link', { link: { url: 'http://x' } }],
    ['a javascript link', { link: { url: 'javascript:alert(1)' } }],
    ['a protocol-relative link', { link: { url: '//evil.com' } }],
    ['a backslash link', { link: { url: '/\\evil.com' } }],
    ['an ftp link', { link: { url: 'ftp://x' } }],
    ['an https link with a space', { link: { url: 'https://a b.com' } }],
    ['an unknown audience', { audience: 'everyone' as 'all' }],
  ])('refuses %s', (_name, change) => {
    expect(() => validateNotificationInput({ ...base, ...change })).toThrow(
      new RangeError('invalid_notification'),
    );
  });

  test.each([
    ['all with account ids', { audience: 'all' as const, accountIds: ['a1'] }],
    ['accounts with no ids', { audience: 'accounts' as const, accountIds: [] }],
    ['accounts without ids', { audience: 'accounts' as const }],
    [
      'accounts with 201 ids',
      { audience: 'accounts' as const, accountIds: Array.from({ length: 201 }, (_, i) => `a${i}`) },
    ],
  ])('refuses %s', (_name, change) => {
    expect(() => validateNotificationInput({ ...base, ...change })).toThrow(
      new RangeError('notification_accounts_required'),
    );
  });

  test('accepts the limits, an https link, and an app path', () => {
    expect(
      validateNotificationInput({
        ...base,
        title: 'a'.repeat(120),
        body: 'b'.repeat(2000),
        link: { url: 'https://notaflow.vapulab.com/guia', label: 'c'.repeat(40) },
      }).link,
    ).toEqual({ url: 'https://notaflow.vapulab.com/guia', label: 'c'.repeat(40) });
    expect(validateNotificationInput({ ...base, link: { url: '/app/notificacoes' } }).link).toEqual(
      { url: '/app/notificacoes' },
    );
  });

  test('an empty label is dropped and repeated account ids count once', () => {
    expect(
      validateNotificationInput({
        ...base,
        audience: 'accounts',
        accountIds: ['a1', 'a1', 'a2'],
        link: { url: '/app', label: '  ' },
      }),
    ).toEqual({ ...base, audience: 'accounts', accountIds: ['a1', 'a2'], link: { url: '/app' } });
  });
});
