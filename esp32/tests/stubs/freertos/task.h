#pragma once
#define pdMS_TO_TICKS(x) (x)
#ifdef SC_TEST_TASK_DELAY
void vTaskDelay(unsigned milliseconds);
#else
static inline void vTaskDelay(unsigned milliseconds){(void)milliseconds;}
#endif
