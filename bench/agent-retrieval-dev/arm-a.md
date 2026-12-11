`format` has a verified static call to `isValid` at `pkgs/core/src/format/index.ts:370`. The public obligation `FORMAT-THROW-001` remains incomplete. The saved evidence does not verify the exception class or message for `RangeError("Invalid time value")` at lines 368–371 because the wire cannot encode an invalid date and the contract has no oracle.

`intlFormat` has a seeded, inferred call at `pkgs/core/src/intlFormat/index.ts:123` that remains unverified. The `formatISO` lookup returned no evidence of a call path.

For `ISVALID-RANGE-001`, `examples/date-fns-isvalid/range.trace:12` records input `1.7976931348623157e308`. The TypeScript source returned `false` and the Go candidate returned `true`. Neither reported an error. The replacement enforces the inclusive timestamp bounds and accepts Go’s zero `time.Time`, which represents the valid year-0001 date in the second saved failure.

Hold the TypeScript replacement until the corrected dependency witnesses are independently replayed and the public exception contract is verified.

```go
package datefns

import "time"

const maxTimestampMillis = 8_640_000_000_000_000

// IsValid reports whether date is a time.Time or a numeric timestamp
// within the inclusive JavaScript Date range.
func IsValid(date any) bool {
	switch value := date.(type) {
	case time.Time:
		return true
	case float64:
		return value >= -maxTimestampMillis && value <= maxTimestampMillis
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
