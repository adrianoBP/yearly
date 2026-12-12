// shortcut: hand-picked common airlines and airports; swap for the OpenFlights/OurAirports datasets if users hit gaps
export const AIRLINES: Record<string, string> = {
  A3: 'Aegean Airlines', AA: 'American Airlines', AC: 'Air Canada', AF: 'Air France', AI: 'Air India',
  AM: 'Aeroméxico', AR: 'Aerolíneas Argentinas', AS: 'Alaska Airlines', AV: 'Avianca', AY: 'Finnair',
  AZ: 'ITA Airways', B6: 'JetBlue', BA: 'British Airways', BT: 'airBaltic', BY: 'TUI Airways',
  CA: 'Air China', CX: 'Cathay Pacific', CZ: 'China Southern', DE: 'Condor', DL: 'Delta Air Lines',
  DY: 'Norwegian', EI: 'Aer Lingus', EK: 'Emirates', EN: 'Air Dolomiti', ET: 'Ethiopian Airlines',
  EW: 'Eurowings', EY: 'Etihad Airways', FI: 'Icelandair', FR: 'Ryanair', HV: 'Transavia',
  I2: 'Iberia Express', IB: 'Iberia', JL: 'Japan Airlines', JQ: 'Jetstar', KE: 'Korean Air',
  KL: 'KLM', LA: 'LATAM', LG: 'Luxair', LH: 'Lufthansa', LO: 'LOT Polish Airlines',
  LS: 'Jet2', LX: 'Swiss', MS: 'EgyptAir', MU: 'China Eastern', NH: 'ANA', NZ: 'Air New Zealand',
  OS: 'Austrian Airlines', OU: 'Croatia Airlines', OZ: 'Asiana Airlines', PC: 'Pegasus', QF: 'Qantas',
  QR: 'Qatar Airways', RK: 'Ryanair UK', SA: 'South African Airways', SK: 'SAS', SN: 'Brussels Airlines',
  SQ: 'Singapore Airlines', TK: 'Turkish Airlines', TO: 'Transavia France', TP: 'TAP Air Portugal',
  U2: 'easyJet', UA: 'United Airlines', V7: 'Volotea', VA: 'Virgin Australia', VS: 'Virgin Atlantic',
  VY: 'Vueling', W6: 'Wizz Air', W9: 'Wizz Air UK', WK: 'Edelweiss', WN: 'Southwest Airlines',
  X3: 'TUI fly', '6E': 'IndiGo',
};

export const AIRPORTS: Record<string, string> = {
  ABZ: 'Aberdeen', ACE: 'Lanzarote', AGP: 'Málaga', ALC: 'Alicante', AMS: 'Amsterdam Schiphol',
  ARN: 'Stockholm Arlanda', ATH: 'Athens', ATL: 'Atlanta', AUH: 'Abu Dhabi', AYT: 'Antalya',
  BCN: 'Barcelona', BER: 'Berlin Brandenburg', BFS: 'Belfast International', BGY: 'Milan Bergamo',
  BHX: 'Birmingham', BKK: 'Bangkok Suvarnabhumi', BLQ: 'Bologna', BOD: 'Bordeaux', BOH: 'Bournemouth',
  BOM: 'Mumbai', BOS: 'Boston', BRI: 'Bari', BRS: 'Bristol', BRU: 'Brussels', BSL: 'Basel',
  BUD: 'Budapest', BVA: 'Paris Beauvais', CAG: 'Cagliari', CDG: 'Paris Charles de Gaulle',
  CGN: 'Cologne Bonn', CIA: 'Rome Ciampino', CPH: 'Copenhagen', CPT: 'Cape Town', CRL: 'Brussels Charleroi',
  CTA: 'Catania', DBV: 'Dubrovnik', DEL: 'Delhi', DFW: 'Dallas Fort Worth', DOH: 'Doha', DUB: 'Dublin',
  DUS: 'Düsseldorf', DXB: 'Dubai', EDI: 'Edinburgh', EMA: 'East Midlands', EWR: 'Newark', EXT: 'Exeter',
  FAO: 'Faro', FCO: 'Rome Fiumicino', FLR: 'Florence', FRA: 'Frankfurt', GLA: 'Glasgow', GVA: 'Geneva',
  HAM: 'Hamburg', HEL: 'Helsinki', HER: 'Heraklion', HKG: 'Hong Kong', HND: 'Tokyo Haneda', IBZ: 'Ibiza',
  IST: 'Istanbul', JFK: 'New York JFK', JNB: 'Johannesburg', KEF: 'Reykjavík Keflavík', KRK: 'Kraków',
  LAX: 'Los Angeles', LBA: 'Leeds Bradford', LCY: 'London City', LGA: 'New York LaGuardia',
  LGW: 'London Gatwick', LHR: 'London Heathrow', LIN: 'Milan Linate', LIS: 'Lisbon', LPA: 'Gran Canaria',
  LPL: 'Liverpool', LTN: 'London Luton', LYS: 'Lyon', MAD: 'Madrid', MAN: 'Manchester', MCO: 'Orlando',
  MEL: 'Melbourne', MIA: 'Miami', MLA: 'Malta', MRS: 'Marseille', MUC: 'Munich', MXP: 'Milan Malpensa',
  NAP: 'Naples', NCE: 'Nice', NCL: 'Newcastle', NRT: 'Tokyo Narita', OPO: 'Porto', ORD: "Chicago O'Hare",
  ORK: 'Cork', ORY: 'Paris Orly', OSL: 'Oslo', OTP: 'Bucharest', PMI: 'Palma de Mallorca', PMO: 'Palermo',
  PRG: 'Prague', PSA: 'Pisa', RAK: 'Marrakesh', SAW: 'Istanbul Sabiha Gökçen', SEA: 'Seattle',
  SEN: 'London Southend', SFO: 'San Francisco', SIN: 'Singapore Changi', SNN: 'Shannon', SOF: 'Sofia',
  SOU: 'Southampton', SPU: 'Split', STN: 'London Stansted', STR: 'Stuttgart', SVQ: 'Seville',
  SYD: 'Sydney', TFS: 'Tenerife South', TLS: 'Toulouse', TLV: 'Tel Aviv', TRN: 'Turin', VCE: 'Venice',
  VIE: 'Vienna', VLC: 'Valencia', WAW: 'Warsaw Chopin', YUL: 'Montréal', YVR: 'Vancouver',
  YYZ: 'Toronto Pearson', ZRH: 'Zurich',
};

export interface Airport {
  code: string;
  name: string;
}

export interface FlightInfo {
  /** e.g. "FR 1234" */
  flight: string;
  airline: string;
  /** Every airport in order: where it leaves from, any layovers or stopovers, where it lands */
  route: Airport[];
  from?: Airport;
  /** The final destination */
  to?: Airport;
  /** Public tracking page, no key needed */
  trackUrl: string;
}

const FLIGHT = /\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})\b/g;
// Airport codes joined by dashes: BOH-EDI, or BOH-AMS-EDI with a layover
const ROUTE = /\b[A-Z]{3}(?:\s?[-–]\s?[A-Z]{3})+\b/g;

/** Up to two known airports named in the text, in order; one after "from" leaves, one after "to" lands */
function byName(text: string): string[] {
  const found = Object.entries(AIRPORTS)
    // Case counts, so "a nice flight" or "split the bill" aren't Nice or Split
    .map(([code, name]) => ({ code, name, at: text.search(new RegExp(`\\b${name}\\b`)) }))
    .filter((a) => a.at >= 0)
    // Longest first at the same spot, so "Istanbul Sabiha Gökçen" isn't also "Istanbul"
    .sort((a, b) => a.at - b.at || b.name.length - a.name.length)
    .filter((a, i, all) => !all.slice(0, i).some((b) => a.at < b.at + b.name.length));
  const after = (word: string) => found.find((a) => new RegExp(`\\b${word}\\s+$`, 'i').test(text.slice(0, a.at)));
  const [from, to] = [after('from'), after('to')];
  const first = [from, ...found.filter((a) => a !== from && a !== to)].filter((a) => a !== undefined);
  return [...first.slice(0, to ? 1 : 2), ...(to ? [to] : [])].map((a) => a.code);
}

/** Finds a known airline's flight number, plus its airports, in the event's text */
export function findFlight(text: string): FlightInfo | null {
  // Lower-case codes only count next to the word "flight", so "dinner at 7" isn't Royal Air Maroc's AT 7
  const candidates = [...text.matchAll(FLIGHT)];
  if (/flight|✈/i.test(text)) candidates.push(...text.toUpperCase().matchAll(FLIGHT));
  const match = candidates.find((m) => AIRLINES[m[1]]);
  if (!match) return null;

  const [code, number] = [match[1], match[2]];
  // A dashed route of known airports wins (only it can say where the layovers are, and in which order);
  // else the first two known codes anywhere, e.g. in a booking email's text. All known, so "MON-FRI" is no route.
  const codes =
    [...text.matchAll(ROUTE)].map((m) => m[0].match(/[A-Z]{3}/g)!).find((codes) => codes.every((c) => AIRPORTS[c])) ??
    [...new Set(text.match(/\b[A-Z]{3}\b/g) ?? [])].filter((c) => AIRPORTS[c]).slice(0, 2);
  // No codes, e.g. "Flight to Edinburgh" at "Bournemouth Airport": the airports' names
  const names = codes.length > 1 ? [] : byName(text);
  const route = names.length > codes.length ? names : codes;
  const airports = route.map((c) => ({ code: c, name: AIRPORTS[c] }));
  // "Flight to Edinburgh": the one airport known is where it lands, not where it leaves
  const landsOnly =
    airports.length === 1 && new RegExp(`\\bto\\s+(${airports[0].code}|${airports[0].name})\\b`).test(text);

  return {
    flight: `${code} ${number}`,
    airline: AIRLINES[code],
    route: airports,
    from: landsOnly ? undefined : airports[0],
    to: landsOnly || airports.length > 1 ? airports[airports.length - 1] : undefined,
    trackUrl: `https://www.flightradar24.com/data/flights/${(code + number).toLowerCase()}`,
  };
}
