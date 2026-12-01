-- Add immutable 6-char public_id and canonical "{slug}-{public_id}" slugs on organizations
ALTER TABLE public.organizations
	ADD COLUMN IF NOT EXISTS public_id text;

DO $$
DECLARE
	v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
	v_org record;
	v_candidate text;
	v_base text;
	v_i int;
	v_bytes bytea;
BEGIN
	FOR v_org IN
		SELECT id, name, slug
		FROM public.organizations
		WHERE public_id IS NULL
		ORDER BY created_at ASC
	LOOP
		LOOP
			v_bytes := decode(md5(gen_random_uuid()::text), 'hex');
			v_candidate := '';
			FOR v_i IN 0..5 LOOP
				v_candidate := v_candidate || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
			END LOOP;
			EXIT WHEN NOT EXISTS (
				SELECT 1 FROM public.organizations WHERE public_id = v_candidate
			);
		END LOOP;

		v_base := trim(both '-' from left(regexp_replace(lower(coalesce(nullif(v_org.slug, ''), v_org.name, 'espacio')), '[^a-z0-9]+', '-', 'g'), 32));
		IF v_base = '' THEN
			v_base := 'espacio';
		END IF;

		UPDATE public.organizations
		SET
			public_id = v_candidate,
			slug = CASE
				WHEN slug LIKE '%-' || v_candidate THEN slug
				ELSE v_base || '-' || v_candidate
			END
		WHERE id = v_org.id;
	END LOOP;
END;
$$;

ALTER TABLE public.organizations
	ALTER COLUMN public_id SET NOT NULL;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'organizations_public_id_key'
	) THEN
		ALTER TABLE public.organizations
			ADD CONSTRAINT organizations_public_id_key UNIQUE (public_id);
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'organizations_public_id_format_check'
	) THEN
		ALTER TABLE public.organizations
			ADD CONSTRAINT organizations_public_id_format_check CHECK (public_id ~ '^[a-z2-9]{6}$');
	END IF;
END;
$$;
