package app.api

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals

class ApiAppTest {
    @Test
    fun healthAnswers() =
        testApplication {
            application { module() }
            assertEquals("""{"status":"ok"}""", client.get("/health").bodyAsText())
        }
}
