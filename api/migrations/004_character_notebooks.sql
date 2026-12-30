CREATE TABLE IF NOT EXISTS character_notebook_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('page', 'card')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 50000),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN -100000 AND 100000),
  x integer NOT NULL DEFAULT 0 CHECK (x BETWEEN -10000 AND 10000),
  y integer NOT NULL DEFAULT 0 CHECK (y BETWEEN -10000 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT character_notebook_character_owner_fk
    FOREIGN KEY (character_id, owner_id) REFERENCES characters(id, owner_id) ON DELETE CASCADE,
  CONSTRAINT character_notebook_item_share_key UNIQUE (id, character_id, owner_id)
);
CREATE INDEX IF NOT EXISTS character_notebook_items_owner_order_idx
  ON character_notebook_items(owner_id, character_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS character_notebook_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('notebook', 'page')),
  note_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT character_notebook_share_owner_fk
    FOREIGN KEY (character_id, owner_id) REFERENCES characters(id, owner_id) ON DELETE CASCADE,
  CONSTRAINT character_notebook_share_note_fk
    FOREIGN KEY (note_id, character_id, owner_id)
    REFERENCES character_notebook_items(id, character_id, owner_id) ON DELETE CASCADE,
  CONSTRAINT character_notebook_share_scope_check
    CHECK ((scope = 'notebook' AND note_id IS NULL) OR (scope = 'page' AND note_id IS NOT NULL)),
  CONSTRAINT character_notebook_share_not_self_check CHECK (recipient_id <> owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS character_notebook_shares_notebook_unique_idx
  ON character_notebook_shares(character_id, recipient_id) WHERE scope = 'notebook';
CREATE UNIQUE INDEX IF NOT EXISTS character_notebook_shares_page_unique_idx
  ON character_notebook_shares(note_id, recipient_id) WHERE scope = 'page';
CREATE INDEX IF NOT EXISTS character_notebook_shares_recipient_idx
  ON character_notebook_shares(recipient_id, created_at DESC);

INSERT INTO character_notebook_items(character_id, owner_id, kind, title, content, sort_order, x, y, created_at, updated_at)
SELECT legacy.character_id, legacy.owner_id, 'page', 'Anotações importadas', legacy.text, 0, 0, 0,
       legacy.updated_at, legacy.updated_at
  FROM private_notes legacy
 WHERE char_length(btrim(legacy.text)) > 0;
