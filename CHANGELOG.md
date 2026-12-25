# @mikuexe/annotator-effect

## 0.1.3

### Patch Changes

- 5306545: Update `magic-string` to 1.5.3.

## 0.1.2

### Patch Changes

- e8b5edc: The overlay now works under a strict `style-src` Content-Security-Policy without a nonce. It styles its shadow root with an adopted constructed stylesheet instead of a `<style>` element, and positions its boxes and dialogs through CSSOM instead of `style` attributes, so a host app with `style-src 'self'` no longer logs violations or shows an unstyled overlay.

## 0.1.1

### Patch Changes

- 6d0cbf3: Document installing the package from npm. Linking a local checkout stays as the way to try unreleased changes.
