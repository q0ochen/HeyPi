package eu.e_ip.heypi;

/** Prüft die Adressregeln ohne Android und ohne Testbibliothek: tv/build.sh startet sie vor dem Bau. */
public final class AdresseTest {
    private static int failures;

    private AdresseTest() {}

    public static void main(String[] args) {
        check(Adresse.erlaubt("https://hey.pi.e-ip.eu/konsole"), "die Konsole");
        check(Adresse.erlaubt("https://hey.pi.e-ip.eu/konsole#token=abc_-123"), "mit Schlüssel");
        check(Adresse.erlaubt("https://hey.pi.e-ip.eu:443/konsole?neu=ja"), "mit Port 443 und Abfrage");
        check(Adresse.erlaubt("https://HEY.Pi.e-ip.eu/konsole"), "Großbuchstaben im Rechnernamen");
        check(!Adresse.erlaubt("http://hey.pi.e-ip.eu/konsole"), "ohne https");
        check(!Adresse.erlaubt("https://hey.pi.e-ip.eu/monitor"), "andere Seite");
        check(!Adresse.erlaubt("https://hey.pi.e-ip.eu/konsole/../api/status"), "Pfad mit ..");
        check(!Adresse.erlaubt("https://hey.pi.e-ip.eu.example.org/konsole"), "fremder Rechner");
        check(!Adresse.erlaubt("https://jemand@hey.pi.e-ip.eu/konsole"), "mit Benutzer");
        check(!Adresse.erlaubt("https://hey.pi.e-ip.eu:8443/konsole"), "anderer Port");
        check(!Adresse.erlaubt("javascript:alert(1)"), "javascript:");
        check(!Adresse.erlaubt("https://hey.pi.e-ip.eu/konsole mit Leerzeichen"), "kaputte Adresse");
        check(!Adresse.erlaubt(null), "nichts");
        check(Adresse.START.equals(Adresse.startAdresse(null)), "Start ohne Link");
        check(Adresse.START.equals(Adresse.startAdresse("https://example.org/konsole")), "fremder Link wird zur Konsole");
        String link = "https://hey.pi.e-ip.eu/konsole#token=abc";
        check(link.equals(Adresse.startAdresse(link)), "Link mit Schlüssel bleibt");
        if (failures > 0) {
            System.err.println(failures + " Prüfung(en) fehlgeschlagen");
            System.exit(1);
        }
        System.out.println("Adresse: alle Prüfungen bestanden");
    }

    private static void check(boolean passed, String name) {
        if (passed) return;
        failures++;
        System.err.println("✗ " + name);
    }
}
