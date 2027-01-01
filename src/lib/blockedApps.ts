const BLOCKED_KEYWORDS = [
  'bank',
  'banking',
  'wallet',
  'payment',
  'paypal',
  'paytm',
  'phonepe',
  'gpay',
  'tez',
  'venmo',
  'cashapp',
  'zelle',
  'stripe',
  'bhim',
  'upi',
  'credential',
  'authenticator',
  'totp',
  'authy',
  '1password',
  'bitwarden',
  'lastpass',
  'dashlane',
  'keepass',
  'password',
  'passcode',
  'binance',
  'coinbase',
  'metamask',
  'robinhood',
  'zerodha',
  'groww',
];

const SENSITIVE_FIELD_HINTS = [
  'password',
  'passcode',
  'pin',
  'cvv',
  'cvc',
  'security code',
  'card number',
  'credit card',
  'debit card',
  'ssn',
  'aadhaar',
  'otp',
];

const RISKY_TAP_LABELS = [
  'confirm payment',
  'place order',
  'checkout',
  'purchase',
  'transfer',
  'publish',
  'unsend',
  'delete',
  'remove',
  'send',
  'post',
  'pay',
  'buy',
  'order',
  'book',
];

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

export function containsLuhnCardNumber(input: string): boolean {
  const matches = input.match(/[\d\s-]{13,25}/g);
  if (!matches) return false;
  for (const m of matches) {
    const digits = m.replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      return true;
    }
  }
  return false;
}

export function isBlockedAppOrUrl(target: string | null | undefined, label = ''): boolean {
  const hay = `${(target || '').toLowerCase()} ${label.toLowerCase()}`;
  return BLOCKED_KEYWORDS.some((kw) => hay.includes(kw));
}

export function isSensitiveTextInput(
  isPasswordNode: boolean,
  nodeLabel: string,
  textToType: string
): boolean {
  if (isPasswordNode) return true;
  const lower = nodeLabel.toLowerCase();
  if (SENSITIVE_FIELD_HINTS.some((hint) => lower.includes(hint))) return true;
  return containsLuhnCardNumber(textToType);
}

export function isRiskyTapLabel(label: string): boolean {
  const normalized = label.toLowerCase().trim();
  if (!normalized || normalized === '(no label)') return false;
  return RISKY_TAP_LABELS.some((risky) => {
    const escaped = risky.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`).test(normalized);
  });
}
