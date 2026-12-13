// The line a chat list shows for a "Chat with us" message: its text, or what
// it carries (a photo, a file, a product). The same as summary() in
// src/lib/chat-attach.ts (tests/chat-attach.test.mjs checks).
'use strict';

const KINDS = {image: '📷 Photo', video: '🎬 Video', audio: '🎵 Voice note'};

/**
 * @param {{text?: string, file?: {kind?: string, name?: string}, card?: {type?: string, name?: string}}} m
 * @return {string}
 */
function chatSummary(m) {
  const t = String((m && m.text) || '').trim();
  if (t) return t.slice(0, 140);
  const f = m && m.file;
  if (f && typeof f === 'object')
    return (KINDS[f.kind] || `📄 ${String(f.name || 'file')}`).slice(0, 140);
  const c = m && m.card;
  if (c && c.type === 'product') return `🛒 ${String(c.name || '')}`.slice(0, 140);
  if (c && c.type === 'promotions') return '🏷️ Promotions';
  return '';
}

module.exports = {chatSummary};
