export async function copyTextToClipboard(
  text: string,
  targetDocument: Document = document
): Promise<void> {
  const clipboard = targetDocument.defaultView?.navigator.clipboard;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return;
    } catch {
      // Fall through: a page without clipboard permission can still copy
      // from a selected textarea while handling the user's click.
    }
  }

  copyWithTextarea(text, targetDocument);
}

function copyWithTextarea(text: string, targetDocument: Document) {
  const textarea = targetDocument.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  targetDocument.body.append(textarea);
  textarea.select();

  // `execCommand` is deprecated but remains the only synchronous fallback.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const copied = targetDocument.execCommand("copy");
  textarea.remove();

  if (!copied) {
    throw new ClipboardCopyError("Clipboard copy failed.");
  }
}

export class ClipboardCopyError extends Error {
  override readonly name = "ClipboardCopyError";
}
