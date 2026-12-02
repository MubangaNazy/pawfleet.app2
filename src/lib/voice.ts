/**
 * Spoken directions using the phone's built-in text-to-speech. No account, no download, no cost.
 * Phones only allow speech after the user has tapped something, so call `primeVoice()` from the tap
 * that starts a walk.
 */

import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

const PREF_KEY = 'pawfleet_voice';
const native = (): boolean => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

export const voiceSupported = (): boolean =>
  native() || (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined');

export const getVoicePref = (): boolean => {
  try { return localStorage.getItem(PREF_KEY) !== 'off'; } catch { return true; }
};

export const setVoicePref = (on: boolean) => {
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  if (!on) stopSpeaking();
};

// ── Woman's or man's voice ─────────────────────────────────────────────────
// Phones name voices differently, so this looks for well-known names. Default: a woman's voice.
export type VoiceGender = 'female' | 'male';
const GENDER_KEY = 'pawfleet_voice_gender';
export const getVoiceGender = (): VoiceGender => {
  try { return localStorage.getItem(GENDER_KEY) === 'male' ? 'male' : 'female'; } catch { return 'female'; }
};
export const setVoiceGender = (g: VoiceGender) => {
  try { localStorage.setItem(GENDER_KEY, g); } catch { /* private mode */ }
  nativeVoiceIndex = undefined; // pick again
};

// Browser / iPhone voice names, and Google's Android voice codes (e.g. en-gb-x-gba = a woman's voice).
const FEMALE = /female|woman|samantha|victoria|karen|moira|tessa|serena|fiona|kate|susan|hazel|libby|sonia|zira|aria|jenny|natasha|catherine|martha|nicky|-x-(gba|gbc|gbg|sfg|tpc|tpf|iob|iog|aua|auc|cxx)/i;
const MALE = /\bmale\b|\bman\b|daniel|alex|fred|george|arthur|oliver|ryan|thomas|david|mark|guy|rishi|aaron|-x-(gbb|gbd|rjs|iol|iom|tpd|aub|aud)/i;

const rank = (v: { lang: string; name: string }, g: VoiceGender) => {
  const wanted = g === 'female' ? FEMALE : MALE, other = g === 'female' ? MALE : FEMALE;
  let r = 0;
  if (wanted.test(v.name)) r += 10;
  if (other.test(v.name)) r -= 10;
  if (/^en[-_](ZM|ZA|GB)/i.test(v.lang)) r += 3; else if (/^en/i.test(v.lang)) r += 1; else r -= 50;
  if (/network|online|enhanced|premium|natural/i.test(v.name)) r += 1; // better-sounding voices
  return r;
};

function pickVoice(): SpeechSynthesisVoice | null {
  const list = window.speechSynthesis.getVoices();
  if (!list.length) return null;
  const g = getVoiceGender();
  return [...list].sort((a, b) => rank(b, g) - rank(a, g))[0] ?? null;
}

// Android / native: the plugin takes the voice's position in its list.
let nativeVoiceIndex: number | undefined | null; // undefined = not looked up yet, null = none suitable
let nativeVoiceMatched = false;
async function nativeVoice(): Promise<number | undefined> {
  if (nativeVoiceIndex !== undefined) return nativeVoiceIndex ?? undefined;
  try {
    const { voices } = await TextToSpeech.getSupportedVoices();
    const g = getVoiceGender();
    let best = -1, bestRank = -Infinity;
    voices.forEach((v, i) => { const r = rank({ lang: v.lang, name: `${v.name} ${v.voiceURI ?? ''}` }, g); if (r > bestRank) { best = i; bestRank = r; } });
    nativeVoiceMatched = bestRank >= 10;
    nativeVoiceIndex = best >= 0 && bestRank > -50 ? best : null;
  } catch { nativeVoiceIndex = null; }
  return nativeVoiceIndex ?? undefined;
}

/** Say something now. By default it cuts off whatever was being said, so directions never queue up late. */
export function speak(text: string, opts: { interrupt?: boolean } = {}) {
  if (!voiceSupported() || !text) return;
  if (native()) {
    // The phone's own speech engine keeps working with the screen off; the browser one does not.
    nativeVoice().then(voice => {
      // If the phone has no voice we can recognise, nudge the pitch so it still sounds closer to the choice.
      const pitch = nativeVoiceMatched ? 1.0 : getVoiceGender() === 'female' ? 1.2 : 0.9;
      return TextToSpeech.speak({ text, lang: 'en-GB', rate: 1.0, pitch, volume: 1.0, category: 'ambient', queueStrategy: opts.interrupt === false ? 1 : 0, ...(voice != null ? { voice } : {}) });
    }).catch(() => {});
    return;
  }
  try {
    const synth = window.speechSynthesis;
    if (opts.interrupt !== false) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'en-GB'; }
    const g = getVoiceGender();
    const matched = !!v && (g === 'female' ? FEMALE : MALE).test(v.name);
    u.pitch = matched ? 1 : g === 'female' ? 1.2 : 0.9;
    u.rate = 0.98;
    u.volume = 1;
    synth.speak(u);
  } catch { /* speech blocked or unavailable */ }
}

export function stopSpeaking() {
  if (!voiceSupported()) return;
  if (native()) { TextToSpeech.stop().catch(() => {}); return; }
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

/** Unlock speech from inside a tap handler. */
export function primeVoice(text = 'Voice directions on') {
  speak(text);
}
