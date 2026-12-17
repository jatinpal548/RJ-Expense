"""Tiny adb/uiautomator helper used for emulator smoke tests (development only).

  python scripts/device/ui.py tap "Sign in"          # tap element whose text/content-desc contains the label
  python scripts/device/ui.py type "hello"           # type into focused field
  python scripts/device/ui.py dump                   # list visible labels
  python scripts/device/ui.py shot path.png          # screenshot
"""
import os, re, subprocess, sys, time, xml.etree.ElementTree as ET

SDK = os.environ.get("ANDROID_HOME") or os.path.join(os.environ["LOCALAPPDATA"], "Android", "Sdk")
ADB = os.path.join(SDK, "platform-tools", "adb.exe")

def adb(*args, binary=False):
    r = subprocess.run([ADB, *args], capture_output=True)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")

def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    xml = adb("shell", "cat", "/sdcard/ui.xml")
    xml = xml[xml.find("<?xml"):]
    root = ET.fromstring(xml)
    out = []
    for n in root.iter("node"):
        label = (n.get("text") or "") or (n.get("content-desc") or "")
        b = re.findall(r"\d+", n.get("bounds", ""))
        if label and len(b) == 4:
            x1, y1, x2, y2 = map(int, b)
            out.append((label, (x1 + x2) // 2, (y1 + y2) // 2, n.get("clickable") == "true"))
    return out

def find(label, exact=False, retries=6):
    for _ in range(retries):
        hits = [n for n in nodes() if (n[0] == label if exact else label.lower() in n[0].lower())]
        if hits:
            hits.sort(key=lambda n: (not n[3], len(n[0])))
            return hits[0]
        time.sleep(1)
    return None

def tap(label, exact=False):
    n = find(label, exact)
    if not n:
        print(f"NOT FOUND: {label}"); sys.exit(2)
    adb("shell", "input", "tap", str(n[1]), str(n[2]))
    print(f"tapped {n[0]!r} at {n[1]},{n[2]}")

if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "tap": tap(sys.argv[2], exact=len(sys.argv) > 3)
    elif cmd == "type":
        adb("shell", "input", "text", sys.argv[2].replace(" ", "%s"))
    elif cmd == "dump":
        for n in nodes(): print(n)
    elif cmd == "shot":
        open(sys.argv[2], "wb").write(adb("exec-out", "screencap", "-p", binary=True)); print("saved", sys.argv[2])
    elif cmd == "has":
        print("yes" if find(sys.argv[2], retries=int(sys.argv[3]) if len(sys.argv) > 3 else 6) else "no")
