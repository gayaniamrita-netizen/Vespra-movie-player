export interface ScreenTourItem {
  id: string;
  title: string;
  description: string;
  image: string;
  alt: string;
}

export interface LibrarySampleItem {
  id: string;
  filename: string;
  title: string;
  meta: string;
  artClass: string;
}

export interface SubtitleSample {
  id: string;
  language: string;
  original: string;
  translated: string;
  langCode: string;
  note: string;
}

export interface CouchTitle {
  id: string;
  kicker: string;
  title: string;
  artClass: string;
  runtime: string;
}

export interface WatchHistoryEntry {
  id: string;
  title: string;
  detail: string;
  status: string;
  done: boolean;
  artClass: string;
}

export interface QuietPromise {
  title: string;
  body: string;
}

export const REVEAL_SHOTS = [
  {
    src: '/src/assets/images/vespera_home_resume_1797066699430.jpg',
    alt: 'Vespera Home screen with The Atlantic Curse ready to resume and Continue Watching shelves',
  },
  {
    src: '/src/assets/images/vespera_home_rows_1797066699404.jpg',
    alt: 'Vespera Home screen with organized rows of films and series',
  },
] as const;

export const LOOK_SCREENS: ScreenTourItem[] = [
  {
    id: 'shelves',
    title: 'Your shelves, sorted',
    description:
      'Rows build themselves from your files: highly rated, not watched yet, by genre, 4K and HDR.',
    image: '/src/assets/images/vespera_home_rows_1797066699404.jpg',
    alt: 'Home: rows of films and shows from the library, highly rated, not watched yet and by genre',
  },
  {
    id: 'episodes',
    title: 'Every episode in its place',
    description:
      'Seasons, stills and plots, with the quality of every file at a glance.',
    image: '/src/assets/images/vespera_show_page_1797066700758.jpg',
    alt: 'A show page: its season with every episode, stills, plot and the quality of each file',
  },
  {
    id: 'films',
    title: 'Films beyond your shelves',
    description:
      "Browse by genre, decade and rating, and see at once what's already yours.",
    image: '/src/assets/images/vespera_movies_grid_1797066701406.jpg',
    alt: 'Browsing films: a grid of posters with ratings, the ones already in the library marked',
  },
  {
    id: 'shows',
    title: 'The next series to start',
    description:
      'The same for shows, best-rated first, with the ones you have marked.',
    image: '/src/assets/images/vespera_shows_grid_1797066700331.jpg',
    alt: 'Browsing shows: the best-rated series filtered by rating, with library titles marked',
  },
];

export const STATS_SCREENSHOT = '/src/assets/images/vespera_stats_view_1797066702392.jpg';

export const SUPPORTED_FORMATS = [
  '4K',
  'HDR10',
  'HDR10+',
  'Dolby Vision',
  'Dolby Atmos',
  'DTS-HD MA',
  'TrueHD',
  'HEVC 10-bit',
  'AV1',
  'H.264',
  'VP9',
  'MKV',
  'MP4',
  'AVI',
  'FLAC',
  'AAC 5.1',
  'SRT',
  'ASS',
  'PGS',
  'Multi-audio',
] as const;

export const LIBRARY_SAMPLES: LibrarySampleItem[] = [
  {
    id: 'tide',
    filename: 'The.Long.Tide.2024.1080p.WEB-DL.x265-GRP.mkv',
    title: 'The Long Tide',
    meta: '2024',
    artClass: 'art-tide',
  },
  {
    id: 'rain',
    filename: 'www.site.cz - Kandy Rain (2023) HDRip.mp4',
    title: 'Kandy Rain',
    meta: '2023',
    artClass: 'art-rain',
  },
  {
    id: 'orchard',
    filename: 'neon_orchard_s01e04_final_FINAL.mkv',
    title: 'Neon Orchard',
    meta: 'Season 1, episode 4',
    artClass: 'art-orchard',
  },
  {
    id: 'harbour',
    filename: 'Ninthharbour.2160p.DV.Atmos.mkv',
    title: 'Ninth Harbour',
    meta: '4K Dolby Vision',
    artClass: 'art-harbour',
  },
];

export const SUBTITLE_SAMPLES: SubtitleSample[] = [
  {
    id: 'si',
    language: 'Sinhala',
    original: 'Are you coming home tonight?',
    translated: 'ඔයා අද රෑ ගෙදර එනවද?',
    langCode: 'si',
    note: 'Translated into Sinhala · timing kept to the frame',
  },
  {
    id: 'ja',
    language: 'Japanese',
    original: 'Are you coming home tonight?',
    translated: '今夜は家に帰ってきますか？',
    langCode: 'ja',
    note: 'Translated into Japanese · timing kept to the frame',
  },
  {
    id: 'fr',
    language: 'French',
    original: 'Are you coming home tonight?',
    translated: 'Tu rentres à la maison ce soir ?',
    langCode: 'fr',
    note: 'Translated into French · timing kept to the frame',
  },
  {
    id: 'es',
    language: 'Spanish',
    original: 'Are you coming home tonight?',
    translated: '¿Vuelves a casa esta noche?',
    langCode: 'es',
    note: 'Translated into Spanish · timing kept to the frame',
  },
];

export const COUCH_TITLES: CouchTitle[] = [
  {
    id: 'ember',
    kicker: 'Tonight',
    title: 'Ember Line',
    artClass: 'art-ember',
    runtime: '1h 58m · 4K HDR10',
  },
  {
    id: 'tide',
    kicker: 'Up next',
    title: 'The Long Tide',
    artClass: 'art-tide',
    runtime: '1h 54m · Dolby Vision',
  },
  {
    id: 'moons',
    kicker: 'Queued',
    title: 'Two Moons Over Galle',
    artClass: 'art-moons',
    runtime: '2h 11m · Atmos',
  },
];

export const WATCH_HISTORY: WatchHistoryEntry[] = [
  {
    id: 'wh1',
    title: 'The Long Tide',
    detail: '9:10 PM – 11:14 PM',
    status: 'Finished',
    done: true,
    artClass: 'art-tide',
  },
  {
    id: 'wh2',
    title: 'Neon Orchard',
    detail: 'S1 E4 · 8:12 PM – 8:55 PM',
    status: '43 min',
    done: false,
    artClass: 'art-orchard',
  },
];

export const QUIET_PROMISES: QuietPromise[] = [
  {
    title: 'Updates itself',
    body: 'New versions download in the background and install when you close the app. No setup screens, ever.',
  },
  {
    title: 'Your files stay yours',
    body: 'Your library and file paths never leave the PC. Only titles Vespera recognises sync between your PCs.',
  },
  {
    title: 'No ads, no feeds',
    body: 'Nothing is pushed at you. Home is your own films, where you left them.',
  },
];

export const FEATURE_TABS = [
  {
    id: 'library',
    title: 'A library that sorts itself',
    summary:
      'Messy file names, renamed folders and whole drives. Vespera recognises what each file is and keeps it recognised.',
  },
  {
    id: 'player',
    title: 'A player that plays anything',
    summary:
      '4K, HDR, Dolby Vision and Atmos, with hardware decoding and thumbnails on the seek bar.',
  },
  {
    id: 'subs',
    title: 'Subtitles in your language',
    summary:
      'Found next to the video or online, and translated into Sinhala or any other language for free.',
  },
  {
    id: 'couch',
    title: 'Built for the couch',
    summary:
      'Arrow keys and game controllers move around everything. An opening title card, a pause screen, a proper ending.',
  },
  {
    id: 'stats',
    title: 'Every night remembered',
    summary:
      'A watch history of every evening: what, when and for how long. Stats add it up, on every PC you sign in on.',
  },
] as const;

export type FeatureTabId = (typeof FEATURE_TABS)[number]['id'];
