package app;

/** What the program prints. */
public final class Greeting {
    private Greeting() {}

    public static String of(String name) {
        return "Hello from " + name + "!";
    }
}
