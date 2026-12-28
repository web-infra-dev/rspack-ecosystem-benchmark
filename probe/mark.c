#include <node_api.h>
#include <pthread.h>
#include <stdlib.h>
#ifdef VG
#include <valgrind/callgrind.h>
#endif

static void *extra(void *arg) {
  long n = *(long*)arg;
#ifdef __x86_64__
  if (n>0) __asm__ volatile ("1: sub $1,%0; jnz 1b" : "+r"(n) : : "cc");
#endif
  return NULL;
}
static napi_value begin(napi_env env,napi_callback_info info) {
#ifdef VG
  CALLGRIND_DUMP_STATS_AT("startup");
#endif
  long n = atol(getenv("PROBE_EXTRA")) / 2;
  pthread_t tid;
  if (pthread_create(&tid,NULL,extra,&n) || pthread_join(tid,NULL)) abort();
  return NULL;
}
static napi_value end(napi_env env,napi_callback_info info) {
#ifdef VG
  CALLGRIND_DUMP_STATS_AT("compile");
#endif
  return NULL;
}
NAPI_MODULE_INIT() {
  napi_value a,b;
  napi_create_function(env,"begin",5,begin,NULL,&a);
  napi_create_function(env,"end",3,end,NULL,&b);
  napi_set_named_property(env,exports,"begin",a);
  napi_set_named_property(env,exports,"end",b);
  return exports;
}
