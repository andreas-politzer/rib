package app.db;

import java.net.URI;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Properties;

/** Connects to the Postgres database (DATABASE_URL, see .env.example). */
public final class Database {
    private Database() {}

    /** Opens one connection to a postgresql://user:password@host:port/name address. */
    public static Connection connect(String url) throws SQLException {
        URI uri = URI.create(url);
        int port = uri.getPort() == -1 ? 5432 : uri.getPort();
        var login = new Properties();
        if (uri.getUserInfo() != null) {
            String[] parts = uri.getUserInfo().split(":", 2);
            login.setProperty("user", parts[0]);
            if (parts.length > 1) {
                login.setProperty("password", parts[1]);
            }
        }
        String address = "jdbc:postgresql://" + uri.getHost() + ":" + port + uri.getPath();
        return DriverManager.getConnection(address, login);
    }
}
