package app.api;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;

class ApiAppTest {
    @Test
    void healthAnswers() throws Exception {
        var app = ApiApp.create().start("127.0.0.1", 0);
        try (var client = HttpClient.newHttpClient()) {
            var uri = URI.create("http://127.0.0.1:" + app.port() + "/health");
            var response =
                    client.send(
                            HttpRequest.newBuilder(uri).build(),
                            HttpResponse.BodyHandlers.ofString());
            assertEquals("{\"status\":\"ok\"}", response.body());
        } finally {
            app.stop();
        }
    }
}
