"""A stand-in agent: reports a status like a coding agent does, shows a text, then waits. Usage: stand_in.py <status> <title> [text]"""
import ctypes, sys, time
kernel = ctypes.windll.kernel32; out = kernel.GetStdHandle(-11); mode = ctypes.c_ulong()
kernel.GetConsoleMode(out, ctypes.byref(mode)); kernel.SetConsoleMode(out, mode.value | 4)
sys.stdout.reconfigure(encoding="utf-8")
status, title, *rest = sys.argv[1:]
print(f"\x1b]7501;{status}\x1b\\\x1b]0;{title}\x07{rest[0] if rest else '> stand-in agent'}", end="", flush=True)
time.sleep(36000)
