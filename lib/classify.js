// Channel classifier: category, country, language, league, quality.
// Uses the playlist's own metadata first (group-title, tvg-id suffix,
// tvg-country) and falls back to whole-word keyword rules on the name.

import { detectQuality, slug } from './m3u.js'

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

export const CATEGORIES = [
  'Sports', 'News', 'Movies', 'Series', 'Entertainment', 'Music', 'Kids',
  'Documentary', 'Religious', 'Culture', 'Lifestyle', 'Business',
  'Education', 'Shopping', 'General'
]

// iptv-org and common provider group names -> our categories
const GROUP_MAP = {
  sport: 'Sports', sports: 'Sports', football: 'Sports', soccer: 'Sports', outdoor: 'Sports', auto: 'Sports',
  news: 'News', legislative: 'News', weather: 'News',
  movies: 'Movies', movie: 'Movies', cinema: 'Movies', film: 'Movies', classic: 'Movies',
  series: 'Series', drama: 'Series',
  entertainment: 'Entertainment', comedy: 'Entertainment',
  music: 'Music', radio: 'Music',
  kids: 'Kids', children: 'Kids', animation: 'Kids', family: 'Kids', cartoon: 'Kids',
  documentary: 'Documentary', science: 'Documentary', travel: 'Documentary',
  religious: 'Religious', religion: 'Religious', islamic: 'Religious',
  culture: 'Culture',
  lifestyle: 'Lifestyle', cooking: 'Lifestyle', relax: 'Lifestyle',
  business: 'Business',
  education: 'Education',
  shop: 'Shopping', shopping: 'Shopping',
  general: 'General'
}

const ADULT = /\b(xxx|adult|18\+|porn|erotic)\b/i

// Whole-word keyword rules on name + group. Order matters (first wins as primary).
const KEYWORDS = [
  ['Sports', /(\bsports?\b|\bvarzesh|ورزش|\bfootball|\bsoccer|\bfutbol|\bbein\b|\bssc\b|\bal ?kass|\bespn|\beurosport|\bnba\b|\bf1\b|\bufc\b|\bwwe\b|\bgolf\b|\btennis|\bcricket|\bkooora|\bdazn|\bsky sports|\barena sport)/i],
  ['News', /(\bnews\b|\bakhbar|خبر|\bcnn\b|\bbbc (world|news|persian|arabic)|\bal ?jazeera|\beuronews|\bfrance ?24|\bdw\b|\btolo ?news|\biran ?international|\bal ?arabiya|\bsky news|\btrt world|\bmanoto news)/i],
  ['Kids', /(\bkids?\b|\bcartoon|\bjunior\b|\bnick(elodeon)?\b|\bdisney|\bbaby\b|\bspacetoon|\bpogo\b|\bcbeebies|کودک)/i],
  ['Music', /(\bmusic\b|\bmtv\b|\bradio javan|\bavang|\bhits?\b|\bfm\b|موسیقی)/i],
  ['Movies', /(\bmovies?\b|\bcinema\b|\bfilms?\b|\baflam|\bmbc max|\bmbc 2\b|فیلم)/i],
  ['Series', /(\bseries\b|\bdrama\b|\bnovela|سریال)/i],
  ['Religious', /(\bquran|\bislam|\bsunnah|\bmakkah|\bmadinah|\bchurch\b|\bgod tv|قرآن)/i],
  ['Documentary', /(\bdocumentar|\bdiscovery|\bnat ?geo|\bhistory\b|\bnature\b)/i]
]

const LEAGUES = [
  ['Premier League', /premier league|\bepl\b/i],
  ['La Liga', /la ?liga/i],
  ['Bundesliga', /bundesliga/i],
  ['Serie A', /serie ?a\b/i],
  ['Ligue 1', /ligue ?1/i],
  ['Champions League', /champions league|\bucl\b/i],
  ['Saudi Pro League', /saudi (pro )?league|\bspl\b|\broshn/i],
  ['Persian Gulf Pro League', /persian gulf|lig(-|\s)?e? ?bartar/i],
  ['NBA', /\bnba\b/i],
  ['Formula 1', /\bf1\b|formula ?1/i],
  ['UFC', /\bufc\b/i]
]

// Name hints when the playlist has no country data
const COUNTRY_HINTS = [
  ['IR', /(\birib|\biran\b|\bpersian|\bfarsi|\bmanoto|\bgem tv|\bpars\b|ایران)/i],
  ['AF', /(\bafghan|\btolo\b|\btolonews|\bariana|\bshamshad|\blemar|\bkabul|\bshamshad|افغان)/i],
  ['TR', /(\btrt\b|\bturk|\bshow tv|\bkanal d\b|\batv turkey|\bfox tr)/i],
  ['SA', /(\bsaudi|\bssc\b|\bksa\b|\bmbc\b)/i],
  ['QA', /(\bal ?kass|\bqatar|\bal ?jazeera)/i],
  ['AE', /(\babu dhabi|\bdubai|\bsharjah|\buae\b)/i],
  ['GB', /(\bbbc\b(?! persian| arabic)|\bitv\b|\bsky (uk|one)|\bchannel 4\b)/i],
  ['US', /(\bcnn\b|\bfox news|\bnbc\b|\babc news|\bcbs\b|\bespn\b)/i],
  ['IN', /(\bstar plus|\bzee\b|\bsony (sab|tv)|\bndtv|\baaj tak)/i],
  ['PK', /(\bptv\b|\bgeo (tv|news)|\bary\b|\bhum tv)/i]
]

const COUNTRY_LANGUAGE = {
  IR: 'Persian', AF: 'Persian', TJ: 'Persian', TR: 'Turkish', AZ: 'Azerbaijani',
  SA: 'Arabic', AE: 'Arabic', QA: 'Arabic', EG: 'Arabic', IQ: 'Arabic', JO: 'Arabic', KW: 'Arabic',
  BH: 'Arabic', OM: 'Arabic', LB: 'Arabic', SY: 'Arabic', MA: 'Arabic', DZ: 'Arabic', TN: 'Arabic', LY: 'Arabic',
  GB: 'English', US: 'English', CA: 'English', AU: 'English', IE: 'English', NZ: 'English',
  IN: 'Hindi', PK: 'Urdu', DE: 'German', AT: 'German', FR: 'French', ES: 'Spanish', MX: 'Spanish',
  AR: 'Spanish', IT: 'Italian', PT: 'Portuguese', BR: 'Portuguese', RU: 'Russian', NL: 'Dutch',
  DK: 'Danish', SE: 'Swedish', NO: 'Norwegian', CN: 'Chinese', JP: 'Japanese', KR: 'Korean'
}

const countryName = (code) => {
  try { return regionNames.of(code) || code } catch { return code }
}

function detectCountry(ch, text) {
  // iptv-org tvg-id: "Name.ir@HD"
  const fromId = ch.tvgId.match(/\.([a-z]{2})(?:@|$)/i)
  if (fromId) return fromId[1].toUpperCase()
  const fromAttr = ch.country.split(/[;,]/)[0].trim()
  if (/^[a-z]{2}$/i.test(fromAttr)) return fromAttr.toUpperCase()
  for (const [code, re] of COUNTRY_HINTS) if (re.test(text)) return code
  return ''
}

function detectLanguage(ch, text, country) {
  const attrLang = ch.language.split(/[;,]/)[0].trim()
  if (attrLang) return attrLang
  // پ چ ژ گ plus Persian kaf (ک) and yeh (ی) don't occur in Arabic
  if (/[پچژگکی]/.test(text)) return 'Persian'
  if (/[؀-ۿ]/.test(text)) return country && COUNTRY_LANGUAGE[country] === 'Persian' ? 'Persian' : 'Arabic'
  return COUNTRY_LANGUAGE[country] || ''
}

function detectCategories(ch, text) {
  const found = []
  for (const part of ch.group.split(/[;|/]/)) {
    const key = part.trim().toLowerCase()
    const mapped = GROUP_MAP[key] || GROUP_MAP[key.replace(/s$/, '')]
    if (mapped && !found.includes(mapped)) found.push(mapped)
  }
  for (const [cat, re] of KEYWORDS) {
    if (re.test(text) && !found.includes(cat)) found.push(cat)
  }
  // "General" only when nothing more specific was found
  const specific = found.filter((c) => c !== 'General')
  return specific.length ? specific.slice(0, 3) : ['General']
}

export function isAdult(ch) {
  return ADULT.test(`${ch.name} ${ch.group}`) || /(^|;)\s*xxx\s*(;|$)/i.test(ch.group)
}

// Turns a parsed M3U channel into the compact record we store and ship.
export function classify(ch, playlistId) {
  const text = `${ch.name} ${ch.group}`
  const country = detectCountry(ch, text)
  const categories = detectCategories(ch, text)
  const league = categories.includes('Sports')
    ? (LEAGUES.find(([, re]) => re.test(text)) || [])[0] || ''
    : ''

  return {
    id: `${slug(ch.name)}-${hash(ch.tvgId || ch.urls[0] || ch.name)}`,
    name: ch.name,
    logo: ch.logo || '',
    cats: categories,
    country,
    countryName: country ? countryName(country) : '',
    lang: detectLanguage(ch, text, country),
    league,
    quality: detectQuality(ch.name),
    urls: ch.urls,
    pl: playlistId
  }
}

// Short stable hash so ids survive re-imports of the same playlist.
function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36).slice(0, 6)
}
