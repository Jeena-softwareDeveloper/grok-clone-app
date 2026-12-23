-- Default Pro copy: organizations start here. Admin-edited copy stays.
UPDATE "saas_plans"
SET description = 'Organizations, extra bots, and extra chats.'
WHERE id = 'pro'
  AND description = 'Fast everyday AI bots, web search, and routines.';
