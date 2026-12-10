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

export type ExportFormat = 'pdf' | 'jpeg' | 'png';

export interface AppSettings {
  autoDetectBorders: boolean;
  autoCapture: boolean;
  sharpenFilter: boolean;
  lowLightFilter: boolean;
  matchAspect: boolean;
  documentPageFormat: DocumentPageFormat;
  customPageFormatWidth: number;
  customPageFormatHeight: number;
  exportFormat: ExportFormat;
  savePng: boolean;
  bugRotate: boolean;
  storageFolder: string;
  customScanTopic: boolean;
  tags: Record<StandardTagId, string>;
}

export interface ScannedPage {
  id: string;
  format: 'jpg' | 'png';
  dataUrl: string;
  originalDataUrl?: string;
  sourceQuad?: Quad | null;
  thumbnailUrl: string;
  width: number;
  height: number;
  colorMode: boolean;
  qrCode?: string;
}

export interface ScannedDoc {
  id: string;
  fileName: string;
  folder: string;
  format: 'pdf' | 'jpg' | 'png';
  pdfDataUrl?: string;
  pages: ScannedPage[];
  dataUrl: string;
  originalDataUrl?: string;
  sourceQuad?: Quad | null;
  thumbnailUrl: string;
  width: number;
  height: number;
  createdAt: number;
  scanTopic?: string;
  batchId?: string;
  pageNumber?: number;
  totalPages?: number;
  tags: string[];
  userComment: string;
  qrCode?: string;
  colorMode: boolean;
}

export type AppScreen = 'scanner' | 'gallery' | 'viewer' | 'edit' | 'settings';
