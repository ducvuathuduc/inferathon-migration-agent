from contextlib import redirect_stdout
from io import StringIO
import json

from sample import main
from sample.simple import add_one


def output():
    captured = StringIO()
    with redirect_stdout(captured):
        main()
    return captured.getvalue()


cases = [
    ("original-main", True, lambda: "Call your main application code here" in output()),
    ("original-positive", 3, lambda: add_one(2)),
    ("original-zero", 1, lambda: add_one(0)),
    ("original-negative", -4, lambda: add_one(-5)),
    ("original-float", 3.5, lambda: add_one(2.5)),
    ("original-string", "TypeError", lambda: add_one("hi")),
    ("public-main", True, lambda: "main application code" in output()),
    ("public-large-positive", 101, lambda: add_one(100)),
    ("public-negative-one", 0, lambda: add_one(-1)),
    ("public-large-negative", -98, lambda: add_one(-99)),
    ("public-float-negative", -1.25, lambda: add_one(-2.25)),
    ("public-none", "TypeError", lambda: add_one(None)),
]

results = []
for test, expected, call in cases:
    try:
        value = call()
    except TypeError as error:
        value = type(error).__name__
    results.append({"id": test, "expected": expected, "actual": value, "matched": expected == value})

print(json.dumps(results))
raise SystemExit(0 if all(result["matched"] for result in results) else 1)
