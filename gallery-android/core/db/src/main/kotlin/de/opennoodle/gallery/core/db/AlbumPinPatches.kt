package de.opennoodle.gallery.core.db

import de.opennoodle.gallery.core.model.RemoteId

// Kioku: local SQLite persistence for photos pinned to the top of albums (synced from asset_metadata key 'kioku-album-pins').

/**
 * Replaces all pinned-album rows for [asset] with [albums] (`albumId -> pinnedAtMs`), as received from AssetMetadataV1.
 * Respects `patch` entries so an in-flight stream from before a confirmed pin/unpin cannot revert the user's change.
 */
fun Transaction.replaceAlbumAssetPins(asset: RemoteId, albums: Map<RemoteId, Long>) {
  val effective = if (!hasPatches) {
    albums
  } else {
    val patches = albumPinPatchesOfAsset(asset)
    if (patches.isEmpty()) {
      albums
    } else {
      val current = query("SELECT album_id, pinned_at FROM remote_album_asset_pin WHERE asset_id = ?1", asset) {
        it.id(0) to it.long(1)
      }.toMap()
      val merged = albums.toMutableMap()
      for (patch in patches) {
        val album = remoteId(patch.id.copyOfRange(0, 16))
        if (stream > patch.stream) {
          drop(patch)
        } else {
          hold(patch, albums[album])
          val local = current[album]
          if (local != null) merged[album] = local else merged.remove(album)
        }
      }
      merged
    }
  }
  execute("DELETE FROM remote_album_asset_pin WHERE asset_id = ?1", asset)
  for ((album, pinnedAt) in effective) {
    execute(
      "INSERT INTO remote_album_asset_pin (album_id, asset_id, pinned_at, mark) VALUES (?1, ?2, ?3, $MARK) " +
        "ON CONFLICT (album_id, asset_id) DO UPDATE SET pinned_at = excluded.pinned_at, mark = excluded.mark",
      album, asset, pinnedAt,
    )
  }
}

/** Removes all pinned-album rows for [asset], as received from AssetMetadataDeleteV1 (respecting active patches). */
fun Transaction.deleteAlbumAssetPins(asset: RemoteId) = replaceAlbumAssetPins(asset, emptyMap())

/**
 * Optimistically applies a pin or unpin mutation for [assets] in [album] right after the server confirms it,
 * recording a `patch` guard so an in-flight sync stream cannot overwrite the confirmed state.
 * When [pinnedAtByAsset] is null, unpins [assets] from [album]; otherwise upserts each asset's pinned timestamp.
 */
fun Transaction.patchAlbumAssetPins(
  album: RemoteId,
  assets: Collection<RemoteId>,
  pinnedAtByAsset: Map<RemoteId, Long>?,
  at: Long = 0L,
) {
  val albumBytes = album.toBytes()
  if (pinnedAtByAsset == null) {
    for (asset in assets) {
      execute("DELETE FROM remote_album_asset_pin WHERE album_id = ?1 AND asset_id = ?2", album, asset)
      remember(ALBUM_PIN, albumBytes + asset.toBytes(), PINNED_AT, at)
    }
  } else {
    for (asset in assets) {
      val pinnedAt = pinnedAtByAsset[asset] ?: continue
      execute(
        "INSERT INTO remote_album_asset_pin (album_id, asset_id, pinned_at, mark) VALUES (?1, ?2, ?3, $MARK) " +
          "ON CONFLICT (album_id, asset_id) DO UPDATE SET pinned_at = excluded.pinned_at, mark = excluded.mark",
        album, asset, pinnedAt,
      )
      remember(ALBUM_PIN, albumBytes + asset.toBytes(), PINNED_AT, at)
    }
  }
}

/** Existing album pins for [asset] across all albums (`albumId -> pinnedAtMs`). */
fun Sql.albumPinsOfAsset(asset: RemoteId): Map<RemoteId, Long> =
  query("SELECT album_id, pinned_at FROM remote_album_asset_pin WHERE asset_id = ?1", asset) { it.id(0) to it.long(1) }.toMap()

/** All asset IDs currently pinned in [album]. */
fun Sql.pinnedAssetsInAlbum(album: RemoteId): Set<RemoteId> =
  query("SELECT asset_id FROM remote_album_asset_pin WHERE album_id = ?1", album) { it.id(0) }.toSet()
