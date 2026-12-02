
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    creado_en INTEGER NOT NULL,
    expira_en INTEGER NOT NULL,
    usado_en INTEGER
);

CREATE INDEX IF NOT EXISTS idx_reset_usuario
ON password_reset_tokens(usuario_id);

CREATE INDEX IF NOT EXISTS idx_reset_expiracion
ON password_reset_tokens(expira_en);

ALTER TABLE usuarios
ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
