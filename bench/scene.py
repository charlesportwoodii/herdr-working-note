"""Panel checks with stand-in agents: picker, Markdown view, clicks, switching. Usage: python bench/scene.py <bench folder> agents|picker|note|pictures|remove|width|menu|skill|readme|quit"""
import glob, json, os, shutil, stat, struct, subprocess, sys, time, zlib
from pathlib import Path
import window

B = Path(sys.argv[1]).resolve(); D = B / "demo"; HOME = B / "home/working-note"
ENV = {**os.environ, "HERDR_APP_HOME": str(B / "home"), "HC_SESSION": "wnbench", "HERDR_APP_NO_UPDATE": "1", "HERDR_TELEMETRY": "0",
       **{f"XDG_{k}_HOME": str(B / "xdg" / k.lower()) for k in ("CONFIG", "DATA", "STATE", "CACHE")}}
for k in ("HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SCOPE", "HC_SOCKET"): ENV.pop(k, None)
win = window.Win(int((B / "pid").read_text())); win.aside()
LOG = B / "app.log"; LOG_FROM = LOG.stat().st_size
KETTLE, STOCK = D / "notes/Kettle page.md", D / "notes/Stock export.md"
bad = 0


def app(*a):
    out = subprocess.run(["herdr-app", *a], env=ENV, capture_output=True, text=True, encoding="utf-8").stdout
    try: return json.loads(out)
    except ValueError: return out
def do(*a): return app("do", *a)
def shot(name): app("shot", str(B / f"{name}.png"))
def state(): return json.loads((HOME / "state.json").read_text(encoding="utf-8"))
def read(p):
    for _ in range(20):
        try: return p.read_bytes().decode()
        except PermissionError: time.sleep(.02)
        except FileNotFoundError: return None
def agent(name, folder, note=None, how="space", says=None):
    """A stand-in agent. `note` is picked for it in the panel, as a person does."""
    argv = json.dumps([sys.executable, str(Path(__file__).with_name("stand_in.py")), "state=idle", name, *([says] if says else [])])
    t = do(f"{how}.new", "--name", name, "--folder", str(D / folder), "--argv", argv)["terminal"]
    if note is None: return t
    # Text without Shift: the window can miss that key. A Ctrl or Shift key that a person holds in another window can disturb the typing: try again.
    for _ in range(4):
        time.sleep(1.2); right(); keys("ctrl-a"); text(Path(note).stem.split()[0].lower()); time.sleep(.2); keys("enter")
        if until(lambda: note_of(t) == Path(note).name, 2): break
        keys("escape")
    else: shot("fail-pick"); sys.exit(f"The note of {name} does not open. {state()}")
    time.sleep(.4); return t
def until(test, wait=4):
    end = time.time() + wait
    while time.time() < end:
        try:
            if test(): return True
        except (KeyError, OSError, ValueError, TypeError): pass
        time.sleep(.1)
    return False
def check(name, ok, note=""):
    global bad; bad += not ok
    print("ok  " if ok else "FAIL", name, "" if ok else repr(note), flush=True)
    if not ok: shot("fail-" + name.replace(" ", "-"))
def note_of(t): return Path(state()["sessions"][t]["note"]).name
def text(t): win.text(t); time.sleep(.1)
def keys(*ks):
    for k in ks: win.key(k); time.sleep(.08)
def click(x, y): win.click(x, y); time.sleep(.35)
def right(): do("pane.go", "--direction", "left"); time.sleep(.15); do("pane.go", "--direction", "right"); time.sleep(.35)


def reset():
    for s in app("ls")["spaces"]:
        if s["name"] != "Tea shop": do("space.close", "--id", s["id"], "--confirmed", "true")
    shutil.rmtree(D / "new", ignore_errors=True)
    STOCK.write_bytes(b"# Stock export\n\n- [ ] Export an empty shelf\n")
    KETTLE.write_bytes(b"# Tea shop: kettle page\n\n- [ ] Turn the phone **sideways**, then back\n- [x] Check the price with two kettles\n- [ ] Ask Sam for the blue kettle photo\n")
    HOME.mkdir(exist_ok=True)
    (HOME / "state.json").write_text(json.dumps({"version": 1, "new_notes": (D / "new").as_posix(), "sessions": {}, "projects": {
        # Projects of no agent here, so that a search finds both notes.
        "C:/none/a": {"note": KETTLE.as_posix(), "at": 1}, "C:/none/b": {"note": STOCK.as_posix(), "at": 2}}}))
    (HOME / "changes.json").unlink(missing_ok=True)
    # The panel reads its files when it starts, so load it again.
    do("layout.hide", "--id", "working-note"); main = B / "home/mods/working-note/main.js"
    main.write_bytes(main.read_bytes() + b"\n"); time.sleep(1.2); do("layout.show", "--id", "working-note"); time.sleep(.8)


def agents_and_picker():
    stock = agent("Stock export", "warehouse", STOCK)
    second = agent("Same project", "warehouse"); time.sleep(2.2); shot("own")
    check("a new agent does not get the note of another agent in its project", second not in state()["sessions"], state())
    icons = agent("Menu icons", "icons"); time.sleep(1.5)
    text("abc"); keys("enter"); time.sleep(.6)
    check("the open picker does not take the keyboard", icons not in state()["sessions"] and not (D / "new").exists(), state())
    right(); text("Thin line"); time.sleep(.2); shot("picker"); keys("enter")
    check("create a note", until(lambda: read(D / "new/Thin line.md") == "# Thin line\n" and note_of(icons) == "Thin line.md"), state())
    time.sleep(.5); text("[] Look at the menu")
    check("type in the new note at once", until(lambda: read(D / "new/Thin line.md") == "# Thin line\n- [ ] Look at the menu\n" or read(D / "new/Thin line.md") == "# Thin line\n\n- [ ] Look at the menu\n"), read(D / "new/Thin line.md"))
    do("agent.focus", "--terminal", stock); time.sleep(.8); right(); text("q"); do("agent.focus", "--terminal", icons)
    check("text typed just before a switch is saved to its own note", until(lambda: read(STOCK).endswith("empty shelfq\n")), read(STOCK))
    do("agent.focus", "--terminal", second); time.sleep(.8); right(); keys("enter")
    check("Enter makes a note with the name of the agent", until(lambda: note_of(second) == "Same project working note.md"), state())
    twin = agent("Same project", "warehouse"); time.sleep(1.5); right(); shot("twin"); keys("enter")
    check("an agent with the same name makes its own file", until(lambda: note_of(twin) == "Same project working note 2.md"), state())


REMOVE, BIN = (1792, 402), (1200, 468)
EDGE = 1061
SEEN, MARKDOWN, NOTE, CLEAR = (1780, 270), (1791, 164), (1658, 164), (1780, 1132)


def kettle(body):
    """Shows `body` as a note that is already seen."""
    KETTLE.write_bytes(body); time.sleep(1.4); click(*SEEN); time.sleep(.2)


def one_note():
    a = agent("Kettle page", "teashop", KETTLE)
    first = KETTLE.read_bytes()
    kettle(first); shot("panel")
    click(1117, 350)
    check("a click on a box ticks it", until(lambda: b"- [x] Turn" in KETTLE.read_bytes()), read(KETTLE))
    click(1790, 1132)
    check("clear done items", until(lambda: read(KETTLE) == "# Tea shop: kettle page\n\n- [ ] Ask Sam for the blue kettle photo\n"), read(KETTLE))
    kettle(b"- [ ] buy **hot** tea\n"); click(1238, 288); time.sleep(.2); shot("open-piece"); text("x")
    check("a click opens a bold piece, and typing goes in it", until(lambda: read(KETTLE) in ("- [ ] buy **xhot** tea\n", "- [ ] buy **hxot** tea\n", "- [ ] buy **hoxt** tea\n", "- [ ] buy **hotx** tea\n")), read(KETTLE))
    kettle(b"- [ ] tea\n- [ ] milk\n"); KETTLE.write_bytes(b"- [ ] tea\n"); time.sleep(1.4); shot("removed"); click(1802, 306)
    check("restore a removed item", until(lambda: read(KETTLE) == "- [ ] tea\n- [ ] milk\n"), read(KETTLE))
    kettle(b"- [ ] tea\n"); click(*MARKDOWN); time.sleep(.4); click(1500, 500); keys("ctrl-a", "right"); text("- [ ] jam"); shot("markdown")
    check("edit in the Markdown view", until(lambda: "- [ ] jam" in read(KETTLE)), read(KETTLE))
    before = read(KETTLE); KETTLE.write_bytes(b"- [ ] first\n" + before.encode()); time.sleep(1.5); text("q")
    check("an outside change in the Markdown view keeps the cursor", until(lambda: read(KETTLE).startswith("- [ ] first\n") and "jamq" in read(KETTLE)), read(KETTLE))
    click(*NOTE); time.sleep(.3); shot("back")
    many = "".join(f"- [ ] Thing {i}\n" for i in range(12)).encode(); kettle(many); shot("many")
    kettle(b"- [ ] tea\n"); KETTLE.unlink(); time.sleep(1.5); shot("gone"); time.sleep(.5)
    check("a deleted note is not made again by itself", not KETTLE.exists())
    click(1165, 312)
    check("make it again", until(lambda: read(KETTLE) == "- [ ] tea\n"), read(KETTLE))
    time.sleep(1.2); os.chmod(KETTLE, stat.S_IREAD); right(); text("q"); time.sleep(1.2); shot("readonly")
    check("a read-only note is not changed", read(KETTLE) == "- [ ] tea\n", read(KETTLE))
    os.chmod(KETTLE, stat.S_IWRITE)
    check("it is saved when it can be", until(lambda: read(KETTLE) == "- [ ] teaq\n", 6), read(KETTLE))


def picker_more():
    other = agent("Second", "warehouse", STOCK)
    click(1160, 164); text("kett"); time.sleep(.2); shot("search"); keys("enter")
    check("search and Enter pick a note", until(lambda: note_of(other) == "Kettle page.md"), state())
    click(1160, 164); time.sleep(.2); keys("escape"); time.sleep(.3); right(); text("q")
    check("Escape closes the picker", until(lambda: read(KETTLE).endswith("photoq\n")), read(KETTLE))
    extra = D / "Elsewhere.md"; extra.write_bytes(b"\xef\xbb\xbf- [ ] tea\r\n")
    click(1160, 164); text(str(extra)); time.sleep(.2); shot("path"); keys("enter")
    check("a path opens a file from anywhere", until(lambda: note_of(other) == "Elsewhere.md"), state())
    time.sleep(.4); right(); text("q")
    check("the byte order mark and the line ends stay", until(lambda: extra.read_bytes() == b"\xef\xbb\xbf- [ ] teaq\r\n"), extra.read_bytes())


def png(path, w, h, a, b):
    """A made-up picture: squares in two colors."""
    rows = b"".join(b"\0" + b"".join(bytes(a if (x // 20 + y // 20) % 2 else b) for x in range(w)) for y in range(h))
    part = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows)) + part(b"IEND", b""))


def pictures():
    near, temp, shown = D / "notes/attachments/total.png", D / "pics/order page (2).png", HOME / "shown"
    png(near, 800, 300, (40, 120, 200), (230, 240, 250)); png(temp, 300, 120, (200, 90, 40), (250, 235, 220))
    far = Path(sorted(glob.glob("C:/Windows/Web/Wallpaper/**/*.jpg", recursive=True))[0]).as_posix()
    copies = lambda: sorted(p.name for p in shown.glob("*")) if shown.exists() else []
    a = agent("Kettle page", "teashop", KETTLE)
    kettle(f"- [ ] The total is cut off ![the total](attachments/total.png)\n- [ ] Compare ![order page]({temp.as_posix()})\n\n![from another folder]({far})\n\n![gone](none.png) ![web](https://example.invalid/a.png)\n".encode())
    check("pictures beside the note, in temp and outside the user folder are shown", until(lambda: len(copies()) == 3, 10), copies())
    time.sleep(1.2); shot("pictures")
    first = copies(); png(temp, 300, 120, (30, 150, 60), (220, 250, 220))
    check("a picture that changes on the disk is shown again", until(lambda: len(copies()) == 3 and copies() != first, 24), copies())
    time.sleep(.6); shot("pictures-new"); right(); text("q")
    check("typing in a note with pictures keeps the links", until(lambda: read(KETTLE).endswith("a.png)q\n")), read(KETTLE))
    KETTLE.write_bytes(b"- [ ] tea\n")
    check("the copies go when the note shows no picture", until(lambda: not copies(), 8), copies())
    check("the pictures themselves stay", near.exists() and temp.exists() and Path(far).exists())


def remove():
    """One file under two paths, as with a docs folder that is a link."""
    real, link = D / "agent docs", D / "teashop/docs"
    real.mkdir(exist_ok=True)
    if not link.exists(): subprocess.run(["powershell", "-NoProfile", "-Command", f"New-Item -ItemType Junction -Path '{link}' -Target '{real}'"], check=True, capture_output=True)
    (real / "working-notes.md").write_bytes(b""); linked, direct = link / "working-notes.md", real / "working-notes.md"
    a = agent("Kettle page", "teashop", KETTLE); b = agent("Second", "warehouse", STOCK)
    for t, path in ((b, direct), (a, linked)):
        do("agent.focus", "--terminal", t); time.sleep(.8); click(1160, 164); text(str(path)); time.sleep(.2); keys("enter")
        check("an empty note opens", until(lambda: note_of(t) == "working-notes.md"), state())
    time.sleep(.6); right(); text("tea"); time.sleep(.1); click(1160, 164); time.sleep(.3); shot("remove-list")
    click(*REMOVE); shot("remove-ask"); click(*REMOVE); shot("remove-twice")
    check("a second click in the same place removes nothing", direct.exists()); shot("remove-kept")
    keys("escape"); time.sleep(.3); shot("remove-escape"); click(*REMOVE); click(*BIN)
    check("the file is gone from the folder", until(lambda: not direct.exists(), 8))
    time.sleep(1.5); shot("remove-done")
    check("every agent and project forgets it, under both paths", until(lambda: "working-notes.md" not in json.dumps(state())), state())
    check("the text typed last is in the Recycle Bin", binned(direct.parent, linked.parent) == ["tea"], binned(direct.parent, linked.parent))
    check("the other notes stay", KETTLE.exists() and STOCK.exists())


def width():
    """Drags the edge of the panel, as a person does, in panes of two spaces and in a split."""
    wide = lambda: state().get("widths", {}); px = lambda: {w["px"] for w in wide().values()}
    a = agent("Kettle page", "teashop"); time.sleep(1); first = app("status")["focused_pane"]
    right(); shot("width-1"); win.drag(EDGE, 700, EDGE - 170, 700)
    check("a drag is stored for its pane", until(lambda: wide()[first]["px"] not in (390, None)), wide()); one = wide()[first]["px"]; shot("width-2")
    b = agent("Second", "warehouse"); time.sleep(1); second = app("status")["focused_pane"]; shot("width-3")
    check("another pane starts at the normal width", second != first and until(lambda: wide()[second]["px"] == 390), wide())
    win.drag(EDGE, 700, EDGE + 60, 700)
    check("its own drag is stored", until(lambda: wide()[second]["px"] < 390), wide()); two = wide()[second]["px"]
    do("agent.focus", "--terminal", a); time.sleep(1); shot("width-4")
    check("the first pane keeps its width", wide()[first]["px"] == one and wide()[second]["px"] == two, wide())
    do("pane.split", "--direction", "down"); time.sleep(1.5); third = app("status")["focused_pane"]; shot("width-5")
    check("a split gives a pane with its own width", third not in (first, second) and wide()[third]["px"] == 390 and wide()[first]["px"] == one, wide())
    for t in (a, b, a, b, a): do("agent.focus", "--terminal", t); time.sleep(.15)
    time.sleep(1); check("fast switching mixes no widths", (wide()[first]["px"], wide()[second]["px"], wide()[third]["px"]) == (one, two, 390), wide()); shot("width-6")


def menu():
    """Only opens the menu. "Copy path" would change the clipboard of the person."""
    agent("Kettle page", "teashop", KETTLE); overlays = lambda: len(app("status")["overlays"])
    win.right_click(1160, 164)
    check("a right click on the name opens the menu", until(lambda: overlays() == 1), app("status")); time.sleep(.4); shot("menu-name")
    keys("escape"); check("Escape closes it", until(lambda: overlays() == 0), app("status"))
    click(1160, 164); win.right_click(1200, 384)
    check("a right click on a note in the list opens the menu", until(lambda: overlays() == 1), app("status")); time.sleep(.4); shot("menu-list")
    keys("escape"); until(lambda: overlays() == 0); right(); keys("escape"); time.sleep(.3); right(); text("q")
    check("the note still works after the menu", until(lambda: read(KETTLE).endswith("photoq\n")), read(KETTLE))


def skill():
    """Runs the script of the skill as the agents in two terminals do."""
    script = Path(__file__).resolve().parents[2] / "operator-skills/scripts/working_note.py"
    shutil.rmtree(D / "icons/docs", ignore_errors=True)
    def run(t, *a): return subprocess.run([sys.executable, str(script), *a], cwd=D / "icons", env={**ENV, "HC_TERMINAL_ID": t}, capture_output=True, text=True, encoding="utf-8")
    a = agent("Menu icons", "icons"); time.sleep(1.5)
    check("a new agent has no note", run(a, "path").returncode == 3)
    made = Path(run(a, "make").stdout.strip())
    check("the note is docs/working-notes.md in the repo", made == D / "icons/docs/working-notes.md" and made.exists(), made)
    made.write_text("- [ ] Look at the menu on a phone\n"); time.sleep(2.5); shot("skill-1"); right(); text("q")
    check("the panel opens it by itself", until(lambda: read(made).strip() == "- [ ] Look at the menu on a phoneq"), read(made))
    b = agent("More icons", "icons"); time.sleep(1.5); other = Path(run(b, "make", "--name", "thin lines").stdout.strip())
    check("a second agent in the repo gets its own file", other.name == "working-notes-thin-lines.md", other)
    check("the first agent keeps its note", Path(run(a, "path").stdout.strip()) == made)
    time.sleep(2); shot("skill-2")


SHOP = Path("C:/tea-shop")
CHAT = """\x1b[2m>\x1b[0m Keep the total in
  view on the order page.

The total now stays at
the bottom while the
list scrolls. The tests
pass.

I cannot look at a real
phone, so I put two
checks in the working
note.

\x1b[2m>\x1b[0m """


def order_page(path):
    """A made-up picture of an order page."""
    from PIL import Image, ImageDraw, ImageFont
    font = lambda size, name="segoeui": ImageFont.truetype(f"C:/Windows/Fonts/{name}.ttf", size)
    img = Image.new("RGB", (760, 330), "#f4f7f5"); d = ImageDraw.Draw(img)
    d.text((36, 24), "Your order", "#1d2b24", font(34, "segoeuib"))
    for i, (tea, price) in enumerate((("Green tea, 100 g", "6.50"), ("Black tea, 100 g", "6.00"), ("Blue kettle", "32.00"))):
        y = 92 + i * 48; d.text((36, y), tea, "#33443b", font(25)); d.text((724, y), price, "#33443b", font(25), anchor="ra")
    d.rectangle((0, 250, 760, 330), "#1f6f54"); d.text((36, 270), "Total", "white", font(29, "segoeuib")); d.text((724, 270), "44.50", "white", font(29, "segoeuib"), anchor="ra")
    path.parent.mkdir(parents=True, exist_ok=True); img.save(path)


def readme():
    """The pictures of the README: the terminal and the panel only, with a made-up shop in a folder that names no person."""
    from PIL import Image
    if SHOP.exists(): sys.exit(f"{SHOP} is there already")
    assets = Path(__file__).resolve().parents[1] / "assets"
    def take(name, left=564, bottom=1159):
        time.sleep(.6); shot("readme"); assets.mkdir(exist_ok=True)
        Image.open(B / "readme.png").convert("RGB").crop((left, 98, 1881, bottom)).save(assets / f"{name}.png", optimize=True)
    try:
        docs = SHOP / "docs"; docs.mkdir(parents=True); order_page(docs / "attachments/order-page.png")
        subprocess.run(["git", "init", "-q", str(SHOP)], check=True)
        note, icons = docs / "working-notes.md", docs / "working-notes-menu-icons.md"
        first = "# Order page\n\n- [ ] Ask Sam for the **blue kettle** photo\n- [x] Pick the green for the total\n"
        note.write_text(first, newline="\n"); icons.write_text("- [ ] Pick thin or thick lines\n", newline="\n")
        def pick(t, path):
            for _ in range(4):
                do("agent.focus", "--terminal", t); time.sleep(1); right(); keys("ctrl-a"); text(path.as_posix()); time.sleep(.2); keys("enter")
                if until(lambda: note_of(t) == path.name, 2): return
                keys("escape")
            sys.exit(f"{path} does not open")
        b = agent("Menu icons", SHOP); pick(b, icons)
        a = agent("Order page", SHOP, says=CHAT); pick(a, note); time.sleep(1.5)
        note.write_text(first + "- [ ] Open the order page on a phone, turn it sideways. The total must stay in view\n- [ ] Scroll a long order to the end. No tea may hide behind the total\n", newline="\n")
        time.sleep(1.5); take("panel", bottom=860)
        note.write_text(first.replace("- [x] Pick the green for the total\n", "- [ ] Is this green right for the total? ![the total](attachments/order-page.png)\n"), newline="\n")
        time.sleep(2.5); click(*SEEN); take("picture", EDGE + 1, 770)
        click(1160, 164); take("list", EDGE + 1, 770); keys("escape")
        check("the three pictures are made", all((assets / f"{n}.png").exists() for n in ("panel", "picture", "list")))
    finally:
        for s in app("ls")["spaces"]:
            if s["name"] in ("Order page", "Menu icons"): do("space.close", "--id", s["id"], "--confirmed", "true")
        time.sleep(1); shutil.rmtree(SHOP, onexc=lambda f, p, e: (os.chmod(p, stat.S_IWRITE), f(p)))


def binned(*folders):
    """The text of the test's own notes in the Recycle Bin. Looks at no other file."""
    where = ",".join(f"'{f}'" for f in folders)
    script = f"$n=(New-Object -ComObject Shell.Application).Namespace(10); foreach ($i in $n.Items()) {{ if ($i.ExtendedProperty('System.Recycle.DeletedFrom') -in {where} -and $i.Name -like 'working-notes*') {{ [IO.File]::ReadAllText($i.Path).Trim() }} }}"
    return subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True).stdout.split("\n")[-2:-1]


def quit_app():
    a = agent("Kettle page", "teashop", KETTLE); time.sleep(.6)
    right(); text("q"); do("window.close"); time.sleep(2)
    check("text typed just before Herdr closes is saved", read(KETTLE).endswith("photoq\n"), read(KETTLE))


reset()
{"picker": picker_more, "pictures": pictures, "remove": remove, "width": width, "menu": menu, "skill": skill, "readme": readme, "quit": quit_app, "agents": agents_and_picker, "note": one_note}[sys.argv[2]]()
log = LOG.read_bytes()[LOG_FROM:].decode(errors="replace")
errors = [l[-250:] for l in log.splitlines() if "ERROR" in l and "Invalid window handle" not in l]  # Herdr itself logs that one when its window closes
check("no errors in the panel", not errors, errors[:4])
print(bad, "failed"); sys.exit(bool(bad))
