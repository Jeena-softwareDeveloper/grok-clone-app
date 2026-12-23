-- Untouched first bots named Chief become Jeenu. Spawn-key bots stay findable by the previous release.
UPDATE "bots" AS bot
SET
  name = 'Jeenu',
  "spawnKey" = COALESCE(bot."spawnKey", 'onboarding:first')
WHERE bot.name = 'Chief'
  AND (
    bot."spawnKey" = 'onboarding:first'
    OR (
      bot."spawnKey" IS NULL
      AND bot.id = (
        SELECT first.id
        FROM "bots" AS first
        WHERE first."spaceId" = bot."spaceId"
        ORDER BY first."createdAt" ASC, first.id ASC
        LIMIT 1
      )
    )
  )
  AND (
    bot."spawnKey" IS NOT NULL
    OR NOT EXISTS (
      SELECT 1
      FROM "bots" AS keyed
      WHERE keyed."spaceId" = bot."spaceId"
        AND keyed."spawnKey" = 'onboarding:first'
    )
  );

-- Default hosted plan copy: Base is personal, Pro opens organizations. Admin-edited copy stays.
UPDATE "saas_plans"
SET
  description = 'Personal use. One bot and one chat.',
  features = '["One bot","One chat"]'::jsonb
WHERE id = 'base'
  AND (
    description IS NULL
    OR description = 'Base subscription. Credits can be added while this plan is active.'
  );

UPDATE "saas_plans"
SET description = 'Organizations, extra bots, and extra chats.'
WHERE id = 'pro'
  AND description = 'Fast everyday AI bots, web search, and routines.';

UPDATE "saas_plans"
SET features = '["Organizations, extra bots, and extra chats","Instant access to all hosted AI models","Automated routines and daily workflows","Shared bots across web, desktop and mobile"]'::jsonb
WHERE id = 'pro'
  AND features = '["Instant access to all hosted AI models","Automated routines and daily workflows","Shared bots across web, desktop and mobile"]'::jsonb;
