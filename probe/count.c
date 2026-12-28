// Launch a single process with an inherited user-only PMU event. No system-wide counting.
#define _GNU_SOURCE
#include <linux/perf_event.h>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static double ms(struct timeval tv) {return tv.tv_sec * 1000. + tv.tv_usec * .001;}
int main(int argc, char **argv) {
  if (argc < 3) return 1;
  int fd = -1;
  if (strcmp(argv[1],"pmu")==0) {
    struct perf_event_attr attr = {
      .type=PERF_TYPE_HARDWARE, .size=sizeof(attr), .config=PERF_COUNT_HW_INSTRUCTIONS,
      .inherit=1, .disabled=1, .exclude_kernel=1, .exclude_hv=1,
      .read_format=PERF_FORMAT_TOTAL_TIME_ENABLED | PERF_FORMAT_TOTAL_TIME_RUNNING
    };
    fd = syscall(SYS_perf_event_open,&attr,0,-1,-1,PERF_FLAG_FD_CLOEXEC);
    if (fd<0 || ioctl(fd,PERF_EVENT_IOC_ENABLE,0)) {perror("user instructions"); return 2;}
  }
  int status;
  struct rusage ru;
  pid_t p=fork();
  if (p<0) return 3;
  if (!p) {execvp(argv[2],argv+2); _exit(127);}
  if (wait4(p,&status,0,&ru)<0) return 4;
  unsigned long long data[3]={0};
  if (fd>=0) {
    if (ioctl(fd,PERF_EVENT_IOC_DISABLE,0) || read(fd,data,sizeof(data))!=sizeof(data)) return 5;
    close(fd);
    if (!data[0] || !data[1] || data[2]<.999*data[1]) return 6;
  }
  fprintf(stderr,"PROBE %llu %llu %llu %.3f %.3f %ld\n",data[0],data[1],data[2],ms(ru.ru_utime),ms(ru.ru_stime),ru.ru_maxrss);
  return WIFEXITED(status) ? WEXITSTATUS(status) : 128+WTERMSIG(status);
}
