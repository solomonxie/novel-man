# Shared-in file: new book or existing book

A file from another app (Share → Novel Man) lands on one sheet, then runs the normal import. Demo: `demo/incoming.html`.

```
 ▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
 Add to Novel Man
 净魂师-第八卷.txt · 4.2 MB

 ( ● ) New book            ← default; same as picking a file today
 (   ) Add to a book  ›    ← opens the shelf, searchable

 Looks like 净魂师 ·       ← shown only when `shelfMatch` finds one;
 [ Add to it ]               pre-selects "Add to a book"
            [[ Continue ]]  ( Cancel )
```

- **New book:** `importFile({ uri, name })`, unchanged.
- **Add to a book:** pick a book, then `importFile({ ..., into: bookId })`. The existing merge review shows base vs incoming chapters: changed ones pick a wording, new ones can be skipped. Nothing is overwritten before the reader confirms.
- **Duplicate match:** the existing `same` ask ("new" / "merge") is this sheet; no second prompt.
- **Several files at once:** one sheet, one choice applies to all; "Add to a book" is disabled (needs one target).
- **Cancel:** nothing imported; the file copy in temp is dropped.
- **Result:** toast "Added 12 chapters to 净魂师" with Undo (merge already goes through Recently Deleted).
- **Where:** `incoming.ts` enqueues with `ask.same`; the sheet replaces that callback for shared-in files and adds the manual path.
