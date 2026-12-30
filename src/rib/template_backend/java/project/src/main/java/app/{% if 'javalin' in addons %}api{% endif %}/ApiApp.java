package app.api;

import io.javalin.Javalin;

/** The HTTP API. Add routes here. */
public final class ApiApp {
    private ApiApp() {}

    public static Javalin create() {
        return Javalin.create(config ->
                config.routes.get(
                        "/health",
                        ctx -> ctx.contentType("application/json").result("{\"status\":\"ok\"}")));
    }
}
