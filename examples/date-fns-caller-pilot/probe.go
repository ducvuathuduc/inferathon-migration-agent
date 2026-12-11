package main

import (
	"encoding/json"
	"os"
	"time"

	port "twinport-port"
)

// The Node consumer supplies nil for Invalid Date and exact Unix milliseconds otherwise.
func main() {
	var values []*int64
	if err := json.NewDecoder(os.Stdin).Decode(&values); err != nil {
		panic(err)
	}
	results := make([]bool, len(values))
	for i, value := range values {
		var normalized interface{}
		if value != nil {
			normalized = time.UnixMilli(*value).UTC()
		}
		results[i] = port.IsValid(normalized)
	}
	if err := json.NewEncoder(os.Stdout).Encode(results); err != nil {
		panic(err)
	}
}
