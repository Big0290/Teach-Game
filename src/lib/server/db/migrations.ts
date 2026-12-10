import type { Pool } from 'pg';

const MIGRATION_LOCK_KEY = 74829104;

type Migration = {
	version: number;
	name: string;
	sql: string;
};

const migrations: Migration[] = [
	{
		version: 1,
		name: 'init_studio_schema',
		sql: `
			CREATE TABLE IF NOT EXISTS generation_runs (
				id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
				mode text NOT NULL CHECK (mode IN ('eclair', 'phrase', 'bluff', 'taboo')),
				topic text NOT NULL DEFAULT '',
				instructions text NOT NULL DEFAULT '',
				category text NOT NULL CHECK (category IN ('plans', 'food', 'school', 'out', 'idioms')),
				difficulty smallint CHECK (difficulty IS NULL OR difficulty BETWEEN 1 AND 3),
				model text NOT NULL DEFAULT '',
				requested_count integer NOT NULL DEFAULT 0,
				drafted_count integer NOT NULL DEFAULT 0,
				accepted_count integer NOT NULL DEFAULT 0,
				created_at timestamptz NOT NULL DEFAULT now()
			);

			CREATE TABLE IF NOT EXISTS cards (
				id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
				external_key text UNIQUE,
				mode text NOT NULL CHECK (mode IN ('eclair', 'phrase', 'bluff', 'taboo')),
				status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected', 'archived')),
				source text NOT NULL DEFAULT 'manual' CHECK (source IN ('house', 'manual', 'ai_studio', 'ai_live')),
				category text NOT NULL CHECK (category IN ('plans', 'food', 'school', 'out', 'idioms')),
				difficulty smallint NOT NULL DEFAULT 1 CHECK (difficulty BETWEEN 1 AND 3),
				english_prompt text NOT NULL,
				french_target text NOT NULL,
				pronunciation_note text,
				payload jsonb NOT NULL DEFAULT '{}'::jsonb,
				editor_notes text,
				ai_verified boolean NOT NULL DEFAULT false,
				generation_run_id bigint REFERENCES generation_runs(id) ON DELETE SET NULL,
				approved_at timestamptz,
				created_at timestamptz NOT NULL DEFAULT now(),
				updated_at timestamptz NOT NULL DEFAULT now()
			);

			CREATE INDEX IF NOT EXISTS idx_cards_play_pool
				ON cards (mode, category)
				WHERE status = 'approved';

			CREATE INDEX IF NOT EXISTS idx_cards_studio_filter
				ON cards (mode, status, updated_at DESC);

			CREATE INDEX IF NOT EXISTS idx_cards_generation_run_id
				ON cards (generation_run_id)
				WHERE generation_run_id IS NOT NULL;
		`
	},
	{
		version: 2,
		name: 'audio_assets_catalog',
		sql: `
			CREATE TABLE IF NOT EXISTS audio_assets (
				asset_key text PRIMARY KEY,
				kind text NOT NULL CHECK (kind IN ('sfx', 'music')),
				prompt text NOT NULL,
				duration_seconds real,
				prompt_influence real,
				model text NOT NULL DEFAULT '',
				updated_at timestamptz NOT NULL DEFAULT now()
			);
		`
	},
	{
		version: 3,
		name: 'named_card_decks',
		sql: `
			CREATE TABLE IF NOT EXISTS decks (
				id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
				slug text UNIQUE,
				name text NOT NULL,
				description text NOT NULL DEFAULT '',
				created_at timestamptz NOT NULL DEFAULT now(),
				updated_at timestamptz NOT NULL DEFAULT now()
			);

			ALTER TABLE cards
				ADD COLUMN IF NOT EXISTS deck_id bigint REFERENCES decks(id) ON DELETE SET NULL;

			CREATE INDEX IF NOT EXISTS idx_cards_deck_id
				ON cards (deck_id)
				WHERE deck_id IS NOT NULL;

			CREATE INDEX IF NOT EXISTS idx_cards_play_deck
				ON cards (deck_id, mode, category)
				WHERE status = 'approved' AND deck_id IS NOT NULL;

			INSERT INTO decks (slug, name, description)
			VALUES ('house-deck', 'House Deck', 'Built-in Canadian French starter pack.')
			ON CONFLICT (slug) DO NOTHING;

			UPDATE cards
			SET deck_id = (SELECT id FROM decks WHERE slug = 'house-deck' LIMIT 1)
			WHERE source = 'house' AND deck_id IS NULL;
		`
	},
	{
		version: 4,
		name: 'expanded_custom_categories',
		sql: `
			CREATE TABLE IF NOT EXISTS categories (
				slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
				label text NOT NULL,
				built_in boolean NOT NULL DEFAULT false,
				sort_order integer NOT NULL DEFAULT 100,
				created_at timestamptz NOT NULL DEFAULT now()
			);

			INSERT INTO categories (slug, label, built_in, sort_order) VALUES
				('plans', 'Plans & Hangouts', true, 10),
				('food', 'Food & Cafés', true, 20),
				('school', 'School & Work', true, 30),
				('out', 'Going Out', true, 40),
				('idioms', 'Idioms & Slang', true, 50),
				('travel', 'Travel & Transit', true, 60),
				('winter', 'Winter & Weather', true, 70),
				('sports', 'Sports & Hockey', true, 80),
				('tech', 'Tech & Gaming', true, 90),
				('family', 'Home & Family', true, 100),
				('emotions', 'Feelings & Reactions', true, 110),
				('culture', 'Québec Culture', true, 120)
			ON CONFLICT (slug) DO NOTHING;

			DO $$
			DECLARE
				r record;
			BEGIN
				FOR r IN
					SELECT conname, conrelid::regclass AS tbl
					FROM pg_constraint
					WHERE contype = 'c'
						AND conrelid IN ('cards'::regclass, 'generation_runs'::regclass)
						AND pg_get_constraintdef(oid) ILIKE '%category%'
				LOOP
					EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
				END LOOP;
			END $$;

			DO $$
			BEGIN
				IF NOT EXISTS (
					SELECT 1 FROM pg_constraint WHERE conname = 'cards_category_slug_check'
				) THEN
					ALTER TABLE cards
						ADD CONSTRAINT cards_category_slug_check
						CHECK (category ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
				END IF;
				IF NOT EXISTS (
					SELECT 1 FROM pg_constraint WHERE conname = 'generation_runs_category_slug_check'
				) THEN
					ALTER TABLE generation_runs
						ADD CONSTRAINT generation_runs_category_slug_check
						CHECK (category ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
				END IF;
			END $$;
		`
	},
	{
		version: 5,
		name: 'expanded_game_modes',
		sql: `
			DO $$
			DECLARE
				r record;
			BEGIN
				FOR r IN
					SELECT conname, conrelid::regclass AS tbl
					FROM pg_constraint
					WHERE contype = 'c'
						AND conrelid IN ('cards'::regclass, 'generation_runs'::regclass)
						AND pg_get_constraintdef(oid) ILIKE '%mode%'
				LOOP
					EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
				END LOOP;
			END $$;

			DO $$
			BEGIN
				IF NOT EXISTS (
					SELECT 1 FROM pg_constraint WHERE conname = 'cards_mode_check'
				) THEN
					ALTER TABLE cards
						ADD CONSTRAINT cards_mode_check
						CHECK (mode IN ('eclair', 'phrase', 'bluff', 'taboo', 'imposter', 'scattergories'));
				END IF;
				IF NOT EXISTS (
					SELECT 1 FROM pg_constraint WHERE conname = 'generation_runs_mode_check'
				) THEN
					ALTER TABLE generation_runs
						ADD CONSTRAINT generation_runs_mode_check
						CHECK (mode IN ('eclair', 'phrase', 'bluff', 'taboo', 'imposter', 'scattergories'));
				END IF;
			END $$;
		`
	}
];

export async function runMigrations(pool: Pool): Promise<void> {
	const client = await pool.connect();
	try {
		await client.query('BEGIN');
		await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
		await client.query(`
			CREATE TABLE IF NOT EXISTS schema_migrations (
				version integer PRIMARY KEY,
				name text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now()
			);
		`);
		const { rows } = await client.query<{ version: number }>(
			'SELECT version FROM schema_migrations'
		);
		const applied = new Set(rows.map((row) => row.version));
		for (const migration of migrations) {
			if (applied.has(migration.version)) continue;
			await client.query(migration.sql);
			await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [
				migration.version,
				migration.name
			]);
		}
		await client.query('COMMIT');
	} catch (err) {
		await client.query('ROLLBACK');
		throw err;
	} finally {
		client.release();
	}
}
