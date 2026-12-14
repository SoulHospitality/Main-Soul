// The chat classifications. The database check (migration 195) must list the same keys.
const CHAT_TYPES = [
  'unknown', 'sales_lead', 'existing_guest', 'owner', 'broker', 'complaint', 'supplier',
  'influencer', 'collaboration', 'hr', 'spam', 'other',
];

// What the AI may pick (everything except "unknown").
const AI_CHAT_TYPES = CHAT_TYPES.filter((t) => t !== 'unknown');

module.exports = { CHAT_TYPES, AI_CHAT_TYPES };
