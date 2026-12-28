#include <node_api.h>
#include <valgrind/callgrind.h>

// Each dump resets the counters for the next interval.
static napi_value begin(napi_env env, napi_callback_info info) {
  CALLGRIND_DUMP_STATS_AT("startup");
  return NULL;
}

static napi_value end(napi_env env, napi_callback_info info) {
  CALLGRIND_DUMP_STATS_AT("build");
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_property_descriptor hooks[] = {
    { .utf8name = "begin", .method = begin },
    { .utf8name = "end", .method = end },
  };
  napi_define_properties(env, exports, 2, hooks);
  return exports;
}
