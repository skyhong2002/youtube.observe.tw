export interface TrendWindow {
  kind: 'video' | 'live';
  window?: string;
  group: string;
  from: string;
  to: string;
}

export interface TrendProgress {
  state: 'idle' | 'running' | 'ready' | 'failed' | 'offline' | 'limited';
  completed: number;
  total: number;
  revision: number;
}

export interface TrendAnalysis extends TrendWindow {
  revision: number;
  sources: { version: string; coverage: string; rule: string }[];
  unknownTerm: boolean;
}
