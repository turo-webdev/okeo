CREATE TABLE IF NOT EXISTS public.waitlist_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name text NOT NULL,
  business_name text NOT NULL,
  whatsapp text NOT NULL,
  email text NOT NULL,
  favorite_network text NOT NULL,
  source text NOT NULL DEFAULT 'landing',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'invited', 'converted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS waitlist_entries_email_lower_idx
  ON public.waitlist_entries (lower(email));

CREATE INDEX IF NOT EXISTS waitlist_entries_created_at_idx
  ON public.waitlist_entries (created_at DESC);

CREATE INDEX IF NOT EXISTS waitlist_entries_favorite_network_idx
  ON public.waitlist_entries (favorite_network);

ALTER TABLE public.waitlist_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.waitlist_entries FROM PUBLIC, anon, authenticated;
