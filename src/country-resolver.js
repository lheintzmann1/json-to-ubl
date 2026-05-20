/**
 * Resolves country identifiers to ISO 3166-1 alpha-2 codes.
 *
 * Accepts three kinds of input:
 *   - A 2-letter string (cca2)  → returned as-is (uppercased)
 *   - A numeric value (ccn3)    → looked up from a preloaded map (one API call at init)
 *   - A longer string (name)    → fetched from restcountries.com and cached
 *
 * Usage:
 *   const resolver = new CountryResolver();
 *   await resolver.init();                 // preloads ccn3 map (optional but recommended)
 *   const code = await resolver.resolve(250);  // → 'FR'
 */
export class CountryResolver {
  /**
   * @param {object} [options]
   * @param {string} [options.defaultCode='FR']     Fallback when a country cannot be resolved.
   * @param {number} [options.fetchTimeoutMs=5000]  Timeout for each HTTP request (ms).
   * @param {boolean} [options.offline=false]       Skip all API calls; rely only on the built-in seed map.
   * @param {number} [options.maxNameCacheSize=500]  Maximum number of name lookups to cache.
   * @param {number} [options.retryCount=2]         Number of retries for HTTP failures.
   * @param {number} [options.retryDelayMs=200]     Base delay for retry backoff (ms).
   * @param {string} [options.userAgent='json-to-ubl'] User-Agent header for HTTP requests.
   */
  constructor(options = {}) {
    this.defaultCode = (options.defaultCode || 'FR').toUpperCase();
    this.fetchTimeout = options.fetchTimeoutMs ?? 5000;
    this.offline = options.offline === true;
    this.maxNameCacheSize = options.maxNameCacheSize ?? 500;
    this.retryCount = options.retryCount ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 200;
    this.userAgent = options.userAgent || 'json-to-ubl';

    /** @type {Map<string, string>} ccn3 (zero-padded, e.g. "250") → cca2 (e.g. "FR") */
    this._ccn3Map = new Map(SEED_CCN3_MAP);
    /** @type {Map<string, string>} lowercase name fragment → cca2 */
    this._nameCache = new Map();

    this._initPromise = null;
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Preloads the complete ccn3→cca2 map from restcountries.com.
   * Safe to call multiple times; the network request is made only once.
   * You do NOT need to call this manually – resolve() calls it automatically
   * when it first encounters a numeric value.
   *
   * @returns {Promise<void>}
   */
  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._loadAllCountries();
    return this._initPromise;
  }

  /**
   * Resolves any country identifier to a 2-letter ISO code.
   *
   * @param {string|number|null|undefined} value
   * @returns {Promise<string>}
   */
  async resolve(value) {
    if (value === null || value === undefined || value === '') {
      return this.defaultCode;
    }

    const str = String(value).trim();

    // Already a 2-letter alpha code
    if (/^[A-Za-z]{2}$/.test(str)) {
      return str.toUpperCase();
    }

    // Numeric ccn3 code (e.g. 250 or "250")
    if (/^\d+$/.test(str)) {
      const padded = str.padStart(3, '0');
      // Try the seed map first to avoid a network round-trip for common countries
      if (this._ccn3Map.has(padded)) {
        return this._ccn3Map.get(padded);
      }
      if (!this.offline) {
        await this.init(); // ensures the full map is loaded
        if (this._ccn3Map.has(padded)) {
          return this._ccn3Map.get(padded);
        }
      }
      return this.defaultCode;
    }

    // Country name (e.g. "France", "germany", "United Kingdom")
    const lower = str.toLowerCase();
    if (this._nameCache.has(lower)) {
      return this._nameCache.get(lower);
    }
    if (!this.offline) {
      return this._fetchByName(str, lower);
    }
    return this.defaultCode;
  }

  // ─── Private helpers ───────────────────────────────────────────────────────

  async _loadAllCountries() {
    try {
      const data = await this._fetchJson(
        'https://restcountries.com/v3.1/all?fields=ccn3,cca2'
      );
      for (const country of data) {
        if (country.ccn3 && country.cca2) {
          this._ccn3Map.set(country.ccn3.padStart(3, '0'), country.cca2);
        }
      }
    } catch (err) {
      // Non-fatal: fall back to seed map
      process.stderr.write(
        `[json-to-ubl] Warning: could not preload country map: ${err.message}\n`
      );
    }
  }

  async _fetchByName(name, lower) {
    try {
      const data = await this._fetchJson(
        `https://restcountries.com/v3.1/name/${encodeURIComponent(name)}?fields=cca2`
      );
      const code = Array.isArray(data) && data[0]?.cca2
        ? data[0].cca2
        : this.defaultCode;
      this._cacheName(lower, code);
      return code;
    } catch {
      this._cacheName(lower, this.defaultCode);
      return this.defaultCode;
    }
  }

  async _fetchJson(url) {
    let lastError;
    for (let attempt = 0; attempt <= this.retryCount; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.fetchTimeout);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': this.userAgent },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return res.json();
      } catch (err) {
        lastError = err;
        if (attempt < this.retryCount) {
          await this._sleep(this.retryDelayMs * Math.pow(2, attempt));
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  _cacheName(lower, code) {
    this._nameCache.set(lower, code);
    if (this._nameCache.size > this.maxNameCacheSize) {
      const oldestKey = this._nameCache.keys().next().value;
      if (oldestKey) this._nameCache.delete(oldestKey);
    }
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ─── Seed map (most common European + G20 ccn3 → cca2) ──────────────────────
// Avoids any network call for the most frequent values.
const SEED_CCN3_MAP = [
  ['036', 'AU'], // Australia
  ['040', 'AT'], // Austria
  ['056', 'BE'], // Belgium
  ['076', 'BR'], // Brazil
  ['124', 'CA'], // Canada
  ['156', 'CN'], // China
  ['191', 'HR'], // Croatia
  ['196', 'CY'], // Cyprus
  ['203', 'CZ'], // Czech Republic
  ['208', 'DK'], // Denmark
  ['233', 'EE'], // Estonia
  ['246', 'FI'], // Finland
  ['250', 'FR'], // France
  ['276', 'DE'], // Germany
  ['300', 'GR'], // Greece
  ['348', 'HU'], // Hungary
  ['356', 'IN'], // India
  ['372', 'IE'], // Ireland
  ['376', 'IL'], // Israel
  ['380', 'IT'], // Italy
  ['392', 'JP'], // Japan
  ['410', 'KR'], // South Korea
  ['428', 'LV'], // Latvia
  ['440', 'LT'], // Lithuania
  ['442', 'LU'], // Luxembourg
  ['470', 'MT'], // Malta
  ['484', 'MX'], // Mexico
  ['528', 'NL'], // Netherlands
  ['554', 'NZ'], // New Zealand
  ['578', 'NO'], // Norway
  ['616', 'PL'], // Poland
  ['620', 'PT'], // Portugal
  ['642', 'RO'], // Romania
  ['703', 'SK'], // Slovakia
  ['705', 'SI'], // Slovenia
  ['724', 'ES'], // Spain
  ['752', 'SE'], // Sweden
  ['756', 'CH'], // Switzerland
  ['792', 'TR'], // Turkey
  ['826', 'GB'], // United Kingdom
  ['840', 'US'], // United States
  ['858', 'UY'], // Uruguay
  ['862', 'VE'], // Venezuela
  ['710', 'ZA'], // South Africa
  ['682', 'SA'], // Saudi Arabia
  ['784', 'AE'], // UAE
  ['032', 'AR'], // Argentina
];
