// Countries for the company's address and where it is registered (James,
// 2026-11-30: "start with country dropdown with flags, the country code e.g.
// GBR and with a search"). Stored as the ISO 3166-1 alpha-2 code ("GB"); shown
// with its flag, its name and its alpha-3 code ("GBR"). The names come from the
// browser (Intl.DisplayNames), so they are in the language asked for and the
// list carries no name of its own.

import type { BusinessDocLanguage } from './types';

// alpha-2 + alpha-3, one pair per country (ISO 3166-1).
const PAIRS =
  'ADAND AEARE AFAFG AGATG AIAIA ALALB AMARM AOAGO AQATA ARARG ASASM ATAUT AUAUS AWABW AXALA AZAZE BABIH BBBRB BDBGD BEBEL ' +
  'BFBFA BGBGR BHBHR BIBDI BJBEN BLBLM BMBMU BNBRN BOBOL BQBES BRBRA BSBHS BTBTN BVBVT BWBWA BYBLR BZBLZ CACAN CCCCK CDCOD ' +
  'CFCAF CGCOG CHCHE CICIV CKCOK CLCHL CMCMR CNCHN COCOL CRCRI CUCUB CVCPV CWCUW CXCXR CYCYP CZCZE DEDEU DJDJI DKDNK DMDMA ' +
  'DODOM DZDZA ECECU EEEST EGEGY EHESH ERERI ESESP ETETH FIFIN FJFJI FKFLK FMFSM FOFRO FRFRA GAGAB GBGBR GDGRD GEGEO GFGUF ' +
  'GGGGY GHGHA GIGIB GLGRL GMGMB GNGIN GPGLP GQGNQ GRGRC GSSGS GTGTM GUGUM GWGNB GYGUY HKHKG HMHMD HNHND HRHRV HTHTI HUHUN ' +
  'IDIDN IEIRL ILISR IMIMN ININD IOIOT IQIRQ IRIRN ISISL ITITA JEJEY JMJAM JOJOR JPJPN KEKEN KGKGZ KHKHM KIKIR KMCOM KNKNA ' +
  'KPPRK KRKOR KWKWT KYCYM KZKAZ LALAO LBLBN LCLCA LILIE LKLKA LRLBR LSLSO LTLTU LULUX LVLVA LYLBY MAMAR MCMCO MDMDA MEMNE ' +
  'MFMAF MGMDG MHMHL MKMKD MLMLI MMMMR MNMNG MOMAC MPMNP MQMTQ MRMRT MSMSR MTMLT MUMUS MVMDV MWMWI MXMEX MYMYS MZMOZ NANAM ' +
  'NCNCL NENER NFNFK NGNGA NINIC NLNLD NONOR NPNPL NRNRU NUNIU NZNZL OMOMN PAPAN PEPER PFPYF PGPNG PHPHL PKPAK PLPOL PMSPM ' +
  'PNPCN PRPRI PSPSE PTPRT PWPLW PYPRY QAQAT REREU ROROU RSSRB RURUS RWRWA SASAU SBSLB SCSYC SDSDN SESWE SGSGP SHSHN SISVN ' +
  'SJSJM SKSVK SLSLE SMSMR SNSEN SOSOM SRSUR SSSSD STSTP SVSLV SXSXM SYSYR SZSWZ TCTCA TDTCD TFATF TGTGO THTHA TJTJK TKTKL ' +
  'TLTLS TMTKM TNTUN TOTON TRTUR TTTTO TVTUV TWTWN TZTZA UAUKR UGUGA UMUMI USUSA UYURY UZUZB VAVAT VCVCT VEVEN VGVGB VIVIR ' +
  'VNVNM VUVUT WFWLF WSWSM XKXXK YEYEM YTMYT ZAZAF ZMZMB ZWZWE';

const ALPHA3 = new Map<string, string>(PAIRS.split(' ').map((p) => [p.slice(0, 2), p.slice(2)]));

/** Every alpha-2 code. */
export const COUNTRY_CODES: string[] = [...ALPHA3.keys()];

export const isCountry = (code: string | undefined): code is string => !!code && ALPHA3.has(code);

/** "GBR" for "GB". */
export const alpha3 = (code: string) => ALPHA3.get(code) ?? code;

/** The flag emoji: two regional indicator letters. */
export const flagOf = (code: string) =>
  /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '';

const displayNames = new Map<string, Intl.DisplayNames | null>();
function namer(language: BusinessDocLanguage): Intl.DisplayNames | null {
  if (!displayNames.has(language)) {
    try {
      displayNames.set(language, new Intl.DisplayNames([language === 'fr' ? 'fr' : 'en-GB'], { type: 'region' }));
    } catch {
      displayNames.set(language, null);
    }
  }
  return displayNames.get(language) ?? null;
}

/** "United Kingdom", "Royaume-Uni". The code itself when the browser has no names. */
export function countryName(code: string, language: BusinessDocLanguage = 'en'): string {
  try {
    return namer(language)?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Accents, case and punctuation left out — how names are compared. */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** What people also write for some countries, so an old address line is recognised. */
const ALSO: Record<string, string[]> = {
  GB: ['uk', 'u k', 'great britain', 'britain', 'england', 'scotland', 'wales', 'northern ireland', 'royaume uni'],
  US: ['usa', 'u s a', 'united states of america', 'america', 'etats unis'],
  IE: ['eire', 'republic of ireland', 'irlande'],
  DE: ['deutschland', 'allemagne'],
  NL: ['holland', 'the netherlands', 'pays bas'],
  IN: ['bharat', 'inde'],
  ES: ['espana', 'espagne'],
  IT: ['italia', 'italie'],
  CH: ['schweiz', 'suisse', 'svizzera'],
  BE: ['belgie', 'belgique'],
  AE: ['uae'],
};

/**
 * The country a piece of text names — "United Kingdom", "France", "GBR",
 * "UK", "Royaume-Uni". Undefined when it names none.
 */
export function countryFromText(text: string): string | undefined {
  const t = plain(text);
  if (!t) return undefined;
  const upper = text.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(upper)) for (const [a2, a3] of ALPHA3) if (a3 === upper) return a2;
  if (/^[A-Z]{2}$/.test(upper) && ALPHA3.has(upper)) return upper;
  for (const code of COUNTRY_CODES) {
    if (plain(countryName(code, 'en')) === t || plain(countryName(code, 'fr')) === t) return code;
  }
  for (const [code, names] of Object.entries(ALSO)) if (names.includes(t)) return code;
  return undefined;
}

/** The searchable list: flag, name, alpha-3; sorted by name. */
export interface CountryOption {
  code: string;
  alpha3: string;
  name: string;
  flag: string;
}

export function countryOptions(language: BusinessDocLanguage = 'en'): CountryOption[] {
  return COUNTRY_CODES.map((code) => ({ code, alpha3: alpha3(code), name: countryName(code, language), flag: flagOf(code) })).sort((a, b) =>
    a.name.localeCompare(b.name, language),
  );
}

/** The options a search matches: by name (any word's start), alpha-2 or alpha-3. Exact codes first. */
export function searchCountries(options: CountryOption[], query: string): CountryOption[] {
  const q = plain(query);
  if (!q) return options;
  const exact = options.filter((o) => o.code.toLowerCase() === q || o.alpha3.toLowerCase() === q);
  const rest = options.filter((o) => !exact.includes(o) && (plain(o.name).startsWith(q) || plain(o.name).split(' ').some((w) => w.startsWith(q))));
  return [...exact, ...rest];
}

/** The EU's members: they share the VAT directive's wording and an EORI. */
export const EU = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']);

/** The browser's own country, as a starting point for a new company ("en-GB" → GB). */
export function browserCountry(): string | undefined {
  try {
    const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : [];
    for (const l of langs) {
      const region = l?.split(/[-_]/)[1]?.toUpperCase();
      if (region && isCountry(region)) return region;
    }
  } catch {
    /* no navigator */
  }
  return undefined;
}
