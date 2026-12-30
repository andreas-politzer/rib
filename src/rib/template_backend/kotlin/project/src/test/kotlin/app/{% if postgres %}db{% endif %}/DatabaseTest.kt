package app.db

import org.junit.jupiter.api.Assumptions.assumeTrue
import kotlin.test.Test
import kotlin.test.assertEquals

class DatabaseTest {
    @Test
    fun theDatabaseAnswers() {
        val url = System.getenv("DATABASE_URL")
        assumeTrue(!url.isNullOrEmpty(), "DATABASE_URL is not set")
        Database.connect(url).use { connection ->
            connection.createStatement().use { statement ->
                val result = statement.executeQuery("select 1")
                result.next()
                assertEquals(1, result.getInt(1))
            }
        }
    }
}
