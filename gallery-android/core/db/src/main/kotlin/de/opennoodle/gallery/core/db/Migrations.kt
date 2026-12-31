package de.opennoodle.gallery.core.db

/** Numbered scripts; `user_version` says which have run. A script that has shipped is never edited: add the next one. */
class Migrations internal constructor(
  internal val scripts: List<() -> String>,
  private val kioku: List<KiokuMigration> = emptyList(),
) {
  internal class KiokuMigration(val name: String, val apply: (Sql) -> String)

  val latest: Int get() = scripts.size

  internal suspend fun run(sql: Sql, upTo: Int = latest) {
    val from = sql.long("PRAGMA user_version").toInt()
    if (from > latest) throw NewerDatabaseException(from, latest)
    var changed = false
    for (version in from + 1..upTo) {
      sql.transaction("BEGIN EXCLUSIVE") {
        statements(scripts[version - 1]()).forEach { sql.connection.prepare(it).use { s -> s.step() } }
        // Before the version is: a step that leaves a dangling reference is rolled back, and fails again at the next start.
        val broken = sql.connection.prepare("PRAGMA foreign_key_check").use { s -> buildList { while (s.step()) add(s.getText(0)) } }
        check(broken.isEmpty()) { "dangling references in $broken after schema/$version" }
        sql.connection.prepare("PRAGMA user_version = $version").use { it.step() }
      }
      changed = true
    }
    if (upTo == latest && kioku.isNotEmpty() && runKioku(sql)) changed = true
    if (changed) sql.schemaChanged()
  }

  /**
   * Kioku-only migrations tracked in `kioku_migration` so Kioku never bumps upstream `PRAGMA user_version` past [LATEST].
   * Runs both for upgrades from v10 -> v11 and for existing v11 installs that predate the ledger.
   */
  private suspend fun runKioku(sql: Sql): Boolean {
    val hasLedger = sql.long("SELECT EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'kioku_migration')") != 0L
    val recorded = if (hasLedger) sql.query("SELECT name FROM kioku_migration") { it.text(0) }.toSet() else emptySet()
    val pending = kioku.filter { it.name !in recorded }
    if (hasLedger && pending.isEmpty()) return false
    sql.transaction("BEGIN EXCLUSIVE") {
      sql.connection.prepare(KIOKU_LEDGER_SQL).use { it.step() }
      for (migration in pending) {
        val state = migration.apply(sql)
        sql.execute(
          "INSERT OR IGNORE INTO kioku_migration (name, state, updated_at) VALUES (?1, ?2, 0)",
          migration.name,
          state,
        )
      }
      val broken = sql.connection.prepare("PRAGMA foreign_key_check").use { s -> buildList { while (s.step()) add(s.getText(0)) } }
      check(broken.isEmpty()) { "dangling references in $broken after kioku migrations" }
    }
    return true
  }

  companion object {
    private const val LATEST = 11

    /** One-time AssetMetadataV1 checkpoint reset so pre-existing album pins backfill after upgrading. */
    const val KIOKU_ALBUM_PINS_BACKFILL = "album_pins_backfill_v1"

    private const val KIOKU_LEDGER_SQL =
      "CREATE TABLE IF NOT EXISTS kioku_migration (" +
        "name TEXT NOT NULL PRIMARY KEY, " +
        "state TEXT NOT NULL CHECK (state IN ('pending', 'done')), " +
        "updated_at INTEGER NOT NULL" +
        ") STRICT, WITHOUT ROWID"

    private const val ALBUM_PINS_TABLE_SQL =
      "CREATE TABLE IF NOT EXISTS remote_album_asset_pin (" +
        "album_id BLOB NOT NULL, " +
        "asset_id BLOB NOT NULL, " +
        "pinned_at INTEGER NOT NULL, " +
        "mark INTEGER NOT NULL, " +
        "PRIMARY KEY (album_id, asset_id)" +
        ") STRICT, WITHOUT ROWID"

    private const val ALBUM_PINS_INDEX_SQL =
      "CREATE INDEX IF NOT EXISTS remote_album_asset_pin_asset ON remote_album_asset_pin (asset_id)"

    val Core = Migrations(
      (1..LATEST).map { version ->
        {
          // The whole path: R8 moves classes to other packages, and files stay where they are.
          val path = "/de/opennoodle/gallery/core/db/schema/$version.sql"
          checkNotNull(Migrations::class.java.getResource(path)) { "no schema/$version.sql" }.readText()
        }
      },
      kioku = listOf(
        KiokuMigration("album_pins_table_v1") { sql ->
          sql.connection.prepare(ALBUM_PINS_TABLE_SQL).use { it.step() }
          sql.connection.prepare(ALBUM_PINS_INDEX_SQL).use { it.step() }
          "done"
        },
        KiokuMigration(KIOKU_ALBUM_PINS_BACKFILL) { sql ->
          val hadSynced = sql.long(
            "SELECT EXISTS (SELECT 1 FROM sync_ack) OR EXISTS (SELECT 1 FROM sync_state WHERE account IS NOT NULL)",
          ) != 0L
          if (hadSynced) "pending" else "done"
        },
      ),
    )

    /** One connection call runs one statement. Semicolons inside literals or trigger bodies do not end one. */
    internal fun statements(script: String): List<String> {
      val out = mutableListOf<String>()
      val current = StringBuilder()
      var trigger = false
      for (line in script.lineSequence()) {
        val code = line.substringBefore("--").trimEnd()
        if (code.isBlank()) continue
        if (current.isEmpty()) trigger = code.trimStart().startsWith("CREATE TRIGGER", ignoreCase = true)
        current.append(code).append('\n')
        if (code.endsWith(';') && (!trigger || code.trim().equals("END;", ignoreCase = true))) {
          out += current.toString().trim().removeSuffix(";")
          current.clear()
        }
      }
      require(current.isBlank()) { "unfinished statement: $current" }
      return out
    }
  }
}

/** The app was downgraded. The caller decides: remote data can be dropped and synced again, device choices cannot. */
class NewerDatabaseException(val found: Int, val known: Int) :
  Exception("the database has version $found and this app knows $known")
