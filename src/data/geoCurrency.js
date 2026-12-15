/**
 * Global Geolocation -> Best Currency Resolution Engine.
 *
 * Shared pure module used on BOTH Cloudflare Workers edge (request.cf / headers / Accept-Language)
 * and the browser (IANA timezone + navigator.languages fallback) so every visitor worldwide
 * automatically gets the exact best local currency with live exchange rates.
 */

export const WORLD_CURRENCIES = [
  // Primary / Popular
  { code: 'USD', symbol: '$', label: 'USD ($)', name: 'US Dollar', decimals: 2 },
  { code: 'NGN', symbol: '₦', label: 'NGN (₦)', name: 'Nigerian Naira', decimals: 2 },
  { code: 'GBP', symbol: '£', label: 'GBP (£)', name: 'British Pound', decimals: 2 },
  { code: 'EUR', symbol: '€', label: 'EUR (€)', name: 'Euro', decimals: 2 },
  { code: 'CAD', symbol: 'C$', label: 'CAD (C$)', name: 'Canadian Dollar', decimals: 2 },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$)', name: 'Australian Dollar', decimals: 2 },
  // Africa
  { code: 'GHS', symbol: '₵', label: 'GHS (₵)', name: 'Ghanaian Cedi', decimals: 2 },
  { code: 'KES', symbol: 'KSh', label: 'KES (KSh)', name: 'Kenyan Shilling', decimals: 2 },
  { code: 'ZAR', symbol: 'R', label: 'ZAR (R)', name: 'South African Rand', decimals: 2 },
  { code: 'EGP', symbol: 'E£', label: 'EGP (E£)', name: 'Egyptian Pound', decimals: 2 },
  { code: 'MAD', symbol: 'MAD', label: 'MAD', name: 'Moroccan Dirham', decimals: 2 },
  { code: 'TZS', symbol: 'TSh', label: 'TZS (TSh)', name: 'Tanzanian Shilling', decimals: 0 },
  { code: 'UGX', symbol: 'USh', label: 'UGX (USh)', name: 'Ugandan Shilling', decimals: 0 },
  { code: 'RWF', symbol: 'RF', label: 'RWF (RF)', name: 'Rwandan Franc', decimals: 0 },
  { code: 'XOF', symbol: 'CFA', label: 'XOF (CFA)', name: 'West African CFA Franc', decimals: 0 },
  { code: 'XAF', symbol: 'FCFA', label: 'XAF (FCFA)', name: 'Central African CFA Franc', decimals: 0 },
  { code: 'ETB', symbol: 'Br', label: 'ETB (Br)', name: 'Ethiopian Birr', decimals: 2 },
  { code: 'ZMW', symbol: 'ZK', label: 'ZMW (ZK)', name: 'Zambian Kwacha', decimals: 2 },
  { code: 'BWP', symbol: 'P', label: 'BWP (P)', name: 'Botswana Pula', decimals: 2 },
  // Europe (Non-Euro)
  { code: 'CHF', symbol: 'CHF', label: 'CHF', name: 'Swiss Franc', decimals: 2 },
  { code: 'SEK', symbol: 'kr', label: 'SEK (kr)', name: 'Swedish Krona', decimals: 2 },
  { code: 'NOK', symbol: 'kr', label: 'NOK (kr)', name: 'Norwegian Krone', decimals: 2 },
  { code: 'DKK', symbol: 'kr', label: 'DKK (kr)', name: 'Danish Krone', decimals: 2 },
  { code: 'PLN', symbol: 'zł', label: 'PLN (zł)', name: 'Polish Złoty', decimals: 2 },
  { code: 'CZK', symbol: 'Kč', label: 'CZK (Kč)', name: 'Czech Koruna', decimals: 2 },
  { code: 'HUF', symbol: 'Ft', label: 'HUF (Ft)', name: 'Hungarian Forint', decimals: 0 },
  { code: 'RON', symbol: 'lei', label: 'RON (lei)', name: 'Romanian Leu', decimals: 2 },
  { code: 'TRY', symbol: '₺', label: 'TRY (₺)', name: 'Turkish Lira', decimals: 2 },
  { code: 'UAH', symbol: '₴', label: 'UAH (₴)', name: 'Ukrainian Hryvnia', decimals: 2 },
  // Middle East & South Asia
  { code: 'AED', symbol: 'AED', label: 'AED', name: 'UAE Dirham', decimals: 2 },
  { code: 'SAR', symbol: 'SAR', label: 'SAR', name: 'Saudi Riyal', decimals: 2 },
  { code: 'QAR', symbol: 'QAR', label: 'QAR', name: 'Qatari Riyal', decimals: 2 },
  { code: 'KWD', symbol: 'KD', label: 'KWD (KD)', name: 'Kuwaiti Dinar', decimals: 2 },
  { code: 'ILS', symbol: '₪', label: 'ILS (₪)', name: 'Israeli New Shekel', decimals: 2 },
  { code: 'INR', symbol: '₹', label: 'INR (₹)', name: 'Indian Rupee', decimals: 2 },
  { code: 'PKR', symbol: '₨', label: 'PKR (₨)', name: 'Pakistani Rupee', decimals: 2 },
  { code: 'BDT', symbol: '৳', label: 'BDT (৳)', name: 'Bangladeshi Taka', decimals: 2 },
  { code: 'LKR', symbol: 'Rs', label: 'LKR (Rs)', name: 'Sri Lankan Rupee', decimals: 2 },
  // Asia-Pacific
  { code: 'NZD', symbol: 'NZ$', label: 'NZD (NZ$)', name: 'New Zealand Dollar', decimals: 2 },
  { code: 'JPY', symbol: '¥', label: 'JPY (¥)', name: 'Japanese Yen', decimals: 0 },
  { code: 'CNY', symbol: '¥', label: 'CNY (¥)', name: 'Chinese Yuan', decimals: 2 },
  { code: 'KRW', symbol: '₩', label: 'KRW (₩)', name: 'South Korean Won', decimals: 0 },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$)', name: 'Singapore Dollar', decimals: 2 },
  { code: 'HKD', symbol: 'HK$', label: 'HKD (HK$)', name: 'Hong Kong Dollar', decimals: 2 },
  { code: 'TWD', symbol: 'NT$', label: 'TWD (NT$)', name: 'New Taiwan Dollar', decimals: 2 },
  { code: 'PHP', symbol: '₱', label: 'PHP (₱)', name: 'Philippine Peso', decimals: 2 },
  { code: 'IDR', symbol: 'Rp', label: 'IDR (Rp)', name: 'Indonesian Rupiah', decimals: 0 },
  { code: 'MYR', symbol: 'RM', label: 'MYR (RM)', name: 'Malaysian Ringgit', decimals: 2 },
  { code: 'THB', symbol: '฿', label: 'THB (฿)', name: 'Thai Baht', decimals: 2 },
  { code: 'VND', symbol: '₫', label: 'VND (₫)', name: 'Vietnamese Dong', decimals: 0 },
  // Latin America & Caribbean
  { code: 'BRL', symbol: 'R$', label: 'BRL (R$)', name: 'Brazilian Real', decimals: 2 },
  { code: 'MXN', symbol: 'MX$', label: 'MXN (MX$)', name: 'Mexican Peso', decimals: 2 },
  { code: 'COP', symbol: 'COL$', label: 'COP (COL$)', name: 'Colombian Peso', decimals: 0 },
  { code: 'CLP', symbol: 'CLP$', label: 'CLP (CLP$)', name: 'Chilean Peso', decimals: 0 },
  { code: 'PEN', symbol: 'S/', label: 'PEN (S/)', name: 'Peruvian Sol', decimals: 2 },
  { code: 'ARS', symbol: 'AR$', label: 'ARS (AR$)', name: 'Argentine Peso', decimals: 2 },
  { code: 'JMD', symbol: 'J$', label: 'JMD (J$)', name: 'Jamaican Dollar', decimals: 2 },
  { code: 'TTD', symbol: 'TT$', label: 'TTD (TT$)', name: 'Trinidad & Tobago Dollar', decimals: 2 },
]

export const WORLD_CURRENCY_BY_CODE = Object.fromEntries(
  WORLD_CURRENCIES.map((c) => [c.code, c])
)

export const ZERO_DECIMAL_CURRENCIES = new Set(
  WORLD_CURRENCIES.filter((c) => c.decimals === 0).map((c) => c.code)
)

/**
 * Baseline USD-based exchange rates used ONLY until live open.er-api.com rates are fetched/cached.
 */
export const WORLD_DEFAULT_FX_RATES = {
  USD: 1,
  NGN: 1550,
  GBP: 0.79,
  EUR: 0.92,
  CAD: 1.38,
  AUD: 1.54,
  GHS: 15.2,
  KES: 129.5,
  ZAR: 18.2,
  EGP: 49.5,
  MAD: 9.9,
  TZS: 2650,
  UGX: 3680,
  RWF: 1380,
  XOF: 605,
  XAF: 605,
  ETB: 125,
  ZMW: 27.5,
  BWP: 13.7,
  CHF: 0.88,
  SEK: 10.7,
  NOK: 11.0,
  DKK: 6.88,
  PLN: 4.02,
  CZK: 23.4,
  HUF: 382,
  RON: 4.6,
  TRY: 35.0,
  UAH: 41.5,
  AED: 3.67,
  SAR: 3.75,
  QAR: 3.64,
  KWD: 0.31,
  ILS: 3.68,
  INR: 85.0,
  PKR: 278,
  BDT: 120,
  LKR: 295,
  NZD: 1.7,
  JPY: 153,
  CNY: 7.25,
  KRW: 1420,
  SGD: 1.34,
  HKD: 7.78,
  TWD: 32.5,
  PHP: 58.5,
  IDR: 16100,
  MYR: 4.45,
  THB: 34.5,
  VND: 25400,
  BRL: 5.85,
  MXN: 20.1,
  COP: 4320,
  CLP: 970,
  PEN: 3.76,
  ARS: 1020,
  JMD: 157,
  TTD: 6.78,
}

/**
 * Complete ISO 3166-1 alpha-2 Country Code -> Best Supported ISO 4217 Currency Code.
 */
export const COUNTRY_TO_CURRENCY = {
  // North America & USD-pegged territories
  US: 'USD', PR: 'USD', VI: 'USD', GU: 'USD', AS: 'USD', MP: 'USD', UM: 'USD',
  EC: 'USD', SV: 'USD', PA: 'USD', TL: 'USD', FM: 'USD', MH: 'USD', PW: 'USD',
  TC: 'USD', VG: 'USD', BQ: 'USD', IO: 'USD', ZW: 'USD', LR: 'USD',
  CA: 'CAD',
  MX: 'MXN',

  // United Kingdom & Crown Dependencies / Overseas Territories
  GB: 'GBP', UK: 'GBP', GG: 'GBP', JE: 'GBP', IM: 'GBP', GI: 'GBP', FK: 'GBP', SH: 'GBP',

  // Eurozone (all 20 EU members + microstates/territories using EUR)
  AT: 'EUR', BE: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR',
  FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR',
  LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR',
  AD: 'EUR', MC: 'EUR', SM: 'EUR', VA: 'EUR', ME: 'EUR', XK: 'EUR',
  GF: 'EUR', GP: 'EUR', MQ: 'EUR', RE: 'EUR', YT: 'EUR', PM: 'EUR', BL: 'EUR', MF: 'EUR', AX: 'EUR',

  // Non-Euro Europe
  CH: 'CHF', LI: 'CHF',
  SE: 'SEK',
  NO: 'NOK', SJ: 'NOK',
  DK: 'DKK', FO: 'DKK', GL: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
  RO: 'RON',
  TR: 'TRY',
  UA: 'UAH',
  // Regional European fallback -> EUR (cleanest universally accepted local currency)
  BG: 'EUR', RS: 'EUR', BA: 'EUR', AL: 'EUR', MK: 'EUR', MD: 'EUR', IS: 'EUR', GE: 'EUR', AM: 'EUR',

  // Africa
  NG: 'NGN',
  GH: 'GHS',
  KE: 'KES',
  ZA: 'ZAR', NA: 'ZAR', LS: 'ZAR', SZ: 'ZAR',
  EG: 'EGP',
  MA: 'MAD', EH: 'MAD',
  TZ: 'TZS',
  UG: 'UGX',
  RW: 'RWF',
  ET: 'ETB',
  ZM: 'ZMW',
  BW: 'BWP',
  // West African CFA Franc (WAEMU)
  BJ: 'XOF', BF: 'XOF', CI: 'XOF', GW: 'XOF', ML: 'XOF', NE: 'XOF', SN: 'XOF', TG: 'XOF',
  // Central African CFA Franc (CEMAC)
  CM: 'XAF', CF: 'XAF', TD: 'XAF', CG: 'XAF', GQ: 'XAF', GA: 'XAF',
  // Other African countries -> strongest regional currency
  DZ: 'EUR', TN: 'EUR', LY: 'USD', SD: 'USD', SS: 'USD', SO: 'USD', DJ: 'USD',
  ER: 'USD', CD: 'USD', AO: 'USD', MZ: 'ZAR', MW: 'USD', MG: 'EUR', MU: 'USD',
  SC: 'USD', KM: 'EUR', CV: 'EUR', GM: 'USD', GN: 'USD', SL: 'USD', MR: 'USD', ST: 'EUR', BI: 'USD',

  // Middle East
  AE: 'AED',
  SA: 'SAR',
  QA: 'QAR',
  KW: 'KWD',
  IL: 'ILS', PS: 'ILS',
  BH: 'AED', OM: 'AED', JO: 'USD', LB: 'USD', IQ: 'USD', YE: 'USD', SY: 'USD', IR: 'USD',

  // South Asia
  IN: 'INR', BT: 'INR', NP: 'INR',
  PK: 'PKR',
  BD: 'BDT',
  LK: 'LKR', MV: 'USD', AF: 'USD',

  // East & Southeast Asia
  JP: 'JPY',
  CN: 'CNY',
  KR: 'KRW',
  SG: 'SGD', BN: 'SGD',
  HK: 'HKD', MO: 'HKD',
  TW: 'TWD',
  PH: 'PHP',
  ID: 'IDR',
  MY: 'MYR',
  TH: 'THB',
  VN: 'VND',
  KH: 'USD', LA: 'THB', MM: 'USD', MN: 'USD', KZ: 'USD', UZ: 'USD',

  // Oceania
  AU: 'AUD', CX: 'AUD', CC: 'AUD', NF: 'AUD', NR: 'AUD', KI: 'AUD', TV: 'AUD',
  NZ: 'NZD', CK: 'NZD', NU: 'NZD', TK: 'NZD', PN: 'NZD',
  FJ: 'AUD', PG: 'AUD', WS: 'NZD', TO: 'NZD', VU: 'AUD', SB: 'AUD', PF: 'EUR', NC: 'EUR', WF: 'EUR',

  // Latin America & Caribbean
  BR: 'BRL',
  CO: 'COP',
  CL: 'CLP',
  PE: 'PEN',
  AR: 'ARS',
  JM: 'JMD',
  TT: 'TTD',
  UY: 'USD', PY: 'USD', BO: 'USD', VE: 'USD', GY: 'USD', SR: 'USD',
  CR: 'USD', GT: 'USD', HN: 'USD', NI: 'USD', BZ: 'USD',
  DO: 'USD', BS: 'USD', BB: 'USD', BM: 'USD', KY: 'USD', AG: 'USD', LC: 'USD',
  GD: 'USD', VC: 'USD', KN: 'USD', DM: 'USD', HT: 'USD', AW: 'USD', CW: 'USD', SX: 'USD',
}

export const COUNTRY_NAMES = {
  US: 'United States', NG: 'Nigeria', GB: 'United Kingdom', CA: 'Canada', AU: 'Australia',
  DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', IE: 'Ireland',
  BE: 'Belgium', PT: 'Portugal', AT: 'Austria', FI: 'Finland', GR: 'Greece', HR: 'Croatia',
  SK: 'Slovakia', SI: 'Slovenia', LT: 'Lithuania', LV: 'Latvia', EE: 'Estonia', LU: 'Luxembourg',
  MT: 'Malta', CY: 'Cyprus', CH: 'Switzerland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark',
  PL: 'Poland', CZ: 'Czechia', HU: 'Hungary', RO: 'Romania', TR: 'Turkey', UA: 'Ukraine',
  GH: 'Ghana', KE: 'Kenya', ZA: 'South Africa', EG: 'Egypt', MA: 'Morocco', TZ: 'Tanzania',
  UG: 'Uganda', RW: 'Rwanda', ET: 'Ethiopia', ZM: 'Zambia', BW: 'Botswana',
  SN: 'Senegal', CI: "Côte d'Ivoire", BJ: 'Benin', TG: 'Togo', BF: 'Burkina Faso', ML: 'Mali',
  NE: 'Niger', CM: 'Cameroon', GA: 'Gabon', CG: 'Republic of the Congo', TD: 'Chad',
  AE: 'UAE', SA: 'Saudi Arabia', QA: 'Qatar', KW: 'Kuwait', IL: 'Israel',
  IN: 'India', PK: 'Pakistan', BD: 'Bangladesh', LK: 'Sri Lanka',
  JP: 'Japan', CN: 'China', KR: 'South Korea', SG: 'Singapore', HK: 'Hong Kong',
  TW: 'Taiwan', PH: 'Philippines', ID: 'Indonesia', MY: 'Malaysia', TH: 'Thailand',
  VN: 'Vietnam', NZ: 'New Zealand',
  BR: 'Brazil', MX: 'Mexico', CO: 'Colombia', CL: 'Chile', PE: 'Peru', AR: 'Argentina',
  JM: 'Jamaica', TT: 'Trinidad & Tobago',
}

/**
 * IANA Timezone -> Country Code mapping (covers major populated timezones + legacy aliases).
 * Used as instant client-side detection AND fallback when Cloudflare edge country is unavailable.
 */
export const TIMEZONE_TO_COUNTRY = {
  // Africa
  'Africa/Lagos': 'NG',
  'Africa/Accra': 'GH',
  'Africa/Nairobi': 'KE',
  'Africa/Johannesburg': 'ZA',
  'Africa/Cairo': 'EG',
  'Africa/Casablanca': 'MA',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Kampala': 'UG',
  'Africa/Kigali': 'RW',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Lusaka': 'ZM',
  'Africa/Gaborone': 'BW',
  'Africa/Dakar': 'SN',
  'Africa/Abidjan': 'CI',
  'Africa/Porto-Novo': 'BJ',
  'Africa/Lome': 'TG',
  'Africa/Ouagadougou': 'BF',
  'Africa/Bamako': 'ML',
  'Africa/Niamey': 'NE',
  'Africa/Douala': 'CM',
  'Africa/Libreville': 'GA',
  'Africa/Brazzaville': 'CG',
  'Africa/Ndjamena': 'TD',
  'Africa/Malabo': 'GQ',
  'Africa/Bangui': 'CF',
  'Africa/Windhoek': 'NA',
  'Africa/Maseru': 'LS',
  'Africa/Mbabane': 'SZ',
  'Africa/Harare': 'ZW',
  'Africa/Maputo': 'MZ',
  'Africa/Algiers': 'DZ',
  'Africa/Tunis': 'TN',
  'Africa/Kinshasa': 'CD',
  'Africa/Lubumbashi': 'CD',
  'Africa/Luanda': 'AO',
  'Africa/Monrovia': 'LR',

  // UK & Europe
  'Europe/London': 'GB', 'GB': 'GB', 'Europe/Belfast': 'GB', 'Europe/Guernsey': 'GG', 'Europe/Jersey': 'JE',
  'Europe/Dublin': 'IE', 'Eire': 'IE',
  'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Vienna': 'AT',
  'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT',
  'Europe/Helsinki': 'FI',
  'Europe/Athens': 'GR',
  'Europe/Zagreb': 'HR',
  'Europe/Bratislava': 'SK',
  'Europe/Ljubljana': 'SI',
  'Europe/Vilnius': 'LT',
  'Europe/Riga': 'LV',
  'Europe/Tallinn': 'EE',
  'Europe/Luxembourg': 'LU',
  'Europe/Malta': 'MT',
  'Asia/Nicosia': 'CY', 'Europe/Nicosia': 'CY',
  'Europe/Zurich': 'CH',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Warsaw': 'PL',
  'Europe/Prague': 'CZ',
  'Europe/Budapest': 'HU',
  'Europe/Bucharest': 'RO',
  'Europe/Istanbul': 'TR', 'Asia/Istanbul': 'TR', 'Turkey': 'TR',
  'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA',
  'Europe/Sofia': 'BG', 'Europe/Belgrade': 'RS',

  // North America
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US',
  'America/Los_Angeles': 'US', 'America/Phoenix': 'US', 'America/Anchorage': 'US',
  'America/Detroit': 'US', 'America/Indiana/Indianapolis': 'US', 'America/Kentucky/Louisville': 'US',
  'America/Boise': 'US', 'America/Juneau': 'US', 'Pacific/Honolulu': 'US',
  'US/Eastern': 'US', 'US/Central': 'US', 'US/Mountain': 'US', 'US/Pacific': 'US', 'US/Alaska': 'US', 'US/Hawaii': 'US',
  'America/Puerto_Rico': 'PR',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA', 'America/Halifax': 'CA', 'America/St_Johns': 'CA',
  'America/Regina': 'CA', 'America/Montreal': 'CA', 'America/Moncton': 'CA',
  'Canada/Eastern': 'CA', 'Canada/Central': 'CA', 'Canada/Mountain': 'CA', 'Canada/Pacific': 'CA', 'Canada/Atlantic': 'CA',
  'America/Mexico_City': 'MX', 'America/Cancun': 'MX', 'America/Monterrey': 'MX',
  'America/Tijuana': 'MX', 'America/Merida': 'MX', 'America/Chihuahua': 'MX',

  // Latin America & Caribbean
  'America/Sao_Paulo': 'BR', 'America/Fortaleza': 'BR', 'America/Recife': 'BR',
  'America/Bahia': 'BR', 'America/Manaus': 'BR', 'America/Belem': 'BR', 'America/Cuiaba': 'BR',
  'America/Bogota': 'CO',
  'America/Santiago': 'CL',
  'America/Lima': 'PE',
  'America/Argentina/Buenos_Aires': 'AR', 'America/Buenos_Aires': 'AR',
  'America/Jamaica': 'JM',
  'America/Port_of_Spain': 'TT',
  'America/Panama': 'PA',
  'America/Guayaquil': 'EC',
  'America/El_Salvador': 'SV',

  // Middle East & South Asia
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL',
  'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM', 'Asia/Amman': 'JO',
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN',
  'Asia/Karachi': 'PK',
  'Asia/Dhaka': 'BD',
  'Asia/Colombo': 'LK',
  'Asia/Kathmandu': 'NP',

  // East & Southeast Asia
  'Asia/Tokyo': 'JP',
  'Asia/Shanghai': 'CN', 'Asia/Chongqing': 'CN', 'Asia/Urumqi': 'CN', 'PRC': 'CN',
  'Asia/Seoul': 'KR',
  'Asia/Singapore': 'SG',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Asia/Manila': 'PH',
  'Asia/Jakarta': 'ID', 'Asia/Makassar': 'ID', 'Asia/Jayapura': 'ID', 'Asia/Pontianak': 'ID',
  'Asia/Kuala_Lumpur': 'MY', 'Asia/Kuching': 'MY',
  'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN', 'Asia/Saigon': 'VN',

  // Oceania
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU', 'Australia/Adelaide': 'AU', 'Australia/Hobart': 'AU',
  'Australia/Darwin': 'AU', 'Australia/Canberra': 'AU',
  'Pacific/Auckland': 'NZ', 'Pacific/Chatham': 'NZ',
}

// Unambiguous single-country languages when Accept-Language lacks a region subtag
const UNAMBIGUOUS_LANGUAGE_TO_COUNTRY = {
  ja: 'JP',
  ko: 'KR',
  tr: 'TR',
  pl: 'PL',
  sv: 'SE',
  nb: 'NO',
  nn: 'NO',
  no: 'NO',
  da: 'DK',
  vi: 'VN',
  th: 'TH',
  id: 'ID',
  he: 'IL',
  iw: 'IL',
  uk: 'UA',
  ro: 'RO',
  cs: 'CZ',
  hu: 'HU',
  hi: 'IN',
  bn: 'BD',
  ur: 'PK',
  tl: 'PH',
  fil: 'PH',
  ms: 'MY',
  fi: 'FI',
  el: 'GR',
  nl: 'NL',
  it: 'IT',
  de: 'DE',
}

function normalizeCountryCode(raw) {
  const code = String(raw || '').trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(code)) return ''
  // Ignore Cloudflare special non-country placeholders (XX = unknown, T1 = Tor)
  if (code === 'XX' || code === 'T1' || code === 'A1' || code === 'A2') return ''
  return code
}

export function resolveCountryName(countryCode) {
  const code = normalizeCountryCode(countryCode)
  if (!code) return ''
  if (COUNTRY_NAMES[code]) return COUNTRY_NAMES[code]
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' })
      const resolved = dn.of(code)
      if (resolved && resolved !== code) return resolved
    }
  } catch {
    // ignore Intl fallback failure
  }
  return code
}

/**
 * Map any ISO country code (+ optional continent hint) to the best supported currency.
 */
export function resolveCurrencyForCountry(countryCode, continent = '') {
  const code = normalizeCountryCode(countryCode)
  let currency = code ? COUNTRY_TO_CURRENCY[code] || '' : ''
  if (!currency) {
    const cont = String(continent || '').trim().toUpperCase()
    if (cont === 'EU') currency = 'EUR'
    else currency = 'USD'
  }
  const meta = WORLD_CURRENCY_BY_CODE[currency] || WORLD_CURRENCY_BY_CODE.USD
  return {
    country: code,
    countryName: code ? resolveCountryName(code) : '',
    currency: meta.code,
    currencySymbol: meta.symbol,
    currencyName: meta.name,
  }
}

/**
 * Parse an Accept-Language header or navigator.languages array for an explicit country/region.
 * Intentionally avoids mapping bare "en" to US so timezone detection wins when region is absent.
 */
export function parseCountryFromLanguages(input) {
  const tokens = Array.isArray(input)
    ? input
    : String(input || '')
        .split(',')
        .map((part) => part.split(';')[0].trim())
        .filter(Boolean)

  // Pass 1: Look for explicit region subtag (e.g. en-NG, en-GB, fr-CA, pt-BR, zh-SG)
  for (const tag of tokens) {
    const cleaned = String(tag || '').trim().replace(/_/g, '-')
    if (!cleaned) continue
    const segments = cleaned.split('-')
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i]
      if (/^[A-Za-z]{2}$/.test(seg)) {
        const cc = normalizeCountryCode(seg)
        if (cc) return cc
      }
    }
  }

  // Pass 2: Unambiguous single-country language tag (e.g. ja, ko, pl, sv, vi, hi)
  for (const tag of tokens) {
    const primary = String(tag || '').trim().toLowerCase().split(/[-_]/)[0]
    if (primary && UNAMBIGUOUS_LANGUAGE_TO_COUNTRY[primary]) {
      return UNAMBIGUOUS_LANGUAGE_TO_COUNTRY[primary]
    }
  }

  return ''
}

export function resolveCountryFromTimezone(timezone) {
  const tz = String(timezone || '').trim()
  if (!tz) return ''
  return TIMEZONE_TO_COUNTRY[tz] || ''
}

/**
 * Authoritative Server/Edge Visitor Geolocation -> Currency Detector.
 * Priority:
 *   1. Cloudflare Workers `request.cf.country` (real-time edge IP geo, ~99.9% accurate)
 *   2. Standard CDN/proxy country headers (`cf-ipcountry`, `x-vercel-ip-country`, etc.)
 *   3. Cloudflare `request.cf.timezone` -> country map
 *   4. Request `Accept-Language` region subtag
 *   5. Default USD
 */
export function detectVisitorLocaleFromRequest(request) {
  const cf = request && typeof request === 'object' && request.cf ? request.cf : {}
  const headers = request?.headers

  const cfCountry = normalizeCountryCode(cf.country)
  const cfContinent = String(cf.continent || '').trim().toUpperCase()
  const cfCity = String(cf.city || '').trim()
  const cfRegion = String(cf.region || '').trim()
  const cfTimezone = String(cf.timezone || '').trim()

  if (cfCountry) {
    const resolved = resolveCurrencyForCountry(cfCountry, cfContinent)
    return {
      ...resolved,
      city: cfCity,
      region: cfRegion,
      continent: cfContinent,
      timezone: cfTimezone,
      detectionSource: 'cloudflare_cf',
      confident: true,
    }
  }

  const headerCandidates = [
    'cf-ipcountry',
    'x-vercel-ip-country',
    'cloudfront-viewer-country',
    'fastly-client-ip-country',
    'x-country-code',
  ]
  for (const headerName of headerCandidates) {
    const val = normalizeCountryCode(headers?.get?.(headerName))
    if (val) {
      const resolved = resolveCurrencyForCountry(val, cfContinent)
      return {
        ...resolved,
        city: cfCity || String(headers?.get?.('x-vercel-ip-city') || '').trim(),
        region: cfRegion,
        continent: cfContinent,
        timezone: cfTimezone,
        detectionSource: 'edge_header',
        confident: true,
      }
    }
  }

  const tzCountry = resolveCountryFromTimezone(cfTimezone)
  if (tzCountry) {
    const resolved = resolveCurrencyForCountry(tzCountry, cfContinent)
    return {
      ...resolved,
      city: cfCity,
      region: cfRegion,
      continent: cfContinent,
      timezone: cfTimezone,
      detectionSource: 'cloudflare_timezone',
      confident: true,
    }
  }

  const langHeader = headers?.get?.('accept-language') || ''
  const langCountry = parseCountryFromLanguages(langHeader)
  if (langCountry) {
    const resolved = resolveCurrencyForCountry(langCountry, cfContinent)
    return {
      ...resolved,
      city: '',
      region: '',
      continent: '',
      timezone: '',
      detectionSource: 'accept_language',
      confident: false,
    }
  }

  return {
    ...resolveCurrencyForCountry('', ''),
    city: '',
    region: '',
    continent: '',
    timezone: '',
    detectionSource: 'default',
    confident: false,
  }
}

/**
 * Fast client-side browser detector (0ms) used on mount and when edge geo isn't available.
 * Priority: IANA timezone (physical location!) -> navigator.languages explicit region -> USD.
 */
export function detectBrowserLocaleSync() {
  if (typeof window === 'undefined') {
    return {
      ...resolveCurrencyForCountry('', ''),
      timezone: '',
      detectionSource: 'ssr_default',
      confident: false,
    }
  }

  let tz
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    tz = ''
  }

  const tzCountry = resolveCountryFromTimezone(tz)
  if (tzCountry) {
    return {
      ...resolveCurrencyForCountry(tzCountry),
      timezone: tz,
      detectionSource: 'browser_timezone',
      confident: true,
    }
  }

  const langs =
    Array.isArray(navigator?.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator?.language
        ? [navigator.language]
        : []
  const langCountry = parseCountryFromLanguages(langs)
  if (langCountry) {
    return {
      ...resolveCurrencyForCountry(langCountry),
      timezone: tz,
      detectionSource: 'browser_language',
      confident: false,
    }
  }

  return {
    ...resolveCurrencyForCountry('', ''),
    timezone: tz,
    detectionSource: 'default',
    confident: false,
  }
}
