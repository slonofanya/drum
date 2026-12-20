declare module 'superdough' {
  export function setAudioContext(ctx: AudioContext): AudioContext;
  export function initAudio(options?: Record<string, unknown>): Promise<void>;
  export function registerSynthSounds(): void;
  export function superdough(value: Record<string, unknown>, t: number, hapDuration: number, cps?: number, cycle?: number): Promise<void>;
  export function samples(map: string | Record<string, unknown>, baseUrl?: string, options?: Record<string, unknown>): Promise<void>;
  export const soundMap: { get(): Record<string, unknown> };
  export function getSuperdoughAudioController(): { output: { destinationGain: GainNode | null } };
}
