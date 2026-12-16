-- Read-only preflight for a database administrator. Run against a single core database.
-- Return counts and record IDs only. Never print tokens, prompts or credential labels.
BEGIN READ ONLY;

WITH personal AS (
  SELECT org_id, id, key FROM core_integration_connections WHERE owner_id IS NOT NULL
)
SELECT p.org_id, p.key AS provider, count(DISTINCT p.id) AS reconnect_in_profile,
       count(DISTINCT s.id) AS subscriptions_to_review,
       count(DISTINCT a.id) AS definitions_to_review
FROM personal p
LEFT JOIN core_integration_subscriptions s ON s.org_id = p.org_id AND s.connection_id = p.id
LEFT JOIN core_automations a ON a.org_id = p.org_id
  AND strpos(a.definition::text, to_jsonb(p.id)::text) > 0
GROUP BY p.org_id, p.key ORDER BY p.org_id, p.key;

-- An exact JSON string match is a review candidate. Check the step and published version.
SELECT DISTINCT a.org_id, a.id AS automation, c.key AS provider
FROM core_automations a JOIN core_integration_connections c
  ON a.org_id = c.org_id AND c.owner_id IS NOT NULL
 AND strpos(a.definition::text, to_jsonb(c.id)::text) > 0
ORDER BY a.org_id, a.id;

SELECT org_id, 'MCP servers' AS kind, count(*) AS retained
FROM core_mcp_servers WHERE owner_id IS NOT NULL GROUP BY org_id
UNION ALL
SELECT org_id, 'member memories', count(*) FROM core_agent_memories
WHERE owner_kind = 'member' GROUP BY org_id
UNION ALL
SELECT org_id, 'member skills', count(*) FROM core_agent_skills
WHERE owner_kind = 'member' GROUP BY org_id
UNION ALL
SELECT org_id, 'chat candidates', count(*) FROM core_assistant_threads
WHERE NOT background AND acts_as IS NULL AND plugin IS NULL AND agent_key IS NULL GROUP BY org_id
ORDER BY org_id, kind;

ROLLBACK;
