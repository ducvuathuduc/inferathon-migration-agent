package sample

// AddOne increments an integer or float and panics for unsupported values.
func AddOne(number any) any {
	switch value := number.(type) {
	case int:
		return value + 1
	case int64:
		return value + 1
	case float64:
		return value + 1
	default:
		panic("TypeError: AddOne expects an integer or float")
	}
}
