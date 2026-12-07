/**
 * Kopiert Text in die Zwischenablage. Liefert false, wenn der Browser das nicht kann oder nicht darf.
 *
 * Direkt im Klick aufrufen: Safari erlaubt das Schreiben nur während einer Eingabe des Nutzers,
 * und `writeText` wird hier vor dem ersten `await` aufgerufen.
 */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = (navigator as Partial<Navigator>).clipboard;
  if (clipboard === undefined || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
