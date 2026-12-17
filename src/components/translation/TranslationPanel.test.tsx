import { describe, it, expect } from 'vitest';
import { isRtlLanguage, filterLanguages } from './TranslationPanel';
import type { SupportedLanguage } from '@/types/translation';

const languages: SupportedLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
];

describe('isRtlLanguage', () => {
  it('returns true for RTL base codes', () => {
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('he')).toBe(true);
    expect(isRtlLanguage('fa')).toBe(true);
  });

  it('returns true for region-suffixed RTL codes', () => {
    expect(isRtlLanguage('ar-EG')).toBe(true);
    expect(isRtlLanguage('he-IL')).toBe(true);
    expect(isRtlLanguage('fa-IR')).toBe(true);
  });

  it('returns false for non-RTL codes', () => {
    expect(isRtlLanguage('en')).toBe(false);
    expect(isRtlLanguage('es')).toBe(false);
    expect(isRtlLanguage('fr-FR')).toBe(false);
  });

  it('returns false for "auto" and empty strings', () => {
    expect(isRtlLanguage('auto')).toBe(false);
    expect(isRtlLanguage('')).toBe(false);
  });
});

describe('filterLanguages', () => {
  it('returns the full list for an empty query', () => {
    expect(filterLanguages(languages, '')).toEqual(languages);
  });

  it('returns the full list for a whitespace-only query', () => {
    expect(filterLanguages(languages, '   ')).toEqual(languages);
  });

  it('matches by name case-insensitively', () => {
    expect(filterLanguages(languages, 'arabic')).toEqual([languages[1]]);
    expect(filterLanguages(languages, 'ARABIC')).toEqual([languages[1]]);
  });

  it('matches by nativeName case-insensitively', () => {
    expect(filterLanguages(languages, 'español')).toEqual([languages[3]]);
    expect(filterLanguages(languages, 'ESPAÑOL')).toEqual([languages[3]]);
  });

  it('matches by code case-insensitively', () => {
    expect(filterLanguages(languages, 'he')).toEqual([languages[2]]);
    expect(filterLanguages(languages, 'HE')).toEqual([languages[2]]);
  });

  it('trims whitespace around the query', () => {
    expect(filterLanguages(languages, '  french  ')).toEqual([languages[4]]);
  });

  it('returns an empty array for a non-matching query', () => {
    expect(filterLanguages(languages, 'zzzz')).toEqual([]);
  });
});