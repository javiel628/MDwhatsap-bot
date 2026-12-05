const UA = 'SmileyHost-SmileMD/1.0 (https://github.com/javiel628/sm-host)';

const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
};

const COIN_SHORTCUTS: Record<string, string> = {
  btc: 'bitcoin',
  eth: 'ethereum',
  sol: 'solana',
  bnb: 'binancecoin',
  xrp: 'ripple',
  doge: 'dogecoin',
  ada: 'cardano',
  ton: 'the-open-network',
  trx: 'tron',
  ltc: 'litecoin',
  usdt: 'tether',
  usdc: 'usd-coin',
  matic: 'matic-network',
  pol: 'polygon-ecosystem-token',
  avax: 'avalanche-2',
  dot: 'polkadot',
};

const FALLBACK_TRIVIA = [
  {
    category: 'Technology',
    difficulty: 'medium',
    question: 'Which network protocol resolves human-readable domain names into IP addresses?',
    answer: 'DNS (Domain Name System)',
  },
  {
    category: 'Science',
    difficulty: 'easy',
    question: 'What is the chemical symbol for gold?',
    answer: 'Au',
  },
  {
    category: 'Computing',
    difficulty: 'medium',
    question: 'In HTTP, which status code indicates "Too Many Requests"?',
    answer: '429',
  },
  {
    category: 'Geography',
    difficulty: 'easy',
    question: 'Which African country has the city of Nairobi as its capital?',
    answer: 'Kenya',
  },
];

const FALLBACK_JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'There are 10 types of people in the world: those who understand binary and those who do not.',
  'A SQL query walks into a bar, walks up to two tables and asks: "Can I join you?"',
];

function decodeHtml(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&deg;/g, '°')
    .replace(/<[^>]+>/g, '');
}

async function geocodeCity(city: string): Promise<{
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
}> {
  const res = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`Geocoding failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    results?: Array<{
      name: string;
      country?: string;
      latitude: number;
      longitude: number;
      timezone?: string;
    }>;
  };
  const first = data.results?.[0];
  if (!first) throw new Error(`City not found: "${city}".`);
  return {
    name: first.name,
    country: first.country || '',
    latitude: first.latitude,
    longitude: first.longitude,
    timezone: first.timezone || 'UTC',
  };
}

export async function fetchWeather(city: string): Promise<string> {
  const loc = await geocodeCity(city);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=${encodeURIComponent(loc.timezone)}&forecast_days=1`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Weather API failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  };
  const cur = data.current;
  if (!cur) throw new Error('Weather data unavailable.');
  const cond = WMO_CODES[cur.weather_code ?? -1] || 'Clear / Variable';
  const hi = data.daily?.temperature_2m_max?.[0];
  const lo = data.daily?.temperature_2m_min?.[0];
  return [
    `*Weather: ${loc.name}${loc.country ? `, ${loc.country}` : ''}*`,
    `Condition: ${cond}`,
    `Temperature: *${cur.temperature_2m}°C* (Feels like ${cur.apparent_temperature}°C)`,
    ...(hi !== undefined && lo !== undefined ? [`Today: Low ${lo}°C / High ${hi}°C`] : []),
    `Humidity: ${cur.relative_humidity_2m}%`,
    `Wind: ${cur.wind_speed_10m} km/h`,
  ].join('\n');
}

export async function fetchWorldTime(city: string): Promise<string> {
  const loc = await geocodeCity(city);
  const now = new Date();
  const formattedTime = new Intl.DateTimeFormat('en-US', {
    timeZone: loc.timezone,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);
  return [
    `*World Time: ${loc.name}${loc.country ? `, ${loc.country}` : ''}*`,
    `Local Time: *${formattedTime}*`,
    `Timezone: \`${loc.timezone}\``,
  ].join('\n');
}

export async function fetchWikiSummary(topic: string): Promise<string> {
  const slug = encodeURIComponent(topic.trim().replace(/\s+/g, '_'));
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) {
    throw new Error(`No Wikipedia article found for "${topic}".`);
  }
  if (!res.ok) throw new Error(`Wikipedia error (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    title?: string;
    description?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  };
  const extract = (data.extract || '').trim().slice(0, 900);
  const url = data.content_urls?.desktop?.page || '';
  return [
    `*${data.title || topic}*`,
    ...(data.description ? [`_${data.description}_`] : []),
    '',
    extract || 'No summary available.',
    ...(url ? ['', url] : []),
  ].join('\n');
}

export async function fetchDictionary(word: string): Promise<string> {
  const clean = encodeURIComponent(word.trim().toLowerCase());
  const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${clean}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new Error(`No definition found for "${word}".`);
  if (!res.ok) throw new Error(`Dictionary error (HTTP ${res.status}).`);
  const entries = (await res.json()) as Array<{
    word?: string;
    phonetic?: string;
    meanings?: Array<{
      partOfSpeech?: string;
      definitions?: Array<{ definition?: string; example?: string }>;
    }>;
  }>;
  const entry = entries[0];
  if (!entry) throw new Error(`No definition found for "${word}".`);
  const lines = [`*${entry.word || word}*${entry.phonetic ? ` (${entry.phonetic})` : ''}`];
  for (const m of (entry.meanings ?? []).slice(0, 3)) {
    const def = m.definitions?.[0];
    if (!def?.definition) continue;
    lines.push(`\n_${m.partOfSpeech || 'term'}_: ${def.definition}`);
    if (def.example) lines.push(`Example: "${def.example}"`);
  }
  return lines.join('\n');
}

export async function fetchCrypto(query: string): Promise<string> {
  const raw = query.trim().toLowerCase();
  let coinId = COIN_SHORTCUTS[raw] || raw;

  if (!COIN_SHORTCUTS[raw]) {
    const searchRes = await fetch(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(raw)}`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }
    );
    if (searchRes.ok) {
      const searchData = (await searchRes.json()) as {
        coins?: Array<{ id: string; symbol: string }>;
      };
      const exact = searchData.coins?.find(
        (c) => c.symbol.toLowerCase() === raw || c.id.toLowerCase() === raw
      );
      coinId = exact?.id || searchData.coins?.[0]?.id || coinId;
    }
  }

  const res = await fetch(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(coinId)}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`CoinGecko error (HTTP ${res.status}).`);
  const list = (await res.json()) as Array<{
    name: string;
    symbol: string;
    current_price: number;
    price_change_percentage_24h?: number;
    market_cap?: number;
    market_cap_rank?: number;
  }>;
  const coin = list[0];
  if (!coin) throw new Error(`Cryptocurrency not found: "${query}".`);
  const pct = coin.price_change_percentage_24h ?? 0;
  const sign = pct >= 0 ? '+' : '';
  return [
    `*${coin.name} (${coin.symbol.toUpperCase()})*${coin.market_cap_rank ? ` · Rank #${coin.market_cap_rank}` : ''}`,
    `Price: *$${coin.current_price.toLocaleString('en-US', { maximumFractionDigits: 6 })}*`,
    `24h Change: *${sign}${pct.toFixed(2)}%*`,
    ...(coin.market_cap ? [`Market Cap: $${Math.round(coin.market_cap).toLocaleString('en-US')}`] : []),
  ].join('\n');
}

export async function fetchCurrencyFx(amount: number, fromCode: string, toCode: string): Promise<string> {
  const from = fromCode.toUpperCase();
  const to = toCode.toUpperCase();
  const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Exchange rate error (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    result?: string;
    rates?: Record<string, number>;
  };
  const rate = data.rates?.[to];
  if (data.result !== 'success' || typeof rate !== 'number') {
    throw new Error(`Unsupported currency code (${from} -> ${to}).`);
  }
  const converted = amount * rate;
  return [
    `*Currency Conversion*`,
    `${amount.toLocaleString('en-US')} ${from} = *${converted.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${to}*`,
    `Rate: 1 ${from} = ${rate} ${to}`,
  ].join('\n');
}

export async function fetchCountryInfo(name: string): Promise<string> {
  const res = await fetch(
    `https://www.apicountries.com/name/${encodeURIComponent(name.trim())}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }
  );
  if (res.status === 404) throw new Error(`Country not found: "${name}".`);
  if (!res.ok) throw new Error(`Country lookup failed (HTTP ${res.status}).`);
  const list = (await res.json()) as Array<{
    flag?: string;
    name?: string;
    nativeName?: string;
    capital?: string;
    region?: string;
    subregion?: string;
    population?: number;
    currencies?: Array<{ code?: string; name?: string; symbol?: string }>;
    callingCodes?: string[];
    languages?: Array<{ name?: string }>;
  }>;
  const c = Array.isArray(list) ? list[0] : null;
  if (!c) throw new Error(`Country not found: "${name}".`);
  const currencies = (c.currencies ?? [])
    .map((v) => `${v.code || v.name || ''}${v.symbol ? ` (${v.symbol})` : ''}`.trim())
    .filter(Boolean)
    .join(', ');
  const dial = c.callingCodes?.[0] ? `+${c.callingCodes[0]}` : 'N/A';
  const langs = (c.languages ?? []).map((l) => l.name).filter(Boolean).slice(0, 4).join(', ');
  return [
    `${c.flag || ''} *${c.name || name}*`.trim(),
    ...(c.nativeName && c.nativeName !== c.name ? [`Native: ${c.nativeName}`] : []),
    `Capital: ${c.capital || 'N/A'}`,
    `Region: ${[c.region, c.subregion].filter(Boolean).join(' · ') || 'N/A'}`,
    `Population: ${c.population ? c.population.toLocaleString('en-US') : 'N/A'}`,
    `Currency: ${currencies || 'N/A'}`,
    `Dial Code: ${dial}`,
    `Languages: ${langs || 'N/A'}`,
  ].join('\n');
}

export async function fetchGithubUser(username: string): Promise<string> {
  const clean = username.trim().replace(/^@/, '');
  const res = await fetch(`https://api.github.com/users/${encodeURIComponent(clean)}`, {
    headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new Error(`GitHub user "${clean}" not found.`);
  if (!res.ok) throw new Error(`GitHub API failed (HTTP ${res.status}).`);
  const u = (await res.json()) as {
    login: string;
    name?: string;
    bio?: string;
    location?: string;
    public_repos?: number;
    followers?: number;
    following?: number;
    html_url?: string;
  };
  return [
    `*GitHub: ${u.name ? `${u.name} (@${u.login})` : `@${u.login}`}*`,
    ...(u.bio ? [`Bio: ${u.bio}`] : []),
    ...(u.location ? [`Location: ${u.location}`] : []),
    `Repos: *${u.public_repos ?? 0}* · Followers: *${u.followers ?? 0}* · Following: *${u.following ?? 0}*`,
    ...(u.html_url ? [u.html_url] : []),
  ].join('\n');
}

export async function fetchLyrics(query: string): Promise<string> {
  const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query.trim())}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(9000),
  });
  if (res.ok) {
    const items = (await res.json()) as Array<{
      trackName?: string;
      artistName?: string;
      albumName?: string;
      plainLyrics?: string;
    }>;
    const hit = items.find((i) => i.plainLyrics?.trim());
    if (hit?.plainLyrics) {
      return [
        `*${hit.trackName || query}* — ${hit.artistName || 'Unknown'}`,
        ...(hit.albumName ? [`_Album: ${hit.albumName}_`] : []),
        '',
        hit.plainLyrics.trim().slice(0, 3200),
      ].join('\n');
    }
  }
  if (query.includes('|') || query.includes('-')) {
    const sep = query.includes('|') ? '|' : '-';
    const [artist, title] = query.split(sep).map((s) => s.trim());
    if (artist && title) {
      const ovh = await fetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (ovh.ok) {
        const d = (await ovh.json()) as { lyrics?: string };
        if (d.lyrics?.trim()) {
          return `*${title}* — ${artist}\n\n${d.lyrics.trim().slice(0, 3200)}`;
        }
      }
    }
  }
  throw new Error(`No lyrics found for "${query}".`);
}

export async function fetchAnimeOrManga(
  query: string,
  mediaType: 'ANIME' | 'MANGA'
): Promise<{ text: string; imageUrl?: string }> {
  const gql = `
    query ($search: String, $type: MediaType) {
      Media(search: $search, type: $type) {
        title { romaji english }
        format
        episodes
        chapters
        averageScore
        status
        genres
        description(asHtml: false)
        coverImage { large }
        siteUrl
      }
    }
  `;
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: gql, variables: { search: query.trim(), type: mediaType } }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`AniList lookup failed (HTTP ${res.status}).`);
  const json = (await res.json()) as {
    data?: {
      Media?: {
        title?: { romaji?: string; english?: string };
        format?: string;
        episodes?: number;
        chapters?: number;
        averageScore?: number;
        status?: string;
        genres?: string[];
        description?: string;
        coverImage?: { large?: string };
        siteUrl?: string;
      };
    };
  };
  const m = json.data?.Media;
  if (!m) throw new Error(`No ${mediaType.toLowerCase()} found for "${query}".`);
  const title = m.title?.english || m.title?.romaji || query;
  const countLine =
    mediaType === 'ANIME'
      ? `Episodes: ${m.episodes ?? '?'}`
      : `Chapters: ${m.chapters ?? '?'}`;
  const desc = decodeHtml(m.description || '').trim().slice(0, 550);
  const text = [
    `*${title}* (${m.format || mediaType})`,
    `${countLine} · Score: ${m.averageScore ? `${m.averageScore}%` : 'N/A'} · Status: ${m.status || 'N/A'}`,
    ...(m.genres?.length ? [`Genres: ${m.genres.slice(0, 5).join(', ')}`] : []),
    ...(desc ? ['', desc] : []),
    ...(m.siteUrl ? ['', m.siteUrl] : []),
  ].join('\n');
  return { text, imageUrl: m.coverImage?.large };
}

export async function fetchMovieInfo(query: string): Promise<{ text: string; imageUrl?: string }> {
  const clean = query.trim().toLowerCase();
  const firstChar = (clean.match(/[a-z0-9]/)?.[0] || 'a').toLowerCase();
  const res = await fetch(
    `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(clean)}.json`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`Movie lookup failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    d?: Array<{
      id?: string;
      l?: string;
      q?: string;
      y?: number;
      s?: string;
      i?: { imageUrl?: string };
    }>;
  };
  const hit = data.d?.find((item) => item.id?.startsWith('tt')) || data.d?.[0];
  if (!hit?.l) throw new Error(`No movie found for "${query}".`);
  const text = [
    `*${hit.l}*${hit.y ? ` (${hit.y})` : ''}`,
    ...(hit.q ? [`Type: ${hit.q}`] : []),
    ...(hit.s ? [`Cast: ${hit.s}`] : []),
    ...(hit.id ? [`https://www.imdb.com/title/${hit.id}/`] : []),
  ].join('\n');
  return { text, imageUrl: hit.i?.imageUrl };
}

export async function fetchTvShowInfo(query: string): Promise<{ text: string; imageUrl?: string }> {
  const res = await fetch(
    `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(query.trim())}`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (res.status === 404) throw new Error(`No TV show found for "${query}".`);
  if (!res.ok) throw new Error(`TVMaze lookup failed (HTTP ${res.status}).`);
  const show = (await res.json()) as {
    name?: string;
    premiered?: string;
    status?: string;
    genres?: string[];
    rating?: { average?: number };
    summary?: string;
    url?: string;
    image?: { medium?: string; original?: string };
  };
  const summary = decodeHtml(show.summary || '').trim().slice(0, 550);
  const text = [
    `*${show.name || query}*${show.premiered ? ` (${show.premiered.slice(0, 4)})` : ''}`,
    `Status: ${show.status || 'N/A'} · Rating: ${show.rating?.average ?? 'N/A'}/10`,
    ...(show.genres?.length ? [`Genres: ${show.genres.join(', ')}`] : []),
    ...(summary ? ['', summary] : []),
    ...(show.url ? ['', show.url] : []),
  ].join('\n');
  return { text, imageUrl: show.image?.original || show.image?.medium };
}

export async function fetchNpmPackage(pkg: string): Promise<string> {
  const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg.trim())}/latest`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new Error(`npm package "${pkg}" not found.`);
  if (!res.ok) throw new Error(`npm lookup failed (HTTP ${res.status}).`);
  const p = (await res.json()) as {
    name?: string;
    version?: string;
    description?: string;
    license?: string | { type?: string };
    homepage?: string;
  };
  const lic = typeof p.license === 'string' ? p.license : p.license?.type || 'N/A';
  return [
    `*npm: ${p.name || pkg}* (v${p.version || '?'})`,
    ...(p.description ? [p.description] : []),
    `License: ${lic}`,
    `https://www.npmjs.com/package/${encodeURIComponent(p.name || pkg)}`,
  ].join('\n');
}

export async function fetchPypiPackage(pkg: string): Promise<string> {
  const res = await fetch(`https://pypi.org/pypi/${encodeURIComponent(pkg.trim())}/json`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new Error(`PyPI package "${pkg}" not found.`);
  if (!res.ok) throw new Error(`PyPI lookup failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    info?: {
      name?: string;
      version?: string;
      summary?: string;
      license?: string;
      author?: string;
      project_url?: string;
    };
  };
  const i = data.info;
  if (!i) throw new Error(`PyPI package "${pkg}" not found.`);
  return [
    `*PyPI: ${i.name || pkg}* (v${i.version || '?'})`,
    ...(i.summary ? [i.summary] : []),
    ...(i.author ? [`Author: ${i.author}`] : []),
    ...(i.license ? [`License: ${i.license.slice(0, 60)}`] : []),
    i.project_url || `https://pypi.org/project/${encodeURIComponent(i.name || pkg)}/`,
  ].join('\n');
}

export async function fetchTechNews(): Promise<string> {
  const res = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=6', {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`News feed failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    hits?: Array<{ title?: string; url?: string; points?: number; objectID?: string }>;
  };
  const hits = data.hits ?? [];
  if (!hits.length) throw new Error('No headlines returned.');
  const lines = hits.map((h, idx) => {
    const link = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
    return `${idx + 1}. *${h.title}* (${h.points ?? 0} pts)\n${link}`;
  });
  return `*Top Tech News*\n\n${lines.join('\n\n')}`;
}

export async function fetchUrbanDefinition(term: string): Promise<string> {
  const res = await fetch(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(term.trim())}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Urban Dictionary failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    list?: Array<{ word?: string; definition?: string; example?: string; thumbs_up?: number }>;
  };
  const top = data.list?.[0];
  if (!top?.definition) throw new Error(`No Urban entry found for "${term}".`);
  const clean = (s: string) => s.replace(/\[|\]/g, '').trim().slice(0, 750);
  return [
    `*Urban: ${top.word || term}*`,
    clean(top.definition),
    ...(top.example ? ['', `Example: _"${clean(top.example)}"_`] : []),
  ].join('\n');
}

export async function fetchBibleVerse(reference: string): Promise<string> {
  const res = await fetch(`https://bible-api.com/${encodeURIComponent(reference.trim())}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new Error(`Bible reference not found: "${reference}".`);
  if (!res.ok) throw new Error(`Bible API failed (HTTP ${res.status}).`);
  const data = (await res.json()) as {
    reference?: string;
    translation_name?: string;
    text?: string;
  };
  if (!data.text) throw new Error(`Bible reference not found: "${reference}".`);
  return [
    `*${data.reference || reference}* (${data.translation_name || 'WEB'})`,
    '',
    data.text.trim().slice(0, 1500),
  ].join('\n');
}

export async function fetchQuranAyah(ref: string): Promise<string> {
  const clean = encodeURIComponent(ref.trim());
  const res = await fetch(
    `https://api.alquran.cloud/v1/ayah/${clean}/editions/quran-uthmani,en.asad`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`Quran reference not found (use e.g. 2:255 or 1:1).`);
  const json = (await res.json()) as {
    data?: Array<{
      text?: string;
      numberInSurah?: number;
      surah?: { englishName?: string; name?: string; number?: number };
    }>;
  };
  const ar = json.data?.[0];
  const en = json.data?.[1];
  if (!ar?.text || !en?.text) throw new Error(`Quran ayah not found for "${ref}".`);
  const surahName = en.surah?.englishName || ar.surah?.englishName || 'Surah';
  const sNum = en.surah?.number ?? '?';
  const aNum = en.numberInSurah ?? '?';
  return [
    `*Quran ${sNum}:${aNum} — ${surahName}*`,
    '',
    ar.text,
    '',
    en.text,
  ].join('\n');
}

export async function fetchJoke(): Promise<string> {
  try {
    const res = await fetch('https://v2.jokeapi.dev/joke/Any?safe-mode', {
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const d = (await res.json()) as {
        error?: boolean;
        type?: string;
        joke?: string;
        setup?: string;
        delivery?: string;
      };
      if (!d.error) {
        if (d.type === 'single' && d.joke) return d.joke;
        if (d.setup && d.delivery) return `${d.setup}\n\n*${d.delivery}*`;
      }
    }
  } catch {
    // fallback below
  }
  return FALLBACK_JOKES[Math.floor(Math.random() * FALLBACK_JOKES.length)];
}

export async function fetchFact(): Promise<string> {
  const res = await fetch('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en', {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error('Could not fetch random fact.');
  const d = (await res.json()) as { text?: string };
  return `*Random Fact*\n${d.text || 'Octopuses have three hearts.'}`;
}

export async function fetchAdvice(): Promise<string> {
  const res = await fetch('https://api.adviceslip.com/advice', {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error('Could not fetch advice.');
  const d = (await res.json()) as { slip?: { advice?: string } };
  return `*Advice*\n${d.slip?.advice || 'Stay consistent.'}`;
}

export async function fetchRiddle(): Promise<string> {
  const res = await fetch('https://riddles-api.vercel.app/random', {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error('Could not fetch riddle.');
  const d = (await res.json()) as { riddle?: string; answer?: string };
  if (!d.riddle) throw new Error('Riddle unavailable.');
  return `*Riddle*\n${d.riddle}\n\nAnswer: *${d.answer || ''}*`;
}

export async function shortenUrl(validUrl: string): Promise<string> {
  const res = await fetch(
    `https://is.gd/create.php?format=simple&url=${encodeURIComponent(validUrl)}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }
  );
  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\//i.test(text)) {
    throw new Error(text || `URL shortener failed (HTTP ${res.status}).`);
  }
  return text;
}

export async function fetchTriviaQuestion(): Promise<string> {
  try {
    const res = await fetch('https://opentdb.com/api.php?amount=1&type=multiple', {
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{
          category: string;
          difficulty: string;
          question: string;
          correct_answer: string;
        }>;
      };
      const item = data.results?.[0];
      if (item) {
        return [
          `*Trivia (${decodeHtml(item.category)} · ${item.difficulty})*`,
          decodeHtml(item.question),
          '',
          `Answer: *${decodeHtml(item.correct_answer)}*`,
        ].join('\n');
      }
    }
  } catch {
    // use local fallback below
  }
  const pick = FALLBACK_TRIVIA[Math.floor(Math.random() * FALLBACK_TRIVIA.length)];
  return [
    `*Trivia (${pick.category} · ${pick.difficulty})*`,
    pick.question,
    '',
    `Answer: *${pick.answer}*`,
  ].join('\n');
}

function mapCodepoints(input: string, upperStart: number, lowerStart: number, digitStart?: number): string {
  return [...input]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
      if (digitStart !== undefined && code >= 48 && code <= 57) {
        return String.fromCodePoint(digitStart + (code - 48));
      }
      return ch;
    })
    .join('');
}

export function formatFancyText(input: string): string {
  const clean = input.trim().slice(0, 180);
  const styles = [
    ['Bold Sans', mapCodepoints(clean, 0x1d5d4, 0x1d5ee, 0x1d7ec)],
    ['Bold Serif', mapCodepoints(clean, 0x1d400, 0x1d41a, 0x1d7ce)],
    ['Script', mapCodepoints(clean, 0x1d4d0, 0x1d4ea)],
    ['Gothic', mapCodepoints(clean, 0x1d56c, 0x1d586)],
    ['Monospace', mapCodepoints(clean, 0x1d670, 0x1d68a, 0x1d7f6)],
    ['Circled', mapCodepoints(clean, 0x24b6, 0x24d0)],
  ];
  return `*Fancy Fonts*\n\n${styles.map(([label, val]) => `• *${label}:*\n${val}`).join('\n\n')}`;
}
