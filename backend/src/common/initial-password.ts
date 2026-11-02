import { randomInt } from 'node:crypto';

export function generateInitialPassword() {
  const consonants = 'bcdfghjkmnprstvz';
  const vowels = 'aeou';
  const digits = '23456789';
  const syllables = Array.from({ length: 3 }, () =>
    `${consonants[randomInt(consonants.length)]}${vowels[randomInt(vowels.length)]}`,
  ).join('');
  const suffix = Array.from({ length: 2 }, () => digits[randomInt(digits.length)]).join('');
  return `${syllables}${suffix}`;
}