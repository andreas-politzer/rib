package app.db

import java.net.URI
import java.sql.Connection
import java.sql.DriverManager
import java.util.Properties

/** Connects to the Postgres database (DATABASE_URL, see .env.example). */
object Database {
    /** Opens one connection to a postgresql://user:password@host:port/name address. */
    fun connect(url: String): Connection {
        val uri = URI.create(url)
        val port = if (uri.port == -1) 5432 else uri.port
        val login = Properties()
        uri.userInfo?.split(":", limit = 2)?.let { parts ->
            login.setProperty("user", parts[0])
            if (parts.size > 1) {
                login.setProperty("password", parts[1])
            }
        }
        val address = "jdbc:postgresql://${uri.host}:$port${uri.path}"
        return DriverManager.getConnection(address, login)
    }
}
