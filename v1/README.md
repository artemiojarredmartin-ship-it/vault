# Blueprint: Vault v1.8.1 (before the v2 redesign)

A frozen, working copy of the design as it was on 2026-12-04, served at
https://artemiojarredmartin-ship-it.github.io/vault/v1/ so it can be compared
with the live site. It shares assets/ and icons/ with the main app, has no
offline service worker, and is not indexed.

To put this design back as the live site:

    git checkout v1.8.1-blueprint -- index.html css js sw.js
    git commit -m "Restore v1.8.1 design" && git push

(Also kept as the branch `blueprint-v1.8.1` and the tag `v1.8.1-blueprint`.)
