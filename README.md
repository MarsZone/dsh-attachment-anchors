# dsh-attachment-anchors

Paste or drop images into the DeepSeek Harness composer and this plugin writes a
numbered text anchor into the draft itself, so a later "the second image" has
something to point at.

```
这张图准星还在 【附图1: image.png】
```

The number matches the image's position in the message. The model receives the
images in the same order, so `附图 2` names the second one without guesswork.

When a draft has attachments, the composer dock also shows a numbered strip —
one pill per attachment, in rail order. Click a pill to write that anchor at the
caret, which is the quick way to fix a number after an attachment was removed.

## Install

From the repository:

```sh
dsh plugin --profile <profile> add github:MarsZone/dsh-attachment-anchors
```

In DSH Desktop, install it from **Plugins → Add plugin**. Version 0.3.0 targets
DSH `0.4.0-rc.1` (the previous 0.2.x line required DSH 0.2.2-rc.1 through 0.2.x);
the client half is Web-only.

An npm release is planned; once it exists the shorter form will work:

```sh
dsh plugin --profile <profile> add dsh-attachment-anchors
```

## Behavior

- Watches composer paste and drop events; only image files (`image/*`) are
  handled, so text and folders are untouched.
- Waits about 250 ms for the composer to admit the files, then numbers by what
  was actually accepted. Images refused by the size or count limit leave no
  anchor behind.
- The anchor goes in at the caret with a trailing space, so typing continues
  right after it.
- Numbering is per draft and restarts at 1 after the draft is sent.
- The strip numbers the draft's current attachments, so after a removal it is
  the authoritative "which one is this", and the stale text anchor can be
  replaced with one click.
- While a draft still carries attachments, the plugin keeps that Session alive
  across a switch (same running window): the images and thumbnails stay with
  the draft instead of disappearing. The hold is released as soon as the draft
  has no attachments, the Session disappears, or the plugin unloads. The hold
  does not survive a page refresh or closing the window.

## Limitations

- Images only; ordinary file attachments are not anchored.
- Screenshots pasted from the clipboard are all named `image.png`, so the
  **number** is the real identifier and the filename is only a hint.
- Removing an image does not rewrite the anchors already in the draft, and the
  remaining numbers do not shift. The strip shows the current order; click the
  pill to insert the corrected anchor and delete the old one.
- If the composer accepts only part of a multi-image paste, only the accepted
  ones are anchored.
- Web composer only.

## How it works

- Registers into the `conversation.composer.dock` list slot (session scope, the
  same row as the host's statistics pills) and renders nothing when the draft
  has no attachments.
- Uses the public `ctx.sessions.retain(..., { connection: false })` reference
  only while attachments are pending, so switching Sessions does not release
  the draft's image files; newer hosts that manage that hold themselves keep
  the reference lightweight.
- Reads the attachment count from the standard `useInput` session prop and
  inserts through `inputActions.captureInsertion()` + `insertText(text, span)`;
  it never simulates a paste or touches the editor document directly.
- Strip styling uses host theme tokens (`--dsw-alias-*`) and travels with the
  component, so it is removed with it.
- The strip labels are registered with `ctx.locale` (Chinese and English); the
  anchor text `【附图N】` itself stays Chinese because it is message content.

## License

MIT
