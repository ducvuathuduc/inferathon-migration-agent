"""Print aggregate Iteration 1 evidence. Pass the private test-split directory for triage."""

import argparse
import json
from collections import Counter, defaultdict
from decimal import Decimal
from math import comb
from pathlib import Path


PUBLIC = Path(__file__).resolve().parents[1] / "evidence" / "bench"


def events(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line]


def numeric_view(value):
    if isinstance(value, list):
        return [numeric_view(child) for child in value]
    if isinstance(value, dict):
        if value.get("t") in {"int", "float"}:
            number = Decimal(value["v"])
            return ("number", number, number.is_zero() and number.is_signed())
        return {key: numeric_view(child) for key, child in value.items()}
    return value


def triage(row, directory, inputs, scoped, symptoms):
    data = json.loads((directory / row["runId"] / "held-out-divergences.json").read_text(encoding="utf-8-sig"))
    if data["runId"] != row["runId"] or data["taskId"] != row["taskId"] or len(data["divergences"]) != row["score"]["heldOutDivergences"]:
        raise ValueError(f"Diagnostic identity or count mismatch for {row['runId']}")
    for case in data["divergences"]:
        key = json.dumps(case["case"], sort_keys=True)
        inputs.add(key)
        scoped[row["taskId"], key] += 1
        symptom = case["kind"]
        if case["target"]["kind"] == "missing":
            symptom = "missing target observation"
        elif symptom == "type" and numeric_view(case["source"]) == numeric_view(case["target"]):
            symptom = "numeric tag only"
        symptoms[symptom] += 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private", type=Path)
    args = parser.parse_args()
    runs = [row for row in events(PUBLIC / "run-records.jsonl") if row["iteration"] == 1 and row["split"] == "test"]
    pairs = defaultdict(dict)
    totals = defaultdict(Counter)
    inputs, scoped, symptoms = set(), Counter(), Counter()
    for row in runs:
        arm, task, score = row["arm"], row["taskId"], row["score"]
        if arm in pairs[task] or score["scorerVersion"] != "twinport-scorer/2":
            raise ValueError(f"Unexpected replicate or scorer for {task} {arm}")
        pairs[task][arm] = score["atParity"]
        totals[arm].update(tasks=1, passed=int(score["atParity"]), replayed=score["casesReplayed"],
                           divergent=score["heldOutDivergences"], estimatedUSD=Decimal(str(row["cost"]["usd"])))
        if arm == "toolkit":
            calls = [event["item"] for event in events(PUBLIC / "transcripts" / (row["runId"] + ".jsonl"))
                     if event.get("type") == "item.completed" and event.get("item", {}).get("server") == "twinport"]
            if any(c["tool"] == "gate" and c["status"] == "completed" and not (c["result"] or {}).get("isError") for c in calls):
                totals[arm]["tasksWithCompletedGate"] += 1
            if not score["atParity"]:
                if any(c["tool"] == "plan" and "timed out awaiting" in str(c.get("error")) for c in calls):
                    totals[arm]["failedTasksWithPlanTimeout"] += 1
                if args.private:
                    triage(row, args.private, inputs, scoped, symptoms)
    if len(pairs) != 12 or any(set(pair) != {"baseline", "toolkit"} for pair in pairs.values()):
        raise ValueError("Expected 12 complete pairs")
    wins = sum(p["toolkit"] and not p["baseline"] for p in pairs.values())
    losses = sum(p["baseline"] and not p["toolkit"] for p in pairs.values())
    discordant = wins + losses
    p_value = min(1, 2 * sum(comb(discordant, k) for k in range(min(wins, losses) + 1)) / 2**discordant)
    print(json.dumps(dict(arms=totals, toolkitOnly=wins, baselineOnly=losses, exactMcNemar=p_value), default=str, indent=2))
    if args.private:
        print(json.dumps(dict(symptoms=symptoms, uniqueArgs=len(inputs), uniqueTaskArgs=len(scoped),
                              taskArgsByFrequency=Counter(scoped.values())), indent=2))


if __name__ == "__main__":
    main()
