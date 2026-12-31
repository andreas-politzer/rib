package app.sqlite

import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals

class SqliteDatabaseTest {
    @TempDir
    lateinit var folder: Path

    @Test
    fun theDatabaseFileAnswers() {
        val file = folder.resolve("data").resolve("test.sqlite")
        SqliteDatabase.connect(file).use { connection ->
            connection.createStatement().use { statement ->
                val result = statement.executeQuery("select 1")
                result.next()
                assertEquals(1, result.getInt(1))
            }
        }
    }
}
