package app.sqlite;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SqliteDatabaseTest {
    @TempDir Path folder;

    @Test
    void theDatabaseFileAnswers() throws Exception {
        Path file = folder.resolve("data").resolve("test.sqlite");
        try (var connection = SqliteDatabase.connect(file);
                var statement = connection.createStatement();
                var result = statement.executeQuery("select 1")) {
            result.next();
            assertEquals(1, result.getInt(1));
        }
    }
}
