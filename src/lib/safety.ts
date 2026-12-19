import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { OFFLINE_MESSAGE, isNetworkFailure } from './netguard';

/**
 * Reports and blocking. The rules are enforced by the database (20261219_reports_and_blocks.sql); this file
 * sends them and keeps the list of people I blocked, so the app can hide them straight away.
 */

export type ReportType = 'person' | 'direct_chat' | 'walk_chat' | 'post' | 'comment' | 'listing' | 'ai_answer';

export const REPORT_REASONS = [
  'Harassment or threats', 'Rough or unsafe with a dog', 'Theft or scam', 'Offensive or sexual content',
  'Fake account', 'No-show or very late', 'Spam', 'Something else',
];
export const AI_REASONS = ['Wrong or unsafe advice', 'Offensive', 'Something else'];

export const SAFETY_PHONE = '+260 574 800 304';
export const SAFETY_TEL = 'tel:+260574800304';
export const SAFETY_EMAIL = 'pawfleetapp@gmail.com';

let blocked: ReadonlySet<string> = new Set<string>();
let owner = '';
const listeners = new Set<() => void>();

function setBlocked(next: ReadonlySet<string>) {
  blocked = next;
  listeners.forEach(f => f());
}

export const isBlocked = (userId?: string | null): boolean => !!userId && blocked.has(userId);

export function onBlocksChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** People I blocked. Re-renders the screen when the list changes. */
export const useBlocks = (): ReadonlySet<string> => useSyncExternalStore(onBlocksChange, () => blocked);

/** Load my block list at sign-in, and clear it at sign-out so it never carries over to another account. */
export async function loadBlocks(userId?: string): Promise<void> {
  if (owner !== (userId ?? '')) {
    owner = userId ?? '';
    if (blocked.size) setBlocked(new Set());
  }
  if (!userId) return;
  const { data, error } = await supabase.from('user_blocks').select('blocked_id').eq('blocker_id', userId);
  if (error) { console.warn('blocks load:', error.message); return; }
  if (owner === userId && (data?.length || blocked.size)) setBlocked(new Set((data ?? []).map(r => r.blocked_id as string)));
}

function friendly(error: { code?: string; message?: string }): string {
  const m = error.message ?? '';
  if (isNetworkFailure(m)) return OFFLINE_MESSAGE;
  if (/PF_TOO_MANY_REPORTS/.test(m)) return `You've sent a lot of reports today. Please call or WhatsApp us on ${SAFETY_PHONE}.`;
  return `That didn't go through. Please try again, or call or WhatsApp us on ${SAFETY_PHONE}.`;
}

/** Returns an error message, or null once it is saved. */
export async function blockUser(myId: string, userId: string): Promise<string | null> {
  const { error } = await supabase.from('user_blocks').insert({ blocker_id: myId, blocked_id: userId });
  if (error && error.code !== '23505') {
    console.error('block:', error);
    return error.code === '42501' ? "This person can't be blocked. You can report them instead." : friendly(error);
  }
  setBlocked(new Set([...blocked, userId]));
  return null;
}

export async function unblockUser(myId: string, userId: string): Promise<string | null> {
  const { error } = await supabase.from('user_blocks').delete().eq('blocker_id', myId).eq('blocked_id', userId);
  if (error) { console.error('unblock:', error); return friendly(error); }
  const next = new Set(blocked);
  next.delete(userId);
  setBlocked(next);
  return null;
}

export interface NewReport {
  type: ReportType;
  reason: string;
  details?: string;
  userId?: string;
  contentId?: string;
  /** Only used for AI answers. For everything else the database copies the real content itself. */
  text?: string;
}

export async function sendReport(myId: string, r: NewReport): Promise<string | null> {
  const { error } = await supabase.from('user_reports').insert({
    reporter_id: myId, reported_user_id: r.userId ?? null, content_type: r.type, content_id: r.contentId ?? null,
    reason: r.reason, details: r.details?.trim().slice(0, 2000) || null,
    evidence: r.text ? { text: r.text } : null,
  });
  if (error) { console.error('report:', error); return friendly(error); }
  return null;
}
