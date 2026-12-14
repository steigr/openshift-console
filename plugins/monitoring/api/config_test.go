package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestConfigAssetAlias(t *testing.T) {
	t.Setenv("PLATFORM_PROMETHEUS_LABEL", "monitoring/platform")
	mux := http.NewServeMux()
	RegisterHandlers(mux)
	var body string
	for _, path := range []string{"/config.json", "/api/plugins/monitoring/config.json"} {
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s returned %d", path, recorder.Code)
		}
		if body != "" && body != recorder.Body.String() {
			t.Fatal("asset-prefixed config differs from root config")
		}
		body = recorder.Body.String()
	}
}
