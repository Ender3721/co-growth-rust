"""Prepare a previously granted, disposable folder for a noninteractive VM.
This is a test-only fixture. Nothing here runs inside the packaged client."""
import ctypes as c
from ctypes import wintypes as w
import hashlib, sqlite3, sys, uuid
from pathlib import Path

app, source = (Path(p).resolve(strict=True) for p in sys.argv[1:3])
view = str(uuid.UUID(sys.argv[3]))
if sys.flags.optimize or app.name!="app" or source.parent!=app.parent or not app.parent.name.startswith("cg-folder-"):
    raise RuntimeError("Expected the isolated fixture library")
if (source / "fixture.txt").read_bytes() != b"not part of a card":
    raise RuntimeError("Missing fixture marker")

class Info(c.Structure):
    _fields_=[(name,w.DWORD) for name in "attributes low high a b c d volume sizeHi sizeLo links fidHi fidLo".split()]

windows=c.WinDLL("kernel32",use_last_error=True)
windows.CreateFileW.restype=w.HANDLE
handle=w.HANDLE(windows.CreateFileW(str(source),0x80,7,None,3,0x02200000,None))
if handle.value==w.HANDLE(-1).value:
    raise c.WinError(c.get_last_error())
try:
    data=Info()
    full=c.create_unicode_buffer(32768)
    assert windows.GetFileInformationByHandle(handle,c.byref(data))
    assert 0<windows.GetFinalPathNameByHandleW(handle,full,len(full),0)<len(full)
finally:
    windows.CloseHandle(handle)
assert Path(full.value).samefile(source)
scope=hashlib.sha256(("guest\0personal\0"+view).encode()).hexdigest()
folder=app/"folder-cache"/scope
assert folder.resolve()==folder
folder.mkdir(parents=True,exist_ok=False)
db=sqlite3.connect(folder/"binding.sqlite3")
with db:
    db.execute("CREATE TABLE grant_root(id INTEGER PRIMARY KEY CHECK(id=1),path TEXT NOT NULL,volume INTEGER,fid INTEGER,born INTEGER,mode TEXT)")
    db.execute("INSERT INTO grant_root VALUES(1,?,?,?,?,'browse')",(full.value,data.volume,
        c.c_int64((data.fidHi<<32)+data.fidLo).value,(data.high<<32)+data.low))
db.close()
