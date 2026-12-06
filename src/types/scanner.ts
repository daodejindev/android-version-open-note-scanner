export interface Point {
  x: number;
  y: number;
}

export type Quad = [Point, Point, Point, Point]; // TL, TR, BR, BL

export type StandardTagId =
  | 'rocket'
  | 'gift'
  | 'tv'
  | 'bell'
  | 'game'
  | 'star'
  | 'magnet';

export const STANDARD_TAG_IDS: StandardTagId[] = [
  'rocket',
  'gift',
  'tv',
  'bell',
  'game',
  'star',
  'magnet',
];

export type DocumentPageFormat = '0' | '1.4142' | '1.5455' | '1.2941' | '0.0001';

export interface AppSettings {
  matchAspect: boolean;
  documentPageFormat: DocumentPageFormat;
  customPageFormatWidth: number;
  customPageFormatHeight: number;
  savePng: boolean;
  bugRotate: boolean;
  storageFolder: string;
  customScanTopic: boolean;
  tags: Record<StandardTagId, string>;
}

export interface ScannedDoc {
  id: string;
  fileName: string;
  folder: string;
  format: 'jpg' | 'png';
  dataUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  createdAt: number;
  scanTopic?: string;
  tags: string[];
  userComment: string;
  qrCode?: string;
  colorMode: boolean;
  filterMode: boolean;
}

export type AppScreen = 'scanner' | 'gallery' | 'viewer' | 'settings';
