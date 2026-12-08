
CREATE TABLE IF NOT EXISTS background_sync_authorizations (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL,
    tienda_id TEXT NOT NULL,
    session_version INTEGER NOT NULL,
    creado_en INTEGER NOT NULL,
    expira_en INTEGER NOT NULL,
    revocado_en INTEGER DEFAULT NULL,

    FOREIGN KEY (usuario_id)
        REFERENCES usuarios(id)
        ON DELETE CASCADE,

    CHECK (expira_en > creado_en)
);

CREATE INDEX IF NOT EXISTS idx_bg_sync_usuario
ON background_sync_authorizations(usuario_id);

CREATE INDEX IF NOT EXISTS idx_bg_sync_expiracion
ON background_sync_authorizations(expira_en);
