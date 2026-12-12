CREATE TABLE tool_photos (
    tool_id UUID PRIMARY KEY REFERENCES tools(id) ON DELETE CASCADE,
    webp    BYTEA NOT NULL CHECK (octet_length(webp) BETWEEN 1 AND 524288)
);
