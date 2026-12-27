"""Negative cases for the offline build gate. No installers are launched."""
from pathlib import Path
import sys
import tempfile
from unittest import TestCase, main
from zipfile import ZipFile

from build import build, check_binary, digest


class Gate(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.output = self.folder / "out"

    def test_wrong_checksum(self):
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            build(archive, "0" * 64, compiler, self.output)
        self.assertFalse(self.output.exists())

    def test_compiler(self):
        with self.assertRaisesRegex(ValueError, "nsis-3.13"):
            build(archive, digest(archive), archive, self.output)
        self.assertFalse(self.output.exists())

    def test_extra_member(self):
        extra = self.folder / archive.name
        with ZipFile(extra, "w") as file:
            file.writestr("Co-Growth/config.json", "{}")
        with self.assertRaisesRegex(ValueError, "Unexpected portable payload"):
            build(extra, digest(extra), compiler, self.output)
        self.assertEqual(list(self.output.iterdir()), [])

    def test_wrong_version(self):
        with ZipFile(archive) as file:
            exe = self.folder / "client.exe"
            exe.write_bytes(file.read("Co-Growth/Co-Growth.exe"))
        with self.assertRaisesRegex(ValueError, "Version mismatch"):
            check_binary(exe, "999.999.999")


if __name__ == "__main__":
    archive, compiler = map(Path, sys.argv[1:])
    main(argv=[sys.argv[0]])
