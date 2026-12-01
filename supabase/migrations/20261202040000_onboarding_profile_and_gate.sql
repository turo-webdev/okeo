-- Perfil de onboarding estructurado, WhatsApp del dueño y gate obligatorio de finalización

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_phone text;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS onboarding_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
