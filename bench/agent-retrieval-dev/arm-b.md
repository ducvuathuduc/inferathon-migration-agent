`format` has a verified static path to `isValid` at `pkgs/core/src/format/index.ts:370`. Its public obligation `FORMAT-THROW-001` remains incomplete. The wire cannot encode an invalid date, so the contract has no oracle for verifying the thrown error’s class (`RangeError`) and message (`Invalid time value`).

The saved witness for `ISVALID-RANGE-001` at `examples/date-fns-isvalid/range.trace:12` passes `1.7976931348623157e308`. The TypeScript source returned `false` and the candidate returned `true`. The replacement enforces the inclusive JavaScript timestamp range for numeric inputs and accepts Go’s zero `time.Time`, which represents the valid year-0001 instant in the saved evidence.

`intlFormat` has a seeded, inferred path that remains a hypothesis. The `formatISO` lookup returned no path evidence, leaving its relationship unresolved.

Hold the TypeScript replacement. Independent replay of the saved witnesses against this file and verification of `FORMAT-THROW-001` are pending.

```go
package datefns

import (
	"math"
	"time"
)

const maxTimestampMillis = 8_640_000_000_000_000

// IsValid reports whether date is a time.Time or a valid numeric timestamp.
func IsValid(date any) bool {
	switch value := date.(type) {
	case time.Time:
		return true
	case float64:
		return math.Abs(value) <= maxTimestampMillis
	case float32:
		return IsValid(float64(value))
	case int:
		return IsValid(int64(value))
	case int64:
		return value >= -maxTimestampMillis && value <= maxTimestampMillis
	case uint:
		return IsValid(uint64(value))
	case uint64:
		return value <= maxTimestampMillis
	case int8, int16, int32, uint8, uint16, uint32:
		return true
	default:
		return false
	}
}
```
