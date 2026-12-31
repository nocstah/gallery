-- Kioku: photos pinned to the top of an album (synced from asset_metadata key 'kioku-album-pins').
CREATE TABLE IF NOT EXISTS remote_album_asset_pin (
  album_id BLOB NOT NULL,
  asset_id BLOB NOT NULL,
  pinned_at INTEGER NOT NULL,
  mark INTEGER NOT NULL,
  PRIMARY KEY (album_id, asset_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS remote_album_asset_pin_asset ON remote_album_asset_pin (asset_id);
