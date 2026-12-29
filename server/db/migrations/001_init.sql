-- Reference tables (exam sheets "Actual OD Calc" and "Structural Calc")
CREATE TABLE ref_pipe_od (
  pipe_size numeric PRIMARY KEY CHECK (pipe_size > 0),
  od_mm     numeric NOT NULL CHECK (od_mm > 0)
);
CREATE TABLE ref_structural (
  size_from    numeric PRIMARY KEY,
  size_to      numeric,                      -- NULL = no upper limit
  thickness_mm numeric NOT NULL CHECK (thickness_mm > 0),
  CHECK (size_to IS NULL OR size_to >= size_from)
);

CREATE TABLE app_user (
  username      text PRIMARY KEY,
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('editor', 'viewer'))
);

-- Inspection data: piping 1-n cml 1-n test_point 1-n thickness.
-- Calculated CML values are deliberately not stored: they are derived from the
-- line on every read, so they can never disagree with its current data.
CREATE TABLE piping (
  id                    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  line_number           text NOT NULL UNIQUE,
  location              text,
  from_location         text,
  to_location           text,
  drawing_number        text,
  service               text,
  material              text,
  inservice_date        date,
  pipe_size             numeric NOT NULL CHECK (pipe_size > 0),
  od_override           numeric CHECK (od_override > 0),   -- used only when pipe_size is not in ref_pipe_od
  original_thickness    numeric CHECK (original_thickness > 0),
  stress                numeric NOT NULL CHECK (stress > 0),
  joint_efficiency      numeric NOT NULL CHECK (joint_efficiency > 0 AND joint_efficiency <= 1),
  ca                    numeric CHECK (ca >= 0),
  design_life           integer CHECK (design_life > 0),
  design_pressure       numeric NOT NULL CHECK (design_pressure >= 0),
  operating_pressure    numeric CHECK (operating_pressure >= 0),
  design_temperature    numeric,
  operating_temperature numeric,
  created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL
);
CREATE TABLE cml (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  piping_id       integer NOT NULL REFERENCES piping ON DELETE CASCADE,
  cml_number      integer NOT NULL CHECK (cml_number > 0),
  cml_description text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL,
  UNIQUE (piping_id, cml_number)
);
CREATE TABLE test_point (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cml_id         integer NOT NULL REFERENCES cml ON DELETE CASCADE,
  tp_number      integer NOT NULL CHECK (tp_number > 0),
  tp_description integer CHECK (tp_description BETWEEN 0 AND 360),
  note           text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL,
  UNIQUE (cml_id, tp_number)
);
CREATE TABLE thickness (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_point_id    integer NOT NULL REFERENCES test_point ON DELETE CASCADE,
  inspection_date  date NOT NULL,
  actual_thickness numeric NOT NULL CHECK (actual_thickness > 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL,
  UNIQUE (test_point_id, inspection_date)
);

CREATE TABLE audit_log (
  id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at       timestamptz NOT NULL DEFAULT now(),
  username text NOT NULL,
  source   text NOT NULL CHECK (source IN ('web', 'import')),
  action   text NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  entity   text NOT NULL,
  label    text NOT NULL,
  line_number text NOT NULL,
  changes  jsonb NOT NULL
);
CREATE INDEX audit_log_line ON audit_log (line_number, id DESC);

-- Chatbot
CREATE TABLE document (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename    text NOT NULL UNIQUE,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  uploaded_by text NOT NULL
);
CREATE TABLE document_page (
  document_id integer NOT NULL REFERENCES document ON DELETE CASCADE,
  page_no     integer NOT NULL,
  content     text NOT NULL,
  PRIMARY KEY (document_id, page_no)
);
CREATE TABLE import_batch (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename   text NOT NULL,
  sheets     jsonb NOT NULL,
  options    jsonb NOT NULL DEFAULT '{}',
  status     text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'previewed', 'applied', 'cancelled')),
  result     jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL
);
CREATE TABLE chat_message (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username   text NOT NULL,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text NOT NULL,
  meta       jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_message_user ON chat_message (username, id);
