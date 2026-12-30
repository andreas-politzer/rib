package app.db;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import org.junit.jupiter.api.Test;

class DatabaseTest {
    @Test
    void theDatabaseAnswers() throws Exception {
        String url = System.getenv("DATABASE_URL");
        assumeTrue(url != null && !url.isEmpty(), "DATABASE_URL is not set");
        try (var connection = Database.connect(url);
                var statement = connection.createStatement();
                var result = statement.executeQuery("select 1")) {
            result.next();
            assertEquals(1, result.getInt(1));
        }
    }
}
