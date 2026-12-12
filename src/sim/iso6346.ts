/**
 * ISO 6346 container identification (REAL, domain §5).
 * Owner code (3 letters) + equipment category (U/J/Z) + 6-digit serial + check digit.
 */
const LETTER_VALUES: Record<string, number> = (() => {
  // A=10, skipping multiples of 11 (11, 22, 33).
  const m: Record<string, number> = {};
  let v = 10;
  for (let i = 0; i < 26; i++) {
    if (v % 11 === 0) v++;
    m[String.fromCharCode(65 + i)] = v;
    v++;
  }
  return m;
})();

/** Check digit for the first 10 characters (e.g. "CSQU305438" -> 3). */
export function checkDigit(first10: string): number {
  const s = first10.toUpperCase();
  if (!/^[A-Z]{3}[UJZ]\d{6}$/.test(s)) throw new Error(`bad ISO 6346 prefix: ${first10}`);
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = s[i];
    const val = i < 4 ? LETTER_VALUES[ch] : Number(ch);
    sum += val * Math.pow(2, i);
  }
  return (sum % 11) % 10;
}

export function isValidContainerNumber(id: string): boolean {
  const s = id.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(s)) return false;
  return checkDigit(s.slice(0, 10)) === Number(s[10]);
}

export function makeContainerNumber(owner3: string, serial: number): string {
  const first10 = `${owner3.toUpperCase()}U${String(serial).padStart(6, '0')}`;
  return first10 + checkDigit(first10);
}

/** Display form "ABCU 123456 7". */
export function formatContainerNumber(id: string): string {
  return `${id.slice(0, 4)} ${id.slice(4, 10)} ${id.slice(10)}`;
}
