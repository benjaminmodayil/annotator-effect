type ParsedHotkey = {
  key: string | undefined;
  modifiers: {
    meta: boolean;
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
  };
};

const HOTKEY_MODIFIERS = new Set([
  "ctrl",
  "control",
  "cmd",
  "meta",
  "mod",
  "shift",
  "alt",
  "option",
]);

export function matchesHotkey(event: KeyboardEvent, hotkey: string): boolean {
  const parsedHotkey = parseHotkey(hotkey);

  return (
    getPressedKey(event) === parsedHotkey.key &&
    event.metaKey === parsedHotkey.modifiers.meta &&
    event.ctrlKey === parsedHotkey.modifiers.ctrl &&
    event.shiftKey === parsedHotkey.modifiers.shift &&
    event.altKey === parsedHotkey.modifiers.alt
  );
}

function getPressedKey(event: KeyboardEvent): string {
  // macOS Option composes a character, so Option+A reports "å" instead of "a".
  // The physical key keeps Alt shortcuts working.
  const letter = /^Key([A-Z])$/.exec(event.code)?.[1];

  if (event.altKey && letter) {
    return letter.toLowerCase();
  }

  return event.key.toLowerCase();
}

export function parseHotkey(hotkey: string): ParsedHotkey {
  const parts = hotkey
    .toLowerCase()
    .split("+")
    .flatMap((part) => {
      const trimmed = part.trim();
      return trimmed ? [trimmed] : [];
    });
  const modifierParts = new Set(parts);
  const usesMacMod = modifierParts.has("mod") && isMac();

  return {
    key: parts.find((part) => !HOTKEY_MODIFIERS.has(part)),
    modifiers: {
      meta: modifierParts.has("meta") || modifierParts.has("cmd") || usesMacMod,
      ctrl:
        modifierParts.has("ctrl") ||
        modifierParts.has("control") ||
        (modifierParts.has("mod") && !usesMacMod),
      shift: modifierParts.has("shift"),
      alt: modifierParts.has("alt") || modifierParts.has("option"),
    },
  };
}

function isMac(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform)
  );
}
