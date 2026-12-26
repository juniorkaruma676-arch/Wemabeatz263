-- Give the scheduled WEMABEATZ Worker the minimum database rights it needs.
GRANT SELECT ON TABLE public.beats TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.youtube_imports TO service_role;
GRANT SELECT, INSERT ON TABLE public.youtube_view_snapshots TO service_role;

-- Private monitoring history: API clients cannot read or write these records.
CREATE TABLE IF NOT EXISTS public.platform_health_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL DEFAULT now(),
  overall_status text NOT NULL CHECK (overall_status IN ('healthy','warning','critical')),
  checks jsonb NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0)
);

ALTER TABLE public.platform_health_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_health_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.platform_health_checks TO service_role;
CREATE INDEX IF NOT EXISTS platform_health_checks_checked_at_idx
  ON public.platform_health_checks (checked_at DESC);
