package pilot

// This candidate exists to exercise retrieval when its digest has no stored check.
func IsValid(value any) bool {
	return value != nil
}
