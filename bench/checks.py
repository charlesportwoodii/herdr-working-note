"""Drives the real panel in an isolated Herdr window and compares the note on disk. All notes are made up.

Usage: python bench/checks.py <bench folder> [part of a check's name, or a range such as 12-23]
Run `scene.py <bench folder> note` first: it shows the note that these checks use.
The bench folder holds `home/` (HERDR_APP_HOME), `pid` (the test window) and `demo/` (made-up projects and notes).
"""
import json, os, subprocess, sys, time
from pathlib import Path
import window

BENCH = Path(sys.argv[1]).resolve()
ONLY = sys.argv[2] if len(sys.argv) > 2 else ""
NOTE = BENCH / "demo/notes/Kettle page.md"
ENV = {**os.environ, "HERDR_APP_HOME": str(BENCH / "home"), "HC_SESSION": "wnbench", "HERDR_APP_NO_UPDATE": "1", "HERDR_TELEMETRY": "0",
       **{f"XDG_{k}_HOME": str(BENCH / "xdg" / k.lower()) for k in ("CONFIG", "DATA", "STATE", "CACHE")}}
for k in ("HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SCOPE", "HC_SOCKET"): ENV.pop(k, None)
LOG_FROM = len((BENCH / "app.log").read_text(encoding="utf-8", errors="replace"))
win = window.Win(int((BENCH / "pid").read_text()))
win.aside()


def do(*args): return subprocess.run(["herdr-app", "do", *args], env=ENV, capture_output=True, text=True, encoding="utf-8")
def write(text, path=NOTE): path.write_bytes(text.encode("utf-8"))


def read(path=NOTE):
    # The panel can be replacing the file at this moment.
    for _ in range(20):
        try: return path.read_bytes().decode("utf-8")
        except PermissionError: time.sleep(.02)
    return path.read_bytes().decode("utf-8")


def shot(name): subprocess.run(["herdr-app", "shot", str(BENCH / f"{name}.png")], env=ENV, capture_output=True)


def focus():
    do("pane.go", "--direction", "left"); time.sleep(.15)
    do("pane.go", "--direction", "right"); time.sleep(.35)


def taken(text, wait=15):
    """Waits until the panel has read `text` from the disk. It does not read while its window is hidden."""
    want, end = text.replace("\r\n", "\n"), time.time() + wait
    while time.time() < end:
        try: seen = json.loads(read(BENCH / "home/working-note/changes.json"))
        except (OSError, ValueError): seen = {}
        if any(k.endswith(NOTE.name) and v["text"] == want for k, v in seen.items()): return
        time.sleep(.1)
    sys.exit("The panel does not read the note. Is the test window hidden or minimized?")


def play(steps):
    for s in steps:
        if callable(s): s()
        elif isinstance(s, (int, float)): time.sleep(s)
        elif s.startswith("="): win.text(s[1:])
        else: win.key(s)
        time.sleep(.05)


def outside(find, to):
    def run():
        text = read(); assert find in text, (find, text); write(text.replace(find, to, 1))
    return run


# name, note before, steps with the cursor at the end of the last block, note after.
# "=text" types; other words are keys; numbers wait.
CHECKS = [
    ("type at the end", "- [ ] tea\n", ["= and milk"], "- [ ] tea and milk\n"),
    ("next item", "- [ ] tea\n", ["enter", "=milk", "enter", "=jam"], "- [ ] tea\n- [ ] milk\n- [ ] jam\n"),
    ("leave the list", "- [ ] tea\n", ["enter", "enter", "=plain"], "- [ ] tea\n\nplain\n"),
    ("checkbox by typing", "tea\n", ["enter", "=[] milk"], "tea\n\n- [ ] milk\n"),
    ("heading by typing", "tea\n", ["enter", "=## Milk", "enter", "=x"], "tea\n\n## Milk\nx\n"),
    ("nest and out", "- a\n- b\n", ["tab", "enter", "=c", "shift-tab"], "- a\n  - b\n- c\n"),
    ("join with the item above", "- a\n- b\n", ["home", "backspace", "backspace"], "- ab\n"),
    ("bold round typed words", "tea\n", ["= ", "ctrl-b", "=hot", "right", "right", "= now"], "tea **hot** now\n"),
    ("bold a selection", "tea\n", ["ctrl-a", "ctrl-b"], "**tea**\n"),
    ("cursor goes up through blocks", "one\n\n- two\n\nthree\n", ["up", "up", "=!"], None),
    ("undo and redo", "tea\n", ["=x", 1, "=y", "ctrl-z", "ctrl-z", "ctrl-shift-z"], "teax\n"),
    ("undo a new item", "- a\n- b\n", ["enter", "=c", "ctrl-z", "ctrl-z"], "- a\n- b\n"),
    ("tick with the keyboard", "- [ ] tea\n", ["ctrl-enter"], "- [x] tea\n"),
    ("backspace opens a closed piece", "tea **hot**\n", ["escape", focus, "backspace"], "tea **ho**\n"),
    ("type in a table", "| a | b |\n| --- | --- |\n| 1 | 2 |\n", ["=3", "tab", "=4", "tab", "=5"], "| a | b |\n| --- | --- |\n| 1 | 23 |\n| 4 | 5 |\n"),
    ("code keeps lines", "```\none\n```\n", ["enter", "=two"], "```\none\ntwo\n```\n"),
    ("delete everything", "# T\n\n- a\n", ["ctrl-a", "ctrl-a", "backspace", "=new"], "new\n"),
    ("delete one line with shift and arrow", "- a\n- b\n- c\n", ["shift-up", "delete"], "- a\n"),
    ("outside change while typing", "# T\n\n- [ ] a\n- [ ] b\n", ["=1", outside("# T\n\n- [ ] a", "# T\n\n- [ ] new\n- [ ] a"), "=2", 1.6, "=3"], "# T\n\n- [ ] new\n- [ ] a\n- [ ] b123\n"),
    ("the other side removes the line above", "- [ ] a\n- [ ] b\n", ["=1", 1, outside("- [ ] a\n", ""), 1.5, "=2"], "- [ ] b12\n"),
    ("undo keeps their work", "- a\n- b\n", ["=1", 1, outside("- a\n", "- a\n- new\n"), 1.5, "ctrl-z"], "- a\n- new\n- b\n"),
    ("windows line ends stay", "- a\r\n- b\r\n", ["=1"], "- a\r\n- b1\r\n"),
    ("a click and a look change nothing", "*  odd   \n\n\n1) x\n\n<b>raw</b>", ["left", "up", "down", "escape"], "*  odd   \n\n\n1) x\n\n<b>raw</b>"),
]


def main():
    bad = 0
    first, _, last = ONLY.partition("-")
    some = CHECKS[int(first) - 1:int(last)] if first.isdigit() and last.isdigit() else [c for c in CHECKS if ONLY in c[0]]
    for name, before, steps, after in some:
        do("pane.go", "--direction", "left")
        time.sleep(.3)
        write(before)
        taken(before)
        focus()
        play(steps)
        if after is None: after = "one!\n\n- two\n\nthree\n"
        # A note that must not change needs the whole wait; any other is ready when it is right.
        got, end = read(), time.time() + 1.8
        while time.time() < end and (got != after or before == after): time.sleep(.1); got = read()
        ok = got == after
        bad += not ok
        print("ok  " if ok else "FAIL", name, "" if ok else f"\n     want {after!r}\n     got  {got!r}", flush=True)
        if not ok: shot("fail-" + name.replace(" ", "-"))
    log = (BENCH / "app.log").read_text(encoding="utf-8", errors="replace")[LOG_FROM:]
    errors = [l for l in log.splitlines() if "ERROR" in l]
    for l in errors[:5]: print("FAIL error in the panel:", l[-200:])
    bad += bool(errors)
    print(f"{bad} failed")
    sys.exit(bool(bad))


main()
