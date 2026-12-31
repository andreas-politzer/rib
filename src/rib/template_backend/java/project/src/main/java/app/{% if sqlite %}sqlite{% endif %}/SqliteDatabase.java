package app.sqlite;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

/** Opens the SQLite database in a local file (SQLITE_PATH, see .env.example). */
public final class SqliteDatabase {
    private SqliteDatabase() {}

    /** The file from SQLITE_PATH, or data/app.sqlite. */
    public static Path path() {
        String path = System.getenv("SQLITE_PATH");
        return Path.of(path == null || path.isEmpty() ? "data/app.sqlite" : path);
    }

    /** Opens the database file and creates its folder. */
    public static Connection connect(Path file) throws IOException, SQLException {
        Files.createDirectories(file.toAbsolutePath().getParent());
        return DriverManager.getConnection("jdbc:sqlite:" + file);
    }
}
