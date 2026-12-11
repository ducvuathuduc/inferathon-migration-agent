"""Reproduce the adapted PyPA source control from the pinned external archive."""

import argparse
from contextlib import redirect_stdout
from hashlib import file_digest, sha256
from io import StringIO
from pathlib import Path
import sys
import tarfile


ARCHIVE_SHA256 = "b0d1e0e2e8d1d49fd693e0119068f2fd69e978fe6bf362c3d0a97dc794e25675"
SOURCE_PREFIX = "source_projects/Python/pypa_sampleproject/src/sample/"
SOURCES = {
    "__init__.py": "78952151cc8ec61f2cc1f983660ad4ba0a415676c859291b671726c13e46983c",
    "simple.py": "8d0c6032edb0ba3579f8457b4881c362721f121989033c729f65caa98962081d",
}
VALUE_CASES = [(2, 3), (0, 1), (-5, -4), (2.5, 3.5), (100, 101), (-1, 0), (-99, -98), (-2.25, -1.25)]


def source_control(archive_path: Path) -> None:
    with archive_path.open("rb") as file:
        if file_digest(file, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("archive differs from the inspected RepoTransBench v1.0 release")

    implementations = {}
    with tarfile.open(archive_path, "r:gz") as archive:
        for name, digest in SOURCES.items():
            member = archive.getmember(SOURCE_PREFIX + name)
            if not member.isfile() or member.size > 1024:
                raise ValueError(f"unexpected archive member {member.name}")
            with archive.extractfile(member) as file:
                source = file.read()
            if sha256(source).hexdigest() != digest:
                raise ValueError(f"source differs from the inspected member {member.name}")
            exec(compile(source, member.name, "exec"), implementations)

    add_one = implementations["add_one"]
    for value, expected in VALUE_CASES:
        if add_one(value) != expected:
            raise AssertionError(f"unexpected result for {value!r}")
    for value in ["hi", None]:
        try:
            add_one(value)
        except TypeError:
            continue
        raise AssertionError(f"expected TypeError for {value!r}")

    output = StringIO()
    with redirect_stdout(output):
        implementations["main"]()
    for expected in ["Call your main application code here", "main application code"]:
        if expected not in output.getvalue():
            raise AssertionError(f"stdout missing {expected!r}")

    count = len(VALUE_CASES) + 4
    print(f"Python {sys.version.split()[0]}: two verified source modules compiled, {count} adapted source assertions passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Path to the official projects.tar.gz asset")
    source_control(parser.parse_args().archive)
