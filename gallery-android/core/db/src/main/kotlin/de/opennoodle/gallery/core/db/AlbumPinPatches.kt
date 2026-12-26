package de.opennoodle.gallery.core.db

import de.opennoodle.gallery.core.model.RemoteId

// Kioku: local SQLite persistence for photos pinned to the top of albums (synced from asset_metadata key 'kioku-album-pins').

/** Replaces all pinned-album rows for [asset] with [albums] (`albumId -> pinnedAtMs`), as received from AssetMetadataV1. */
fun Transaction.replaceAlbumAssetPins(asset: RemoteId, albums: Map<RemoteId, Long>) {
  execute("DELETE FROM remote_album_asset_pin WHERE asset_id = ?1", asset)
  for ((album, pinnedAt) in albums) {
    execute(
      "INSERT INTO remote_album_asset_pin (album_id, asset_id, pinned_at, mark) VALUES (?1, ?2, ?3, $MARK) " +
        "ON CONFLICT (album_id, asset_id) DO UPDATE SET pinned_at = excluded.pinned_at, mark = excluded.mark",
      album, asset, pinnedAt,
    )
  }
}

/** Removes all pinned-album rows for [asset], as received from AssetMetadataDeleteV1. */
fun Transaction.deleteAlbumAssetPins(asset: RemoteId) {
  execute("DELETE FROM remote_album_asset_pin WHERE asset_id = ?1", asset)
}

/**
 * Optimistically applies a pin or unpin mutation for [assets] in [album] right after the server confirms it.
 * When [pinnedAtByAsset] is null, unpins [assets] from [album]; otherwise upserts each asset's pinned timestamp.
 */
fun Transaction.patchAlbumAssetPins(album: RemoteId, assets: Collection<RemoteId>, pinnedAtByAsset: Map<RemoteId, Long>?) {
  if (pinnedAtByAsset == null) {
    for (asset in assets) {
      execute("DELETE FROM remote_album_asset_pin WHERE album_id = ?1 AND asset_id = ?2", album, asset)
    }
  } else {
    for (asset in assets) {
      val pinnedAt = pinnedAtByAsset[asset] ?: continue
      execute(
        "INSERT INTO remote_album_asset_pin (album_id, asset_id, pinned_at, mark) VALUES (?1, ?2, ?3, $MARK) " +
          "ON CONFLICT (album_id, asset_id) DO UPDATE SET pinned_at = excluded.pinned_at, mark = excluded.mark",
        album, asset, pinnedAt,
      )
    }
  }
}

/** Existing album pins for [asset] across all albums (`albumId -> pinnedAtMs`). */
fun Sql.albumPinsOfAsset(asset: RemoteId): Map<RemoteId, Long> =
  query("SELECT album_id, pinned_at FROM remote_album_asset_pin WHERE asset_id = ?1", asset) { it.id(0) to it.long(1) }.toMap()

/** All asset IDs currently pinned in [album]. */
fun Sql.pinnedAssetsInAlbum(album: RemoteId): Set<RemoteId> =
  query("SELECT asset_id FROM remote_album_asset_pin WHERE album_id = ?1", album) { it.id(0) }.toSet()
