export type PayloadType = 'url' | 'geo' | 'text' | 'wifi' | 'vcard';
export type SymbolType = 'qr' | 'micro' | 'data_matrix' | 'pdf417' | 'aztec';
export type OutputFormat = 'png' | 'jpg' | 'svg' | 'pdf';
export type Theme = 'light' | 'dark';

export interface PayloadFields {
  payload_type: PayloadType;
  url: string;
  latitude: string;
  longitude: string;
  text: string;
  security: string;
  ssid: string;
  password: string;
  given_name: string;
  family_name: string;
  personal_phone: string;
  email: string;
  company: string;
  work_title: string;
  work_phone: string;
  fax: string;
  street: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  website_url: string;
}

export type FieldErrors = Partial<Record<string, string>>;

const encoder = new TextEncoder();

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

function containsControl(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

const vcardFields = [
  'given_name',
  'family_name',
  'personal_phone',
  'email',
  'company',
  'work_title',
  'work_phone',
  'fax',
  'street',
  'city',
  'state',
  'postal_code',
  'country',
  'website_url',
] as const;

function validEmail(value: string): boolean {
  if (
    [...value].some((character) => /\s/.test(character)) ||
    /[\\,;]/.test(value) ||
    value.split('@').length !== 2
  ) {
    return false;
  }
  const [local, domain] = value.split('@');
  return Boolean(local && domain && !local.startsWith('.') && !domain.startsWith('.'));
}

function validHttpUrl(value: string): boolean {
  try {
    const candidate = new URL(value.includes('://') ? value : `https://${value}`);
    return ['http:', 'https:'].includes(candidate.protocol) && Boolean(candidate.hostname);
  } catch {
    return false;
  }
}

export function roundCoordinate(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;

  const [, sign, integer, fraction = ''] = match;
  if (fraction.length <= 6) return value;

  const digits = [...`${integer}${fraction.slice(0, 6)}`];
  if (fraction[6] >= '5') {
    let index = digits.length - 1;
    while (index >= 0 && digits[index] === '9') {
      digits[index] = '0';
      index -= 1;
    }
    if (index < 0) digits.unshift('1');
    else digits[index] = String(Number(digits[index]) + 1);
  }

  const resultInteger = digits.slice(0, -6).join('');
  const resultFraction = digits.slice(-6).join('');
  const resultSign = sign && digits.some((digit) => digit !== '0') ? sign : '';
  return `${resultSign}${resultInteger}.${resultFraction}`;
}

function validCoordinate(value: string, lower: number, upper: number): boolean {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return false;
  const coordinate = Number(roundCoordinate(value));
  return Number.isFinite(coordinate) && coordinate >= lower && coordinate <= upper;
}

export function validatePayload(fields: PayloadFields): FieldErrors {
  const errors: FieldErrors = {};
  if (fields.payload_type === 'url') {
    const value = fields.url.trim();
    if (!value) {
      errors.url = 'Enter a website URL.';
    } else if (/\s/.test(value) || containsControl(value)) {
      errors.url = 'URLs cannot contain whitespace or control characters.';
    } else {
      try {
        const candidate = new URL(value.includes('://') ? value : `https://${value}`);
        if (!['http:', 'https:'].includes(candidate.protocol) || !candidate.hostname) {
          errors.url = 'Enter a valid HTTP or HTTPS URL.';
        }
      } catch {
        errors.url = 'Enter a valid HTTP or HTTPS URL.';
      }
    }
  } else if (fields.payload_type === 'geo') {
    if (!validCoordinate(fields.latitude, -90, 90)) {
      errors.latitude = 'Enter a latitude from −90 to 90.';
    }
    if (!validCoordinate(fields.longitude, -180, 180)) {
      errors.longitude = 'Enter a longitude from −180 to 180.';
    }
  } else if (fields.payload_type === 'text') {
    const size = byteLength(fields.text);
    if (size < 1 || size > 1000) {
      errors.text = 'Enter between 1 and 1,000 UTF-8 bytes of text.';
    }
  } else if (fields.payload_type === 'vcard') {
    if (!fields.given_name.trim() && !fields.family_name.trim()) {
      errors.given_name = 'Enter a given or family name.';
    }
    for (const name of vcardFields) {
      const value = fields[name].trim();
      if (byteLength(value) > 255) {
        errors[name] = 'Enter no more than 255 UTF-8 bytes.';
      } else if (containsControl(value.replace(/[\r\n]/g, ''))) {
        errors[name] = 'Remove control characters.';
      }
    }
    const email = fields.email.trim();
    if (email && !validEmail(email)) errors.email = 'Enter a valid email address.';
    const website = fields.website_url.trim();
    if (website && !validHttpUrl(website)) {
      errors.website_url = 'Enter a valid HTTP or HTTPS URL.';
    }
  } else {
    const ssidSize = byteLength(fields.ssid);
    if (ssidSize < 1 || ssidSize > 32 || containsControl(fields.ssid)) {
      errors.ssid = 'Enter an SSID of 1 to 32 UTF-8 bytes without control characters.';
    }
    if (fields.security === 'wpa') {
      if (
        fields.password.length < 8 ||
        fields.password.length > 63 ||
        /[^\x20-\x7e]/.test(fields.password)
      ) {
        errors.password = 'Enter 8 to 63 printable ASCII characters.';
      }
    } else if (fields.security === 'wep') {
      const ascii =
        [5, 13].includes(fields.password.length) && /^[\x20-\x7e]+$/.test(fields.password);
      const hex = [10, 26].includes(fields.password.length) && /^[0-9a-f]+$/i.test(fields.password);
      if (!ascii && !hex) errors.password = 'Enter a valid 5/13-character or 10/26-digit WEP key.';
    }
  }
  return errors;
}

export function previewErrorMessage(status: number, code?: string): string {
  if (status === 413 || code === 'request_too_large') {
    return 'The request or logo is larger than the 5 MiB limit.';
  }
  if (status === 503 || code === 'render_busy') {
    return 'The renderer is busy. The preview will retry after your next change.';
  }
  if (status === 504 || code === 'render_timeout') {
    return 'Rendering took too long. Try a smaller payload or logo.';
  }
  return 'Could not create a preview.';
}
