-- Aggregate in PostgreSQL instead of transferring conversations/deals/the usage ledger to the worker.
-- SECURITY INVOKER retains RLS; the explicit membership check rejects unauthorized org IDs.
CREATE OR REPLACE FUNCTION public.get_ai_roi_metrics_rpc(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_org_member(p_org_id, 'viewer') THEN
    RAISE EXCEPTION 'Workspace access denied' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH period AS (
      SELECT period_start, period_end FROM public.org_usage_periods
      WHERE organization_id = p_org_id AND period_start <= now() AND period_end > now()
      ORDER BY period_start DESC LIMIT 1
    ), ai_convs AS MATERIALIZED (
      SELECT id, contact_id, ai_paused, ai_pause_source, followup_count,
        followup_sent_at, last_inbound_at, origin_type
      FROM public.conversations WHERE organization_id = p_org_id AND ai_reply_count > 0
    ), contact_first AS (
      SELECT DISTINCT ON (contact_id) contact_id, origin_type FROM ai_convs ORDER BY contact_id, id
    ), touched_deals AS (
      SELECT greatest(coalesce(d.value_cents, 0), 0) AS value_cents,
        coalesce(by_conv.origin_type, by_contact.origin_type, 'direct') AS origin_type,
        coalesce(s.is_terminal, false) AS terminal,
        coalesce(s.is_terminal AND CASE
          WHEN s.terminal_outcome = 'won' THEN true
          WHEN s.terminal_outcome = 'lost' THEN false
          ELSE lower(s.slug) IN ('won', 'ganado', 'cliente', 'closed_won')
            OR lower(s.name) LIKE '%ganad%' OR lower(s.name) LIKE '%cliente%'
        END, false) AS won
      FROM public.deals d
      LEFT JOIN ai_convs by_conv ON by_conv.id = d.conversation_id
      LEFT JOIN contact_first by_contact ON by_contact.contact_id = d.contact_id
      LEFT JOIN public.pipeline_stages s ON s.id = d.stage_id AND s.organization_id = p_org_id
      WHERE d.organization_id = p_org_id AND (by_conv.id IS NOT NULL OR by_contact.contact_id IS NOT NULL)
    ), conv_stats AS (
      SELECT count(*) AS total, count(*) FILTER (WHERE ai_paused) AS handoffs,
        count(*) FILTER (WHERE followup_count > 0) AS followups,
        count(*) FILTER (WHERE followup_count > 0 AND
          (followup_sent_at IS NULL OR last_inbound_at > followup_sent_at)) AS recovered
      FROM ai_convs
    ), deal_stats AS (
      SELECT coalesce(sum(value_cents) FILTER (WHERE NOT terminal), 0) AS open_value,
        count(*) FILTER (WHERE won) AS won_count,
        coalesce(sum(value_cents) FILTER (WHERE won), 0) AS won_value FROM touched_deals
    ), handoff_sources AS (
      SELECT coalesce(ai_pause_source, 'manual_human') AS source, count(*) AS total
      FROM ai_convs WHERE ai_paused GROUP BY 1
    ), usage AS (
      SELECT agent_role, sum(greatest(billable_units, 0)) AS total
      FROM public.ai_usage_ledger, period
      WHERE organization_id = p_org_id AND created_at >= period.period_start
        AND created_at < period.period_end AND billable_units > 0
      GROUP BY agent_role
    ), origin_stats AS (
      SELECT o.origin, o.position,
        (SELECT count(*) FROM ai_convs c WHERE c.origin_type = o.origin) AS conversations,
        (SELECT count(*) FROM touched_deals d WHERE d.origin_type = o.origin AND d.won) AS won_count,
        (SELECT coalesce(sum(value_cents), 0) FROM touched_deals d WHERE d.origin_type = o.origin AND d.won) AS won_value
      FROM (VALUES ('ad', 1), ('comment', 2), ('post', 3), ('direct', 4)) o(origin, position)
    )
    SELECT jsonb_build_object(
      'periodStart', (SELECT period_start FROM period), 'periodEnd', (SELECT period_end FROM period),
      'metrics', jsonb_build_object(
        'currency', coalesce((SELECT currency FROM public.organizations WHERE id = p_org_id), 'MXN'),
        'totalAiConversations', c.total, 'aiResolvedCount', c.total - c.handoffs,
        'aiResolutionRatePct', CASE WHEN c.total > 0 THEN round((c.total - c.handoffs) * 100.0 / c.total) ELSE 0 END,
        'handoffCount', c.handoffs,
        'handoffBySource', coalesce((SELECT jsonb_object_agg(source, total) FROM handoff_sources), '{}'::jsonb),
        'followupsSentCount', c.followups, 'followupsRecoveredCount', c.recovered,
        'aiTouchedOpenPipelineCents', d.open_value,
        'aiTouchedWonDealsCount', d.won_count, 'aiTouchedWonRevenueCents', d.won_value,
        'originBreakdown', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'originType', origin, 'conversationsCount', conversations,
          'wonDealsCount', won_count, 'wonRevenueCents', won_value
        ) ORDER BY position) FROM origin_stats WHERE conversations > 0 OR won_count > 0), '[]'::jsonb),
        'usageByAgent', jsonb_build_object(
          'kindred', coalesce((SELECT sum(total) FROM usage WHERE agent_role NOT IN ('pebble', 'nook', 'reach')), 0),
          'pebble', coalesce((SELECT total FROM usage WHERE agent_role = 'pebble'), 0),
          'nook', coalesce((SELECT total FROM usage WHERE agent_role = 'nook'), 0),
          'reach', coalesce((SELECT total FROM usage WHERE agent_role = 'reach'), 0)
        )
      )
    ) FROM conv_stats c CROSS JOIN deal_stats d
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_ai_roi_metrics_rpc(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ai_roi_metrics_rpc(uuid) TO authenticated, service_role;
