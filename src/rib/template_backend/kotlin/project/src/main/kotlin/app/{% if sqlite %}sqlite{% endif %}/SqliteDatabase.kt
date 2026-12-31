package app.sqlite

import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager

/** Opens the SQLite database in a local file (SQLITE_PATH, see .env.example). */
object SqliteDatabase {
    /** The file from SQLITE_PATH, or data/app.sqlite. */
    fun path(): Path {
        val path = System.getenv("SQLITE_PATH")
        return Path.of(if (path.isNullOrEmpty()) "data/app.sqlite" else path)
    }

    /** Opens the database file and creates its folder. */
    fun connect(file: Path): Connection {
        Files.createDirectories(file.toAbsolutePath().parent)
        return DriverManager.getConnection("jdbc:sqlite:$file")
    }
}
