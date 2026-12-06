---
"@mikuexe/annotator-effect": patch
---

The overlay now works under a strict `style-src` Content-Security-Policy without a nonce. It styles its shadow root with an adopted constructed stylesheet instead of a `<style>` element, and positions its boxes and dialogs through CSSOM instead of `style` attributes, so a host app with `style-src 'self'` no longer logs violations or shows an unstyled overlay.
