package eu.e_ip.heypi;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Welche Adresse die App öffnen darf: nur die Konsole von HeyPi – kein Wegnavigieren, keine fremde Seite. */
final class Adresse {
    /** Die Konsole auf dem Pi; wer HeyPi unter einem anderen Namen betreibt, ändert ihn hier. */
    static final String START = "https://hey.pi.e-ip.eu/konsole";

    private static final URI START_URI = URI.create(START);
    private static final String HOST = START_URI.getHost();
    private static final String PATH = START_URI.getRawPath();

    private Adresse() {}

    /** Nur https://hey.pi.e-ip.eu/konsole, auch mit #token=… oder ?…; ohne Benutzername und ohne anderen Port. */
    static boolean erlaubt(String adresse) {
        if (adresse == null) return false;
        try {
            URI uri = new URI(adresse);
            String host = uri.getHost();
            return "https".equalsIgnoreCase(uri.getScheme())
                    && uri.getRawUserInfo() == null
                    && host != null
                    && HOST.equals(host.toLowerCase(Locale.ROOT))
                    && (uri.getPort() == -1 || uri.getPort() == 443)
                    && PATH.equals(uri.getRawPath());
        } catch (URISyntaxException error) {
            return false;
        }
    }

    /** Startadresse: der übergebene Link (einmal per adb, mit Schlüssel), wenn er erlaubt ist; sonst die Konsole. */
    static String startAdresse(String uebergeben) {
        return erlaubt(uebergeben) ? uebergeben : START;
    }
}
