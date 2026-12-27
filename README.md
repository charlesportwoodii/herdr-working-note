<div align="center">

# Working note for Herdr

[![License](https://img.shields.io/badge/license-BSD--3--Clause-4A90D9)](./LICENSE)

<img src="./assets/panel.png" alt="A terminal with an agent, and beside it the working note: the agent added two checks" width="720">

</div>

A panel in the Herdr app with one short Markdown note for each agent. You and the agent both add items to it and delete items from it. It is for the few things that matter now, for example what you must check by hand.

In the picture, the agent added two checks. The yellow bars show what is new.

## Install

You need Herdr and [mise](https://mise.jdx.dev).

```sh
mise trust            # one time
mise run install      # puts the mod, the panel and the key alt-n in Herdr
mise run uninstall    # takes them out again; your notes stay
```

Without mise, use Node 24: `node tools/install.mjs`, and `--remove` to take it out.

The tool keeps a dated copy of each settings file that it changes. `mise run install --home <dir>` picks another Herdr home. `--layout <name>` picks another layout than the one in use.

## Use

- `alt-n` shows and hides the panel. `alt-right` goes to it from a terminal.
- The panel shows the note of the agent in view. Each agent has its own note. A new agent has none: press Enter in the panel to make one, or pick one.
- An agent with the skill `working-note` makes `docs/working-notes.md` in its repo when it has something that you must check. The panel opens it.
- Click the name of the note to change it: search, paste a path, browse, or type a name for a new one. The list has the notes of this project, and `docs/working-notes.md` of the repo if there is one. Type to search the notes of other projects too.
  <img src="./assets/list.png" alt="The list with the two notes of a project. One is open now, the other is used by another agent" width="420">

- Right-click the name of the note, or a note in the list, for "Copy path". Give that path to an agent.
- Drag the edge of the panel to change its width. Each Herdr pane keeps its own width.
- Two agents share a note only when you pick the same one for both. The list says "Used by" beside a note that another open agent has.
- "Remove" beside a note in that list takes the note away from all agents and moves its file to the Recycle Bin. It asks first. Pictures in `attachments` stay. (Windows)
- Type in the note as in a document. `[] ` makes a checkbox, `- ` a bullet, `# ` a heading, `> ` a quote, ` ``` ` a code block.

| Key | Does |
| --- | --- |
| Tab, Shift+Tab | moves an item in or out; goes to the next table cell |
| Ctrl+Enter | ticks a checkbox |
| Ctrl+B, Ctrl+I, Ctrl+E | bold, italic, code |
| Ctrl+Z, Ctrl+Shift+Z | undo, redo |
| Shift+Up, Shift+Down, or drag | selects whole lines |
| Ctrl+A two times | selects the note |
| Ctrl+click | opens a web link |
| Ctrl+V | also pastes a screenshot (Windows) |

A yellow bar marks what another program added. "Restore" brings back what it removed.

## Pictures

`![what to look at](path)` shows the picture below the line. `![[file.png]]` works too. Click a picture to open it full size.

<img src="./assets/picture.png" alt="An item in the note with a picture of an order page below it" width="420">

- The path can be relative to the note, or a full path to any folder on this computer, also a temp folder. PNG, JPEG, GIF, WebP and BMP.
- Ctrl+V with a screenshot saves it in `attachments` beside the note. A picture file that you drop on the panel, or copy and paste, is linked where it is.
- A temp folder can be emptied. The note then says "Picture not found". Keep pictures that must last in `attachments`.
- If you delete the link, the picture file stays on the disk.
- Pictures from the web or from a network path are not loaded.

## Files

- Your notes are ordinary `.md` files. The mod opens only the ones that you pick or make in the panel.
- New notes go in `~/.config/herdr-app/working-note/notes`. Change `new_notes` in `state.json` to use another folder.
- `~/.config/herdr-app/working-note/state.json` records which note belongs to which session and project, and the width of the panel for each pane. The skill `working-note` finds the note of its agent there, and adds the note that it makes.
- `changes.json` beside it holds the last text of up to 50 notes, so that the panel can show what changed.

- `shown` beside it holds copies of the pictures in the note that you look at, because Herdr draws only pictures in its own folder. The panel deletes a copy when the note does not show the picture any more, and when Herdr closes or starts.

When Claude reads a note, its text goes to Anthropic as part of that session. Keep private things out of a working note.

## Work on it

| Command | Does |
| --- | --- |
| `mise run preflight` | names a missing tool |
| `mise run check` | loads the panel in a hidden Herdr window and reports errors |
| `mise run test` | runs the unit tests |
| `mise run install` | puts your version in Herdr |

`bench/checks.py` and `bench/scene.py` drive the real panel in a separate Herdr window. `scene.py <bench folder> readme` makes the pictures on this page again. All text in the tests and the pictures is made up.

## License

[BSD 3-Clause](./LICENSE). Copyright (c) 2026, Charles R. Portwood II.
