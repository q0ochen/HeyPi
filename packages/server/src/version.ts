// Setzt scripts/build.mjs beim Bündeln ein; in Tests und beim Entwickeln fehlt der Wert.
declare const __HEYPI_VERSION__: string | undefined;

export const VERSION: string = typeof __HEYPI_VERSION__ === "string" ? __HEYPI_VERSION__ : "entwicklung";
