import { describe, expect, it } from 'vitest';
import { staleCodes, toIssue } from '../scripts/maintenance.mjs';

describe('melding → GitHub-issue', () => {
  it('maakt een duidelijke titel en tekst', () => {
    const i = toIssue({ type: 'probleem', message: 'Knop doet niks\nop het digibord', name: 'Juf Anna', info: 'Browser: X', createdAt: 0 });
    expect(i.title).toBe('🐞 Probleem: Knop doet niks');
    expect(i.label).toBe('bug');
    expect(i.body).toContain('> Knop doet niks\n> op het digibord');
    expect(i.body).toContain('Juf Anna');
    expect(i.body).toContain('Technische info');
  });
  it('ideeën krijgen het label idee, zonder naam = anoniem', () => {
    const i = toIssue({ type: 'idee', message: 'Meer confetti!' });
    expect(i.title).toBe('💡 Idee: Meer confetti!');
    expect(i.label).toBe('idee');
    expect(i.body).toContain('anoniem');
  });
  it('lange titels worden ingekort en @/# werken niet', () => {
    const i = toIssue({ type: 'idee', message: `@iemand zie #12 ${'x'.repeat(100)}` });
    expect(i.title.length).toBeLessThanOrEqual(80);
    expect(i.title).not.toMatch(/@iemand/);
    expect(i.body).not.toMatch(/#12/);
  });
});

describe('oude Live Sync-codes opruimen', () => {
  const now = 10 * 86400000;
  it('alleen codes die langer dan een dag niet actief zijn', () => {
    const sessions = { ACTIEF: { seenAt: now - 60000 }, OUD: { seenAt: now - 2 * 86400000 }, LEEG: {}, NIEUW: { updatedAt: now - 1000 } };
    expect(staleCodes(sessions, now).sort()).toEqual(['LEEG', 'OUD']);
    expect(staleCodes(null, now)).toEqual([]);
  });
});

import { staleEvents } from '../scripts/maintenance.mjs';
describe('codes opruimen', () => {
  const now = 1_800_000_000_000, day = 24 * 60 * 60 * 1000;
  it('slaat live standen van een code uit Beheer over', () => {
    const sessions = { OUD: { seenAt: now - 3 * day }, EIGEN: { seenAt: now - 3 * day } };
    expect(staleCodes(sessions, now, day, { EIGEN: 'a'.repeat(32) })).toEqual(['OUD']);
  });
  it('ruimt alleen resten zonder code op, na 14 dagen', () => {
    const events = {
      nieuw: { createdAt: now - 20 * day, data: { updatedAt: now - day }, publicCode: 'AAAAA' },
      oud: { createdAt: now - 20 * day, data: { updatedAt: now - 15 * day }, publicCode: 'BBBBB' },
      half: { createdAt: now - 20 * day },
      beheer: { code: 'ABCDEF', createdAt: now - 90 * day, publicCode: 'CCCCC' },
    };
    expect(staleEvents(events, now)).toEqual([{ key: 'oud', publicCode: 'BBBBB' }, { key: 'half', publicCode: null }]);
  });
});
